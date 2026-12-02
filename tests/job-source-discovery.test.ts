import assert from "node:assert/strict";
import { test } from "node:test";
import { detectJobSourceCandidate, discoverJobSources, findJobSourceCandidatesInHtml } from "../lib/job-source-discovery";
import { isTeamtailorHostForCompany, parseTeamtailorBoardKey } from "../lib/teamtailor-url";

test("detects board keys for supported ATS URL shapes", () => {
  assert.equal(detectJobSourceCandidate("https://boards.greenhouse.io/acme/jobs/123")?.boardKey, "acme");
  assert.equal(detectJobSourceCandidate("https://jobs.lever.co/acme/abc")?.provider, "lever");
  assert.equal(detectJobSourceCandidate("https://jobs.ashbyhq.com/acme")?.provider, "ashby");
  assert.equal(detectJobSourceCandidate("https://jobs.smartrecruiters.com/acme/123")?.provider, "smartrecruiters");
  assert.equal(
    detectJobSourceCandidate("https://acme.wd5.myworkdayjobs.com/en-US/External")?.boardKey,
    "acme.wd5.myworkdayjobs.com/External",
  );
  assert.equal(detectJobSourceCandidate("https://careers.criver.com")?.provider, "successfactors");
});

test("reports recognized but unsupported ATS platforms without inventing a board key", () => {
  const candidate = detectJobSourceCandidate("https://axisclinicals.darwinbox.in/ms/candidate/careers");
  assert.equal(candidate?.provider, "darwinbox");
  assert.equal(candidate?.supported, false);
  assert.equal(candidate?.boardKey, null);
});

test("finds ATS board links in a careers page", () => {
  const candidates = findJobSourceCandidatesInHtml(
    '<a href="/about">About</a><a href="https://jobs.lever.co/acme?team=clinical&amp;location=India">Jobs</a>',
    "https://careers.acme.example/",
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].provider, "lever");
  assert.equal(candidates[0].boardKey, "acme");
});

test("discovers official Teamtailor RSS feeds and validates company hosts", () => {
  const candidates = findJobSourceCandidatesInHtml(
    '<script src="https://assets.teamtailor-cdn.com/app.js"></script><link rel="alternate" type="application/rss+xml" href="/jobs.rss">',
    "https://careers.emeraldclinical.com/jobs",
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].provider, "teamtailor");
  assert.equal(candidates[0].boardKey, "https://careers.emeraldclinical.com/jobs.rss");
  assert.equal(
    isTeamtailorHostForCompany(parseTeamtailorBoardKey(candidates[0].boardKey || ""), ["https://emeraldclinical.com"]),
    true,
  );
  assert.equal(
    isTeamtailorHostForCompany(parseTeamtailorBoardKey("https://other.example/jobs.rss"), ["https://emeraldclinical.com"]),
    false,
  );
  assert.throws(() => parseTeamtailorBoardKey("https://127.0.0.1/jobs.rss"));
  assert.throws(() => parseTeamtailorBoardKey("https://careers.emeraldclinical.com/jobs.rss?next=https://127.0.0.1"));
});

test("follows a public HTTPS redirect and keeps discovered feeds review-only", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url === "https://careers.acme.example/") {
      return new Response(null, { status: 302, headers: { location: "https://jobs.lever.co/acme" } });
    }
    return new Response("<html><body>Open jobs</body></html>", { status: 200 });
  }) as typeof fetch;

  const result = await discoverJobSources("https://careers.acme.example/", fetcher);

  assert.equal(result.status, "candidate_found");
  assert.deepEqual(calls, ["https://careers.acme.example/", "https://jobs.lever.co/acme"]);
  assert.equal(result.candidates[0].provider, "lever");
  assert.equal(result.candidates[0].supported, true);
  assert.equal("active" in result.candidates[0], false);
});

test("rejects non-public or non-HTTPS career URLs before making a request", async () => {
  let called = false;
  const fetcher = (async () => {
    called = true;
    return new Response("", { status: 200 });
  }) as typeof fetch;

  const result = await discoverJobSources("http://127.0.0.1/admin", fetcher);

  assert.equal(result.status, "no_careers_url");
  assert.equal(called, false);
});
