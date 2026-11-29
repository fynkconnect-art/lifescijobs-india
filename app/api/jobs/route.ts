import { randomUUID } from "node:crypto";
import { DOMAINS, EDUCATION, JOB_TYPES, ROLE_CATEGORIES } from "@/lib/constants";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const text = (form: FormData, key: string) => String(form.get(key) || "").trim();
const list = (value: string, separator = ",") => value.split(separator).map((part) => part.trim()).filter(Boolean);
const numeric = (value: string) => value === "" ? null : Number(value);
const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const form = await request.formData();
  const supabase = await createSupabaseServerClient();
  const domain = text(form, "domain");
  const companyId = text(form, "company_id");
  const title = text(form, "title");
  const applyUrl = text(form, "apply_url");
  const applyEmail = text(form, "apply_email");
  const applyUrlValid = !applyUrl || (() => {
    try { return new URL(applyUrl).protocol === "https:"; } catch { return false; }
  })();
  const expMin = numeric(text(form, "experience_min"));
  const expMax = numeric(text(form, "experience_max"));
  const salaryMin = numeric(text(form, "salary_min"));
  const salaryMax = numeric(text(form, "salary_max"));
  const education = list(text(form, "education"));
  const role = text(form, "role_category");
  if (!supabase || !title || !companyId || !DOMAINS.includes(domain as typeof DOMAINS[number]) ||
      (role && !(ROLE_CATEGORIES[domain] || []).includes(role)) ||
      (text(form, "no_fee") !== "yes") || (!applyUrl && !applyEmail) ||
      !applyUrlValid || (applyEmail && !validEmail.test(applyEmail)) ||
      education.some((item) => !EDUCATION.includes(item as typeof EDUCATION[number])) ||
      (text(form, "job_type") && !JOB_TYPES.includes(text(form, "job_type") as typeof JOB_TYPES[number])) ||
      [expMin, expMax, salaryMin, salaryMax].some((value) => value !== null && (!Number.isInteger(value) || value < 0)) ||
      (expMin !== null && expMax !== null && expMin > expMax) ||
      (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) ||
      !title || title.length > 160 || !text(form, "description") || text(form, "description").length > 10000 ||
      !validDate(text(form, "posted_date")) || !validDate(text(form, "last_date")) ||
      text(form, "city").length > 100 || text(form, "state").length > 100) {
    return Response.redirect(new URL("/post-job?error=check-fields", request.url), 303);
  }

  function validDate(value: string) {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  const { data: company, error: companyError } = await supabase.from("companies").select("id").eq("id", companyId).maybeSingle();
  if (companyError || !company) return Response.redirect(new URL("/post-job?error=company", request.url), 303);

  const { data: { user } } = await supabase.auth.getUser();
  const row = {
    company_id: companyId,
    title,
    slug: `${slugify(title)}-${randomUUID().slice(0, 8)}`,
    domain,
    role_category: role || null,
    description: text(form, "description"),
    responsibilities: list(text(form, "responsibilities"), "\n"),
    skills: list(text(form, "skills")),
    experience_min: expMin,
    experience_max: expMax,
    education,
    city: text(form, "city") || null,
    state: text(form, "state") || null,
    remote: text(form, "job_type") === "Work from home",
    job_type: text(form, "job_type") || null,
    salary_min: salaryMin,
    salary_max: salaryMax,
    apply_url: applyUrl || null,
    apply_email: applyEmail || null,
    posted_date: text(form, "posted_date") || new Date().toISOString().slice(0, 10),
    last_date: text(form, "last_date") || null,
    status: "pending",
    source: "employer",
    verified: false,
    created_by: user?.id || null,
  };
  const { error } = await supabase.from("jobs").insert(row);
  if (error) {
    console.error("Could not submit employer job listing:", error.message);
    return Response.redirect(new URL("/post-job?error=submit", request.url), 303);
  }
  return Response.redirect(new URL("/post-job?submitted=1", request.url), 303);
}
