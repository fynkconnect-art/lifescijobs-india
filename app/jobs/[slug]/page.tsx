import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobCard } from "@/components/job-card";
import { indiaDateKey } from "@/lib/india-date";
import { getJob, getJobs } from "@/lib/jobs";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const job = await getJob(slug);
  return job ? { title: `${job.title} at ${job.companies?.name || "PharmaPatrika"}`, description: `${job.title} in ${job.city || "India"}. ${job.domain} opportunity.` } : {};
}

export default async function JobDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const job = await getJob(slug);
  const today = indiaDateKey(new Date());
  const verificationCutoff = indiaDateKey(new Date(Date.now() - 45 * 86400000));
  if (!job || (job.last_date && job.last_date < today) || !job.last_verified_date || job.last_verified_date < verificationCutoff) notFound();
  const adminClient = createSupabaseAdminClient();
  if (adminClient) {
    const { data: counts, error: countError } = await adminClient.from("jobs").select("views").eq("id", job.id).maybeSingle();
    if (countError) console.error("Could not read job view count:", countError.message);
    else if (counts) {
      const { error } = await adminClient.from("jobs").update({ views: counts.views + 1 }).eq("id", job.id);
      if (error) console.error("Could not record job view:", error.message);
    }
  }
  const similar = (await getJobs({ domain: job.domain })).filter((candidate) => candidate.id !== job.id).slice(0, 3);
  const applyHref = `/api/jobs/${job.id}/apply`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: job.description,
    datePosted: job.posted_date,
    validThrough: job.last_date || undefined,
    employmentType: job.job_type === "Internship" ? "INTERN" : job.job_type === "Contract" ? "CONTRACTOR" : job.job_type === "Full-time" ? "FULL_TIME" : undefined,
    hiringOrganization: { "@type": "Organization", name: job.companies?.name || "Company", sameAs: job.companies?.website || undefined },
    jobLocation: job.remote ? { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: "IN" } } : {
      "@type": "Place", address: { "@type": "PostalAddress", addressLocality: job.city, addressRegion: job.state, addressCountry: "IN" },
    },
    applicantLocationRequirements: { "@type": "Country", name: "India" },
    jobLocationType: job.remote ? "TELECOMMUTE" : undefined,
    directApply: true,
    baseSalary: job.salary_min ? { "@type": "MonetaryAmount", currency: "INR", value: { "@type": "QuantitativeValue", minValue: job.salary_min, maxValue: job.salary_max || job.salary_min, unitText: "YEAR" } } : undefined,
  };
  return (
    <div className="container py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav className="mb-5 text-xs text-slate-500"><Link href="/">Home</Link> / <Link href="/jobs">Jobs</Link> / <span>{job.title}</span></nav>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px]">
        <article className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">{job.domain}</span>
          <h1 className="mt-4 text-3xl font-bold leading-tight text-ink">{job.title}</h1>
          <p className="mt-2 text-base text-slate-600"><Link href={`/companies/${job.companies?.slug || ""}`} className="font-semibold hover:text-brand-700">{job.companies?.name || "Company"}</Link>
            {job.verified && <span className="ml-2 text-sm font-semibold text-brand-700">✓ Verified</span>}</p>
          <div className="mt-5 flex flex-wrap gap-2 text-sm text-slate-600">
            {[job.remote ? "Remote" : [job.city, job.state].filter(Boolean).join(", "), job.job_type, job.role_category, `${job.experience_min ?? 0}-${job.experience_max ?? "10+"} years`].filter(Boolean).map((item) => <span key={item} className="rounded-lg bg-slate-50 px-3 py-2">{item}</span>)}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-100 py-4 text-sm">
            {job.education?.length ? <div><span className="text-slate-400">Education</span><p className="mt-1 font-medium">{job.education.join(", ")}</p></div> : null}
            {job.salary_min ? <div><span className="text-slate-400">Salary</span><p className="mt-1 font-medium">₹{job.salary_min.toLocaleString("en-IN")}{job.salary_max ? ` – ₹${job.salary_max.toLocaleString("en-IN")}` : "+"} / year</p></div> : null}
            <div><span className="text-slate-400">Posted</span><p className="mt-1 font-medium">{new Date(job.posted_date).toLocaleDateString("en-IN")}</p></div>
            {job.last_date && <div><span className="text-slate-400">Last date to apply</span><p className="mt-1 font-medium">{new Date(job.last_date).toLocaleDateString("en-IN")}</p></div>}
            <div><span className="text-slate-400">Last verified</span><p className="mt-1 font-medium">{new Date(job.last_verified_date).toLocaleDateString("en-IN")}</p></div>
          </div>
          <section className="prose-content mt-7"><h2 className="mb-3 text-xl font-bold text-ink">About the role</h2><p className="whitespace-pre-line text-sm text-slate-600">{job.description}</p></section>
          {job.responsibilities?.length ? <section className="mt-7"><h2 className="mb-3 text-xl font-bold text-ink">Responsibilities</h2><ul className="list-disc space-y-2 pl-5 text-sm text-slate-600">{job.responsibilities.map((item, i) => <li key={i}>{item}</li>)}</ul></section> : null}
          {job.skills?.length ? <section className="mt-7"><h2 className="mb-3 text-xl font-bold text-ink">Required skills</h2><div className="flex flex-wrap gap-2">{job.skills.map((skill) => <span key={skill} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs text-slate-700">{skill}</span>)}</div></section> : null}
          <form action={`/api/jobs/${job.id}/report`} method="post" className="mt-8 border-t border-slate-100 pt-4">
            <label className="mr-2 text-xs text-slate-500">Something wrong with this listing?</label><select required name="reason" className="rounded border border-slate-200 px-2 py-1 text-xs"><option value="">Choose reason</option><option>Expired</option><option>Incorrect information</option><option>Suspicious or asks for money</option><option>Other</option></select>
            <button className="ml-2 text-xs font-semibold text-brand-700">Report this job</button>
          </form>
        </article>
        <aside className="space-y-4 lg:sticky lg:top-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <a href={applyHref} rel="nofollow noopener noreferrer" className="block rounded-lg bg-brand-600 px-4 py-3 text-center font-bold text-white hover:bg-brand-700">Apply on official site</a>
            <p className="mt-2 text-center text-xs text-slate-500">Applications go to the employer. Never pay to apply.</p>
            <a target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Job opening: ${job.title} at ${job.companies?.name || "Company"} - ${process.env.NEXT_PUBLIC_SITE_URL || ""}/jobs/${job.slug}`)}`} className="mt-3 block rounded-lg border border-slate-200 px-4 py-2.5 text-center text-sm font-semibold text-slate-700">Share on WhatsApp</a>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm">
            <h2 className="font-bold text-ink">About the company</h2><Link href={`/companies/${job.companies?.slug || ""}`} className="mt-2 inline-block font-semibold text-brand-700">{job.companies?.name || "Company profile"} →</Link>
          </div>
        </aside>
      </div>
      <section className="mt-10"><h2 className="mb-4 text-2xl font-bold text-ink">Similar jobs</h2>{similar.length ? <div className="grid gap-4 md:grid-cols-3">{similar.map((item) => <JobCard key={item.id} job={item} />)}</div> : <p className="text-sm text-slate-500">No similar verified jobs listed right now.</p>}</section>
    </div>
  );
}
