import Link from "next/link";
import type { Job } from "@/lib/jobs";

export function JobCard({ job }: { job: Job }) {
  const place = job.remote ? "Remote" : [job.city, job.state].filter(Boolean).join(", ");
  const experience = job.experience_min === 0 && !job.experience_max
    ? "Fresher"
    : job.experience_min === job.experience_max
      ? `${job.experience_min ?? 0}+ yrs`
      : `${job.experience_min ?? 0}-${job.experience_max ?? "10+"} yrs`;
  return (
    <article className="classified-job">
      <div className="classified-job-top">
        <div>
          <Link href={`/jobs/${job.slug}`} className="classified-job-title">{job.title}</Link>
          <p className="classified-job-company">
            {job.companies ? <Link className="hover:text-brand-700" href={`/companies/${job.companies.slug}`}>{job.companies.name}</Link> : "Company"}
            {job.verified && <span className="classified-verified">Verified</span>}
          </p>
        </div>
        <span className="classified-job-domain">{job.domain}</span>
      </div>
      <div className="classified-job-meta">
        <span>{place || "India"}</span><span>{experience}</span>
        {job.job_type && <span>{job.job_type}</span>}
        {job.salary_min && <span>₹{(job.salary_min / 100000).toFixed(1)}L{job.salary_max ? `–₹${(job.salary_max / 100000).toFixed(1)}L` : "+"} / year</span>}
      </div>
      <div className="classified-job-date">
        <span>Posted {new Date(job.posted_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
        {job.last_date && <span>Apply by {new Date(job.last_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>}
      </div>
    </article>
  );
}
