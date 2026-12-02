import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchTodayJobs } from "../lib/job-feeds";
import { parseSuccessFactorsBoardKey } from "../lib/successfactors-url";
import { fetchWorkdayJobs } from "../scripts/fetch-workday-feeds.mjs";

type InsertedJob = {
  source_id: string;
  external_id: string;
  posted_date: string;
  description: string;
  status: string;
  verified: boolean;
  no_fee_declared: boolean;
  last_verified_date: string;
  title: string;
  city: string | null;
  state: string | null;
  domain: string;
  apply_url: string;
};

type ExistingJob = {
  source_id: string;
  external_id: string;
  source: string;
  posted_date: string;
  status: string;
  verified: boolean;
  no_fee_declared: boolean;
  last_verified_date: string | null;
};

function fakeSupabase(
  sources: object[],
  existingJobs: ExistingJob[] = [],
  options: { missingSearchTextColumn?: boolean } = {},
) {
  const inserted: InsertedJob[] = [];
  const client = {
    from(table: string) {
      if (table === "company_job_sources") {
        return {
          select(columns?: string) {
            return {
              eq() {
                return {
                  eq: async () => options.missingSearchTextColumn && columns?.includes("search_text")
                    ? { data: null, error: { code: "42703", message: 'column "search_text" does not exist' } }
                    : { data: sources, error: null },
                };
              },
            };
          },
          update() {
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      return {
        upsert(rows: InsertedJob[]) {
          const newRows = rows.filter((row) => !existingJobs.some(
            (job) => job.source_id === row.source_id && job.external_id === row.external_id,
          ));
          inserted.push(...newRows);
          return {
            select: async () => ({ data: newRows.map((_, index) => ({ id: String(index) })), error: null }),
          };
        },
        update(values: Partial<ExistingJob>) {
          return {
            eq: (_sourceIdColumn: string, sourceId: string) => ({
              eq: (_sourceColumn: string, source: string) => ({
                in: (_externalIdColumn: string, externalIds: string[]) => ({
                  neq: (_statusColumn: string, excludedStatus: string) => {
                    for (const job of existingJobs) {
                      if (job.source_id === sourceId
                          && job.source === source
                          && externalIds.includes(job.external_id)
                          && job.status !== excludedStatus) {
                        Object.assign(job, values);
                      }
                    }
                    return Promise.resolve({ error: null });
                  },
                }),
              }),
            }),
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, inserted, existingJobs };
}

function indiaDateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function greenhouseSource() {
  return {
    id: "source-id",
    company_id: "company-id",
    provider: "greenhouse" as const,
    board_key: "example",
    domain: "Biotechnology",
    role_category: null,
    companies: [{ slug: "example-company" }],
  };
}

function workdaySource() {
  return {
    ...greenhouseSource(),
    provider: "workday" as const,
    board_key: "example.wd1.myworkdayjobs.com/External",
    search_text: null,
  };
}

function parexelSource() {
  return {
    ...workdaySource(),
    board_key: "wd1.myworkdaysite.com/parexel/Parexel_External_Careers",
    domain: "Clinical Data Management & Biostatistics",
  };
}

function cognizantSource() {
  return {
    ...greenhouseSource(),
    provider: "cognizant" as const,
    board_key: "india-en",
    domain: "Hospital & Clinical",
  };
}

function smartRecruitersSource() {
  return {
    ...greenhouseSource(),
    provider: "smartrecruiters" as const,
    board_key: "EVERSANA1",
  };
}

function successFactorsSource() {
  return {
    ...greenhouseSource(),
    provider: "successfactors" as const,
    board_key: "careers.criver.com",
  };
}

test("SuccessFactors accepts only verified CRO career hosts", () => {
  assert.deepEqual(parseSuccessFactorsBoardKey("careers.criver.com"), {
    host: "careers.criver.com",
    path: "",
  });
  assert.throws(() => parseSuccessFactorsBoardKey("127.0.0.1"));
  assert.throws(() => parseSuccessFactorsBoardKey("careers.criver.com.evil.example"));
});

test("SuccessFactors paginates India listings and imports official details", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const todayText = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date());
  const searchOffsets: string[] = [];
  globalThis.fetch = (async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/search/") {
      searchOffsets.push(url.searchParams.get("startrow") || "");
      const offset = Number(url.searchParams.get("startrow"));
      const rows = offset === 0
        ? Array.from({ length: 10 }, (_, index) =>
          `<tr class="data-row"><td><a class="jobTitle-link" href="/job/Old-Job/${index + 1}/">Old Job</a></td><td><span class="jobLocation">Pune, IN</span></td><td><span class="jobDate">Jan 1, 2020</span></td></tr>`,
        ).join("")
        : `<tr class="data-row"><td><a class="jobTitle-link" href="/job/Clinical-Research-Associate/1011/">Clinical Research Associate</a></td><td><span class="jobLocation">Bangalore, IN</span></td><td><span class="jobDate">${todayText}</span></td></tr>`;
      const range = offset === 0 ? "1 – 10" : "11 – 11";
      return new Response(`<div>Results ${range} of 11</div><table>${rows}</table>`, { status: 200 });
    }
    return new Response(`
      <div class="jobDisplayShell">
        <meta itemprop="streetAddress" content="Bangalore, IN">
        <meta itemprop="datePosted" content="${new Date().toISOString()}">
        <a href="/talentcommunity/apply/1011/?locale=en_US">Apply now</a>
        <span class="jobdescription"><p>Review clinical trials &amp; safety data.</p></span>
      </div>`, { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([successFactorsSource()]);

  const result = await fetchTodayJobs(client);

  assert.deepEqual(searchOffsets, ["0", "10"]);
  assert.equal(result.added, 1);
  assert.equal(inserted[0].title, "Clinical Research Associate");
  assert.equal(inserted[0].description, "Review clinical trials & safety data.");
  assert.equal(inserted[0].city, "Bengaluru");
  assert.equal(inserted[0].state, "Karnataka");
  assert.equal(inserted[0].apply_url, "https://careers.criver.com/talentcommunity/apply/1011/?locale=en_US");
  assert.equal(inserted[0].posted_date, indiaDateKey(new Date()));
});

function greenhouseResponse(firstPublished: string) {
  const now = new Date().toISOString();
  return async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      return new Response(JSON.stringify({
        jobs: [{
          id: 123,
          title: "Clinical Scientist",
          updated_at: now,
          location: { name: "Hyderabad, India" },
          absolute_url: "https://boards.greenhouse.io/example/jobs/123",
        }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: 123,
      title: "Clinical Scientist",
      first_published: firstPublished,
      location: { name: "Hyderabad, India" },
      absolute_url: "https://boards.greenhouse.io/example/jobs/123",
      content: "&amp;lt;p&amp;gt;Develop clinical protocols&amp;lt;/p&amp;gt;",
    }), { status: 200 });
  };
}

test("Greenhouse imports recent jobs with clean descriptions", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = greenhouseResponse(new Date().toISOString()) as typeof fetch;
  const { client, inserted } = fakeSupabase([greenhouseSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].title, "Clinical Scientist");
  assert.equal(inserted[0].description, "Develop clinical protocols");
  assert.equal(inserted[0].status, "live");
  assert.equal(inserted[0].verified, true);
  assert.equal(inserted[0].no_fee_declared, true);
  assert.equal(inserted[0].last_verified_date, indiaDateKey(new Date()));
});

test("existing feed imports continue before the search_text schema update", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalConsoleWarn = console.warn;
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.warn = originalConsoleWarn;
  });
  console.warn = () => {};
  globalThis.fetch = greenhouseResponse(new Date().toISOString()) as typeof fetch;
  const { client, inserted } = fakeSupabase([greenhouseSource()], [], { missingSearchTextColumn: true });

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted.length, 1);
});

test("revalidates and publishes a current duplicate from an official feed", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = greenhouseResponse(new Date().toISOString()) as typeof fetch;
  const existingJob: ExistingJob = {
    source_id: "source-id",
    external_id: "123",
    source: "feed",
    posted_date: "2026-11-30",
    status: "pending",
    verified: false,
    no_fee_declared: false,
    last_verified_date: null,
  };
  const { client, inserted, existingJobs } = fakeSupabase([greenhouseSource()], [existingJob]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 0);
  assert.equal(inserted.length, 0);
  assert.equal(existingJobs[0].status, "live");
  assert.equal(existingJobs[0].verified, true);
  assert.equal(existingJobs[0].no_fee_declared, true);
  assert.equal(existingJobs[0].posted_date, indiaDateKey(new Date()));
  assert.equal(existingJobs[0].last_verified_date, indiaDateKey(new Date()));
});

test("does not republish a rejected job from an official feed", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = greenhouseResponse(new Date().toISOString()) as typeof fetch;
  const existingJob: ExistingJob = {
    source_id: "source-id",
    external_id: "123",
    source: "feed",
    posted_date: "2026-11-30",
    status: "rejected",
    verified: false,
    no_fee_declared: false,
    last_verified_date: null,
  };
  const { client, existingJobs } = fakeSupabase([greenhouseSource()], [existingJob]);

  await fetchTodayJobs(client);

  assert.equal(existingJobs[0].status, "rejected");
  assert.equal(existingJobs[0].verified, false);
  assert.equal(existingJobs[0].no_fee_declared, false);
  assert.equal(existingJobs[0].posted_date, "2026-11-30");
  assert.equal(existingJobs[0].last_verified_date, null);
});

