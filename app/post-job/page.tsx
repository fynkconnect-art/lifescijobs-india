import type { Metadata } from "next";
import { COMPANY_TYPES, DOMAINS, EDUCATION, JOB_TYPES, ROLE_CATEGORIES } from "@/lib/constants";
import { getCompanies } from "@/lib/jobs";

export const metadata: Metadata = { title: "Post a life science job" };

export default async function PostJobPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const companies = await getCompanies();
  return (
    <div className="container max-w-4xl py-10">
      <p className="text-sm font-semibold text-brand-700">Free in v1 · Admin review required</p><h1 className="mt-1 text-3xl font-bold text-ink">Post a job</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Share a genuine life science, pharma or healthcare opportunity. Your listing stays pending until our team verifies it. Please submit only jobs with an official apply link or company email.</p>
      {!companies.length && <p className="mt-5 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">The company directory hasn’t been imported yet. Please contact the site admin before submitting a listing.</p>}
      {params.submitted && <p role="status" className="mt-5 rounded-lg bg-brand-50 p-4 text-sm text-brand-800">Job submitted for review. We’ll verify it before publishing.</p>}
      {params.error && <p role="alert" className="mt-5 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">We couldn’t submit the listing. Check the required fields, official apply destination and no-fee declaration, then try again.</p>}
      <form action="/api/jobs" method="post" className="mt-7 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-7">
        <section className="grid gap-4 sm:grid-cols-2" aria-labelledby="job-basics-title">
          <h2 id="job-basics-title" className="text-lg font-bold text-ink sm:col-span-2">Job basics</h2>
          <label className="text-sm font-semibold">Company<select required name="company_id" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select company</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
          <label className="text-sm font-semibold">Domain<select required name="domain" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select domain</option>{DOMAINS.map((domain) => <option key={domain}>{domain}</option>)}</select></label>
          <label className="text-sm font-semibold sm:col-span-2">Job title<input required name="title" maxLength={160} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold">City<input name="city" maxLength={100} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold">Posted date<input required type="date" name="posted_date" defaultValue={new Date().toISOString().slice(0, 10)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold sm:col-span-2">Description<textarea required name="description" rows={5} maxLength={10000} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold">Official application URL<input type="url" name="apply_url" placeholder="https://company.example/apply" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold">Official application email<input type="email" name="apply_email" placeholder="careers@company.example" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <p className="text-xs text-slate-500 sm:col-span-2">Provide an official application link or company email. The listing stays private until reviewed.</p>
        </section>
        <details className="rounded-xl border border-slate-200 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">Add optional details</summary>
          <section className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold">Company type<select name="company_type" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select type</option>{COMPANY_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
            <label className="text-sm font-semibold">Role category<select name="role_category" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select role</option>{Object.values(ROLE_CATEGORIES).flat().map((role) => <option key={role}>{role}</option>)}</select></label>
            <label className="text-sm font-semibold">State<input name="state" maxLength={100} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold">Job type<select name="job_type" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select type</option>{JOB_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
            <label className="text-sm font-semibold">Experience minimum (years)<input type="number" min="0" max="60" name="experience_min" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold">Experience maximum (years)<input type="number" min="0" max="60" name="experience_max" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold sm:col-span-2">Eligible education (comma separated)<input name="education" placeholder="B.Pharm, M.Pharm" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /><span className="mt-1 block text-xs font-normal text-slate-500">{EDUCATION.join(" · ")}</span></label>
            <label className="text-sm font-semibold sm:col-span-2">Responsibilities<textarea name="responsibilities" rows={3} placeholder="One per line" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold sm:col-span-2">Required skills<input name="skills" placeholder="Comma separated" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold">Salary minimum (₹/year)<input type="number" min="0" name="salary_min" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold">Salary maximum (₹/year)<input type="number" min="0" name="salary_max" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold">Last date to apply<input type="date" name="last_date" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          </section>
        </details>
        <label className="flex items-start gap-2 rounded-lg bg-brand-50 p-4 text-sm leading-6 text-ink"><input required type="checkbox" name="no_fee" value="yes" className="mt-1 accent-brand-600" /><span><strong>No fee is charged to candidates.</strong> I confirm this job never asks candidates to pay any application, interview, training or placement fee.</span></label>
        <button disabled={!companies.length} className="rounded-lg bg-brand-600 px-6 py-3 font-bold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50">Submit for review</button>
        <p className="text-xs text-slate-500">By submitting, you confirm that the listing is accurate and authorized by the employer. It will be reviewed before publication.</p>
      </form>
    </div>
  );
}
