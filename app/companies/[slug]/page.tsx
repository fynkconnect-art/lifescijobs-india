import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobCard } from "@/components/job-card";
import { getCompany, getCompanyJobs } from "@/lib/jobs";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const company = await getCompany(slug);
  return company ? { title: `${company.name} jobs and company profile` } : {};
}

export default async function CompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const company = await getCompany(slug);
  if (!company) notFound();
  const jobs = await getCompanyJobs(company.id);
  return (
    <div className="container py-9">
      <nav className="mb-5 text-xs text-slate-500"><Link href="/">Home</Link> / <Link href="/companies">Companies</Link> / {company.name}</nav>
      <section className="rounded-2xl border border-slate-200 bg-white p-7 sm:p-9">
        <p className="text-sm font-semibold text-brand-700">{company.company_type || company.segment || "Life sciences company"}</p>
        <h1 className="mt-2 text-3xl font-bold text-ink">{company.name}</h1>
        {company.focus && <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{company.focus}</p>}
        <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          {company.hq && <div><dt className="text-slate-400">Global HQ</dt><dd className="mt-1 font-medium">{company.hq}</dd></div>}
          {company.india_locations && <div><dt className="text-slate-400">India locations</dt><dd className="mt-1 font-medium">{company.india_locations}</dd></div>}
          {company.segment && <div><dt className="text-slate-400">Segment</dt><dd className="mt-1 font-medium">{company.segment}</dd></div>}
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          {company.website && <a href={company.website} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold">Company website ↗</a>}
          {company.careers_url && <a href={company.careers_url} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Careers page ↗</a>}
        </div>
      </section>
      <section className="mt-9"><h2 className="mb-4 text-2xl font-bold text-ink">Active verified jobs <span className="text-lg font-medium text-slate-400">({jobs.length})</span></h2>{jobs.length ? <div className="grid gap-4 md:grid-cols-2">{jobs.map((job) => <JobCard key={job.id} job={job} />)}</div> : <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No active verified positions at the moment.</p>}</section>
    </div>
  );
}
