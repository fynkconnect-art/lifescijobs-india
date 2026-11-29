import { randomUUID } from "node:crypto";
import { requireUser } from "@/lib/auth";

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
const httpsOrEmpty = (value: string) => {
  if (!value) return true;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
};

export async function POST(request: Request) {
  const { supabase } = await requireUser(["admin"]);
  if (!supabase) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const name = String(form.get("name") || "").trim();
  const website = String(form.get("website") || "").trim();
  const careersUrl = String(form.get("careers_url") || "").trim();
  if (!name || name.length > 200 || !httpsOrEmpty(website) || !httpsOrEmpty(careersUrl)) return new Response("Enter a company name and secure website URLs.", { status: 400 });
  const { error } = await supabase.from("companies").insert({
    name, slug: `${slugify(name)}-${randomUUID().slice(0, 6)}`,
    company_type: String(form.get("company_type") || "").trim() || null,
    website: website || null, careers_url: careersUrl || null,
  });
  if (error) {
    console.error("Could not add company:", error.message);
    return new Response("Could not save company.", { status: 500 });
  }
  return Response.redirect(new URL("/admin", request.url), 303);
}
