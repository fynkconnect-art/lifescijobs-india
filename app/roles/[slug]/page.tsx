import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobCard } from "@/components/job-card";
import { getJobs, getRoleGuide } from "@/lib/jobs";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const guide = await getRoleGuide(slug);
  return guide ? { title: `${guide.role_category} career guide` } : {};
}

export default async function RoleGuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = await getRoleGuide(slug);
  if (!guide) notFound();
  const jobs = (await getJobs({ domain: guide.domain, role: guide.role_category })).slice(0, 4);
  const sections = [
    ["Eligibility", guide.eligibility], ["Core skills", guide.skills], ["Typical entry path", guide.entry_path],
    ["Indicative salary", guide.salary_note], ["Common mistakes", guide.mistakes],
  ] as const;
  return (
    <div className="container py-9">
      <nav className="mb-5 text-xs text-slate-500"><Link href="/">Home</Link> / <Link href="/roles">Role guide</Link> / {guide.role_category}</nav>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_300px]">
        <article className="rounded-xl border border-slate-200 bg-white p-7 sm:p-9">
          <p className="text-sm font-semibold text-brand-700">{guide.domain}</p><h1 className="mt-2 text-3xl font-bold text-ink">{guide.role_category}</h1>
          <p className="mt-4 text-base leading-7 text-slate-600">{guide.summary}</p>
          {sections.map(([title, text]) => <section key={title} className="mt-7 border-t border-slate-100 pt-5"><h2 className="font-bold text-ink">{title}</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">{text || "Information will be added after editorial review."}</p></section>)}
        </article>
        <aside className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-ink">Explore this role</h2><p className="mt-2 text-sm text-slate-500">See current verified opportunities.</p><Link href={`/jobs?domain=${encodeURIComponent(guide.domain)}&role=${encodeURIComponent(guide.role_category)}`} className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white">Browse related jobs</Link></aside>
      </div>
      {jobs.length > 0 && <section className="mt-9"><h2 className="mb-4 text-2xl font-bold text-ink">Related jobs</h2><div className="grid gap-4 md:grid-cols-2">{jobs.map((job) => <JobCard key={job.id} job={job} />)}</div></section>}
    </div>
  );
}
