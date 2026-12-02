import { isIP } from "node:net";
import { parseSuccessFactorsBoardKey } from "./successfactors-url";
import { parseTeamtailorBoardKey } from "./teamtailor-url";
import { parseWorkdayBoardKey } from "./workday-url";

export type JobSourceCandidate = {
  provider: string;
  boardKey: string | null;
  supported: boolean;
  sourceUrl: string;
};

export type JobSourceDiscovery = {
  status: "candidate_found" | "unsupported_platform" | "no_ats_found" | "fetch_failed" | "no_careers_url";
  finalUrl: string;
  candidates: JobSourceCandidate[];
  detail: string;
};

type CareerFetcher = typeof fetch;

const SUPPORTED_GREENHOUSE_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io"]);
const UNSUPPORTED_ATS_HOSTS: [string, RegExp][] = [
  ["darwinbox", /(^|\.)darwinbox\.(?:in|com)$/i],
  ["sap-successfactors", /(^|\.)successfactors\.(?:com|eu)$/i],
  ["icims", /(^|\.)icims\.com$/i],
  ["oracle-recruiting", /(^|\.)oraclecloud\.com$/i],
  ["taleo", /(^|\.)taleo\.net$/i],
  ["workable", /(^|\.)workable\.com$/i],
  ["bamboohr", /(^|\.)bamboohr\.com$/i],
  ["personio", /(^|\.)personio\.(?:com|de)$/i],
  ["teamtailor", /(^|\.)teamtailor\.com$/i],
  ["recruitee", /(^|\.)recruitee\.com$/i],
];

function publicHttpsUrl(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    const hostname = url.hostname.toLowerCase();
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      (url.port && url.port !== "443") ||
      !hostname.includes(".") ||
      hostname === "localhost" ||
      /\.(?:local|internal|localhost|test)$/i.test(hostname) ||
      Boolean(isIP(hostname.replace(/^\[|\]$/g, "")))
    ) return null;
    return url;
  } catch {
    return null;
  }
}

function pathParts(url: URL) {
  return url.pathname.split("/").filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
}

export function detectJobSourceCandidate(value: string): JobSourceCandidate | null {
  const url = publicHttpsUrl(value);
  if (!url) return null;
  const hostname = url.hostname.toLowerCase();
  const parts = pathParts(url);

  if (hostname.endsWith(".teamtailor.com")) {
    try {
      const board = parseTeamtailorBoardKey(`${url.origin}/jobs.rss`);
      return { provider: "teamtailor", boardKey: board.feedUrl, supported: true, sourceUrl: board.feedUrl };
    } catch {
      return null;
    }
  }
  if (url.pathname === "/jobs.rss") {
    try {
      const board = parseTeamtailorBoardKey(url.toString());
      return { provider: "teamtailor", boardKey: board.feedUrl, supported: true, sourceUrl: board.feedUrl };
    } catch {
      return null;
    }
  }

  if (SUPPORTED_GREENHOUSE_HOSTS.has(hostname) && parts[0]) {
    return { provider: "greenhouse", boardKey: parts[0], supported: true, sourceUrl: url.toString() };
  }
  if (hostname === "jobs.lever.co" && parts[0]) {
    return { provider: "lever", boardKey: parts[0], supported: true, sourceUrl: url.toString() };
  }
  if (hostname === "jobs.ashbyhq.com" && parts[0]) {
    return { provider: "ashby", boardKey: parts[0], supported: true, sourceUrl: url.toString() };
  }
  if (hostname === "jobs.smartrecruiters.com" && parts[0]) {
    return { provider: "smartrecruiters", boardKey: parts[0], supported: true, sourceUrl: url.toString() };
  }

  const workday = /^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/i.exec(hostname);
  if (workday) {
    const site = /^[a-z]{2}-[a-z]{2}$/i.test(parts[0] || "") ? parts[1] : parts[0];
    if (site) {
      const boardKey = `${workday[1]}.${workday[2]}.myworkdayjobs.com/${site}`;
      try {
        parseWorkdayBoardKey(boardKey);
        return { provider: "workday", boardKey, supported: true, sourceUrl: url.toString() };
      } catch {
        return null;
      }
    }
  }

  if (hostname === "careers.criver.com" || hostname === "careers.lambda-cro.com") {
    const boardKey = `${hostname}${url.pathname.replace(/\/+$/, "")}`;
    try {
      parseSuccessFactorsBoardKey(boardKey);
      return { provider: "successfactors", boardKey, supported: true, sourceUrl: url.toString() };
    } catch {
      return null;
    }
  }

  const unsupported = UNSUPPORTED_ATS_HOSTS.find(([, pattern]) => pattern.test(hostname));
  if (unsupported) {
    return { provider: unsupported[0], boardKey: null, supported: false, sourceUrl: url.toString() };
  }
  return null;
}

function decodeHtmlAttribute(value: string) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&#x2f;/gi, "/")
    .replace(/&#47;/g, "/")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'");
}

