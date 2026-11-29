import type { Metadata } from "next";
import Link from "next/link";
import { JobCard } from "@/components/job-card";
import { JobFilters } from "@/components/job-filters";
import { getJobs } from "@/lib/jobs";

export const metadata: Metadata = { title: "Search verified life science jobs in India" };

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const jobs = await getJobs(params);
  const query = typeof params.q === "string" ? params.q : "";
  const activeFilters = Object.entries(params).filter(([key, value]) => key !== "sort" && Boolean(value)).length;
  return (
    <div className="classified-page">
      <div className="classified-container">
      <nav className="classified-breadcrumb"><Link href="/">HOME</Link> &gt; SEARCH JOBS</nav>
      <div className="classified-jobs-heading">
        <div><h1>Search verified jobs</h1><p>Current life science, pharma and healthcare roles across India.</p></div>
        <span>{jobs.length} {jobs.length === 1 ? "job" : "jobs"}{activeFilters ? " matching your search" : ""}</span>
      </div>
      <div className="classified-jobs-layout">
        <aside className="classified-filter-sidebar"><JobFilters searchParams={params} /></aside>
        <details className="classified-mobile-filters fixed bottom-3 left-3 right-3 z-20 rounded-xl border border-slate-200 bg-white shadow-lg">
          <summary className="cursor-pointer list-none px-4 py-3 text-center text-sm font-bold text-brand-700">Filter jobs</summary>
          <div className="max-h-[75vh] overflow-y-auto border-t border-slate-100 p-3"><JobFilters searchParams={params} /></div>
        </details>
        <section className="classified-box classified-results">
          <div className="classified-section-heading"><h2>{query ? `Results for “${query}”` : "Available jobs"}</h2><Link href="/alerts">Get matching alerts</Link></div>
          {jobs.length ? <div className="classified-listings">{jobs.map((job) => <JobCard key={job.id} job={job} />)}</div> : (
            <div className="classified-empty">
              <strong>No matching vacancies found.</strong>
              <p>Try a different search or remove a filter. Only current, verified opportunities are shown.</p>
              <Link href="/jobs">Clear filters</Link>
            </div>
          )}
        </section>
      </div>
      </div>
    </div>
  );
}
