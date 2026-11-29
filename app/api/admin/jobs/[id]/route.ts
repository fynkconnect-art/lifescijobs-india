import { requireUser } from "@/lib/auth";
import { notifyMatchingAlerts } from "@/lib/email-alerts";
import { DOMAINS, EDUCATION, JOB_TYPES, ROLE_CATEGORIES } from "@/lib/constants";

const statuses = ["pending", "live", "expired", "rejected"];

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser(["admin"]);
  if (!supabase || !user) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const status = String(form.get("status") || "");
  const title = String(form.get("title") || "").trim();
  const applyUrl = String(form.get("apply_url") || "").trim();
  const applyEmail = String(form.get("apply_email") || "").trim();
  const lastDate = String(form.get("last_date") || "") || null;
  const verified = form.get("verified") === "yes";
  const noFeeDeclared = form.get("no_fee_declared") === "yes";
  const domain = String(form.get("domain") || "");
  const role = String(form.get("role_category") || "");
  const education = list(String(form.get("education") || ""));
  const responsibilities = list(String(form.get("responsibilities") || ""), "\n");
  const skills = list(String(form.get("skills") || ""));
  const experienceMin = numeric(String(form.get("experience_min") || ""));
  const experienceMax = numeric(String(form.get("experience_max") || ""));
  const salaryMin = numeric(String(form.get("salary_min") || ""));
  const salaryMax = numeric(String(form.get("salary_max") || ""));
  const jobType = String(form.get("job_type") || "");
  if (!statuses.includes(status) || !title || title.length > 160 ||
      !DOMAINS.includes(domain as typeof DOMAINS[number]) ||
      (role && !(ROLE_CATEGORIES[domain] || []).includes(role)) ||
      education.some((item) => !EDUCATION.includes(item as typeof EDUCATION[number])) ||
      (jobType && !JOB_TYPES.includes(jobType as typeof JOB_TYPES[number])) ||
      !String(form.get("description") || "").trim() ||
      String(form.get("description") || "").length > 10000 ||
      [experienceMin, experienceMax, salaryMin, salaryMax].some((value) => value !== null && (!Number.isInteger(value) || value < 0)) ||
      (experienceMin !== null && experienceMax !== null && experienceMin > experienceMax) ||
      (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) ||
      !validDate(lastDate) ||
      String(form.get("city") || "").length > 100 ||
      String(form.get("state") || "").length > 100 ||
      !validEmail(applyEmail)) return new Response("Invalid job update. Check required fields, category, dates and application destination.", { status: 400 });
  if (applyUrl) {
    try { if (new URL(applyUrl).protocol !== "https:") throw new Error("HTTPS required"); }
    catch { return new Response("The official application link must be a valid HTTPS URL.", { status: 400 }); }
  }
  const { data: existing, error: readError } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (readError || !existing) return new Response("Job not found.", { status: 404 });
  const effectiveApply = applyUrl || null;
  if (status === "live" && (!verified || !noFeeDeclared || (!effectiveApply && !applyEmail) ||
      (lastDate && lastDate < indiaDateKey(new Date())))) {
    return new Response("To publish, verify the official source and confirm no candidate fee plus a current apply destination.", { status: 400 });
  }
  const update: Record<string, unknown> = {
    title,
    domain,
    role_category: role || null,
    description: String(form.get("description") || "").trim(),
    responsibilities,
    skills,
    experience_min: experienceMin,
    experience_max: experienceMax,
    education,
    city: String(form.get("city") || "").trim() || null,
    state: String(form.get("state") || "").trim() || null,
    remote: form.get("remote") === "yes",
    job_type: jobType || null,
    salary_min: salaryMin,
    salary_max: salaryMax,
    apply_url: effectiveApply,
    apply_email: applyEmail || null,
    last_date: lastDate,
    status,
    verified: status === "live" && verified,
    no_fee_declared: noFeeDeclared,
  };
  if (status === "live" && verified) update.last_verified_date = indiaDateKey(new Date());
  const { error } = await supabase.from("jobs").update(update).eq("id", id);
  if (error) {
    console.error("Could not update job:", error.message);
    return new Response("Could not save this job.", { status: 500 });
  }

  let emailWarning = false;
  if (status === "live" && existing.status !== "live" && verified) {
    try {
      const { data: approved } = await supabase.from("jobs").select("*, companies(name, slug, company_type, website)").eq("id", id).single();
      if (approved) await notifyMatchingAlerts(approved);
    } catch (error) {
      emailWarning = true;
      console.error("Job published, but matching alert emails could not be delivered:", error);
    }
  }
  const destination = emailWarning ? "/admin?notice=email-warning" : "/admin?notice=saved";
  return Response.redirect(new URL(destination, request.url), 303);
}

function indiaDateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function list(value: string, separator = ",") {
  return value.split(separator).map((part) => part.trim()).filter(Boolean);
}

function numeric(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

function validEmail(value: string) {
  return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validDate(value: string | null) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
