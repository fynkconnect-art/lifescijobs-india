import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { DOMAINS, EDUCATION, JOB_TYPES, ROLE_CATEGORIES } from "@/lib/constants";

function relatedCompanyName(value: { name: string }[] | { name: string } | null | undefined) {
  return Array.isArray(value) ? value[0]?.name : value?.name;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ imported?: string; notice?: string; feedsImported?: string; feedsSkipped?: string }> }) {
  const { supabase, user, role } = await requireUser(["admin", "employer"]);
  if (!supabase || !user) redirect("/admin/login");
  if (role !== "admin") return <EmployerDashboard email={user.email || ""} />;
  const { error: expiryError } = await supabase.rpc("expire_stale_jobs");
  if (expiryError) console.error("Could not mark stale jobs expired:", expiryError.message);
  const params = await searchParams;
  const [{ data: jobs }, { count: companyCount }, { count: pendingCount }, { count: liveCount }, { count: reportCount }, { count: roleCount }, { data: reports }, { data: companyOptions }, { data: jobFeeds }] = await Promise.all([
    supabase.from("jobs").select("*, companies(name)").order("created_at", { ascending: false }).limit(200),
    supabase.from("companies").select("*", { count: "exact", head: true }),
    supabase.from("jobs").select("*", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("jobs").select("*", { count: "exact", head: true }).eq("status", "live"),
    supabase.from("reports").select("*", { count: "exact", head: true }),
    supabase.from("role_guides").select("*", { count: "exact", head: true }),
    supabase.from("reports").select("id, reason, created_at, jobs(title, slug)").order("created_at", { ascending: false }).limit(50),
    supabase.from("companies").select("id, name").order("name").limit(1000),
    supabase.from("company_job_sources").select("id, company_id, provider, board_key, domain, active, official_source_confirmed, last_fetched_at, last_fetch_error, companies(name)").order("created_at", { ascending: false }).limit(1000),
  ]);
  return (
    <div className="container py-9">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold text-brand-700">Site owner tools</p><h1 className="mt-1 text-3xl font-bold text-ink">Admin dashboard</h1></div><div className="flex items-center gap-2"><a href="#jobs" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Review {pendingCount || 0} pending jobs</a><form action="/api/auth/logout" method="post"><button className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Sign out</button></form></div></div>
      {params.notice && <p role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{params.notice === "feed-saved" ? "Official job feed saved." : "Job updated."}{params.notice === "email-warning" ? " Job alert email delivery needs attention; see server logs." : ""}</p>}
      {params.feedsImported !== undefined && <p role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">Imported {params.feedsImported} disabled feed candidates. Skipped {params.feedsSkipped || "0"} because of missing or ambiguous company/domain matches, invalid candidates, or existing feeds; check the discovery report.</p>}
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">{[["Pending jobs", pendingCount], ["Live jobs", liveCount], ["Companies", companyCount], ["Reports", reportCount], ["Role guides", roleCount]].map(([label, count]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-ink">{count || 0}</p></div>)}</div>
      <section id="jobs" className="mt-8 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-ink">Jobs</h2><p className="mt-1 text-sm text-slate-500">Today’s jobs from confirmed official feeds publish automatically. Review employer and CSV submissions here.</p></div>
          <form action="/api/admin/jobs/import" method="post" encType="multipart/form-data" className="flex flex-wrap gap-2"><input required type="file" name="file" accept=".csv,text/csv" className="max-w-56 text-xs" /><button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Import jobs CSV</button></form>
        </div>
        {params.imported && <p className="mt-3 text-sm text-brand-700">Imported {params.imported} pending jobs.</p>}
        <div className="mt-5 space-y-4">{(jobs || []).length ? jobs?.map((job) => (
          <form key={job.id} action={`/api/admin/jobs/${job.id}`} method="post" className="grid gap-3 rounded-lg border border-slate-100 p-4 lg:grid-cols-[1fr_150px_150px]">
            <div className="min-w-0"><p className="font-bold text-ink">{job.title}</p><p className="text-sm text-slate-500">{job.companies?.name || "Company"} · {job.domain} · <span className="font-medium">{job.status}</span>{job.verified ? " · Verified" : ""}</p>
              {job.apply_url && /^https:\/\//i.test(job.apply_url) ? <a href={job.apply_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-semibold text-brand-700 underline">Open application / source link ↗</a> : <p className="mt-2 text-xs text-slate-400">No HTTPS application link available</p>}
              <p className="mt-1 text-xs text-slate-400">Views {job.views || 0} · Apply clicks {job.apply_clicks || 0}</p>
              <input type="hidden" name="job_id" value={job.id} />
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-semibold text-brand-700">Edit listing details</summary>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input name="title" defaultValue={job.title} aria-label="Job title" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <select name="domain" defaultValue={job.domain} aria-label="Domain" className="rounded border border-slate-200 px-2 py-1.5 text-sm">{DOMAINS.map((domain) => <option key={domain}>{domain}</option>)}</select>
                  <select name="role_category" defaultValue={job.role_category || ""} aria-label="Role category" className="rounded border border-slate-200 px-2 py-1.5 text-sm"><option value="">Select role</option>{Object.values(ROLE_CATEGORIES).flat().map((roleName) => <option key={roleName}>{roleName}</option>)}</select>
                  <input name="city" defaultValue={job.city || ""} aria-label="City" placeholder="City" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input name="state" defaultValue={job.state || ""} aria-label="State" placeholder="State" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <select name="job_type" defaultValue={job.job_type || ""} aria-label="Job type" className="rounded border border-slate-200 px-2 py-1.5 text-sm"><option value="">Select type</option>{JOB_TYPES.map((type) => <option key={type}>{type}</option>)}</select>
                  <input name="experience_min" type="number" min="0" defaultValue={job.experience_min ?? ""} aria-label="Minimum experience" placeholder="Minimum experience (years)" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input name="experience_max" type="number" min="0" defaultValue={job.experience_max ?? ""} aria-label="Maximum experience" placeholder="Maximum experience (years)" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input name="education" defaultValue={job.education?.join(", ") || ""} aria-label="Eligible education" placeholder="Eligible education, comma separated" className="rounded border border-slate-200 px-2 py-1.5 text-sm sm:col-span-2" />
                  <span className="text-xs text-slate-400 sm:col-span-2">{EDUCATION.join(" · ")}</span>
                  <textarea name="description" defaultValue={job.description} aria-label="Description" rows={4} className="rounded border border-slate-200 px-2 py-1.5 text-sm sm:col-span-2" />
                  <textarea name="responsibilities" defaultValue={job.responsibilities?.join("\n") || ""} aria-label="Responsibilities" placeholder="Responsibilities, one per line" rows={3} className="rounded border border-slate-200 px-2 py-1.5 text-sm sm:col-span-2" />
                  <input name="skills" defaultValue={job.skills?.join(", ") || ""} aria-label="Required skills" placeholder="Required skills, comma separated" className="rounded border border-slate-200 px-2 py-1.5 text-sm sm:col-span-2" />
                  <input name="salary_min" type="number" min="0" defaultValue={job.salary_min ?? ""} aria-label="Minimum salary" placeholder="Minimum salary (₹/year)" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input name="salary_max" type="number" min="0" defaultValue={job.salary_max ?? ""} aria-label="Maximum salary" placeholder="Maximum salary (₹/year)" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input name="apply_url" defaultValue={job.apply_url || ""} aria-label="Official apply URL" placeholder="Official apply URL (HTTPS)" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input name="apply_email" type="email" defaultValue={job.apply_email || ""} aria-label="Official apply email" placeholder="Official apply email" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <input type="date" name="last_date" defaultValue={job.last_date || ""} aria-label="Last apply date" className="rounded border border-slate-200 px-2 py-1.5 text-sm" />
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="remote" value="yes" defaultChecked={job.remote} />Remote role</label>
                  <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" name="verified" value="yes" defaultChecked={job.verified} />Verified against official source (required to publish)</label>
                  <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" name="no_fee_declared" value="yes" defaultChecked={job.no_fee_declared} />No fee is charged to candidates (required to publish)</label>
                </div>
              </details>
            </div>
            <select name="status" defaultValue={job.status} aria-label="Job status" className="h-10 rounded border border-slate-200 px-2 text-sm"><option value="pending">Pending</option><option value="live">Live / approve</option><option value="expired">Expired</option><option value="rejected">Rejected</option></select>
            <button className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-bold text-white">Save / review</button>
          </form>
        )) : <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No jobs yet. Employer submissions and CSV imports appear here as pending.</p>}</div>
      </section>
      <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-xl font-bold text-ink">Automatic job feeds</h2>
        <p className="mt-1 text-sm text-slate-500">Today’s India postings from confirmed official boards publish automatically. Older feed postings expire; employer and CSV submissions still need review.</p>
        <form action="/api/admin/job-sources" method="post" className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold text-slate-600">Company<select required name="company_id" defaultValue="" className="mt-1 w-full rounded border border-slate-200 px-2 py-2 text-sm"><option value="" disabled>Select company</option>{companyOptions?.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-600">ATS provider<select required name="provider" defaultValue="lever" className="mt-1 w-full rounded border border-slate-200 px-2 py-2 text-sm"><option value="lever">Lever</option><option value="ashby">Ashby</option><option value="greenhouse">Greenhouse</option><option value="workday">Workday</option><option value="smartrecruiters">SmartRecruiters</option><option value="successfactors">SAP SuccessFactors (verified CRO boards)</option><option value="teamtailor">Teamtailor RSS</option></select></label>
          <label className="text-xs font-semibold text-slate-600">Public board key<input required name="board_key" maxLength={300} pattern="[A-Za-z0-9._:/-]+" placeholder="ATS-specific public board identifier" className="mt-1 w-full rounded border border-slate-200 px-2 py-2 text-sm" /></label>
          <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">For Workday, enter tenant.wdN.myworkdayjobs.com/site; for Greenhouse, use the board token; for SmartRecruiters, use the company identifier; for SAP SuccessFactors, use careers.criver.com or careers.lambda-cro.com; for Teamtailor, use the official https://company-domain/jobs.rss feed URL.</p>
          <label className="text-xs font-semibold text-slate-600">Life-science domain<select required name="domain" defaultValue="" className="mt-1 w-full rounded border border-slate-200 px-2 py-2 text-sm"><option value="" disabled>Select domain</option>{DOMAINS.map((domain) => <option key={domain}>{domain}</option>)}</select></label>
          <label className="flex items-start gap-2 text-xs sm:col-span-2"><input required type="checkbox" name="official_source_confirmed" value="yes" className="mt-0.5" /><span>I verified this board belongs to the selected company’s official careers site.</span></label>
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="active" value="yes" defaultChecked className="mt-0.5" />Enable daily fetching</label>
          <button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white sm:col-span-2 lg:col-span-4">Save official feed</button>
        </form>
        <form action="/api/admin/job-sources/import" method="post" encType="multipart/form-data" className="mt-5 flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-4">
          <label className="text-xs font-semibold text-slate-600">Bulk-import discovery report (candidates stay disabled)<input required type="file" name="file" accept=".csv,text/csv" className="mt-1 block max-w-72 text-xs" /></label>
          <button className="rounded-lg border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700">Import supported candidates</button>
        </form>
        {jobFeeds?.length ? <ul className="mt-5 divide-y divide-slate-100">{jobFeeds.map((feed) => (
          <li key={feed.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold">{relatedCompanyName(feed.companies) || "Company"}</span>
              <span className="text-slate-500">· {feed.provider} / {feed.board_key} · {feed.domain} · {feed.active ? "Active" : "Paused"} · {feed.official_source_confirmed ? "Official source confirmed" : "Needs official-source review"} · Last fetch: {feed.last_fetched_at ? new Date(feed.last_fetched_at).toLocaleString("en-IN") : "Not run"}</span>
            </div>
            {!feed.official_source_confirmed && <form action="/api/admin/job-sources" method="post" className="mt-2 flex flex-wrap items-center gap-2">
              <input type="hidden" name="company_id" value={feed.company_id} />
              <input type="hidden" name="provider" value={feed.provider} />
              <input type="hidden" name="board_key" value={feed.board_key} />
              <input type="hidden" name="active" value="yes" />
              <label className="text-xs text-slate-600">Domain<select name="domain" defaultValue={feed.domain} className="ml-1 rounded border border-slate-200 px-2 py-1"><option value={feed.domain}>{feed.domain}</option>{DOMAINS.filter((domain) => domain !== feed.domain).map((domain) => <option key={domain}>{domain}</option>)}</select></label>
              <label className="flex items-center gap-1 text-xs text-slate-600"><input required type="checkbox" name="official_source_confirmed" value="yes" />I verified this board belongs to this company</label>
              <button className="rounded bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white">Confirm &amp; enable</button>
            </form>}
            {feed.last_fetch_error && <p className="mt-1 text-xs text-red-700">{feed.last_fetch_error}</p>}
          </li>
        ))}</ul> : <p className="mt-4 text-sm text-slate-500">No feeds configured. Company career pages are not treated as job feeds automatically.</p>}
      </section>
      <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5"><h2 className="text-xl font-bold text-ink">Recent job reports</h2>{reports?.length ? <ul className="mt-3 divide-y divide-slate-100">{reports.map((report) => <li key={report.id} className="py-3 text-sm"><span className="font-semibold">{report.reason}</span><span className="text-slate-500"> · {report.jobs?.[0]?.title || "Job removed"} · {new Date(report.created_at).toLocaleDateString("en-IN")}</span></li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No user reports received.</p>}</section>
      <div className="mt-7 grid gap-6 lg:grid-cols-2">
        <CompanyManagement />
        <RoleManagement />
      </div>
    </div>
  );
}

async function EmployerDashboard({ email }: { email: string }) {
  const { supabase, user } = await requireUser(["employer"]);
  if (!supabase || !user) redirect("/admin/login");
  const { data: jobs } = await supabase.from("jobs").select("title, status, created_at").eq("created_by", user.id).order("created_at", { ascending: false });
  return <div className="container max-w-3xl py-10"><div className="flex justify-between"><div><p className="text-sm text-brand-700">Employer dashboard</p><h1 className="mt-1 text-3xl font-bold">Your job listings</h1><p className="mt-2 text-sm text-slate-500">{email}</p></div><form action="/api/auth/logout" method="post"><button className="rounded-lg border px-4 py-2 text-sm">Sign out</button></form></div><a href="/post-job" className="mt-6 inline-block rounded-lg bg-brand-600 px-5 py-3 font-semibold text-white">Post a job</a><div className="mt-6 space-y-3">{jobs?.length ? jobs.map((job, index) => <div key={`${job.title}-${index}`} className="rounded-lg border bg-white p-4"><strong>{job.title}</strong><span className="ml-3 text-sm text-slate-500">{job.status}</span></div>) : <p className="mt-5 text-sm text-slate-500">You haven’t submitted any jobs through this account yet.</p>}</div></div>;
}

async function CompanyManagement() {
  const { supabase } = await requireUser(["admin"]);
  if (!supabase) return null;
  const { data: companies } = await supabase.from("companies").select("name, company_type").order("name").limit(15);
  return <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-bold">Manage companies</h2><form action="/api/admin/companies" method="post" className="mt-3 grid gap-2 sm:grid-cols-2"><input required name="name" placeholder="Company name" className="rounded border px-3 py-2 text-sm" /><input name="company_type" placeholder="Company type" className="rounded border px-3 py-2 text-sm" /><input name="website" type="url" placeholder="Website URL" className="rounded border px-3 py-2 text-sm" /><input name="careers_url" type="url" placeholder="Careers page URL" className="rounded border px-3 py-2 text-sm" /><button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white sm:col-span-2">Add company</button></form><p className="mt-4 text-xs font-semibold uppercase text-slate-400">Recently listed</p><ul className="mt-2 space-y-1 text-sm text-slate-600">{companies?.map((company, i) => <li key={`${company.name}-${i}`}>{company.name} <span className="text-slate-400">{company.company_type}</span></li>)}</ul></section>;
}

async function RoleManagement() {
  const { supabase } = await requireUser(["admin"]);
  if (!supabase) return null;
  const { data: roles } = await supabase.from("role_guides").select("role_category, domain").order("role_category").limit(12);
  return <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-bold">Manage role guides</h2><form action="/api/admin/roles" method="post" className="mt-3 space-y-2"><select required name="domain" defaultValue="" className="w-full rounded border px-3 py-2 text-sm"><option value="" disabled>Choose domain</option>{DOMAINS.map((domain) => <option key={domain}>{domain}</option>)}</select><select required name="role_category" defaultValue="" className="w-full rounded border px-3 py-2 text-sm"><option value="" disabled>Choose role</option>{Object.entries(ROLE_CATEGORIES).map(([domain, roleNames]) => <optgroup key={domain} label={domain}>{roleNames.map((name) => <option key={name}>{name}</option>)}</optgroup>)}</select><textarea required name="summary" placeholder="Short role summary" rows={2} className="w-full rounded border px-3 py-2 text-sm" />{[["eligibility", "Eligibility"], ["skills", "Skills"], ["entry_path", "Typical fresher entry path"], ["salary_note", "Indicative salary range"], ["mistakes", "Common mistakes"]].map(([name, label]) => <textarea key={name} name={name} placeholder={label} rows={2} className="w-full rounded border px-3 py-2 text-sm" />)}<button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Add / update guide</button></form><ul className="mt-4 space-y-1 text-sm text-slate-600">{roles?.map((role, i) => <li key={`${role.role_category}-${i}`}>{role.role_category} <span className="text-slate-400">· {role.domain}</span></li>)}</ul></section>;
}
