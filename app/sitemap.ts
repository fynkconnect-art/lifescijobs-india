import type { MetadataRoute } from "next";
import { getCompanies, getJobs, getAllRoleGuides } from "@/lib/jobs";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const [jobs, companies, roles] = await Promise.all([getJobs(), getCompanies(), getAllRoleGuides()]);
  return [
    { url: base, changeFrequency: "daily", priority: 1 },
    ...["/jobs", "/companies", "/roles", "/alerts", "/post-job"].map((path) => ({ url: `${base}${path}`, changeFrequency: "daily" as const, priority: 0.7 })),
    ...jobs.map((job) => ({ url: `${base}/jobs/${job.slug}`, lastModified: new Date(job.updated_at || job.posted_date), changeFrequency: "weekly" as const, priority: 0.8 })),
    ...companies.map((company) => ({ url: `${base}/companies/${company.slug}`, changeFrequency: "weekly" as const, priority: 0.5 })),
    ...roles.map((role) => ({ url: `${base}/roles/${role.slug}`, changeFrequency: "monthly" as const, priority: 0.5 })),
  ];
}
