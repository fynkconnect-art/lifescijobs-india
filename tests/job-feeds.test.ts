import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchTodayJobs } from "../lib/job-feeds";

type InsertedJob = {
  posted_date: string;
  description: string;
  status: string;
  verified: boolean;
  title: string;
  apply_url: string;
};

function fakeSupabase(sources: object[]) {
  const inserted: InsertedJob[] = [];
  const client = {
    from(table: string) {
      if (table === "company_job_sources") {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return { limit: async () => ({ data: sources, error: null }) };
                  },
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
          inserted.push(...rows);
          return {
            select: async () => ({ data: rows.map((_, index) => ({ id: String(index) })), error: null }),
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, inserted };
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

test("Greenhouse imports only jobs first published today with clean descriptions", async (t) => {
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
  assert.equal(inserted[0].status, "pending");
  assert.equal(inserted[0].verified, false);
});

test("Greenhouse excludes jobs updated today but first published earlier", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = greenhouseResponse(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()) as typeof fetch;
  const { client, inserted } = fakeSupabase([greenhouseSource()]);

  const result = await fetchTodayJobs(client);

  assert.equal(result.added, 0);
  assert.equal(inserted.length, 0);
});

test("Workday paginates and imports only postings marked Posted Today", async (t) => {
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
            title: `Old job ${index}`,
            externalPath: `/job/Old_${index}`,
            locationsText: "India",
            postedOn: "Posted 3 Days Ago",
          })),
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        total: 21,
        jobPostings: [{
          title: "Clinical Data Associate",
          externalPath: "/job/Hyderabad/Clinical-Data-Associate_R123",
          locationsText: "Hyderabad, Telangana, India",
          postedOn: "Posted Today",
        }],
      }), { status: 200 });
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
  assert.equal(inserted[0].description, "Analyze clinical trial data");
  assert.equal(inserted[0].apply_url, "https://example.wd1.myworkdayjobs.com/job/Hyderabad/Clinical-Data-Associate_R123");
});

test("SmartRecruiters paginates and uses the public posting details", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const now = new Date().toISOString();
  const oldDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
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
