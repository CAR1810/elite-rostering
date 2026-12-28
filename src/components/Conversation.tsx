import { fmtDay, fmtTime } from "@/lib/time";

type Msg = { id: string; body: string; created_at: string; sender_id: string | null; read_at: string | null; sender?: { first_name: string } | null };

/** A conversation between one staff member and the office. `mineIsStaff` flips which side is "me". */
export default function Conversation({ messages, staffId, viewerIsStaff }: { messages: Msg[]; staffId: string; viewerIsStaff: boolean }) {
  if (!messages.length) return <p className="text-sm text-slate-500">No messages yet.</p>;
  return (
    <div className="space-y-2">
      {messages.map((m) => {
        const fromStaff = m.sender_id === staffId;
        const mine = viewerIsStaff ? fromStaff : !fromStaff;
        return (
          <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-xl px-3.5 py-2 text-sm whitespace-pre-wrap ${mine ? "bg-slate-900 text-white rounded-br-sm" : "bg-slate-100 rounded-bl-sm"}`}>
              {m.body}
              <div className={`text-[11px] mt-1 ${mine ? "text-slate-300" : "text-slate-500"}`}>
                {!fromStaff && m.sender ? `${m.sender.first_name} · ` : ""}{fmtDay(m.created_at)} {fmtTime(m.created_at)}
                {mine && m.read_at ? " · Read" : ""}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