test("Greenhouse catches up recent jobs published before today's poll", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const published = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  globalThis.fetch = greenhouseResponse(published.toISOString()) as typeof fetch;
  const { client, inserted } = fakeSupabase([greenhouseSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted[0].posted_date, indiaDateKey(published));
});

test("Greenhouse excludes jobs outside the seven-day catch-up window", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const published = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  globalThis.fetch = greenhouseResponse(published.toISOString()) as typeof fetch;
  const { client, inserted } = fakeSupabase([greenhouseSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 0);
  assert.equal(inserted.length, 0);
});

test("GitHub Workday fetcher applies India facets and returns official job details", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as {
        appliedFacets: Record<string, string[]>;
      };
      if (!Object.keys(request.appliedFacets).length) {
        return new Response(JSON.stringify({
          total: 2000,
          jobPostings: [],
          facets: [{
            facetParameter: "locationMainGroup",
            values: [{
              facetParameter: "locationCountry",
              values: [{ descriptor: "India", id: "india-id" }],
            }],
          }],
        }), { status: 200 });
      }
      assert.deepEqual(request.appliedFacets, { locationCountry: ["india-id"] });
      return new Response(JSON.stringify({
        total: 1,
        jobPostings: [{
          title: "Clinical Data Engineer",
          externalPath: "/job/India---Hyderabad/Clinical-Data-Engineer_R123",
          locationsText: "Hyderabad, Telangana, India",
          postedOn: "Posted Today",
        }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Clinical Data Engineer",
        jobReqId: "R123",
        location: "Hyderabad, Telangana, India",
        postedOn: "Posted Today",
        jobDescription: "<p>Support clinical data operations</p>",
        externalUrl: "https://example.wd1.myworkdayjobs.com/recruiting/example/External/job/India---Hyderabad/Clinical-Data-Engineer_R123",
      },
    }), { status: 200 });
  }) as typeof fetch;

  const jobs = await fetchWorkdayJobs(workdaySource(), "2026-12-02");

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, "R123");
  assert.equal(jobs[0].applyUrl, "https://example.wd1.myworkdayjobs.com/recruiting/example/External/job/India---Hyderabad/Clinical-Data-Engineer_R123");
});

