# PharmaPatrika

A server-rendered job board for life science, pharma and healthcare work in India. It intentionally starts with **no job listings**: employer and CSV submissions require administrator review, while eligible jobs from administrator-confirmed official feeds can publish automatically after validation. Company records and editorial role guides are not vacancies.

## Requirements and local setup

- Node.js 20+
- A Supabase project (Postgres and Supabase Auth)

1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from your Supabase project's Connect dialog. Existing projects can continue using `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. In the Supabase SQL editor, run [`supabase/schema.sql`](./supabase/schema.sql). This creates the tables, indexes, policies and starter role-guide records. No job rows are seeded.
3. Install and start the app:

   ```sh
   npm install
   npm run dev
   ```

4. Open `http://localhost:3000`.

The site can render empty states without Supabase credentials, but submitting, importing, authentication and persistent listings require a configured Supabase project.
If updating an existing project, run the current [`supabase/schema.sql`](./supabase/schema.sql) again to add the job-feed tables and columns. Run the updated schema before configuring Cognizant or a Workday search phrase; it adds the Cognizant provider and `company_job_sources.search_text`.

## Import companies

Put the supplied Excel or CSV file at `company-master.xlsx` (or pass another path). Each imported worksheet needs a header row with `Company Name`; the company metadata columns `Segment`, `Company Type`, `India Locations`, `Global HQ`, `Focus`, and `Website` are read when present. `Careers URL` and `Listed on Exchange` are also accepted.

Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the environment and run:

```sh
npm run seed:companies
# or
npm run seed:companies -- C:\path\to\companies.csv
# validate a workbook without writing to Supabase
npx tsx scripts/import-companies.ts "C:\path\to\companies.xlsx" --dry-run
```

The importer reads the company worksheets, skips README/summary tabs, and upserts by generated company slug. It imports official career URLs as company metadata only; it does not treat them as job feeds. Keep the service-role key private and never expose it as a `NEXT_PUBLIC_` variable. Companies can also be added in the admin dashboard.

## Import and approve jobs

Download or copy [`templates/jobs-import-template.csv`](./templates/jobs-import-template.csv), then fill one job per row. Use `|` between multiple values in `responsibilities`, `skills`, and `education`; use `yes` in `no_fee_charged`. `company_name` must match an imported company name. Imports are always **pending and unverified**.

Employer submissions are available at `/post-job`; a candidate-fee declaration and official application URL or email are mandatory. New employer accounts can be requested at `/admin/login?mode=signup`. They cannot approve or publish jobs.

For admin access:

1. Create an account and confirm its email.
2. Promote the account using the Supabase SQL editor:

   ```sql
   update public.user_profiles
   set role = 'admin'
   where id = (select id from auth.users where email = 'admin@example.com');
   ```

3. Set `SUPABASE_SERVICE_ROLE_KEY` for view/apply statistics and company imports; sign in at `/admin/login`.
4. Review the official source for each pending job. Check **Verified against official source**, confirm its apply destination and no-fee declaration, then choose **Live / approve**. Approval sets the verification date. Jobs past their last-apply date or 45 days past verification are hidden by database policy and marked expired when an admin opens the dashboard.

Rejected, expired and pending jobs are not exposed as public listings. Reports appear in the admin stats. Job views and apply clicks are counted when the service-role key is configured.

## Automatic job feeds

The admin dashboard can connect an employer's public Lever, Ashby, Greenhouse, Workday, SmartRecruiters, verified SAP SuccessFactors board, or the supported Cognizant India RSS feed. First import the company list, then add the official board identifier under **Automatic job feeds**. Confirm that the board is official and enable scheduled fetching. A normal careers-page URL is not enough to configure a feed. Workday boards on both `myworkdayjobs.com` and `myworkdaysite.com` are supported; for Parexel, use `wd1.myworkdaysite.com/parexel/Parexel_External_Careers`. Workday supports an optional per-board search phrase to narrow large boards before pagination. If the phrase is an exact India city, the job's listed location must also match; for Accenture, use `Bengaluru` (Bangalore is accepted as an alias).

