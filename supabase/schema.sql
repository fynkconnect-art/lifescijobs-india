create extension if not exists pgcrypto;

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  segment text,
  company_type text,
  hq text,
  india_locations text,
  focus text,
  website text,
  careers_url text,
  career_url_verified boolean not null default false,
  career_url_verified_at date,
  listed_on_exchange boolean not null default false,
  logo_url text,
  created_at timestamptz not null default now()
);

alter table public.companies add column if not exists career_url_verified boolean not null default false;
alter table public.companies add column if not exists career_url_verified_at date;

create table if not exists public.company_job_sources (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  provider text not null check (provider in ('lever', 'ashby', 'greenhouse', 'workday', 'smartrecruiters', 'successfactors', 'teamtailor', 'cognizant')),
  board_key text not null,
  domain text not null,
  role_category text,
  active boolean not null default false,
  official_source_confirmed boolean not null default false,
  last_fetched_at timestamptz,
  last_fetch_error text,
  created_at timestamptz not null default now(),
  unique (provider, board_key)
);

alter table public.company_job_sources drop constraint if exists company_job_sources_provider_check;
alter table public.company_job_sources add constraint company_job_sources_provider_check
  check (provider in ('lever', 'ashby', 'greenhouse', 'workday', 'smartrecruiters', 'successfactors', 'teamtailor', 'cognizant'));

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'employer' check (role in ('admin', 'employer')),
  created_at timestamptz not null default now()
);

create or replace function public.create_user_profile()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.user_profiles (id, role) values (new.id, 'employer')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute procedure public.create_user_profile();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.user_profiles where id = auth.uid() and role = 'admin');
$$;

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  title text not null,
  slug text not null unique,
  domain text not null,
  role_category text,
  description text not null,
  responsibilities text[] not null default '{}',
  skills text[] not null default '{}',
  experience_min integer check (experience_min is null or experience_min >= 0),
  experience_max integer check (experience_max is null or experience_max >= 0),
  education text[] not null default '{}',
  city text,
  state text,
  remote boolean not null default false,
  job_type text,
  salary_min bigint check (salary_min is null or salary_min >= 0),
  salary_max bigint check (salary_max is null or salary_max >= 0),
  apply_url text,
  apply_email text,
  posted_date date not null default current_date,
  last_date date,
  last_verified_date date,
  status text not null default 'pending' check (status in ('pending', 'live', 'expired', 'rejected')),
  source text not null default 'employer' check (source in ('manual', 'employer', 'csv')),
  source_id uuid references public.company_job_sources(id) on delete set null,
  external_id text,
  verified boolean not null default false,
  no_fee_declared boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  views bigint not null default 0,
  apply_clicks bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_has_apply_destination check (apply_url is not null or apply_email is not null),
  constraint jobs_experience_range check (experience_min is null or experience_max is null or experience_min <= experience_max),
  constraint jobs_salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max)
);

alter table public.jobs add column if not exists source_id uuid references public.company_job_sources(id) on delete set null;
alter table public.jobs add column if not exists external_id text;
alter table public.jobs drop constraint if exists jobs_source_check;
alter table public.jobs add constraint jobs_source_check check (source in ('manual', 'employer', 'csv', 'feed'));
create unique index if not exists jobs_source_external_id_idx on public.jobs (source_id, external_id);
create index if not exists jobs_live_listing_idx on public.jobs (status, posted_date desc);
create index if not exists jobs_company_idx on public.jobs (company_id);
create index if not exists jobs_domain_idx on public.jobs (domain);
create index if not exists jobs_location_idx on public.jobs (city, state);
create index if not exists jobs_last_verified_idx on public.jobs (last_verified_date);
create index if not exists jobs_created_by_idx on public.jobs (created_by);

create or replace function public.expire_stale_jobs()
returns integer language plpgsql security definer set search_path = public
as $$
declare
  expired_count integer;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;
  update public.jobs
  set status = 'expired', updated_at = now()
  where status = 'live'
    and (last_date < current_date or last_verified_date < current_date - interval '45 days');
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

