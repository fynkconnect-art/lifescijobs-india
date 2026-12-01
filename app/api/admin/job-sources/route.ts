import { requireUser } from "@/lib/auth";
import { DOMAINS, ROLE_CATEGORIES } from "@/lib/constants";
import { parseSuccessFactorsBoardKey } from "@/lib/successfactors-url";
import { parseWorkdayBoardKey } from "@/lib/workday-url";

export async function POST(request: Request) {
  const { supabase, user } = await requireUser(["admin"]);
  if (!supabase || !user) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const companyId = String(form.get("company_id") || "");
  const provider = String(form.get("provider") || "");
  const boardKey = String(form.get("board_key") || "").trim();
  const submittedDomain = String(form.get("domain") || "");
  const domain = submittedDomain || (provider === "cognizant" ? "Hospital & Clinical" : "");
  const roleCategory = String(form.get("role_category") || "");
  const searchText = String(form.get("search_text") || "").trim();
  const sourceConfirmed = form.get("official_source_confirmed") === "yes";
  const active = form.get("active") === "yes";
  let validBoardKey = /^[a-zA-Z0-9_-]{1,120}$/.test(boardKey);
  if (provider === "workday") {
    try {
      parseWorkdayBoardKey(boardKey);
      validBoardKey = true;
    } catch {
      validBoardKey = false;
    }
  } else if (provider === "successfactors") {
    try {
      parseSuccessFactorsBoardKey(boardKey);
      validBoardKey = true;
    } catch {
      validBoardKey = false;
    }
  } else if (provider === "cognizant") {
    validBoardKey = boardKey === "india-en";
  }
  const validSearchText = provider === "workday"
    ? searchText.length <= 80 && !/[\u0000-\u001f]/.test(searchText)
    : searchText.length === 0;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId)
      || !["lever", "ashby", "greenhouse", "workday", "smartrecruiters", "successfactors", "cognizant"].includes(provider)
      || !validBoardKey
      || !validSearchText
      || !DOMAINS.includes(domain as typeof DOMAINS[number])
      || (roleCategory && !(ROLE_CATEGORIES[domain] || []).includes(roleCategory))
      || !sourceConfirmed) {
    return new Response("Choose a company, valid supported feed, domain, and confirm the official source. Workday search text is optional and limited to 80 characters.", { status: 400 });
  }
  const { error } = await supabase.from("company_job_sources").upsert({
    company_id: companyId,
    provider,
    board_key: boardKey,
    ...(provider === "workday" && searchText ? { search_text: searchText } : {}),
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
