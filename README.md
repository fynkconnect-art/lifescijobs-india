# PharmaPatrika

A server-rendered job board for life science, pharma and healthcare work in India. Only current jobs from explicitly confirmed official ATS feeds or jobs checked by an administrator can become public. Company records and editorial role guides are not vacancies.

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
If updating an existing project, run the current [`supabase/schema.sql`](./supabase/schema.sql) again to add the job-feed tables and columns.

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
4. Review employer and CSV submissions in the admin dashboard. Check **Verified against official source**, confirm its apply destination and no-fee declaration, then choose **Live / approve**. Approval sets the verification date. Jobs past their last-apply date or 45 days past verification are hidden by database policy and marked expired when an admin opens the dashboard.

Rejected, expired and pending jobs are not exposed as public listings. Reports appear in the admin stats. Job views and apply clicks are counted when the service-role key is configured.

## Automatic job feeds

The admin dashboard can connect an employer's public Lever, Ashby, Greenhouse, Workday, SmartRecruiters, verified SAP SuccessFactors, or Teamtailor RSS job board. First import the company list, then find the board identifier on the employer's official careers site and add it under **Automatic job feeds**. For Teamtailor, use the official `https://company-domain/jobs.rss` URL (or a verified `*.teamtailor.com` feed); custom domains must match the selected company's official website. Confirm that the board is official, choose its life-science domain, and enable fetching. A normal careers-page URL is not enough to configure a feed.

To identify likely boards from a company workbook, run `npx tsx scripts/discover-job-sources.ts <company-workbook.xlsx> --output job-source-discovery.csv`. The read-only discovery checks HTTPS careers URLs with a maximum concurrency of four, recognizes supported board URL patterns and several unsupported ATS platforms, and records candidates for administrator review. It does not activate feeds or write to Supabase; confirm every company-to-board match in the admin dashboard before enabling a feed.

Administrators can upload that discovery CSV under **Automatic job feeds** to add exact company matches for supported candidates in one batch. Imported feeds remain inactive and unconfirmed; review each board and domain in the dashboard and explicitly confirm it before fetching begins. Unsupported, ambiguous, and unmatched candidates are not activated.

The public GitHub repository runs [a scheduled workflow](./.github/workflows/fetch-jobs.yml) every five minutes and calls the protected fetch endpoint. GitHub may delay scheduled runs, so this is near-real-time polling, not an instant push from the employer's ATS. To avoid Workday rate limits, each poll fetches at most two Workday boards, prioritizing those fetched least recently; with 15 Workday feeds, each is revisited about every 40 minutes. Workday requests are concurrency-limited, retry one HTTP 429 when the server's `Retry-After` delay is short, and pause all Workday requests for an hour after a recent 429. To enable the workflow, add the deployed site's base URL as the `SITE_URL` Actions repository variable and the same `CRON_SECRET` used by the app as an Actions repository secret. Also set `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` in the app's deployment environment. The workflow can also be started manually from the GitHub Actions tab. This public repository's standard GitHub-hosted runner usage is free.

Feed jobs are accepted only when the ATS publication timestamp is recent in `Asia/Kolkata`, the location identifies India, and the listing has a secure application URL and description. Jobs posted today on an explicitly confirmed official board are published automatically and labeled **Official source**; older catch-up postings remain pending, and older feed listings expire. Employer and CSV submissions still require manual review, verification and no-fee confirmation. Repeated fetches do not overwrite existing job details.

For mixed-role company boards, job-domain filters use conservative title-based classification when a posting title clearly identifies its function; otherwise, the configured feed domain remains the fallback.

Only supported, explicitly configured public ATS boards are fetched. Greenhouse jobs are checked against the board's `first_published` value, while Workday jobs are accepted only when the public career-site API reports `Posted Today`. SAP SuccessFactors is currently limited to the verified CRO career hosts `careers.criver.com` and `careers.lambda-cro.com`; it reads their public India search results and official job details. Teamtailor feeds are parsed from RSS and accepted only with a recent publication date, an India location, a secure official job URL, and a description. The supplied company workbook contains career-page URLs but not confirmed ATS board identifiers for all 405 companies; use the discovery report to prepare candidates, then verify and configure supported boards. Arbitrary career pages are not treated as job feeds, and unsupported ATS providers are not fetched.

## Email alerts

Alerts are stored in Supabase and matching subscribers are emailed when an admin approves a job. Configure `RESEND_API_KEY`, `ALERTS_FROM_EMAIL` (a verified Resend sender), `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_SITE_URL` to enable delivery. If email delivery fails after approval, the listing stays live and the dashboard indicates that delivery needs attention; the server log contains the provider error. Signed unsubscribe links remove the subscriber’s email alerts.

## Included in this MVP

- SSR home, filtered job results with shareable query URLs, job details, company profiles and role guides
- Official apply links/email, WhatsApp sharing, reports, `JobPosting` JSON-LD, `sitemap.xml` and `robots.txt`
- Employer submissions, admin review/edit/approve/reject/expire workflow, company management, role guide management and CSV job import
- Scheduled Lever, Ashby, Greenhouse, Workday, SmartRecruiters, verified SuccessFactors, and Teamtailor RSS ingestion for configured official boards; same-day official-feed jobs auto-publish while employer and CSV submissions remain pending for human review
- Email-alert storage/delivery model, including signed unsubscribe links

## Not included in v1

- **WhatsApp alerts:** the alerts table includes optional phone and channel fields; add consent capture, a WhatsApp Business provider and delivery/unsubscribe handling around approval notifications.
- **Paid listings:** no checkout or billing code is present. Add plans, payments and entitlement checks around employer job creation.
- **Feed coverage:** only configured public Lever, Ashby, Greenhouse, Workday, SmartRecruiters, currently verified SuccessFactors, and Teamtailor RSS boards are supported. The workbook's company list and general career-page URLs do not reveal ATS board identifiers; an administrator must find each board key from the employer's official careers site and explicitly verify it in the admin dashboard. Companies without a configured supported board are not fetched. Arbitrary career-page scraping and ATS providers without a supported public listing source are intentionally not included.
- **Candidate accounts, CV storage, and in-app applications:** candidates can browse and apply directly through an official employer link or email.
- **Automated recurring expiry scheduler:** stale listings are hidden immediately by database policy and marked expired on admin dashboard access; enable a trusted Supabase scheduled job to call `expire_stale_jobs()` for periodic status updates if desired.
