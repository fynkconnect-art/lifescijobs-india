import type { Metadata } from "next";
import Link from "next/link";
import { getAllRoleGuides } from "@/lib/jobs";

export const metadata: Metadata = { title: "Life science career role guide" };

export default async function RolesPage() {
  const guides = await getAllRoleGuides();
  return (
    <div className="container py-10">
      <p className="text-sm font-semibold text-brand-700">Understand your options</p><h1 className="mt-1 text-3xl font-bold text-ink">Life science role guide</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Explore common career paths, eligibility, core skills and entry routes across pharma, clinical research and healthcare.</p>
      {guides.length ? <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{guides.map((guide) => <Link key={guide.id} href={`/roles/${guide.slug}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-card hover:border-brand-300"><p className="text-xs font-semibold text-brand-700">{guide.domain}</p><h2 className="mt-2 font-bold text-ink">{guide.role_category}</h2><p className="mt-2 text-sm leading-6 text-slate-500">{guide.summary}</p><span className="mt-4 inline-block text-sm font-semibold text-brand-700">Read guide →</span></Link>)}</div> : <div className="mt-7 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="font-bold">Role guides are being added</h2><p className="mt-2 text-sm text-slate-500">Guides will appear here as role information is reviewed.</p></div>}
    </div>
  );
}
