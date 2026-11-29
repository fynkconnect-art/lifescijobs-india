import type { Metadata } from "next";
import Link from "next/link";
import { getCompanies } from "@/lib/jobs";

export const metadata: Metadata = { title: "Life science companies in India" };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const companies = await getCompanies(q);
  return (
    <div className="container py-10">
      <p className="text-sm font-semibold text-brand-700">Explore employers</p>
      <h1 className="mt-1 text-3xl font-bold text-ink">Life science companies</h1>
      <p className="mt-2 text-sm text-slate-500">Discover pharma, biotech, CRO and healthcare employers in India.</p>
      <form action="/companies" className="mt-6 flex max-w-xl gap-2"><input name="q" defaultValue={q} placeholder="Search companies" className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-4 py-3" /><button className="rounded-lg bg-brand-600 px-5 font-semibold text-white">Search</button></form>
      {companies.length ? <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{companies.map((company) => (
        <Link key={company.id} href={`/companies/${company.slug}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-card hover:border-brand-300">
          <h2 className="font-bold text-ink">{company.name}</h2><p className="mt-1 text-sm text-slate-500">{company.company_type || company.segment || "Life sciences"}</p>
          {company.india_locations && <p className="mt-3 text-xs text-slate-500">{company.india_locations}</p>}
        </Link>
      ))}</div> : <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="font-bold">Company directory is being prepared</h2><p className="mt-2 text-sm text-slate-500">The company master spreadsheet can be imported from the project seed script.</p></div>}
    </div>
  );
}