test("GitHub Workday fetcher rejects job paths outside the official board", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async (input) => {
    if (String(input).endsWith("/jobs")) {
      return new Response(JSON.stringify({
        total: 1,
        jobPostings: [{
          title: "Clinical Data Engineer",
          externalPath: "https://example.com/job/Clinical-Data-Engineer_R123",
          locationsText: "Hyderabad, Telangana, India",
          postedOn: "Posted Today",
        }],
        facets: [],
      }), { status: 200 });
    }
    assert.fail("Fetcher must reject the external path before requesting job details");
  }) as typeof fetch;

  await assert.rejects(
    fetchWorkdayJobs(workdaySource(), "2026-12-02"),
    /outside the official board/,
  );
});

test("Workday paginates and catches up postings from earlier in the week", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      assert.equal(init?.method, "POST");
      const request = JSON.parse(String(init?.body)) as { offset: number };
      if (request.offset === 0) {
        return new Response(JSON.stringify({
          total: 21,
          jobPostings: Array.from({ length: 20 }, (_, index) => ({
            title: index === 0 ? "Clinical Data Associate" : `Old job ${index}`,
            externalPath: index === 0 ? "/job/Hyderabad/Clinical-Data-Associate_R123" : `/job/Old_${index}`,
            locationsText: "India",
            postedOn: index === 0 ? "Posted 3 Days Ago" : "Posted 30 Days Ago",
          })),
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        total: 21,
        jobPostings: [{
          title: "Old job 20",
          externalPath: "/job/Old_20",
          locationsText: "Hyderabad, Telangana, India",
          postedOn: "Posted 30 Days Ago",
        }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Clinical Data Associate",
        jobReqId: "R123",
        location: "Hyderabad, Telangana, India",
        postedOn: "Posted 3 Days Ago",
        jobDescription: "<p>Analyze clinical trial data</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted[0].posted_date, indiaDateKey(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)));
  assert.equal(inserted[0].description, "Analyze clinical trial data");
  assert.equal(inserted[0].apply_url, "https://example.wd1.myworkdayjobs.com/job/Hyderabad/Clinical-Data-Associate_R123");
});

test("Workday applies a city search and excludes postings listed in another city", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const searchTexts: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as { searchText: string };
      searchTexts.push(request.searchText);
      return new Response(JSON.stringify({
        total: 2,
        jobPostings: [
          {
            title: "Clinical Trial Assistant",
            externalPath: "/job/Bengaluru/Clinical-Trial-Assistant_R124",
            locationsText: "Bengaluru, Karnataka, India",
            postedOn: "Posted Today",
          },
          {
            title: "Clinical Data Associate",
            externalPath: "/job/Hyderabad/Clinical-Data-Associate_R125",
            locationsText: "Hyderabad, Telangana, India",
            postedOn: "Posted Today",
          },
        ],
        facets: [],
      }), { status: 200 });
    }
    if (url.endsWith("_R125")) {
      return new Response(JSON.stringify({
        jobPostingInfo: {
          title: "Clinical Data Associate",
          jobReqId: "R125",
          location: "Hyderabad, Telangana, India",
          postedOn: "Posted Today",
          jobDescription: "<p>Analyze clinical trial data</p>",
        },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Clinical Trial Assistant",
        jobReqId: "R124",
        location: "Bengaluru, Karnataka, India",
        postedOn: "Posted Today",
        jobDescription: "<p>Support clinical trial teams</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const source = { ...workdaySource(), search_text: "Bengaluru" };
  const { client, inserted } = fakeSupabase([source]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(result.results[0].fetched, 2);
  assert.equal(result.results[0].skipped, 1);
  assert.deepEqual(searchTexts, ["Bengaluru"]);
  assert.equal(inserted[0].city, "Bengaluru");
});

test("Parexel WorkdaySite board imports official India jobs and apply URLs", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const requestedSearchTexts: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as { searchText: string };
      requestedSearchTexts.push(request.searchText);
      return new Response(JSON.stringify({
        total: 1,
        jobPostings: [{
          title: "Intern Clinical Data Engineer",
          externalPath: "/job/India---Hyderabad/Intern-Clinical-Data-Engineer_R0000048315-2",
          locationsText: "India - Hyderabad",
          postedOn: "Posted Today",
        }],
        facets: [],
      }), { status: 200 });
    }
    assert.equal(
      `${url.hostname}${url.pathname}`,
      "wd1.myworkdaysite.com/wday/cxs/parexel/Parexel_External_Careers/job/India---Hyderabad/Intern-Clinical-Data-Engineer_R0000048315-2",
    );
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Intern Clinical Data Engineer",
        jobReqId: "R0000048315",
        location: "India - Hyderabad",
        postedOn: "Posted Today",
        externalUrl: "https://wd1.myworkdaysite.com/recruiting/parexel/Parexel_External_Careers/job/India---Hyderabad/Intern-Clinical-Data-Engineer_R0000048315-2",
        jobDescription: "<p>Support clinical data research and study quality.</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([parexelSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.deepEqual(requestedSearchTexts, ["", "India"]);
  assert.equal(inserted[0].title, "Intern Clinical Data Engineer");
  assert.equal(inserted[0].city, "Hyderabad");
  assert.equal(inserted[0].apply_url, "https://wd1.myworkdaysite.com/recruiting/parexel/Parexel_External_Careers/job/India---Hyderabad/Intern-Clinical-Data-Engineer_R0000048315-2");
});

test("Workday refuses a configured search that still exceeds the safe result cap", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  });
  console.error = () => {};
  const searchTexts: string[] = [];
  globalThis.fetch = (async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { searchText: string };
    searchTexts.push(request.searchText);
    return new Response(JSON.stringify({ total: 2000, jobPostings: [], facets: [] }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([{ ...workdaySource(), search_text: "Bengaluru" }]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 0);
  assert.deepEqual(searchTexts, ["Bengaluru"]);
  assert.equal(inserted.length, 0);
  assert.match(result.results[0].error || "", /did not narrow the board below the safe result cap/);
});

test("Cognizant imports only recent India life-sciences and healthcare listings", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const currentDate = new Date().toISOString();
  const staleDate = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  const xmlJob = (
    id: string,
    title: string,
    date: string,
    country: string,
    url: string,
    city = "Mumbai",
    state = "Maharashtra",
  ) => `<job><title>${title}</title><date>${date}</date><requisitionid>${id}</requisitionid><url>${url}</url><city>${city}</city><state>${state}</state><country>${country}</country><description><![CDATA[<p>Review clinical safety records</p>]]></description><jobtype>Full time</jobtype></job>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><source><publisher>Cognizant</publisher><publisherUrl>https://www.cognizant.com/</publisherUrl>
    ${xmlJob("PV-100", "Pharmacovigilance Associate", currentDate, "India", "https://careers.cognizant.com/india-en/jobs/PV-100")}
    ${xmlJob("IT-200", "Software Engineer", currentDate, "India", "https://careers.cognizant.com/india-en/jobs/IT-200")}
    ${xmlJob("PV-300", "Drug Safety Specialist", staleDate, "India", "https://careers.cognizant.com/india-en/jobs/PV-300")}
    ${xmlJob("PV-400", "Pharmacovigilance Associate", currentDate, "Poland", "https://careers.cognizant.com/india-en/jobs/PV-400")}
    ${xmlJob("PV-500", "Drug Safety Associate", currentDate, "India", "https://other.example/jobs/PV-500")}
  </source>`;
  globalThis.fetch = (async (input) => {
    assert.equal(String(input), "https://careers.cognizant.com/india-en/jobs/xml/?rss=true");
    return new Response(xml, { status: 200, headers: { "Content-Type": "application/xml" } });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([cognizantSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(result.results[0].fetched, 1);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].external_id, "PV-100");
  assert.equal(inserted[0].domain, "Pharmacovigilance / Drug Safety");
  assert.equal(inserted[0].city, "Mumbai");
  assert.equal(inserted[0].description, "Review clinical safety records");
  assert.equal(inserted[0].apply_url, "https://careers.cognizant.com/india-en/jobs/PV-100");
});

test("Workday skips an inaccessible job detail and imports other accessible postings", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      return new Response(JSON.stringify({
        total: 2,
        jobPostings: [
          {
            title: "Clinical Data Associate",
            externalPath: "/job/Hyderabad/Clinical-Data-Associate_R123",
            locationsText: "Hyderabad, Telangana, India",
            postedOn: "Posted Today",
          },
          {
            title: "Clinical Trial Assistant",
            externalPath: "/job/Bengaluru/Clinical-Trial-Assistant_R124",
            locationsText: "Bengaluru, Karnataka, India",
            postedOn: "Posted Today",
          },
        ],
      }), { status: 200 });
    }
    if (url.endsWith("_R123")) return new Response("Forbidden", { status: 403 });
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Clinical Trial Assistant",
        jobReqId: "R124",
        location: "Bengaluru, Karnataka, India",
        postedOn: "Posted Today",
        jobDescription: "<p>Support clinical trial teams</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.results[0].error, undefined);
  assert.equal(result.results[0].fetched, 2);
  assert.equal(result.results[0].skipped, 1);
  assert.equal(result.added, 1);
  assert.equal(inserted[0].title, "Clinical Trial Assistant");
});

test("Workday limits concurrent requests and retries a rate-limited request", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  let activeRequests = 0;
  let maxConcurrentRequests = 0;
  let rateLimitedOnce = false;
  globalThis.fetch = (async (input) => {
    activeRequests++;
    maxConcurrentRequests = Math.max(maxConcurrentRequests, activeRequests);
    await new Promise((resolve) => setTimeout(resolve, 1));
    activeRequests--;

    const url = new URL(String(input));
    if (url.pathname.endsWith("/jobs")) {
      if (url.hostname.startsWith("example.") && !rateLimitedOnce) {
        rateLimitedOnce = true;
        return new Response("Rate limited", { status: 429, headers: { "Retry-After": "0" } });
      }
      return new Response(JSON.stringify({
        total: 0,
        jobPostings: [],
        facets: [{ facetParameter: "locations", values: [{ id: "india", descriptor: "India" }] }],
      }), { status: 200 });
    }
    assert.fail(`Unexpected Workday request: ${url}`);
  }) as typeof fetch;
  const secondSource = {
    ...workdaySource(),
    id: "second-workday-source",
    board_key: "second.wd1.myworkdayjobs.com/External",
  };
  const { client } = fakeSupabase([workdaySource(), secondSource]);

  const result = await fetchTodayJobs(client);

  assert.equal(rateLimitedOnce, true);
  assert.ok(maxConcurrentRequests > 1);
  assert.ok(maxConcurrentRequests <= 3);
  assert.equal(result.results.length, 2);
  assert.ok(result.results.every((source) => !source.error));
});

test("Workday rotates the two oldest feeds and reports deferred feeds", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const attemptedHosts = new Set<string>();
  globalThis.fetch = (async (input) => {
    const url = new URL(String(input));
    if (url.hostname === "boards-api.greenhouse.io") {
      return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    }
    attemptedHosts.add(url.hostname);
    return new Response(JSON.stringify({
      total: 0,
      jobPostings: [],
      facets: [{ facetParameter: "locations", values: [{ id: "india", descriptor: "India" }] }],
    }), { status: 200 });
  }) as typeof fetch;
  const sources = [
    { ...workdaySource(), id: "newest", board_key: "newest.wd1.myworkdayjobs.com/External", last_fetched_at: "2025-01-03T00:00:00.000Z" },
    { ...workdaySource(), id: "middle", board_key: "middle.wd1.myworkdayjobs.com/External", last_fetched_at: "2025-01-02T00:00:00.000Z" },
    { ...workdaySource(), id: "oldest", board_key: "oldest.wd1.myworkdayjobs.com/External", last_fetched_at: "2025-01-01T00:00:00.000Z" },
    { ...workdaySource(), id: "never-run", board_key: "never-run.wd1.myworkdayjobs.com/External", last_fetched_at: null },
    greenhouseSource(),
  ];
  const { client } = fakeSupabase(sources);

  const result = await fetchTodayJobs(client);

  assert.deepEqual([...attemptedHosts].sort(), [
    "never-run.wd1.myworkdayjobs.com",
    "oldest.wd1.myworkdayjobs.com",
  ]);
  assert.equal(result.sources, 3);
  assert.equal(result.deferred, 2);
  assert.equal(result.results.length, 3);
});

test("Workday applies its India country facet before paginating", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const indiaFacetId = "india-country-id";
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as {
        offset: number;
        appliedFacets: Record<string, string[]>;
      };
      if (!Object.keys(request.appliedFacets).length) {
        return new Response(JSON.stringify({
          total: 2000,
          jobPostings: [],
          facets: [{
            facetParameter: "locationMainGroup",
            values: [{
              facetParameter: "locationCountry",
              descriptor: "Country",
              values: [{ descriptor: "India", id: indiaFacetId }],
            }],
          }],
        }), { status: 200 });
      }
      assert.deepEqual(request.appliedFacets, { locationCountry: [indiaFacetId] });
      if (request.offset === 0) {
        return new Response(JSON.stringify({
          total: 1,
          jobPostings: [{
            title: "Clinical Data Associate",
            externalPath: "/job/Hyderabad/Clinical-Data-Associate_R123",
            locationsText: "Hyderabad, Telangana, India",
            postedOn: "Posted Today",
          }],
        }), { status: 200 });
      }
      assert.fail(`Unexpected Workday offset ${request.offset}`);
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Clinical Data Associate",
        jobReqId: "R123",
        location: "Hyderabad, Telangana, India",
        postedOn: "Posted Today",
        jobDescription: "<p>Analyze clinical trial data</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].title, "Clinical Data Associate");
});

test("Workday filters by all India locations when no country facet exists", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const indiaLocationIds = ["hyderabad-id", "bangalore-id"];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as {
        offset: number;
        appliedFacets: Record<string, string[]>;
      };
      if (!Object.keys(request.appliedFacets).length) {
        return new Response(JSON.stringify({
          total: 500,
          jobPostings: [],
          facets: [{
            facetParameter: "locationMainGroup",
            values: [{
              facetParameter: "locations",
              descriptor: "Locations",
              values: [
                { descriptor: "Hyderabad, Telangana, India", id: indiaLocationIds[0] },
                { descriptor: "Bengaluru, Karnataka, India", id: indiaLocationIds[1] },
                { descriptor: "Chicago, Illinois, United States", id: "us-location-id" },
              ],
            }],
          }],
        }), { status: 200 });
      }
      assert.deepEqual(request.appliedFacets, { locations: indiaLocationIds });
      return new Response(JSON.stringify({
        total: 1,
        jobPostings: [{
          title: "Clinical Trial Assistant",
          externalPath: "/job/Hyderabad/Clinical-Trial-Assistant_R124",
          locationsText: "Hyderabad, Telangana, India",
          postedOn: "Posted Today",
        }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Clinical Trial Assistant",
        jobReqId: "R124",
        location: "Hyderabad, Telangana, India",
        postedOn: "Posted Today",
        jobDescription: "<p>Support clinical trial teams</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].title, "Clinical Trial Assistant");
});

test("Workday searches India when the board has no usable location facets", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const searchTexts: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as { searchText: string; offset: number };
      searchTexts.push(request.searchText);
      if (!request.searchText) {
        return new Response(JSON.stringify({ total: 1607, jobPostings: [], facets: [] }), { status: 200 });
      }
      assert.equal(request.searchText, "India");
      return new Response(JSON.stringify({
        total: 1,
        jobPostings: [{
          title: "Laboratory Assistant",
          externalPath: "/job/Bengaluru/Laboratory-Assistant_R125",
          locationsText: "Bengaluru, India",
          postedOn: "Posted Today",
        }],
        facets: [],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "Laboratory Assistant",
        jobReqId: "R125",
        location: "Bengaluru, India",
        postedOn: "Posted Today",
        jobDescription: "<p>Support laboratory testing</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.deepEqual(searchTexts, ["", "India"]);
  assert.equal(inserted[0].title, "Laboratory Assistant");
});

test("Workday refuses an unfiltered board capped at two thousand results", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async (input, init) => {
    if (String(input).endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as { searchText: string };
      return new Response(JSON.stringify({
        total: 2000,
        jobPostings: [],
        facets: [],
        searchText: request.searchText,
      }), { status: 200 });
    }
    assert.fail("An unfiltered Workday board must not fetch job details");
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.match(result.results[0].error || "", /could not be narrowed to India/);
  assert.equal(inserted.length, 0);
});

test("fetches more than twenty configured official feeds", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async () => new Response("[]", { status: 200 })) as typeof fetch;
  const sources = Array.from({ length: 21 }, (_, index) => ({
    ...greenhouseSource(),
    id: `source-${index}`,
    provider: "lever" as const,
    board_key: `board-${index}`,
  }));
  const { client } = fakeSupabase(sources);

  const result = await fetchTodayJobs(client);

  assert.equal(result.sources, 21);
  assert.equal(result.results.length, 21);
});

test("SmartRecruiters paginates and uses the public posting details", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const now = new Date().toISOString();
  const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  globalThis.fetch = (async (input) => {
    const url = String(input);
    if (url.endsWith("limit=100&offset=0")) {
      return new Response(JSON.stringify({
        totalFound: 101,
        content: Array.from({ length: 100 }, (_, index) => ({
          id: `old-${index}`,
          name: "Old job",
          releasedDate: oldDate,
        })),
      }), { status: 200 });
    }
    if (url.endsWith("limit=100&offset=100")) {
      return new Response(JSON.stringify({
        totalFound: 101,
        content: [{
          id: "sr-123",
          name: "Drug Safety Associate",
          releasedDate: now,
          location: { fullLocation: "Hyderabad, India" },
        }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: "sr-123",
      name: "Drug Safety Associate",
      releasedDate: now,
      location: { fullLocation: "Hyderabad, India" },
      applyUrl: "https://jobs.smartrecruiters.com/EVERSANA1/123",
      jobAd: { sections: { jobDescription: { text: "<p>Review safety cases</p>" } } },
      typeOfEmployment: { label: "Full-time" },
    }), { status: 200 });
  }) as typeof fetch;
  const { client, inserted } = fakeSupabase([smartRecruitersSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted[0].description, "Review safety cases");
  assert.equal(inserted[0].apply_url, "https://jobs.smartrecruiters.com/EVERSANA1/123");
});
