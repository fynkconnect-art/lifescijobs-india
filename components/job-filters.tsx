"use client";

import { useState } from "react";
import { COMPANY_TYPES, DOMAINS, EDUCATION, EXPERIENCE, JOB_TYPES, LOCATIONS, ROLE_CATEGORIES } from "@/lib/constants";
import Link from "next/link";

export function JobFilters({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const selected = (key: string) => {
    const value = searchParams[key];
    return Array.isArray(value) ? value : value ? [value] : [];
  };
  const activeDomains = selected("domain");
  const [selectedDomains, setSelectedDomains] = useState(activeDomains);
  const [selectedRole, setSelectedRole] = useState(String(searchParams.role || ""));
  const hasAdvancedFilters = ["role", "experience", "education", "companyType", "type", "salaryMin", "salaryMax"]
    .some((key) => selected(key).length > 0) || searchParams.sort === "closing";
  const availableRoles = selectedDomains.length
    ? [...new Set(selectedDomains.flatMap((domain) => ROLE_CATEGORIES[domain] || []))]
    : Object.values(ROLE_CATEGORIES).flat();
  const checkboxGroup = (name: string, label: string, values: readonly string[], active: string[]) => (
    <fieldset className="border-b border-slate-100 pb-4">
      <legend className="mb-2 text-sm font-semibold text-ink">{label}</legend>
      <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
        {values.map((value) => (
          <label key={value} className="flex items-start gap-2 text-xs leading-5 text-slate-600">
            <input
              type="checkbox"
              name={name}
              value={value}
              defaultChecked={active.includes(value)}
              onChange={name === "domain" ? (event) => {
                const nextDomains = event.currentTarget.checked
                  ? [...selectedDomains, value]
                  : selectedDomains.filter((domain) => domain !== value);
                setSelectedDomains(nextDomains);
                if (selectedRole && !nextDomains.flatMap((domain) => ROLE_CATEGORIES[domain] || []).includes(selectedRole)) setSelectedRole("");
              } : undefined}
              className="mt-1 accent-brand-600"
            />
            <span>{value}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <form action="/jobs" method="get" className="classified-filter-form space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-ink">Filters</h2>
        <Link href="/jobs" className="text-xs font-medium text-brand-700">Clear all</Link>
      </div>
      <label className="block text-sm font-semibold text-ink">Search
        <input name="q" defaultValue={String(searchParams.q || "")} placeholder="Title, company, skill" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" />
      </label>
      {checkboxGroup("domain", "Domain", DOMAINS, selected("domain"))}
      <fieldset className="border-b border-slate-100 pb-4">
        <legend className="mb-2 text-sm font-semibold text-ink">Location</legend>
        <div className="space-y-2">
          {LOCATIONS.map((city) => <label key={city} className="flex gap-2 text-xs text-slate-600"><input type="checkbox" name="city" value={city} defaultChecked={selected("city").includes(city)} className="accent-brand-600" />{city}</label>)}
          <label className="block pt-1 text-xs text-slate-500">Or type city/state
            <input name="location" defaultValue={String(searchParams.location || "")} placeholder="e.g. Kochi, Kerala" className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
          </label>
        </div>
      </fieldset>
      <label className="block text-sm font-semibold text-ink">Posted
        <select name="posted" defaultValue={String(searchParams.posted || "")} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal">
          <option value="">Any time</option><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
        </select>
      </label>
      <details className="classified-advanced-filters" open={hasAdvancedFilters}>
        <summary>More filters</summary>
        <div className="mt-4 space-y-4">
          <label className="block text-sm font-semibold text-ink">Role category
            <select name="role" value={selectedRole} onChange={(event) => setSelectedRole(event.currentTarget.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal">
              <option value="">All roles</option>
              {availableRoles.map((role, index) => <option key={`${role}-${index}`} value={role}>{role}</option>)}
            </select>
          </label>
          {checkboxGroup("experience", "Experience", EXPERIENCE, selected("experience"))}
          {checkboxGroup("education", "Education", EDUCATION, selected("education"))}
          {checkboxGroup("companyType", "Company type", COMPANY_TYPES, selected("companyType"))}
          {checkboxGroup("type", "Job type", JOB_TYPES, selected("type"))}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold">Min salary (₹/yr)<input type="number" name="salaryMin" defaultValue={String(searchParams.salaryMin || "")} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2 font-normal" /></label>
            <label className="text-xs font-semibold">Max salary (₹/yr)<input type="number" name="salaryMax" defaultValue={String(searchParams.salaryMax || "")} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2 font-normal" /></label>
          </div>
          <label className="block text-sm font-semibold text-ink">Sort
            <select name="sort" defaultValue={String(searchParams.sort || "latest")} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal">
              <option value="latest">Latest</option><option value="closing">Closing soon</option>
            </select>
          </label>
        </div>
      </details>
      <button className="w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-700">Show jobs</button>
    </form>
  );
}
