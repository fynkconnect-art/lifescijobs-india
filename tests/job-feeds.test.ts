import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchTodayJobs } from "../lib/job-feeds";
import { parseWorkdayBoardKey, workdayApplicationUrl } from "../lib/workday-url";
import { parseSuccessFactorsBoardKey } from "../lib/successfactors-url";

type InsertedJob = {
  posted_date: string;
  last_verified_date: string | null;
  description: string;
  status: string;
  source: string;
  verified: boolean;
  title: string;
  apply_url: string;
  city: string | null;
  state: string | null;
};

function fakeSupabase(sources: object[]) {
  const inserted: InsertedJob[] = [];
  const updates: { table: string; values: Record<string, unknown>; filters: [string, string, unknown][] }[] = [];
  function update(table: string, values: Record<string, unknown>) {
    const operation = { table, values, filters: [] as [string, string, unknown][] };
    updates.push(operation);
    const builder = {
      eq(column: string, value: unknown) {
        operation.filters.push(["eq", column, value]);
        return builder;
      },
      in(column: string, value: unknown) {
        operation.filters.push(["in", column, value]);
        return builder;
      },
      lt(column: string, value: unknown) {
        operation.filters.push(["lt", column, value]);
        return builder;
      },
      then(resolve: (result: { error: null }) => unknown, reject: (error: unknown) => unknown) {
        return Promise.resolve({ error: null }).then(resolve, reject);
      },
    };
    return builder;
  }
  const client = {
    from(table: string) {
      if (table === "company_job_sources") {
        return {
          select() {
            return {
              eq() {
                return {
                  eq: async () => ({ data: sources, error: null }),
                };
              },
            };
          },
          update(values: Record<string, unknown>) {
            return update(table, values);
          },
        };
      }
      return {
        update(values: Record<string, unknown>) {
          return update(table, values);
        },
        upsert(rows: InsertedJob[]) {
          inserted.push(...rows);
          return {
            select: async () => ({ data: rows.map((_, index) => ({ id: String(index) })), error: null }),
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, inserted, updates };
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

function teamtailorSource() {
  return {
    ...greenhouseSource(),
    provider: "teamtailor" as const,
    board_key: "https://careers.emeraldclinical.com/jobs.rss",
    companies: [{
      slug: "emerald-clinical-trials",
      website: "https://emeraldclinical.com",
      careers_url: "https://careers.emeraldclinical.com/jobs",
    }],
  };
}

test("Workday application links include the locale and configured site", () => {
  const board = parseWorkdayBoardKey("bristolmyerssquibb.wd5.myworkdayjobs.com/BMS");
  assert.equal(
    workdayApplicationUrl(board, "/job/Hyderabad---TS---IN/Senior-Manager--India-Corporate-Affairs_R1606405"),
    "https://bristolmyerssquibb.wd5.myworkdayjobs.com/en-US/BMS/job/Hyderabad---TS---IN/Senior-Manager--India-Corporate-Affairs_R1606405",
  );
  assert.equal(
    workdayApplicationUrl(board, "https://other.example/job/Bad_Link"),
    null,
  );
});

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

test("Teamtailor RSS imports current India jobs and rejects stale or non-India jobs", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const today = new Date();
  const todayDate = today.toUTCString();
  const oldDate = new Date(today.getTime() - 10 * 24 * 60 * 60 * 1000).toUTCString();
  const item = (guid: string, pubDate: string, location: string) => `
    <item>
      <title>Clinical Research Associate</title>
      <description>&lt;p&gt;Support clinical trial delivery.&lt;/p&gt;</description>
      <pubDate>${pubDate}</pubDate>
      <link>https://careers.emeraldclinical.com/jobs/${guid}</link>
      <guid>${guid}</guid>
      <tt:locations><tt:location><tt:name>${location}</tt:name></tt:location></tt:locations>
    </item>`;
  const untrustedItem = item("untrusted-current", todayDate, "Bengaluru, India").replace(
    "https://careers.emeraldclinical.com/jobs/untrusted-current",
    "https://unrelated.example/jobs/untrusted-current",
  );
  const rss = `<?xml version="1.0"?>
    <rss version="2.0" xmlns:tt="https://www.teamtailor.com">
      <channel>
        ${item("india-current", todayDate, "Bangalore, India")}
        ${item("india-old", oldDate, "Bengaluru, India")}
        ${item("foreign-current", todayDate, "Singapore")}
        ${untrustedItem}
      </channel>
    </rss>`;
  globalThis.fetch = (async (input) => {
    assert.equal(String(input), "https://careers.emeraldclinical.com/jobs.rss");
    return new Response(rss, { status: 200, headers: { "content-type": "application/rss+xml" } });
  }) as typeof fetch;

  const db = fakeSupabase([teamtailorSource()]);
  const result = await fetchTodayJobs(db.client);

  assert.deepEqual(result.results[0], {
    source: "source-id",
    fetched: 3,
    added: 1,
    skipped: 2,
  });
  assert.equal(db.inserted[0].title, "Clinical Research Associate");
  assert.equal(db.inserted[0].city, "Bengaluru");
  assert.equal(db.inserted[0].state, "Karnataka");
  assert.equal(db.inserted[0].posted_date, result.today);
  assert.equal(db.inserted[0].apply_url, "https://careers.emeraldclinical.com/jobs/india-current");
  assert.equal(db.inserted[0].description, "Support clinical trial delivery.");
  assert.equal(db.inserted[0].status, "live");
});

test("Teamtailor malformed RSS fails explicitly without importing jobs", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = (async () => new Response("<rss><channel><item>", { status: 200 })) as typeof fetch;

  const db = fakeSupabase([teamtailorSource()]);
  const result = await fetchTodayJobs(db.client);

  assert.match(result.results[0].error || "", /invalid or unsafe RSS XML/i);
  assert.equal(db.inserted.length, 0);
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
  const { client, inserted, updates } = fakeSupabase([greenhouseSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].title, "Clinical Scientist");
  assert.equal(inserted[0].description, "Develop clinical protocols");
  assert.equal(inserted[0].status, "live");
  assert.equal(inserted[0].verified, true);
  assert.equal(inserted[0].last_verified_date, indiaDateKey(new Date()));
  assert.equal(inserted[0].source, "feed");
  const publish = updates.find((operation) => operation.values.status === "live");
  assert.ok(publish);
  assert.ok(publish.filters.some(([operator, column]) => operator === "eq" && column === "source_id"));
  assert.ok(publish.filters.some(([operator, column]) => operator === "eq" && column === "posted_date"));
});

test("Greenhouse catches up recent jobs published before today's poll", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const published = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  globalThis.fetch = greenhouseResponse(published.toISOString()) as typeof fetch;
  const { client, inserted, updates } = fakeSupabase([greenhouseSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.equal(inserted[0].posted_date, indiaDateKey(published));
  assert.equal(inserted[0].status, "pending");
  assert.equal(inserted[0].verified, false);
  assert.equal(inserted[0].last_verified_date, null);
  const expire = updates.find((operation) => operation.values.status === "expired");
  assert.ok(expire);
  assert.ok(expire.filters.some(([operator, column]) => operator === "eq" && column === "source"));
  assert.ok(expire.filters.some(([operator, column]) => operator === "lt" && column === "posted_date"));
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
  assert.equal(inserted[0].apply_url, "https://example.wd1.myworkdayjobs.com/en-US/External/job/Hyderabad/Clinical-Data-Associate_R123");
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

test("Workday scans a small unfiltered board for recent India state-only listings", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const searchTexts: string[] = [];
  globalThis.fetch = (async (input, init) => {
    if (String(input).endsWith("/jobs")) {
      const request = JSON.parse(String(init?.body)) as { searchText: string };
      searchTexts.push(request.searchText);
      return new Response(JSON.stringify({
        total: 1,
        jobPostings: [{
          title: "RA Specialist",
          externalPath: "/job/Telangana-Sandoz/RA-Specialist_REQ-10033509",
          locationsText: "Telangana (Sandoz)",
          postedOn: "Posted Today",
        }],
        facets: [],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobPostingInfo: {
        title: "RA Specialist",
        jobReqId: "REQ-10033509",
        location: "Telangana (Sandoz)",
        postedOn: "Posted Today",
        jobDescription: "<p>Support regulatory affairs labeling.</p>",
      },
    }), { status: 200 });
  }) as typeof fetch;
  const source = { ...workdaySource(), board_key: "sandoz.wd103.myworkdayjobs.com/Sandoz_Careers" };
  const { client, inserted } = fakeSupabase([source]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 1);
  assert.deepEqual(searchTexts, [""]);
  assert.equal(inserted[0].title, "RA Specialist");
  assert.equal(inserted[0].city, null);
  assert.equal(inserted[0].state, "Telangana");
  assert.equal(inserted[0].apply_url, "https://sandoz.wd103.myworkdayjobs.com/en-US/Sandoz_Careers/job/Telangana-Sandoz/RA-Specialist_REQ-10033509");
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

test("Workday feeds are rotated by oldest fetch and their requests are concurrency-limited", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  let activeRequests = 0;
  let maxConcurrentRequests = 0;
  const requestedHosts = new Set<string>();
  globalThis.fetch = (async (input) => {
    const url = new URL(String(input));
    requestedHosts.add(url.host);
    activeRequests++;
    maxConcurrentRequests = Math.max(maxConcurrentRequests, activeRequests);
    await new Promise((resolve) => setTimeout(resolve, 5));
    activeRequests--;
    return new Response(JSON.stringify({ total: 60, jobPostings: [], facets: [] }), { status: 200 });
  }) as typeof fetch;
  const sources = [
    { ...workdaySource(), id: "newest", board_key: "newest.wd1.myworkdayjobs.com/External", last_fetched_at: "2026-12-02T10:00:00.000Z" },
    { ...workdaySource(), id: "oldest", board_key: "oldest.wd1.myworkdayjobs.com/External", last_fetched_at: "2026-12-01T10:00:00.000Z" },
    { ...workdaySource(), id: "middle", board_key: "middle.wd1.myworkdayjobs.com/External", last_fetched_at: "2026-12-02T09:00:00.000Z" },
  ];
  const { client } = fakeSupabase(sources);

  const result = await fetchTodayJobs(client);

  assert.equal(result.deferred, 1);
  assert.equal(result.results.find((item) => item.source === "newest")?.deferred, true);
  assert.equal(result.results.find((item) => item.source === "oldest")?.deferred, undefined);
  assert.equal(result.results.find((item) => item.source === "middle")?.deferred, undefined);
  assert.deepEqual([...requestedHosts].sort(), [
    "middle.wd1.myworkdayjobs.com",
    "oldest.wd1.myworkdayjobs.com",
  ]);
  assert.ok(maxConcurrentRequests <= 2);
});

test("Workday retries a rate-limited request once after Retry-After", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    if (requests === 1) return new Response("Rate limited", { status: 429, headers: { "Retry-After": "0" } });
    return new Response(JSON.stringify({ total: 0, jobPostings: [], facets: [] }), { status: 200 });
  }) as typeof fetch;
  const { client } = fakeSupabase([workdaySource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(requests, 2);
  assert.equal(result.results[0].error, undefined);
});

test("Workday feeds cool down together after a recent HTTP 429", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    return new Response("Unexpected request", { status: 200 });
  }) as typeof fetch;
  const lastFetchedAt = new Date().toISOString();
  const sources = [
    { ...workdaySource(), id: "rate-limited", last_fetched_at: lastFetchedAt, last_fetch_error: "Workday returned HTTP 429" },
    { ...workdaySource(), id: "another-board", board_key: "another.wd1.myworkdayjobs.com/External", last_fetched_at: lastFetchedAt, last_fetch_error: null },
  ];
  const { client } = fakeSupabase(sources);

  const result = await fetchTodayJobs(client);

  assert.equal(result.deferred, 2);
  assert.equal(requests, 0);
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
