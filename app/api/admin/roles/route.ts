import { requireUser } from "@/lib/auth";
import { DOMAINS, ROLE_CATEGORIES } from "@/lib/constants";

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export async function POST(request: Request) {
  const { supabase } = await requireUser(["admin"]);
  if (!supabase) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const domain = String(form.get("domain") || "").trim();
  const role = String(form.get("role_category") || "").trim();
  const summary = String(form.get("summary") || "").trim();
  if (!DOMAINS.includes(domain as typeof DOMAINS[number]) || !(ROLE_CATEGORIES[domain] || []).includes(role) || !summary) {
    return new Response("Choose a supported domain and role category.", { status: 400 });
  }
  const row = {
    domain, role_category: role, slug: `${slugify(role)}-${slugify(domain).slice(0, 30)}`,
    summary, eligibility: String(form.get("eligibility") || ""), skills: String(form.get("skills") || ""),
    entry_path: String(form.get("entry_path") || ""), salary_note: String(form.get("salary_note") || ""),
    mistakes: String(form.get("mistakes") || ""),
  };
  const { error } = await supabase.from("role_guides").upsert(row, { onConflict: "domain,role_category" });
  if (error) {
    console.error("Could not save role guide:", error.message);
    return new Response("Could not save role guide.", { status: 500 });
  }
  return Response.redirect(new URL("/admin", request.url), 303);
}
