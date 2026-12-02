import { requireUser } from "@/lib/auth";
import { DOMAINS, ROLE_CATEGORIES } from "@/lib/constants";
import { parseSuccessFactorsBoardKey } from "@/lib/successfactors-url";
import { isTeamtailorHostForCompany, parseTeamtailorBoardKey } from "@/lib/teamtailor-url";

export async function POST(request: Request) {
  const { supabase, user } = await requireUser(["admin"]);
  if (!supabase || !user) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const companyId = String(form.get("company_id") || "");
  const provider = String(form.get("provider") || "");
  let boardKey = String(form.get("board_key") || "").trim();
  const domain = String(form.get("domain") || "");
  const roleCategory = String(form.get("role_category") || "");
  const sourceConfirmed = form.get("official_source_confirmed") === "yes";
  const active = form.get("active") === "yes";
  const validBoardKey = provider === "workday"
    ? /^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[a-z0-9_-]+$/i.test(boardKey)
    : provider === "successfactors"
      ? (() => {
        try {
          parseSuccessFactorsBoardKey(boardKey);
          return true;
        } catch {
          return false;
        }
      })()
      : provider === "teamtailor"
        ? (() => {
          try {
            parseTeamtailorBoardKey(boardKey);
            return true;
          } catch {
            return false;
          }
        })()
      : /^[a-zA-Z0-9_-]{1,120}$/.test(boardKey);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId)
      || !["lever", "ashby", "greenhouse", "workday", "smartrecruiters", "successfactors", "teamtailor"].includes(provider)
      || !validBoardKey
      || !DOMAINS.includes(domain as typeof DOMAINS[number])
      || (roleCategory && !(ROLE_CATEGORIES[domain] || []).includes(roleCategory))
      || !sourceConfirmed) {
    return new Response("Choose a company, valid supported ATS board, domain, and confirm the official source.", { status: 400 });
  }
  if (provider === "teamtailor") {
    const { data: company, error: companyError } = await supabase
      .from("companies")
      .select("website, careers_url")
      .eq("id", companyId)
      .maybeSingle();
    if (companyError) {
      console.error("Could not validate Teamtailor company domain:", companyError.message);
      return new Response("Could not verify the selected company’s official domain.", { status: 500 });
    }
    const board = parseTeamtailorBoardKey(boardKey);
    if (!company || !isTeamtailorHostForCompany(
      board,
      [company.website, company.careers_url].filter((value): value is string => Boolean(value)),
    )) {
      return new Response("Teamtailor RSS must use a Teamtailor-hosted board or the selected company’s official domain.", { status: 400 });
    }
    boardKey = board.feedUrl;
  }
  const { error } = await supabase.from("company_job_sources").upsert({
    company_id: companyId,
    provider,
    board_key: boardKey,
    domain,
    role_category: roleCategory || null,
    official_source_confirmed: sourceConfirmed,
    active,
    last_fetch_error: null,
  }, { onConflict: "provider,board_key" });
  if (error) {
    console.error("Could not save official job feed:", error.message);
    return new Response("Could not save the feed. Ensure this ATS board is not already assigned to another company.", { status: 500 });
  }
  return Response.redirect(new URL("/admin?notice=feed-saved", request.url), 303);
}
