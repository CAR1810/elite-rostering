import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AutoRefresh from "@/components/AutoRefresh";
import Conversation from "@/components/Conversation";
import { sendToOffice } from "../../messages/actions";

export default async function MyMessages() {
  const me = await getMe();
  const supabase = await createClient();
  await supabase.rpc("mark_thread_read", { p_profile: me.id });
  const { data: msgs } = await supabase.from("messages")
    .select("id, body, created_at, sender_id, read_at, sender:profiles!messages_sender_id_fkey(first_name)")
    .eq("profile_id", me.id).order("created_at").limit(500);

  return (
    <div className="space-y-4 max-w-lg">
      <AutoRefresh />
      <h1 className="text-2xl font-semibold">Messages with the office</h1>
      <div className="card">
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <Conversation messages={(msgs ?? []) as any} staffId={me.id} viewerIsStaff />
      </div>
      <form action={sendToOffice} className="card space-y-2">
        <textarea name="body" required rows={3} className="input" placeholder="Write to the office" />
        <button className="btn w-full">Send</button>
        <p className="text-xs text-slate-500">For anything urgent on shift, phone the office as well.</p>
      </form>
    </div>
  );
}
