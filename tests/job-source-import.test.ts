import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "../lib/csv";
import {
  inferFeedDomain,
  normalizeCompanyName,
  parseSupportedDiscoveryCandidate,
  teamtailorCandidateMatchesCompany,
} from "../lib/job-source-import";

test("CSV parser preserves quoted commas, quotes and newlines", () => {
  assert.deepEqual(parseCsv('name,details\r\n"Acme, Inc.","Said ""hello""\nworld"\r\n'), [
    ["name", "details"],
    ["Acme, Inc.", 'Said "hello"\nworld'],
  ]);
});

test("CSV parser rejects unclosed quoted fields", () => {
  assert.throws(() => parseCsv('name,details\n"Acme,Inc.'), /unclosed quoted field/i);
});

test("company matching normalizes punctuation and ampersands", () => {
  assert.equal(normalizeCompanyName("Dr. Reddy's & Co."), "dr reddy s and co");
});

test("domain inference only returns domains supported by the job board", () => {
  assert.equal(inferFeedDomain("CRO", "Clinical Research"), "Clinical Research");
  assert.equal(inferFeedDomain("Pharma Manufacturing", "Pharma"), "Pharma Production");
  assert.equal(inferFeedDomain("Unknown", "General Healthcare"), null);
});

test("discovery import accepts only a matching supported board candidate", () => {
  const row = {
    discovery_status: "candidate_found",
    provider_supported: "true",
    provider: "greenhouse",
    board_key: "acme",
    candidate_source_url: "https://boards.greenhouse.io/acme/jobs/123",
  };
  assert.equal(parseSupportedDiscoveryCandidate(row)?.boardKey, "acme");
  assert.equal(parseSupportedDiscoveryCandidate({ ...row, board_key: "other" }), null);
  assert.equal(parseSupportedDiscoveryCandidate({ ...row, provider_supported: "false" }), null);
});

test("Teamtailor candidates must use their exact RSS URL and match the company host", () => {
  const row = {
    discovery_status: "candidate_found",
    provider_supported: "true",
    provider: "teamtailor",
    board_key: "https://careers.emeraldclinical.com/jobs.rss",
    candidate_source_url: "https://careers.emeraldclinical.com/jobs.rss",
  };
  assert.equal(parseSupportedDiscoveryCandidate(row)?.boardKey, row.board_key);
  assert.equal(teamtailorCandidateMatchesCompany(row.board_key, ["https://emeraldclinical.com"]), true);
  assert.equal(teamtailorCandidateMatchesCompany(row.board_key, ["https://other.example"]), false);
  assert.equal(parseSupportedDiscoveryCandidate({ ...row, board_key: "https://evil.example/jobs.rss" }), null);
});
