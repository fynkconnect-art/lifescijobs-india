"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { DOMAINS, EXPERIENCE, LOCATIONS } from "@/lib/constants";
import { PharmaNewsSidebar } from "@/components/pharma-news-sidebar";
import type { Job } from "@/lib/jobs";

const QUALIFICATIONS: Record<string, string[]> = {
  "B.Pharm": ["B.Pharm"],
  "M.Pharm": ["M.Pharm"],
  "Pharm.D": ["Pharm.D"],
  "B.Sc / M.Sc Life Sciences": ["B.Sc", "M.Sc"],
  "B.Tech / M.Tech Biotech": ["B.Tech/M.Tech Biotech"],
  "MBBS / BDS": ["MBBS", "BDS"],
  "BAMS / BHMS": ["BAMS/BHMS"],
  Other: ["Other"],
};

const experienceLabel: Record<string, string> = {
  "0-1": "0–1 year",
  "1-3": "1–3 years",
  "3-5": "3–5 years",
  "5-10": "5–10 years",
  "10+": "10+ years",
};

function isEligible(job: Job, qualification: string, experience: string) {
  const allowedEducation = QUALIFICATIONS[qualification];
  if (allowedEducation?.length && !allowedEducation.some((item) => (job.education || []).includes(item))) return false;
  if (!experience) return true;
  const min = job.experience_min ?? 0;
  const max = job.experience_max ?? 99;
  if (experience === "Fresher") return min === 0;
  const [low, high] = experience === "10+" ? [10, 99] : experience.split("-").map(Number);
  return min <= high && max >= low;
}

function experienceText(job: Job) {
  if (job.experience_min === null && job.experience_max === null) return "Not specified";
  const min = job.experience_min ?? 0;
  const max = job.experience_max;
  return max === null ? `${min}+ years` : `${min}–${max} years`;
}

function matchesCity(job: Job, city: string) {
  if (!city) return true;
  if (city === "Remote") return job.remote;
  const location = `${job.city || ""} ${job.state || ""}`.toLowerCase();
  if (city === "Delhi NCR") return /delhi|gurugram|gurgaon|noida/.test(location);
  if (city === "Bengaluru") return /bengaluru|bangalore/.test(location);
  if (city === "Vizag") return /vizag|visakhapatnam/.test(location);
  return location.includes(city.toLowerCase());
}

function matchesJobType(job: Job, selectedType: string) {
  if (!selectedType) return true;
  return selectedType === "Walk-in"
    ? job.job_type === "Walk-in"
    : job.remote || job.job_type === "Work from home";
}

function hasSearchMatch(job: Job, query: string) {
  if (!query) return true;
  const haystack = [
    job.title,
    job.domain,
    job.role_category,
    job.companies?.name,
    job.city,
    job.state,
    ...(job.skills || []),
  ].filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).every((term) => haystack.includes(term));
}

