import { randomUUID } from "node:crypto";
import { requireUser } from "@/lib/auth";
import { DOMAINS, EDUCATION, JOB_TYPES, ROLE_CATEGORIES } from "@/lib/constants";

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted && char === '"' && input[i + 1] === '"') { value += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(value.trim()); value = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(value.trim()); value = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else value += char;
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
const array = (value: string) => value.split("|").map((part) => part.trim()).filter(Boolean);
const numberOrNull = (value: string) => value === "" ? null : Number(value);
function validDate(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isHttpsUrl(value: string) {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}

export async function POST(request: Request) {
  const { supabase, user } = await requireUser(["admin"]);
  if (!supabase || !user) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv")) return new Response("Upload a CSV file.", { status: 400 });
  if (file.size > 5_000_000) return new Response("CSV files must be 5 MB or smaller.", { status: 413 });
  const parsed = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
  if (parsed.length < 2 || parsed.length > 5001) return new Response("CSV must contain between 1 and 5,000 job rows.", { status: 400 });
  const headers = parsed[0].map((header) => header.trim().toLowerCase());
  const index = (name: string) => headers.indexOf(name.toLowerCase());
  const field = (row: string[], name: string) => {
    const position = index(name);
    return position < 0 ? "" : row[position] || "";
  };
  const required = ["company_name", "title", "domain", "description", "no_fee_charged"];
  if (required.some((name) => index(name) < 0)) return new Response(`CSV is missing required columns: ${required.filter((name) => index(name) < 0).join(", ")}.`, { status: 400 });
  const { data: companies, error: companiesError } = await supabase.from("companies").select("id, name");
  if (companiesError) return new Response("Could not load companies for import.", { status: 500 });
  const companyIds = new Map((companies || []).map((company) => [company.name.toLowerCase(), company.id]));
  const inserts = [];
  for (const [rowNumber, row] of parsed.slice(1).entries()) {
    const companyId = companyIds.get(field(row, "company_name").toLowerCase());
    const domain = field(row, "domain");
    const role = field(row, "role_category");
    const applyUrl = field(row, "apply_url");
    const applyEmail = field(row, "apply_email");
    const noFee = ["yes", "true", "1"].includes(field(row, "no_fee_charged").toLowerCase());
    if (!companyId || !DOMAINS.includes(domain as typeof DOMAINS[number]) || (role && !(ROLE_CATEGORIES[domain] || []).includes(role)) ||
        !field(row, "title") || !field(row, "description") || !noFee || (!applyUrl && !applyEmail) ||
        (applyUrl && !isHttpsUrl(applyUrl)) ||
        (field(row, "job_type") && !JOB_TYPES.includes(field(row, "job_type") as typeof JOB_TYPES[number]))) {
      return new Response(`Invalid data in CSV row ${rowNumber + 2}. Check company, domain, role, apply destination and no_fee_charged.`, { status: 400 });
    }

    const min = numberOrNull(field(row, "experience_min"));
    const max = numberOrNull(field(row, "experience_max"));
    const salaryMin = numberOrNull(field(row, "salary_min"));
    const salaryMax = numberOrNull(field(row, "salary_max"));
    if ([min, max, salaryMin, salaryMax].some((value) => value !== null && (!Number.isInteger(value) || value < 0)) ||
        (min !== null && max !== null && min > max) || (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax)) {
      return new Response(`Invalid experience or salary in CSV row ${rowNumber + 2}.`, { status: 400 });
    }
    if (!validDate(field(row, "posted_date")) || !validDate(field(row, "last_date"))) return new Response(`Invalid date in CSV row ${rowNumber + 2}. Use YYYY-MM-DD.`, { status: 400 });
    const education = array(field(row, "education"));
    if (education.some((item) => !EDUCATION.includes(item as typeof EDUCATION[number]))) return new Response(`Invalid education value in CSV row ${rowNumber + 2}.`, { status: 400 });
    const title = field(row, "title");
    inserts.push({
      company_id: companyId, title, slug: `${slugify(title)}-${randomUUID().slice(0, 8)}`,
      domain, role_category: role || null, description: field(row, "description"),
      responsibilities: array(field(row, "responsibilities")), skills: array(field(row, "skills")),
      experience_min: min, experience_max: max, education,
      city: field(row, "city") || null, state: field(row, "state") || null,
      remote: field(row, "remote").toLowerCase() === "true",
      job_type: field(row, "job_type") || null, salary_min: salaryMin, salary_max: salaryMax,
      apply_url: applyUrl || null, apply_email: applyEmail || null,
      posted_date: field(row, "posted_date") || new Date().toISOString().slice(0, 10),
      last_date: field(row, "last_date") || null, status: "pending", source: "csv",
      verified: false, no_fee_declared: true, created_by: user.id,
    });
  }
  if (!inserts.length) return new Response("No valid job rows to import.", { status: 400 });
  const { error } = await supabase.from("jobs").insert(inserts);
  if (error) {
    console.error("Bulk job import failed:", error.message);
    return new Response("Could not import jobs.", { status: 500 });
  }
  return Response.redirect(new URL(`/admin?imported=${inserts.length}`, request.url), 303);
}
