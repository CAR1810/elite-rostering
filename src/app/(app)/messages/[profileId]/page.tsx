import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AutoRefresh from "@/components/AutoRefresh";
import Conversation from "@/components/Conversation";
import { reply } from "../actions";

export default async function Thread({ params }: { params: Promise<{ profileId: string }> }) {
  await requireManager();
  const { profileId } = await params;
  const supabase = await createClient();
  const { data: person } = await supabase.from("profiles").select("id, first_name, last_name, phone").eq("id", profileId).maybeSingle();
  if (!person) notFound();
  await supabase.rpc("mark_thread_read", { p_profile: profileId });
  const { data: msgs } = await supabase.from("messages")
    .select("id, body, created_at, sender_id, read_at, sender:profiles!messages_sender_id_fkey(first_name)")
    .eq("profile_id", profileId).order("created_at").limit(500);

  return (
    <div className="space-y-4 max-w-2xl">
      <AutoRefresh />
      <Link href="/messages" className="block w-fit text-sm underline">← All messages</Link>
      <div className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold"><Link href={`/staff/${person.id}`} className="underline">{person.first_name} {person.last_name}</Link></h1>
        {person.phone && <a href={`tel:${person.phone}`} className="text-sm underline">{person.phone}</a>}
      </div>
      <div className="card">
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <Conversation messages={(msgs ?? []) as any} staffId={person.id} viewerIsStaff={false} />
      </div>
      <form action={reply.bind(null, person.id)} className="card space-y-2">
        <textarea name="body" required rows={3} className="input" placeholder={`Message ${person.first_name}`} />
        <button className="btn">Send</button>
      </form>
    </div>
  );
}