export function TodayJobsBoard({ jobs, today }: { jobs: Job[]; today: string }) {
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState("");
  const [qualification, setQualification] = useState("");
  const [experience, setExperience] = useState("");
  const [city, setCity] = useState("");
  const [field, setField] = useState("");
  const [jobType, setJobType] = useState("");

  const matchingJobs = useMemo(() => jobs.filter((job) =>
    (!field || job.domain === field)
    && matchesCity(job, city)
    && matchesJobType(job, jobType)
    && hasSearchMatch(job, query),
  ), [jobs, field, city, jobType, query]);
  const visibleJobs = useMemo(() => matchingJobs
    .map((job) => ({ job, eligible: isEligible(job, qualification, experience) }))
    .filter((item) => (!qualification && !experience) || item.eligible)
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || (b.job.created_at || "").localeCompare(a.job.created_at || "")),
  [matchingJobs, qualification, experience]);

  const formattedDate = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${today}T00:00:00+05:30`));

  function toggleJobType(type: string) {
    setJobType((selected) => selected === type ? "" : type);
  }

  function resetFilters() {
    setSearchText("");
    setQuery("");
    setQualification("");
    setExperience("");
    setCity("");
    setField("");
    setJobType("");
  }

  return (
    <div className="today-page">
      <div className="today-wrap today-home-layout">
        <section className="paper-intro" aria-labelledby="home-title">
          <div className="paper-edition">
            <span>INDIA&apos;S DAILY LIFE-SCIENCE CLASSIFIEDS</span>
            <strong>{formattedDate}</strong>
          </div>
          <h1 id="home-title">Today’s life-science jobs, verified.</h1>
          <p>Fresh openings in pharma, biotech and healthcare across India. No ads or clutter; expired listings are hidden, and applying is always free.</p>
          <div className="paper-hero-actions">
            <a className="paper-hero-action paper-hero-action-primary" href="#search-jobs">Find jobs</a>
            <a
              className="paper-hero-action paper-hero-action-secondary"
              href="#jobs-title"
              onClick={() => {
                setSearchText("");
                setQuery("");
                setQualification("");
                setExperience("Fresher");
                setCity("");
                setField("");
                setJobType("");
              }}
            >
              Freshers, start here
            </a>
          </div>
        </section>

        <section id="search-jobs" className="paper-search-box" aria-label="Search and filter jobs">
          <form className="paper-search-form" onSubmit={(event) => { event.preventDefault(); setQuery(searchText.trim()); }}>
            <label className="paper-keyword">Role, company or skill
              <input value={searchText} onChange={(event) => { setSearchText(event.currentTarget.value); setQuery(event.currentTarget.value.trim()); }} placeholder="e.g. Drug safety or GCP" />
            </label>
            <label>City
              <select value={city} onChange={(event) => setCity(event.currentTarget.value)}>
                <option value="">All cities</option>
                {LOCATIONS.map((location) => <option key={location} value={location}>{location}</option>)}
              </select>
            </label>
            <label>Field
              <select value={field} onChange={(event) => setField(event.currentTarget.value)}>
                <option value="">All fields</option>
                {DOMAINS.map((domain) => <option key={domain} value={domain}>{domain}</option>)}
              </select>
            </label>
            <button type="submit">Find jobs</button>
          </form>
          <div className="paper-shortcuts" aria-label="Quick filters">
            <span>Quick picks</span>
            <button type="button" aria-pressed={experience === "Fresher"} onClick={() => setExperience(experience === "Fresher" ? "" : "Fresher")}>Fresher jobs</button>
            <button type="button" aria-pressed={jobType === "Walk-in"} onClick={() => toggleJobType("Walk-in")}>Walk-in</button>
            <button type="button" aria-pressed={jobType === "Work from home"} onClick={() => toggleJobType("Work from home")}>Remote</button>
            <details className="paper-more-filters">
              <summary>More filters</summary>
              <div className="paper-more-filter-fields">
                <label>Qualification
                  <select value={qualification} onChange={(event) => setQualification(event.currentTarget.value)}>
                    <option value="">Any qualification</option>
                    {Object.keys(QUALIFICATIONS).map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </label>
                <label>Experience
                  <select value={experience} onChange={(event) => setExperience(event.currentTarget.value)}>
                    <option value="">Any experience</option>
                    {EXPERIENCE.map((item) => <option key={item} value={item}>{item === "Fresher" ? item : experienceLabel[item] || item}</option>)}
                  </select>
                </label>
              </div>
            </details>
          </div>
          <p className="paper-trust-line" aria-label="Job listing details">
            <span>Updated daily</span>
            <span>{jobs.length} {jobs.length === 1 ? "new job" : "new jobs"} today</span>
            <span>Official apply links</span>
            <span>No application fees</span>
          </p>
        </section>

        <section className="paper-list-section" aria-labelledby="jobs-title">
          <div className="paper-results-heading">
            <div>
              <p>VERIFIED OPPORTUNITIES</p>
              <h2 id="jobs-title">{visibleJobs.length} {visibleJobs.length === 1 ? "job" : "jobs"} found</h2>
            </div>
            {(query || city || field || jobType || qualification || experience) && <button type="button" onClick={resetFilters}>Clear filters</button>}
          </div>
          {visibleJobs.length ? (
            <div className="paper-job-list">
              {visibleJobs.map(({ job, eligible }) => (
                <article className="paper-job" key={job.id}>
                  <div className="paper-job-main">
                    <div className="paper-job-title-line">
                      <Link className="paper-job-title" href={`/jobs/${job.slug}`}>{job.title}</Link>
                      <span className="paper-job-domain">{job.role_category || job.domain}</span>
                    </div>
                    <p className="paper-job-company">
                      {job.companies?.slug ? <Link href={`/companies/${job.companies.slug}`}>{job.companies.name}</Link> : job.companies?.name || "Company"}
                      <span> · </span>{job.remote ? "Remote" : [job.city, job.state].filter(Boolean).join(", ") || "India"}
                      <span className="paper-verified">✓ Verified</span>
                    </p>
                    <div className="paper-job-details">
                      <span><strong>Qualification:</strong> {(job.education || []).join(", ") || "See job details"}</span>
                      <span><strong>Experience:</strong> {experienceText(job)}</span>
                      {job.job_type && <span><strong>Type:</strong> {job.job_type}</span>}
                      {job.salary_min && <span><strong>Pay:</strong> ₹{(job.salary_min / 100000).toFixed(1)}{job.salary_max ? `–${(job.salary_max / 100000).toFixed(1)}` : "+"} LPA</span>}
                    </div>
                    {qualification || experience ? <p className={eligible ? "paper-match eligible" : "paper-match"}>{eligible ? "✓ Matches your eligibility filters" : "Check the listing eligibility before applying"}</p> : null}
                  </div>
                  <Link className="paper-view-job" href={`/jobs/${job.slug}`}>View job &amp; apply</Link>
                </article>
              ))}
            </div>
          ) : (
            <div className="paper-empty">
              <strong>{jobs.length ? "No jobs match these filters." : "No verified jobs posted today."}</strong>
              <p>{jobs.length ? "Try a different city or field, or clear your filters." : "New jobs will appear here after we check them with the employer."}</p>
              {(query || city || field || jobType || qualification || experience) && <button type="button" onClick={resetFilters}>Clear filters</button>}
              <Link href="/alerts">Get job alerts by email</Link>
            </div>
          )}
        </section>
        <PharmaNewsSidebar />
      </div>
    </div>
  );
}
