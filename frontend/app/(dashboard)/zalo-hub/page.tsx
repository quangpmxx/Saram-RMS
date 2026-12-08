import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { serverApi } from "@/lib/api-server";
import { requirePageAccess } from "@/lib/module-permission";
import { hasCap } from "@/lib/capabilities";
import type { LeadSource, PaginatedResult, Team } from "@/lib/types";
import { ZaloHubClient } from "./zalo-hub-client";
import type { ZaloAccount } from "./zalo-types";

/**
 * Zalo Hub (2026-12-08): hộp thư Zalo cá nhân của công ty (mỗi Sale 1 tài khoản) + quản lý
 * tài khoản. Quyền: module "zalo-hub"; quản lý tài khoản: quyền nhỏ zalo.manage.
 * Backend tự giới hạn tài khoản Zalo được xem (phụ trách / chăm sóc chung).
 */
export default async function ZaloHubPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  await requirePageAccess("zalo-hub");
  const canCreateLead = hasCap(user, "lead.create");
  const [accounts, sources, teams] = await Promise.all([
    serverApi<ZaloAccount[]>("/zalo-hub/accounts"),
    canCreateLead ? serverApi<LeadSource[]>("/lead-source") : Promise.resolve<LeadSource[]>([]),
    canCreateLead
      ? serverApi<PaginatedResult<Team>>("/team?page=1&page_size=100").then((r) => r.items)
      : Promise.resolve<Team[]>([]),
  ]);
  return (
    <ZaloHubClient
      initialAccounts={accounts}
      canManage={hasCap(user, "zalo.manage")}
      canLinkOwn={hasCap(user, "zalo.link_own")}
      canCreateLead={canCreateLead}
      sources={sources}
      teams={teams}
      ownTeamId={user.team_id}
    />
  );
}
