// Sends notifications to the iPhone app (straight to Apple) and the Android app (Google's FCM).
// Function secrets needed, and until they're set these phones are skipped with an error in the log:
//   APP_ID (the app's id), APNS_KEY (contents of the .p8 file), APNS_KEY_ID, APNS_TEAM_ID, FCM_SERVICE_ACCOUNT (the JSON file)
export type Message = { title: string; body: string; url: string; urgent?: boolean; tag?: string; actions?: unknown[] };
export type Env = (name: string) => string | undefined;
/** Where Apple's sign-in token is kept between runs: Apple blocks senders who make a new one more than every 20 minutes. */
export type TokenStore = { get(): Promise<string | undefined>; set(value: string): Promise<unknown> };

export const isNative = (endpoint: string) => /^(apns|fcm):/.test(endpoint);

/** Throws if it wasn't accepted, with statusCode 410 when the app has gone from that phone (same as web-push). */
export async function sendNative(endpoint: string, m: Message, ttl: number, env: Env, store: TokenStore) {
  const token = endpoint.slice(endpoint.indexOf(":") + 1);
  return endpoint.startsWith("apns:") ? sendApple(token, m, ttl, env, store) : sendGoogle(token, m, ttl, env);
}

async function sendApple(token: string, m: Message, ttl: number, env: Env, store: TokenStore) {
  const res = await fetch(`https://api.push.apple.com/3/device/${token}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${await appleToken(env, store)}`,
      "apns-topic": need(env, "APP_ID"),
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-expiration": String(now() + ttl),
      ...(m.tag ? { "apns-collapse-id": m.tag } : {}),
    },
    body: JSON.stringify({
      aps: {
        alert: { title: m.title, body: m.body },
        sound: m.urgent ? "alarm.wav" : "default",
        // Time-sensitive ones get through Focus, but not the silent switch: that needs Apple's critical alerts approval
        "interruption-level": m.urgent || m.actions?.length ? "time-sensitive" : "active",
      },
      url: m.url,
    }),
    signal: AbortSignal.timeout(10000),
  });
  await check(res, "Apple");
}

async function sendGoogle(token: string, m: Message, ttl: number, env: Env) {
  const account = JSON.parse(need(env, "FCM_SERVICE_ACCOUNT"));
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await googleToken(account)}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: m.title, body: m.body },
        data: { url: m.url },
        android: {
          priority: "HIGH",
          ttl: `${ttl}s`,
          // Channels are set up in mobile/android MainActivity
          notification: { channel_id: m.urgent ? "urgent" : "shifts", ...(m.tag ? { tag: m.tag } : {}) },
        },
      },
    }),
    signal: AbortSignal.timeout(10000),
  });
  await check(res, "Google");
}

async function check(res: Response, who: string) {
  if (res.ok) { await res.body?.cancel(); return; }
  const text = await res.text();
  const gone = res.status === 410 || text.includes("UNREGISTERED");
  throw Object.assign(new Error(`${who} refused a notification: ${res.status} ${text}`), { statusCode: gone ? 410 : res.status === 404 ? 500 : res.status });
}

// Shared while it's being fetched, so alerting several iPhones at once doesn't make several tokens
let pending: Promise<string> | undefined;
function appleToken(env: Env, store: TokenStore) {
  pending ??= savedAppleToken(env, store).finally(() => { pending = undefined; });
  return pending;
}

async function savedAppleToken(env: Env, store: TokenStore) {
  const kid = need(env, "APNS_KEY_ID"), iss = need(env, "APNS_TEAM_ID");
  const saved = JSON.parse((await store.get()) ?? "null");
  if (saved?.kid === kid && saved.iss === iss && now() - saved.iat < 40 * 60) return saved.jwt as string;
  const iat = now();
  const jwt = await sign({ alg: "ES256", kid }, { iss, iat }, need(env, "APNS_KEY"), { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" });
  await store.set(JSON.stringify({ kid, iss, iat, jwt }));
  return jwt;
}

let google: { email: string; token: string; until: number } | undefined;
async function googleToken(account: { client_email: string; private_key: string }) {
  if (google && google.email === account.client_email && google.until > now()) return google.token;
  const aud = "https://oauth2.googleapis.com/token", iat = now();
  const assertion = await sign({ alg: "RS256", typ: "JWT" },
    { iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud, iat, exp: iat + 3600 },
    account.private_key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" });
  const res = await fetch(aud, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Google sign-in failed: ${res.status} ${await res.text()}`);
  const { access_token, expires_in } = await res.json();
  google = { email: account.client_email, token: access_token, until: now() + expires_in - 300 };
  return access_token as string;
}

const now = () => Math.floor(Date.now() / 1000);

function need(env: Env, name: string) {
  const v = env(name);
  if (!v) throw new Error(`${name} isn't set, so the phone app can't be notified`);
  return v;
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sign(header: object, claims: object, pem: string, alg: { name: string; hash: string; namedCurve?: string }) {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\\n|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, alg, false, ["sign"]);
  const enc = new TextEncoder();
  const text = [header, claims].map((p) => b64url(enc.encode(JSON.stringify(p)))).join(".");
  return `${text}.${b64url(new Uint8Array(await crypto.subtle.sign(alg, key, enc.encode(text))))}`;
}
