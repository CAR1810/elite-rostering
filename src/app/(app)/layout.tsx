import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AppNav from "@/components/AppNav";
import ClockQueue from "@/components/ClockQueue";
import PanicBanner from "@/components/PanicBanner";
import StoreApp from "@/components/StoreApp";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const isManager = me.role !== "officer";
  const supabase = await createClient();
  const { count: officeUnread } = isManager
    ? await supabase.from("messages").select("id", { count: "exact", head: true }).is("read_at", null).neq("sender_id", me.id).neq("profile_id", me.id)
    : { count: 0 };
  const { count: myUnread } = await supabase.from("messages").select("id", { count: "exact", head: true })
    .eq("profile_id", me.id).is("read_at", null).neq("sender_id", me.id);
  return (
    <div className="min-h-screen">
      <StoreApp />
      <AppNav profileId={me.id} isManager={isManager} isAdmin={me.role === "admin"} officeUnread={officeUnread ?? 0} myUnread={myUnread ?? 0} firstName={me.first_name} />
      <div className={isManager ? "lg:pl-60" : ""}>
        <main className={`${isManager ? "max-w-7xl lg:px-8" : "max-w-3xl"} mx-auto px-4 py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] ${isManager ? "lg:pb-8" : "md:pb-8"}`}>
          {isManager && <PanicBanner />}
          <ClockQueue profileId={me.id} />
          {children}
        </main>
      </div>
    </div>
  );
}