create table if not exists public.role_guides (
  id uuid primary key default gen_random_uuid(),
  domain text not null,
  role_category text not null,
  slug text not null unique,
  summary text not null,
  eligibility text not null default '',
  skills text not null default '',
  entry_path text not null default '',
  salary_note text not null default '',
  mistakes text not null default '',
  created_at timestamptz not null default now(),
  unique (domain, role_category)
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  phone_optional text,
  domain text[] not null default '{}',
  city text[] not null default '{}',
  experience text not null,
  channel text not null default 'email' check (channel in ('email', 'whatsapp')),
  created_at timestamptz not null default now(),
  constraint alerts_email_check check (email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
);

create index if not exists alerts_channel_idx on public.alerts (channel);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists reports_job_idx on public.reports (job_id);

alter table public.companies enable row level security;
alter table public.company_job_sources enable row level security;
alter table public.user_profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.role_guides enable row level security;
alter table public.alerts enable row level security;
alter table public.reports enable row level security;

drop policy if exists "Companies are public" on public.companies;
create policy "Companies are public" on public.companies for select using (true);
drop policy if exists "Admins manage companies" on public.companies;
create policy "Admins manage companies" on public.companies for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage job sources" on public.company_job_sources;
create policy "Admins manage job sources" on public.company_job_sources for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Users read own profile" on public.user_profiles;
create policy "Users read own profile" on public.user_profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "Admins manage profiles" on public.user_profiles;
create policy "Admins manage profiles" on public.user_profiles for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public sees current verified jobs" on public.jobs;
create policy "Public sees current verified jobs" on public.jobs for select using (
  status = 'live' and verified = true
  and (last_date is null or last_date >= current_date)
  and last_verified_date >= current_date - interval '45 days'
  and (source <> 'feed' or posted_date = (now() at time zone 'Asia/Kolkata')::date)
);
drop policy if exists "Employers see own submissions" on public.jobs;
create policy "Employers see own submissions" on public.jobs for select to authenticated using (created_by = auth.uid());
drop policy if exists "Employers submit pending jobs" on public.jobs;
create policy "Employers submit pending jobs" on public.jobs for insert with check (
  status = 'pending' and source = 'employer' and verified = false and no_fee_declared = true
  and (created_by is null or created_by = auth.uid())
  and (apply_url is not null or apply_email is not null)
);
drop policy if exists "Admins manage jobs" on public.jobs;
create policy "Admins manage jobs" on public.jobs for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Role guides are public" on public.role_guides;
create policy "Role guides are public" on public.role_guides for select using (true);
drop policy if exists "Admins manage role guides" on public.role_guides;
create policy "Admins manage role guides" on public.role_guides for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public creates email alerts" on public.alerts;
create policy "Public creates email alerts" on public.alerts for insert with check (channel = 'email');
drop policy if exists "Admins manage alerts" on public.alerts;
create policy "Admins manage alerts" on public.alerts for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public reports active jobs" on public.reports;
create policy "Public reports active jobs" on public.reports for insert with check (
  exists (select 1 from public.jobs where id = job_id and status = 'live')
);
drop policy if exists "Admins manage reports" on public.reports;
create policy "Admins manage reports" on public.reports for all using (public.is_admin()) with check (public.is_admin());

-- Role-guide records contain editorial guidance, not fictitious job vacancies.
insert into public.role_guides (domain, role_category, slug, summary, eligibility, skills, entry_path, salary_note, mistakes)
values
('Clinical Research', 'Clinical Research Associate (CRA)', 'clinical-research-associate-cra', 'CRAs monitor clinical trial sites to check participant safety, protocol compliance and accurate trial records.', 'Life science, pharmacy, nursing or medical degree; employers may prefer clinical research training.', 'GCP, site monitoring, communication, documentation and attention to detail.', 'Start as a clinical trial assistant or coordinator, learn GCP and build site documentation experience.', 'Indicative India range: approximately ₹3–8 LPA at entry to mid level; senior roles can be higher. Confirm current local market rates.', 'Applying without GCP knowledge, overstating site-monitoring experience, or overlooking travel requirements.'),
('Clinical Research', 'Clinical Research Coordinator (CRC)', 'clinical-research-coordinator-crc', 'CRCs coordinate day-to-day clinical trial activity at a hospital or research site under the investigator.', 'B.Pharm, life sciences, nursing or related healthcare qualification; requirements vary by site.', 'Participant coordination, informed consent process, protocol basics and accurate records.', 'Look for site assistant, study coordinator trainee or clinical trial assistant roles.', 'Indicative India range: approximately ₹2–6 LPA, varying by city, specialty and experience.', 'Confusing a research coordinator role with a sponsor-side CRA role, or neglecting patient communication skills.'),
('Clinical Research', 'Clinical Trial Assistant', 'clinical-trial-assistant', 'Clinical Trial Assistants support study teams with trial administration, tracking and essential documentation.', 'Graduate degree in life sciences, pharmacy or healthcare is commonly relevant.', 'Document control, spreadsheets, study tracking, written communication and GCP basics.', 'Build familiarity with trial documents and apply for CTA, study assistant or trial administrator roles.', 'Indicative India range: approximately ₹2.5–6 LPA; employer and experience influence pay.', 'Sending generic applications and failing to demonstrate careful document handling.'),
('Pharmacovigilance / Drug Safety', 'Drug Safety Associate', 'drug-safety-associate', 'Drug Safety Associates process individual case safety reports and support safety surveillance for medicines.', 'B.Pharm, M.Pharm, Pharm.D, MBBS or life science degree depending on employer.', 'Adverse-event terminology, case processing, medical writing, accuracy and safety databases.', 'Learn ICSR workflow and MedDRA basics; entry-level case processor roles are a common route.', 'Indicative India range: approximately ₹2.5–7 LPA for early-career roles; varies by shift and scope.', 'Treating PV as only data entry, or failing to explain seriousness, causality and reporting timelines.'),
('Pharmacovigilance / Drug Safety', 'Pharmacovigilance Scientist', 'pharmacovigilance-scientist', 'PV Scientists assess safety information, contribute to signal evaluation and maintain benefit-risk oversight.', 'Pharmacy, medicine or life sciences postgraduate qualifications are often preferred.', 'Safety assessment, signal detection, aggregate reports, scientific writing and regulations.', 'Build case-processing or safety-review experience before moving into signal or aggregate-report work.', 'Indicative India range: approximately ₹5–15 LPA; seniority and medical expertise have a large impact.', 'Applying without evidence of safety evaluation experience or current regulatory knowledge.'),
('Pharmacovigilance / Drug Safety', 'Safety Case Processor', 'safety-case-processor', 'Case Processors enter, code and quality-check adverse event reports within required timelines.', 'B.Pharm, Pharm.D, life sciences or allied degree; fresher hiring varies.', 'Medical terminology, data accuracy, narrative writing, coding and deadline management.', 'Target trainee case-processing roles and practice structured case narratives.', 'Indicative India range: approximately ₹2–5.5 LPA for early-career roles.', 'Overlooking data consistency or assuming coding skills are unnecessary.'),
('Clinical Data Management & Biostatistics', 'Clinical Data Associate', 'clinical-data-associate', 'Clinical Data Associates review trial data for completeness, consistency and query resolution.', 'Life sciences, pharmacy, statistics or health informatics degree.', 'Clinical data review, spreadsheets, query writing, EDC basics and attention to detail.', 'Explore data coordinator or entry-level CDM roles and learn clinical trial data concepts.', 'Indicative India range: approximately ₹2.5–6 LPA for early-career roles.', 'Applying without basic clinical terminology, data checks or clear examples of accuracy.'),
('Clinical Data Management & Biostatistics', 'Clinical Data Manager', 'clinical-data-manager', 'Clinical Data Managers plan and oversee clinical trial data collection, cleaning and database delivery.', 'Life sciences, pharmacy, statistics or related degree; relevant CDM experience is valuable.', 'EDC systems, data review plans, reconciliation, query management and team coordination.', 'Grow from data associate or study data coordinator into study-level ownership.', 'Indicative India range: approximately ₹6–18 LPA, depending on study and team scope.', 'Confusing tool familiarity with full study data-management ownership.'),
('Clinical Data Management & Biostatistics', 'Biostatistician', 'biostatistician', 'Biostatisticians design analyses and interpret trial or health data to support reliable conclusions.', 'Statistics, biostatistics or quantitative postgraduate study is commonly expected.', 'Statistical methods, R or SAS, study design, analysis plans and clear interpretation.', 'Build a portfolio of reproducible analyses and seek statistician or statistical programmer roles.', 'Indicative India range: approximately ₹4–15 LPA; specialized and senior roles may exceed this.', 'Using methods without explaining assumptions or overstating causal conclusions.'),
('Regulatory Affairs', 'Regulatory Affairs Associate', 'regulatory-affairs-associate', 'Regulatory Associates compile and maintain submissions and track product compliance requirements.', 'Pharmacy, life sciences, biotechnology or related degree.', 'Regulatory writing, dossier publishing, document control and guideline research.', 'Start with regulatory operations, submission publishing or documentation support.', 'Indicative India range: approximately ₹2.5–7 LPA for early to mid career.', 'Relying on outdated guidance or submitting documents with inconsistent version control.'),
('Regulatory Affairs', 'Regulatory Affairs Manager', 'regulatory-affairs-manager', 'Regulatory Managers lead submission strategy, agency interactions and lifecycle compliance for products.', 'Relevant science degree and substantial regulatory experience are typically required.', 'Submission strategy, regulatory intelligence, cross-functional leadership and risk assessment.', 'Build expertise in a product region and progress from regulatory specialist roles.', 'Indicative India range: approximately ₹10–30 LPA; scope and product portfolio vary widely.', 'Applying without region-specific experience or cross-functional examples.'),
('Regulatory Affairs', 'Regulatory Publishing Specialist', 'regulatory-publishing-specialist', 'Publishing Specialists assemble, validate and publish electronic regulatory submissions.', 'Life sciences, pharmacy or technical degree; publishing experience is useful.', 'eCTD structure, submission tools, document QC and deadline coordination.', 'Learn submission lifecycle and document validation through publishing associate roles.', 'Indicative India range: approximately ₹3–9 LPA; tool and region expertise matter.', 'Focusing only on software instead of submission quality and regulatory structure.'),
('Medical Writing & Medical Affairs', 'Medical Writer', 'medical-writer', 'Medical Writers create accurate clinical, regulatory or scientific documents for defined audiences.', 'Life sciences, pharmacy, medicine or related degree; writing samples help.', 'Scientific literature review, structured writing, referencing and editing.', 'Develop a short portfolio using public research and seek associate writer positions.', 'Indicative India range: approximately ₹3–10 LPA for early to mid career; specialization matters.', 'Using unsupported claims, poor references or failing to tailor content to its audience.'),
('Medical Writing & Medical Affairs', 'Medical Science Liaison', 'medical-science-liaison', 'MSLs exchange scientific information with healthcare professionals and provide field medical support.', 'Advanced clinical or life science qualification is commonly preferred; requirements differ by therapy.', 'Therapeutic expertise, evidence communication, scientific exchange and relationship skills.', 'Build deep therapy-area knowledge and relevant clinical or scientific communication experience.', 'Indicative India range: approximately ₹8–25 LPA, with substantial variation by therapy and experience.', 'Treating the role as sales or applying without strong scientific communication examples.'),
('Medical Writing & Medical Affairs', 'Medical Information Associate', 'medical-information-associate', 'Medical Information Associates provide balanced, evidence-based responses to healthcare questions.', 'Pharmacy, medicine or life sciences degree.', 'Literature search, response writing, product knowledge and compliant communication.', 'Start in medical information, contact centre or drug information support roles.', 'Indicative India range: approximately ₹3–8 LPA for early to mid career.', 'Providing promotional or unreferenced answers instead of balanced scientific responses.'),
('Clinical Trial Documentation (eTMF)', 'TMF Associate', 'tmf-associate', 'TMF Associates file, quality-check and track essential trial documents in the trial master file.', 'Life sciences, pharmacy or healthcare graduate degree.', 'Essential document awareness, filing quality, trackers and document lifecycle.', 'Target TMF assistant or clinical documentation roles and learn GCP essential records.', 'Indicative India range: approximately ₹2.5–6 LPA for early-career positions.', 'Ignoring metadata, completeness or filing timelines.'),
('Clinical Trial Documentation (eTMF)', 'eTMF Specialist', 'etmf-specialist', 'eTMF Specialists manage electronic trial master file quality, configuration and inspection readiness.', 'Life sciences or pharmacy degree; eTMF operations experience is useful.', 'eTMF platforms, filing plans, quality review, metrics and inspection readiness.', 'Grow from TMF Associate into platform or study-level quality ownership.', 'Indicative India range: approximately ₹4–12 LPA based on platform and study responsibilities.', 'Assuming a document is inspection-ready just because it has been uploaded.'),
('Clinical Trial Documentation (eTMF)', 'Clinical Documentation Associate', 'clinical-documentation-associate', 'Documentation Associates maintain clinical study records and support document quality and retrieval.', 'Life sciences, pharmacy or healthcare qualification.', 'Document control, version management, confidentiality and GCP documentation.', 'Apply to study support and document control teams; demonstrate meticulous record keeping.', 'Indicative India range: approximately ₹2.5–6 LPA for early-career positions.', 'Neglecting version history or access control.'),
('Medical Coding & RCM', 'Medical Coder', 'medical-coder', 'Medical Coders translate clinical documentation into standardized diagnosis and procedure codes.', 'Life sciences, pharmacy, nursing or allied health degree; coding certification may be preferred.', 'ICD-10-CM, anatomy, medical terminology, documentation review and accuracy.', 'Complete structured coding training and seek trainee coder roles with supervised review.', 'Indicative India range: approximately ₹2–6 LPA; specialty and credentials influence pay.', 'Coding from memory without following current guidelines and documentation.'),
('Medical Coding & RCM', 'Medical Billing Associate', 'medical-billing-associate', 'Billing Associates support claims preparation, submission, follow-up and payment reconciliation.', 'Healthcare, life science or business graduate qualification.', 'Claims workflow, payer rules, clear communication and spreadsheet skills.', 'Start in claims processing, billing support or revenue-cycle operations.', 'Indicative India range: approximately ₹2–5 LPA for early-career roles.', 'Missing payer-specific rules or mishandling sensitive patient data.'),
('Medical Coding & RCM', 'RCM Analyst', 'rcm-analyst', 'RCM Analysts review revenue-cycle performance and identify process or claims bottlenecks.', 'Healthcare, life science, analytics or business qualification.', 'Claims lifecycle, spreadsheets, reporting, root-cause analysis and compliance.', 'Build operational experience in billing or claims and strengthen reporting skills.', 'Indicative India range: approximately ₹3–9 LPA depending on analytical responsibility.', 'Reporting metrics without checking definitions or data quality.'),
('Pharma Production', 'Production Officer', 'production-officer', 'Production Officers coordinate compliant day-to-day pharmaceutical manufacturing operations.', 'B.Pharm, M.Pharm, B.Sc or relevant engineering qualification, depending on process.', 'GMP, batch records, equipment operation, safety and shift coordination.', 'Begin in trainee or manufacturing associate roles and learn the applicable dosage process.', 'Indicative India range: approximately ₹2.5–7 LPA for early to mid career.', 'Underestimating documentation discipline, shift work or GMP responsibilities.'),
('Pharma Production', 'Manufacturing Associate', 'manufacturing-associate', 'Manufacturing Associates operate or support production steps under approved procedures and GMP controls.', 'Relevant pharmacy, chemistry, biotechnology or engineering degree/diploma.', 'SOP adherence, equipment basics, safety, batch documentation and teamwork.', 'Seek trainee operator or manufacturing associate openings and demonstrate safety awareness.', 'Indicative India range: approximately ₹2–6 LPA; plant and shift conditions affect pay.', 'Skipping procedural steps or failing to document work in real time.'),
('Pharma Production', 'Production Manager', 'production-manager', 'Production Managers lead manufacturing plans, people, output and compliance at a production site.', 'Relevant technical qualification and proven manufacturing leadership experience.', 'GMP leadership, planning, deviation management, capacity and team development.', 'Progress from production officer or supervisor while building audit and people leadership skills.', 'Indicative India range: approximately ₹10–30 LPA, depending on plant scale and accountability.', 'Focusing on output alone instead of quality, safety and right-first-time performance.'),
('Quality Assurance', 'QA Associate', 'qa-associate', 'QA Associates review GMP records, support deviations and help maintain the pharmaceutical quality system.', 'Pharmacy, chemistry, life science or biotechnology degree.', 'GMP documentation, deviations, CAPA, SOPs and audit readiness.', 'Target QA trainee or documentation roles and learn practical GMP expectations.', 'Indicative India range: approximately ₹2.5–7 LPA for early-career positions.', 'Treating QA as paperwork instead of a product-quality and patient-safety function.'),
('Quality Assurance', 'Quality Assurance Officer', 'quality-assurance-officer', 'QA Officers perform quality oversight of manufacturing, documentation and controlled processes.', 'B.Pharm, M.Pharm, chemistry or related qualification; plant experience is valued.', 'Batch record review, change control, deviations, CAPA and GMP.', 'Build shop-floor or documentation experience and learn the site quality system.', 'Indicative India range: approximately ₹3–9 LPA according to scope and experience.', 'Escalating issues late or failing to document decisions and rationale.'),
('Quality Assurance', 'Validation Specialist', 'validation-specialist', 'Validation Specialists plan and document evidence that systems, processes or equipment perform as intended.', 'Pharmacy, engineering, chemistry or life sciences qualification.', 'Qualification protocols, validation lifecycle, risk assessment and technical writing.', 'Start in validation documentation or equipment qualification and learn relevant standards.', 'Indicative India range: approximately ₹4–12 LPA; computer system and process expertise affect pay.', 'Using templates without understanding acceptance criteria or risk.'),
('Quality Control', 'QC Analyst', 'qc-analyst', 'QC Analysts test raw materials, in-process samples or finished products against approved specifications.', 'B.Pharm, M.Pharm, chemistry, microbiology or related qualification.', 'Analytical methods, instruments, GLP/GMP, data integrity and laboratory records.', 'Target QC trainee roles and demonstrate lab technique, safety and accurate notebooks.', 'Indicative India range: approximately ₹2.5–7 LPA for early to mid career.', 'Ignoring calibration, data integrity or out-of-specification procedures.'),
('Quality Control', 'Microbiology Analyst', 'microbiology-analyst', 'Microbiology Analysts perform microbiological testing and environmental monitoring in controlled settings.', 'Microbiology, biotechnology, pharmacy or life science degree.', 'Aseptic technique, environmental monitoring, microbial limits and lab documentation.', 'Gain supervised laboratory experience and understand contamination-control basics.', 'Indicative India range: approximately ₹2.5–7 LPA, varying by facility and shift.', 'Overlooking aseptic practice, controls or accurate sample traceability.'),
('Quality Control', 'Quality Control Officer', 'quality-control-officer', 'QC Officers coordinate testing, review laboratory records and support compliant release decisions.', 'Pharmacy, chemistry, microbiology or related degree; testing experience is valuable.', 'Laboratory operations, methods, investigations, data integrity and GMP.', 'Develop hands-on testing and method documentation experience in a regulated lab.', 'Indicative India range: approximately ₹3–9 LPA depending on responsibilities.', 'Treating results as valid without reviewing method suitability and records.'),
('R&D / Formulation / Analytical', 'Formulation Scientist', 'formulation-scientist', 'Formulation Scientists develop dosage forms and evaluate performance, stability and manufacturability.', 'M.Pharm, pharmaceutical sciences, chemistry or related advanced qualification.', 'Preformulation, excipients, experimental design, stability and technical documentation.', 'Build practical formulation or development lab experience and explain project decisions.', 'Indicative India range: approximately ₹4–14 LPA; specialization and development stage matter.', 'Discussing recipes without explaining rationale, data or scale-up constraints.'),
('R&D / Formulation / Analytical', 'Analytical Chemist', 'analytical-chemist', 'Analytical Chemists develop or apply methods to characterize materials and pharmaceutical products.', 'Chemistry, analytical chemistry, pharmacy or related degree.', 'Chromatography, spectroscopy, method validation, troubleshooting and data integrity.', 'Build method and instrument experience through research, QC or analytical development roles.', 'Indicative India range: approximately ₹3–10 LPA for early to mid career.', 'Listing instruments without explaining method interpretation or troubleshooting.'),
('R&D / Formulation / Analytical', 'Research Associate', 'research-associate', 'Research Associates conduct defined experiments, analyze results and document work in R&D teams.', 'B.Sc/M.Sc, B.Tech/M.Tech or pharmacy qualification aligned to the research area.', 'Experimental technique, literature review, data analysis and reproducible records.', 'Use a relevant thesis, internship or lab project to demonstrate research readiness.', 'Indicative India range: approximately ₹2.5–8 LPA; research field and degree level matter.', 'Applying without explaining methods, controls, results and limitations.'),
('Supply Chain / Packaging / Warehouse', 'Supply Chain Associate', 'supply-chain-associate', 'Supply Chain Associates support planning, inventory movement and coordination across regulated operations.', 'Life sciences, pharmacy, engineering or supply-chain qualification.', 'Inventory, ERP basics, planning, supplier coordination and documentation.', 'Start in planning, procurement or inventory support and learn regulated product handling.', 'Indicative India range: approximately ₹2.5–7 LPA for early-career roles.', 'Ignoring traceability, temperature control or stock reconciliation requirements.'),
('Supply Chain / Packaging / Warehouse', 'Packaging Officer', 'packaging-officer', 'Packaging Officers coordinate packaging line activity, materials and records under approved controls.', 'Pharmacy, engineering or related technical qualification.', 'Packaging operations, line clearance, batch records, labeling control and GMP.', 'Seek packaging trainee roles and learn line clearance and material reconciliation.', 'Indicative India range: approximately ₹2.5–7 LPA; plant and shift responsibilities vary.', 'Overlooking label reconciliation, mix-up prevention or line clearance.'),
('Supply Chain / Packaging / Warehouse', 'Warehouse Executive', 'warehouse-executive', 'Warehouse Executives receive, store and issue materials while maintaining inventory and handling controls.', 'Graduate or technical qualification; regulated warehouse experience is useful.', 'Inventory systems, FEFO, material status, temperature monitoring and safety.', 'Build inventory or warehouse experience and learn GDP/GMP storage expectations.', 'Indicative India range: approximately ₹2–6 LPA for early-career roles.', 'Ignoring quarantine status, expiry controls or storage-condition excursions.'),
('Hospital & Clinical', 'Hospital Pharmacist', 'hospital-pharmacist', 'Hospital Pharmacists dispense and manage medicines, support medication safety and counsel patients.', 'B.Pharm or Pharm.D with applicable state registration requirements.', 'Dispensing, medication review, inventory, patient communication and safety reporting.', 'Complete required registration and seek supervised hospital pharmacy experience.', 'Indicative India range: approximately ₹2.5–8 LPA; hospital, city and shift affect pay.', 'Applying without required registration or overlooking medication reconciliation.'),
('Hospital & Clinical', 'Nurse', 'nurse', 'Nurses provide patient care, monitor clinical status and coordinate treatment within their practice scope.', 'Recognized nursing qualification and current registration as required.', 'Patient assessment, clinical procedures, communication and documentation.', 'Complete supervised clinical training and maintain current professional credentials.', 'Indicative India range: approximately ₹2.5–8 LPA; specialty and shifts change compensation.', 'Applying without valid registration or understanding the unit and shift requirements.'),
('Hospital & Clinical', 'Lab Technician', 'lab-technician', 'Lab Technicians collect or process specimens and support reliable diagnostic testing.', 'DMLT, B.Sc MLT or an accepted equivalent credential.', 'Specimen handling, lab safety, quality controls and result documentation.', 'Build practical laboratory experience and maintain relevant credentials.', 'Indicative India range: approximately ₹2–6 LPA depending on location and specialty.', 'Ignoring sample identification, biosafety or quality-control procedures.'),
('Diagnostics', 'Medical Laboratory Technologist', 'medical-laboratory-technologist', 'Medical Laboratory Technologists perform and validate diagnostic laboratory tests.', 'B.Sc MLT or equivalent recognized qualification; role scope varies by state and employer.', 'Clinical laboratory methods, quality systems, specimen handling and instrumentation.', 'Gain clinical lab experience and demonstrate quality-control and biosafety practice.', 'Indicative India range: approximately ₹2.5–7 LPA, depending on specialization.', 'Overlooking result verification, quality controls or scope-of-practice limits.'),
('Diagnostics', 'Diagnostic Sales Executive', 'diagnostic-sales-executive', 'Diagnostic Sales Executives support laboratory or diagnostic product adoption with customers.', 'Life sciences, pharmacy or related degree; field roles may require travel.', 'Product understanding, customer communication, territory planning and ethics.', 'Build product knowledge and customer-facing experience in a regulated healthcare setting.', 'Indicative India range: approximately ₹3–9 LPA plus variable components where applicable.', 'Making unsupported clinical claims or failing to clarify incentive structures.'),
('Diagnostics', 'Pathology Technician', 'pathology-technician', 'Pathology Technicians prepare specimens and support testing workflows in diagnostic laboratories.', 'Relevant pathology or medical laboratory qualification.', 'Specimen processing, histology basics, biosafety and sample tracking.', 'Seek supervised lab placements and demonstrate careful specimen handling.', 'Indicative India range: approximately ₹2–6 LPA, varying by laboratory and specialty.', 'Ignoring chain of custody or specimen labeling.'),
('Medical Devices', 'Biomedical Engineer', 'biomedical-engineer', 'Biomedical Engineers support medical equipment selection, maintenance, safety and clinical use.', 'Biomedical, electronics or instrumentation engineering qualification.', 'Equipment troubleshooting, safety, calibration, documentation and user training.', 'Build hands-on hospital or device-service experience and learn applicable standards.', 'Indicative India range: approximately ₹3–10 LPA; product and service scope affect pay.', 'Overlooking patient safety, service records or escalation of equipment risks.'),
('Medical Devices', 'Clinical Specialist', 'clinical-specialist', 'Clinical Specialists support safe product use and provide technical education in clinical settings.', 'Relevant life science, nursing, pharmacy or biomedical qualification.', 'Clinical product knowledge, demonstrations, training and compliant communication.', 'Build therapy or device expertise and experience supporting healthcare teams.', 'Indicative India range: approximately ₹4–14 LPA; travel and specialization vary.', 'Confusing clinical support with prescribing or making unsupported product claims.'),
('Medical Devices', 'Quality Engineer', 'quality-engineer', 'Quality Engineers maintain device quality processes and investigate product or process issues.', 'Engineering or life sciences qualification; regulated-device experience is valuable.', 'Quality systems, risk management, CAPA, audits and documentation.', 'Start in quality assurance or manufacturing and learn medical device controls.', 'Indicative India range: approximately ₹4–13 LPA depending on product class and experience.', 'Applying pharma-only GMP assumptions without device-specific requirements.'),
('Healthcare IT', 'Healthcare Business Analyst', 'healthcare-business-analyst', 'Healthcare Business Analysts translate clinical or operational needs into system and process requirements.', 'Healthcare, life science, IT or business qualification; domain knowledge is valuable.', 'Requirements gathering, workflows, data, stakeholder communication and testing.', 'Build examples from clinical, hospital or health data projects and learn common workflows.', 'Indicative India range: approximately ₹4–14 LPA based on technical and domain scope.', 'Using ambiguous requirements or ignoring privacy and clinical workflow implications.'),
('Healthcare IT', 'Clinical Systems Analyst', 'clinical-systems-analyst', 'Clinical Systems Analysts support clinical software configuration, users and data workflows.', 'Life sciences, pharmacy, nursing, health informatics or IT qualification.', 'Clinical workflows, system configuration, user support, testing and documentation.', 'Gain application support or clinical operations experience and build system knowledge.', 'Indicative India range: approximately ₹4–13 LPA depending on platform and responsibility.', 'Making changes without validation, change control or user-impact assessment.'),
('Healthcare IT', 'Health Informatics Associate', 'health-informatics-associate', 'Health Informatics Associates help organize healthcare data and improve information workflows.', 'Health informatics, life sciences, public health, statistics or IT degree.', 'Data quality, health terminology, privacy, analytics and workflow mapping.', 'Build a portfolio with de-identified or public health datasets and applied projects.', 'Indicative India range: approximately ₹3–10 LPA; technical depth and sector vary.', 'Using identifiable patient information in portfolios or analyses without authorization.'),
('Commercial (MR, Sales, Marketing)', 'Medical Representative', 'medical-representative', 'Medical Representatives communicate approved product information to healthcare professionals.', 'Pharmacy, life sciences or related degree; field travel is common.', 'Product knowledge, ethical communication, territory planning and relationship skills.', 'Develop product communication skills and understand ethical promotion expectations.', 'Indicative India range: approximately ₹3–9 LPA plus potential variable pay; verify offer terms.', 'Making unapproved claims or failing to distinguish fixed pay from incentives.'),
('Commercial (MR, Sales, Marketing)', 'Product Executive', 'product-executive', 'Product Executives coordinate product plans, market insights and cross-functional brand activity.', 'Pharmacy, life sciences or business qualification; marketing experience is useful.', 'Market research, scientific accuracy, planning, communication and analytics.', 'Build experience in field sales, product support or healthcare marketing.', 'Indicative India range: approximately ₹4–12 LPA depending on portfolio and experience.', 'Using promotional material without scientific, regulatory or compliance review.'),
('Commercial (MR, Sales, Marketing)', 'Pharma Sales Manager', 'pharma-sales-manager', 'Pharma Sales Managers coach field teams, manage territories and deliver responsible commercial plans.', 'Relevant degree and demonstrated pharma sales leadership experience.', 'Team coaching, territory planning, ethical selling, forecasting and performance review.', 'Progress from representative or territory roles and demonstrate sustainable team development.', 'Indicative India range: approximately ₹8–22 LPA plus variable pay; targets and region matter.', 'Focusing on targets without compliance, team support or realistic territory planning.'),
('Biotech Research', 'Research Associate', 'biotech-research-associate', 'Biotech Research Associates perform laboratory research in areas such as molecular biology and cell science.', 'B.Sc/M.Sc or B.Tech/M.Tech Biotechnology, biology or related field.', 'Molecular biology, cell culture, experimental design, lab safety and reproducible records.', 'Use research projects, internships or thesis work to demonstrate hands-on methods.', 'Indicative India range: approximately ₹2.5–8 LPA; techniques, degree and organization affect pay.', 'Listing techniques without explaining experimental controls, outcomes or limitations.'),
('Biotech Research', 'Bioprocess Associate', 'bioprocess-associate', 'Bioprocess Associates support upstream or downstream production and process development for biologics.', 'Biotechnology, biochemistry, chemical engineering or related qualification.', 'Aseptic processing, bioreactors, process monitoring, safety and batch records.', 'Seek lab, pilot plant or manufacturing trainee experience in bioprocessing.', 'Indicative India range: approximately ₹3–9 LPA for early to mid career.', 'Overlooking contamination control, process parameters or batch documentation.'),
('Biotech Research', 'Molecular Biologist', 'molecular-biologist', 'Molecular Biologists study biological systems using nucleic acid, gene expression and molecular techniques.', 'M.Sc, M.Tech or relevant life science degree; research roles may prefer postgraduate study.', 'PCR, molecular assays, experimental design, data interpretation and reproducibility.', 'Build a focused research project and explain methods, controls and biological interpretation.', 'Indicative India range: approximately ₹3–10 LPA depending on research scope and experience.', 'Overinterpreting results or failing to discuss controls and reproducibility.')
on conflict (domain, role_category) do nothing;

comment on table public.jobs is 'Verified Indian life science, pharma and healthcare job postings; no sample vacancies are seeded.';
