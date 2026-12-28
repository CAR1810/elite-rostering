// Run with: npx tsx --test src/lib/nativePush.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import { isNative, sendNative, type Message } from "../../supabase/functions/_shared/nativePush";

const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = (k: typeof ec.privateKey) => k.export({ type: "pkcs8", format: "pem" }).toString();
const env = (k: string) => ({
  APP_ID: "uk.test.app", APNS_KEY: pem(ec.privateKey), APNS_KEY_ID: "KID", APNS_TEAM_ID: "TEAM",
  FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "proj", client_email: "a@b", private_key: pem(rsa.privateKey) }),
}[k]);
const store = () => { let v: string | undefined, writes = 0; return { get: async () => v, set: async (x: string) => { v = x; writes++; }, writes: () => writes }; };
const msg: Message = { title: "PANIC ALERT", body: "Test", url: "/panic", urgent: true, tag: "panic-1" };

type Call = { url: string; headers: Record<string, string>; body: string };
function fake(reply: (url: string) => Response) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
    return reply(url);
  }) as typeof fetch;
  return calls;
}
const signed = (jwt: string, key: typeof ec.publicKey, dsaEncoding?: "ieee-p1363") => {
  const [h, c, s] = jwt.split(".");
  return verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding }, Buffer.from(s, "base64url"));
};

test("tells app phones from browsers", () => {
  assert.ok(isNative("apns:AB") && isNative("fcm:x"));
  assert.ok(!isNative("https://fcm.googleapis.com/fcm/send/x"));
});

test("iPhone: alarm sound, valid signature, and one Apple token for several phones", async () => {
  const calls = fake(() => new Response(null, { status: 200 })), s = store();
  await Promise.all([sendNative("apns:AA", msg, 1800, env, s), sendNative("apns:BB", msg, 1800, env, s)]);
  await sendNative("apns:CC", { ...msg, urgent: false, tag: undefined }, 1800, env, s);
  assert.equal(s.writes(), 1);
  assert.equal(calls[0].url, "https://api.push.apple.com/3/device/AA");
  assert.equal(calls[0].headers["apns-topic"], "uk.test.app");
  assert.ok(signed(calls[0].headers.authorization.slice(7), ec.publicKey, "ieee-p1363"));
  const urgent = JSON.parse(calls[0].body), normal = JSON.parse(calls[2].body);
  assert.deepEqual([urgent.aps.sound, urgent.aps["interruption-level"], urgent.url], ["alarm.wav", "time-sensitive", "/panic"]);
  assert.deepEqual([normal.aps.sound, normal.aps["interruption-level"]], ["default", "active"]);
});

test("Android: alarm channel, and an uninstalled app is reported as gone", async () => {
  let ok = true;
  const calls = fake((url) => url.includes("oauth2") ? Response.json({ access_token: "tok", expires_in: 3600 })
    : ok ? Response.json({}) : Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 }));
  await sendNative("fcm:a:b", msg, 1800, env, store());
  assert.ok(signed(new URLSearchParams(calls[0].body).get("assertion")!, rsa.publicKey));
  const { message } = JSON.parse(calls[1].body);
  assert.equal(message.token, "a:b");
  assert.deepEqual(message.android.notification, { channel_id: "urgent", tag: "panic-1" });
  ok = false;
  await assert.rejects(sendNative("fcm:a", msg, 1800, env, store()), { statusCode: 410 });
});

test("a wrong Google project doesn't look like an uninstalled app, and missing secrets are refused", async () => {
  fake((url) => url.includes("oauth2") ? Response.json({ access_token: "tok", expires_in: 3600 }) : new Response("not found", { status: 404 }));
  await assert.rejects(sendNative("fcm:a", msg, 1800, env, store()), { statusCode: 500 });
  await assert.rejects(sendNative("apns:a", msg, 1800, () => undefined, store()), /APNS_KEY_ID isn't set/);
});