The public GitHub repository runs [a scheduled workflow](./.github/workflows/fetch-jobs.yml) every five minutes and calls the protected fetch endpoint for non-Workday feeds. It fetches Workday listings from the GitHub runner and submits them to a separate protected import endpoint; the Supabase service-role key remains only in the app's deployment environment. GitHub may delay scheduled runs, so this is near-real-time polling, not an instant push from the employer's ATS. To limit upstream requests, at most two Workday boards are checked per run, selected by oldest recorded attempt; with 16 active Workday boards, each is checked about every 40 minutes. To enable the workflow, add the deployed site's base URL as the `SITE_URL` Actions repository variable and the same `CRON_SECRET` used by the app as an Actions repository secret. Also set `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` in the app's deployment environment. The workflow can also be started manually from the GitHub Actions tab. This public repository's standard GitHub-hosted runner usage is free.

Feed jobs are accepted only when the ATS publication timestamp is recent in `Asia/Kolkata`, the location identifies India, and the listing has a secure application URL and description. Under the admin-confirmed official-feed policy, eligible jobs are marked verified, fee-free, and live automatically. Repeated fetches preserve listing content and refresh publication status only for jobs still present in the official feed; rejected jobs are never republished. Employer and CSV submissions remain pending for administrator review.

Only supported, explicitly configured public ATS boards are fetched. Greenhouse jobs are checked against the board's `first_published` value, while Workday jobs are accepted only when the public career-site API reports a recent posting and are bounded by a safe result cap. Cognizant uses its official India RSS feed; only recent India listings with life-sciences or healthcare terms in the title and an official India job URL are accepted, and their domain is classified from the title. SAP SuccessFactors is currently limited to the verified CRO career hosts `careers.criver.com` and `careers.lambda-cro.com`; it reads their public India search results and official job details. The supplied company workbook does not include verified ATS identifiers for all 405 companies, so remaining connections must be identified and added by an administrator. This deliberately does not scrape arbitrary career pages or search results. Other ATS providers without a supported, verified public job API are not fetched.

## Email alerts

Alerts are stored in Supabase and matching subscribers are emailed when an admin approves a job. Configure `RESEND_API_KEY`, `ALERTS_FROM_EMAIL` (a verified Resend sender), `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_SITE_URL` to enable delivery. If email delivery fails after approval, the listing stays live and the dashboard indicates that delivery needs attention; the server log contains the provider error. Signed unsubscribe links remove the subscriber’s email alerts.

## Included in this MVP

- SSR home, filtered job results with shareable query URLs, job details, company profiles and role guides
- Official apply links/email, WhatsApp sharing, reports, `JobPosting` JSON-LD, `sitemap.xml` and `robots.txt`
- Employer submissions, admin review/edit/approve/reject/expire workflow, company management, role guide management and CSV job import
- Scheduled Lever, Ashby, Greenhouse, Workday, SmartRecruiters, SAP SuccessFactors, and Cognizant ingestion for configured official feeds; eligible feed jobs publish automatically, while employer and CSV submissions remain pending for human review
- Email-alert storage/delivery model, including signed unsubscribe links

## Not included in v1

- **WhatsApp alerts:** the alerts table includes optional phone and channel fields; add consent capture, a WhatsApp Business provider and delivery/unsubscribe handling around approval notifications.
- **Paid listings:** no checkout or billing code is present. Add plans, payments and entitlement checks around employer job creation.
- **Feed coverage:** only configured public Lever, Ashby, Greenhouse, Workday, SmartRecruiters, verified SAP SuccessFactors boards, and the supported Cognizant India RSS feed are supported. The workbook's company list and general career-page URLs do not reveal ATS board identifiers; an administrator must find each board key from the employer's official careers site and explicitly verify it in the admin dashboard. Companies without a configured supported feed are not fetched. Arbitrary career-page scraping and ATS providers without a supported public endpoint are intentionally not included.
- **Candidate accounts, CV storage, and in-app applications:** candidates can browse and apply directly through an official employer link or email.
- **Automated recurring expiry scheduler:** stale listings are hidden immediately by database policy and marked expired on admin dashboard access; enable a trusted Supabase scheduled job to call `expire_stale_jobs()` for periodic status updates if desired.