export function findJobSourceCandidatesInHtml(html: string, baseUrl: string) {
  const candidates = new Map<string, JobSourceCandidate>();
  const pattern = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (const match of html.matchAll(pattern)) {
    const href = decodeHtmlAttribute(match[1] ?? match[2] ?? match[3] ?? "");
    const url = publicHttpsUrl(href, baseUrl);
    if (!url) continue;
    const candidate = detectJobSourceCandidate(url.toString());
    if (candidate) candidates.set(`${candidate.provider}:${candidate.boardKey || candidate.sourceUrl}`, candidate);
  }

  if (/teamtailor-cdn\.com|\.teamtailor\.com/i.test(html)) {
    for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
      const tag = match[0];
      const type = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const rssType = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").toLowerCase();
      const rawHref = decodeHtmlAttribute(href?.[1] ?? href?.[2] ?? href?.[3] ?? "");
      if (!rssType.includes("rss") || !rawHref) continue;
      const url = publicHttpsUrl(rawHref, baseUrl);
      if (!url || url.pathname !== "/jobs.rss") continue;
      try {
        const board = parseTeamtailorBoardKey(url.toString());
        const candidate: JobSourceCandidate = {
          provider: "teamtailor",
          boardKey: board.feedUrl,
          supported: true,
          sourceUrl: board.feedUrl,
        };
        candidates.set(`${candidate.provider}:${candidate.boardKey}`, candidate);
      } catch {
        continue;
      }
    }
  }
  return [...candidates.values()];
}

async function responseTextLimited(response: Response, maxBytes = 1_000_000) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const remaining = maxBytes - total;
    if (value.byteLength > remaining) {
      chunks.push(value.slice(0, remaining));
      total = maxBytes;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const content = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    content.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(content);
}

async function fetchCareerPage(value: string, fetcher: CareerFetcher) {
  const initialUrl = publicHttpsUrl(value);
  if (!initialUrl) throw new Error("Career URL is not a public HTTPS URL");
  let current: URL = initialUrl;
  const signal = AbortSignal.timeout(8000);

  for (let redirects = 0; redirects <= 5; redirects++) {
    const response: Response = await fetcher(current, {
      headers: { Accept: "text/html", "User-Agent": "LifeSciJobsIndia-FeedDiscovery/1.0" },
      signal,
      redirect: "manual",
      cache: "no-store",
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location: string | null = response.headers.get("location");
      const next: URL | null = location ? publicHttpsUrl(location, current.toString()) : null;
      if (!next) throw new Error("Career page redirected to an invalid or non-HTTPS URL");
      current = next;
      continue;
    }
    if (!response.ok) throw new Error(`Career page returned HTTP ${response.status}`);
    const finalUrl = publicHttpsUrl(response.url || current.toString());
    if (!finalUrl) throw new Error("Career page resolved to an invalid URL");
    const html = await responseTextLimited(response);
    return { finalUrl: finalUrl.toString(), html };
  }
  throw new Error("Career page exceeded the redirect limit");
}

function candidateKey(candidate: JobSourceCandidate) {
  return `${candidate.provider}:${candidate.boardKey || candidate.sourceUrl}`;
}

function result(
  status: JobSourceDiscovery["status"],
  finalUrl: string,
  candidates: JobSourceCandidate[],
  detail: string,
): JobSourceDiscovery {
  return { status, finalUrl, candidates, detail };
}

export async function discoverJobSources(
  careersUrl: string,
  fetcher: CareerFetcher = fetch,
): Promise<JobSourceDiscovery> {
  const initialUrl = publicHttpsUrl(careersUrl);
  if (!initialUrl) return result("no_careers_url", "", [], "No valid public HTTPS careers URL");

  const directCandidate = detectJobSourceCandidate(initialUrl.toString());
  if (directCandidate) {
    return result(
      directCandidate.supported ? "candidate_found" : "unsupported_platform",
      initialUrl.toString(),
      [directCandidate],
      "ATS identified from the careers URL; confirm it belongs to this company before enabling",
    );
  }

  try {
    const page = await fetchCareerPage(initialUrl.toString(), fetcher);
    const candidates = new Map<string, JobSourceCandidate>();
    const redirectedCandidate = detectJobSourceCandidate(page.finalUrl);
    if (redirectedCandidate) candidates.set(candidateKey(redirectedCandidate), redirectedCandidate);
    for (const candidate of findJobSourceCandidatesInHtml(page.html, page.finalUrl)) {
      candidates.set(candidateKey(candidate), candidate);
    }
    const found = [...candidates.values()];
    if (found.some((candidate) => candidate.supported)) {
      return result("candidate_found", page.finalUrl, found, "ATS link found; confirm the official company-to-board match before enabling");
    }
    if (found.length) {
      return result("unsupported_platform", page.finalUrl, found, "ATS platform detected but no feed connector is configured");
    }
    return result("no_ats_found", page.finalUrl, [], "No supported ATS link found on the careers page");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown careers-page fetch error";
    return result("fetch_failed", initialUrl.toString(), [], message.slice(0, 300));
  }
}
