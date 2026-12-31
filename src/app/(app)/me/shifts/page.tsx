import Link from "next/link";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ShiftCard, { Row, SHIFT_SELECT } from "../ShiftCard";
import { Icon } from "@/components/AppNav";
import MarkSeen from "@/components/MarkSeen";
import { applyForShift, withdraw } from "../actions";

export default async function FindWork() {
  const me = await getMe();
  const supabase = await createClient();
  const now = new Date().toISOString();
  const [{ data: offers }, { data: apps }] = await Promise.all([
    supabase.from("shift_offers").select(`seen_at, shifts!inner(${SHIFT_SELECT})`).eq("profile_id", me.id).gte("shifts.ends_at", now),
    supabase.from("shift_applications").select("status, shift_id").eq("profile_id", me.id),
  ]);
  const statusOf = new Map((apps ?? []).map((a: Row) => [a.shift_id, a.status]));
  const available = (offers ?? []).map((o: Row) => ({ ...o.shifts, seen_at: o.seen_at }))
    .filter((s: Row) => s.status === "open" && !["confirmed", "declined"].includes(statusOf.get(s.id) ?? ""))
    .sort((a: Row, b: Row) => a.starts_at.localeCompare(b.starts_at));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Find work</h1>
        <p className="text-sm text-slate-600">Shifts the office has offered you. Applying doesn&apos;t book you: several people may apply and the office chooses who works. You&apos;ll get a notification if you&apos;re confirmed.</p>
      </div>
      {available.length === 0 && (
        <div className="card text-center py-10 space-y-2">
          <Icon name="briefcase" className="w-7 h-7 mx-auto text-slate-400" />
          <p className="font-medium">No shifts available right now</p>
          <p className="text-sm text-slate-500">We&apos;ll send you a notification when one comes up.</p>
          <Link href="/me" className="btn-secondary mt-2">Back to home</Link>
        </div>
      )}
      {available.map((s: Row) => (
        <ShiftCard key={s.id} s={s}>
          {!s.seen_at && <MarkSeen shiftId={s.id} />}
          {statusOf.get(s.id) === "applied" ? (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-green-50 px-3 py-2">
              <span className="text-green-800 font-medium">Applied, not booked yet. We&apos;ll let you know if you&apos;re confirmed.</span>
              <form action={withdraw.bind(null, s.id)}><button className="text-sm underline">Withdraw</button></form>
            </div>
          ) : (
            <form action={applyForShift.bind(null, s.id)} className="space-y-2">
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Not guaranteed: you&apos;re only booked once the office confirms you. If it&apos;s filled by someone else you&apos;ll get a stand-down notification.</p>
              <button className="btn w-full py-3">Apply for this shift</button>
            </form>
          )}
        </ShiftCard>
      ))}
    </div>
  );
}
