alter table public.company_job_sources drop constraint if exists company_job_sources_provider_check;

alter table public.company_job_sources
  add constraint company_job_sources_provider_check
  check (provider in ('lever', 'ashby', 'greenhouse', 'workday', 'smartrecruiters', 'successfactors', 'teamtailor', 'cognizant'));