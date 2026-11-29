import type { SupabaseClient } from "@supabase/supabase-js";
import { indiaDateKey } from "@/lib/india-date";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Job = {
  id: string;
  company_id: string;
  title: string;
  slug: string;
  domain: string;
  role_category: string | null;
  description: string;
  responsibilities: string[] | null;
  skills: string[] | null;
  experience_min: number | null;
  experience_max: number | null;
  education: string[] | null;
  city: string | null;
  state: string | null;
  remote: boolean;
  job_type: string | null;
  salary_min: number | null;
  salary_max: number | null;
  apply_url: string | null;
  apply_email: string | null;
  posted_date: string;
  last_date: string | null;
  last_verified_date: string | null;
  status: string;
  verified: boolean;
  companies?: { name: string; slug: string; company_type: string | null; website: string | null };
  views?: number;
  apply_clicks?: number;
  updated_at?: string;
  created_at?: string;
};

export type Company = {
  id: string;
  name: string;
  slug: string;
  segment: string | null;
  company_type: string | null;
  hq: string | null;
  india_locations: string | null;
  focus: string | null;
  website: string | null;
  careers_url: string | null;
  listed_on_exchange: boolean;
  logo_url: string | null;
};

export async function getJobs(filters: Record<string, string | string[] | undefined> = {}, admin = false): Promise<Job[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  let query = supabase.from("jobs").select("*, companies(name, slug, company_type, website)");
  if (!admin) query = query.eq("status", "live").eq("verified", true);
  const { data, error } = await query.order("posted_date", { ascending: false }).limit(500);
  if (error) throw new Error(`Could not load job listings: ${error.message}`);
  if (!data) return [];

  const today = indiaDateKey(new Date());
  const cutoff = indiaDateKey(new Date(Date.now() - 45 * 86400000));
  const getAll = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : []);
  const q = String(filters.q || "").trim().toLowerCase();
  const location = String(filters.location || "").trim().toLowerCase();
  const domains = getAll(filters.domain);
  const roles = getAll(filters.role);
  const education = getAll(filters.education);
  const cities = getAll(filters.city);
  const types = getAll(filters.type);
  const companyTypes = getAll(filters.companyType);
  const experience = getAll(filters.experience);
  const posted = String(filters.posted || "");
  const salaryMin = Number(filters.salaryMin) || 0;
  const salaryMax = Number(filters.salaryMax) || 0;
  const minPostedDate = posted === "24h" ? new Date(Date.now() - 86400000) : posted === "7d" ? new Date(Date.now() - 604800000) : posted === "30d" ? new Date(Date.now() - 2592000000) : null;

  let result = (data as Job[]).filter((job) => {
    if (!admin) {
      if (job.last_date && job.last_date < today) return false;
      if (!job.last_verified_date || job.last_verified_date < cutoff) return false;
    }
    if (q && ![job.title, job.domain, job.role_category, job.companies?.name, ...(job.skills || [])].some((value) => value?.toLowerCase().includes(q))) return false;
    if (domains.length && !domains.includes(job.domain)) return false;
    if (roles.length && !roles.includes(job.role_category || "")) return false;
    if (education.length && !education.some((item) => (job.education || []).includes(item))) return false;
    if (cities.length && !cities.some((city) => city.toLowerCase() === (job.city || "").toLowerCase() || (city === "Remote" && job.remote))) return false;
    if (location && !`${job.city || ""} ${job.state || ""}`.toLowerCase().includes(location)) return false;
    if (types.length && !types.includes(job.job_type || "")) return false;
    if (companyTypes.length && !companyTypes.includes(job.companies?.company_type || "")) return false;
    if (experience.length && !experience.some((item) => matchesExperience(job, item))) return false;
    if (minPostedDate && new Date(job.posted_date) < minPostedDate) return false;
    if (salaryMin && job.salary_max && job.salary_max < salaryMin) return false;
    if (salaryMax && job.salary_min && job.salary_min > salaryMax) return false;
    return true;
  });
  if (filters.sort === "closing") result = result.sort((a, b) => (a.last_date || "9999").localeCompare(b.last_date || "9999"));
  return result;
}

function matchesExperience(job: Job, experience: string) {
  const min = job.experience_min ?? 0;
  const max = job.experience_max ?? 99;
  if (experience === "Fresher") return min === 0;
  const [low, high] = experience === "10+" ? [10, 99] : experience.split("-").map(Number);
  return min <= high && max >= low;
}

export async function getJob(slug: string, admin = false): Promise<Job | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  let query = supabase.from("jobs").select("*, companies(name, slug, company_type, website)").eq("slug", slug);
  if (!admin) query = query.eq("status", "live").eq("verified", true);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(`Could not load job details: ${error.message}`);
  if (!data) return null;
  return data as Job;
}

export async function getCompany(slug: string): Promise<Company | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("companies").select("*").eq("slug", slug).maybeSingle();
  if (error) throw new Error(`Could not load company profile: ${error.message}`);
  return (data as Company | null) || null;
}

export async function getCompanies(search = ""): Promise<Company[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  let query = supabase.from("companies").select("*").order("name").limit(1000);
  if (search) query = query.ilike("name", `%${search.replace(/[%_,]/g, "")}%`);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load companies: ${error.message}`);
  return (data as Company[] | null) || [];
}

export async function getRoleGuide(slug: string) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("role_guides").select("*").eq("slug", slug).maybeSingle();
  if (error) throw new Error(`Could not load role guide: ${error.message}`);
  return data;
}

export async function getAllRoleGuides() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("role_guides").select("*").order("role_category");
  if (error) throw new Error(`Could not load role guides: ${error.message}`);
  return data || [];
}

export async function getAdminRole() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.from("user_profiles").select("role").eq("id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load account role: ${error.message}`);
  return data?.role || null;
}

export async function getCompanyJobs(companyId: string) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("jobs").select("*, companies(name, slug, company_type, website)")
    .eq("company_id", companyId).eq("status", "live").eq("verified", true)
    .gte("last_verified_date", new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10))
    .order("posted_date", { ascending: false });
  if (error) throw new Error(`Could not load company job listings: ${error.message}`);
  return (data as Job[] | null || []).filter((job) => !job.last_date || job.last_date >= new Date().toISOString().slice(0, 10));
}

export type { SupabaseClient };
