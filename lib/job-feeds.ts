import { createHash } from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSuccessFactorsBoardKey, type SuccessFactorsBoard } from "./successfactors-url";
import { parseWorkdayBoardKey } from "./workday-url";

type FeedSource = {
  id: string;
  company_id: string;
  provider: "lever" | "ashby" | "greenhouse" | "workday" | "smartrecruiters" | "successfactors" | "cognizant";
  board_key: string;
  search_text?: string | null;
  domain: string;
  role_category: string | null;
  last_fetched_at: string | null;
  companies: { slug: string }[];
};

type FeedJob = {
  id?: string | number;
  title?: string;
  location?: string | {
    name?: string;
    fullLocation?: string;
    remote?: boolean;
  };
  categories?: { location?: string; commitment?: string };
  employmentType?: string;
  isRemote?: boolean;
  hostedUrl?: string;
  applyUrl?: string;
  jobUrl?: string;
  absolute_url?: string;
  externalPath?: string;
  createdAt?: number | string;
  publishedAt?: string;
  updated_at?: string;
  first_published?: string;
  releasedDate?: string;
  postedOn?: string;
  locationsText?: string;
  descriptionPlain?: string;
  description?: string;
  content?: string;
  employmentLabel?: string;
  city?: string;
  state?: string;
  country?: string;
};

export type WorkdayFeedJob = FeedJob;
export type WorkdayFeedResult = { sourceId: string; jobs?: WorkdayFeedJob[]; error?: string };

export class WorkdayFeedInputError extends Error {}

const FEED_LOOKBACK_DAYS = 7;
const WORKDAY_RESULT_CAP = 2000;
const WORKDAY_FEEDS_PER_RUN = 2;
const WORKDAY_MAX_CONCURRENT_REQUESTS = 3;
const WORKDAY_MAX_RETRIES = 2;
const WORKDAY_MAX_RETRY_AFTER_MS = 10000;
const SUCCESSFACTORS_RESULT_CAP = 500;
const SUCCESSFACTORS_PAGE_SIZE = 10;
const COGNIZANT_RSS_URL = "https://careers.cognizant.com/india-en/jobs/xml/?rss=true";
const COGNIZANT_BOARD_KEY = "india-en";
const cognizantRssParser = new XMLParser({ ignoreAttributes: false, trimValues: true });

const INDIA_CITIES: Record<string, string> = {
  Ahmedabad: "Gujarat",
  Bengaluru: "Karnataka",
  Bangalore: "Karnataka",
  Chennai: "Tamil Nadu",
  Delhi: "Delhi",
  Gurugram: "Haryana",
  Gurgaon: "Haryana",
  Hyderabad: "Telangana",
  Kochi: "Kerala",
  Kolkata: "West Bengal",
  Mumbai: "Maharashtra",
  Mysuru: "Karnataka",
  Noida: "Uttar Pradesh",
  Pune: "Maharashtra",
  Thane: "Maharashtra",
  Thiruvananthapuram: "Kerala",
  Vadodara: "Gujarat",
  Visakhapatnam: "Andhra Pradesh",
  Vizag: "Andhra Pradesh",
};

const INDIA_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi",
];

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

function sourceDate(value: number | string | undefined) {
  if (value === undefined || value === null || value === "") return null;
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : indiaDateKey(date);
}

function indiaDateDaysBefore(today: string, days: number) {
  const midnight = Date.parse(`${today}T00:00:00+05:30`);
  return indiaDateKey(new Date(midnight - days * 24 * 60 * 60 * 1000));
}

function isRecentIndiaDate(date: string | null, today: string) {
  return date !== null && date >= indiaDateDaysBefore(today, FEED_LOOKBACK_DAYS) && date <= today;
}

function isRecentSourceDate(value: number | string | undefined, today: string) {
  return isRecentIndiaDate(sourceDate(value), today);
}

function workdayPostedDate(value: string, today: string) {
  const postedOn = value.trim().toLowerCase();
  if (postedOn === "posted today") return today;
  if (postedOn === "posted yesterday") return indiaDateDaysBefore(today, 1);
  const match = /^posted (\d+) days? ago$/.exec(postedOn);
  const days = match ? Number(match[1]) : NaN;
  return Number.isInteger(days) && days > 0 && days <= FEED_LOOKBACK_DAYS
    ? indiaDateDaysBefore(today, days)
    : null;
}

function cognizantDomain(title: string) {
  if (/\b(pharmacovigilance|drug safety)\b/i.test(title)) return "Pharmacovigilance / Drug Safety";
  if (/\b(clinical data|biostatistics|clinical statistics)\b/i.test(title)) return "Clinical Data Management & Biostatistics";
  if (/\b(clinical|clinical trial|clinical research)\b/i.test(title)) return "Clinical Research";
  if (/\b(medical coding|medical coder|claims|revenue cycle|rcm|billing)\b/i.test(title)) return "Medical Coding & RCM";
  if (/\b(regulatory affairs|regulatory submissions)\b/i.test(title)) return "Regulatory Affairs";
  if (/\b(medical writing|medical writer|medical information|medical science liaison)\b/i.test(title)) return "Medical Writing & Medical Affairs";
  if (/\b(life sciences?|pharma(?:ceutical)?|biotech|biomedical)\b/i.test(title)) return "Pharmaceutical & Biotechnology";
  if (/\b(healthcare it|clinical systems|health informatics)\b/i.test(title)) return "Healthcare IT";
  if (/\b(healthcare|medical|patient|nursing|hospital|diagnostic|laboratory|hc)\b/i.test(title)) return "Hospital & Clinical";
  return null;
}

function workdayLocationMatchesSearchCity(searchText: string | null | undefined, location: string) {
  const searchCity = searchText?.trim().toLowerCase();
  if (!searchCity) return true;
  const city = Object.keys(INDIA_CITIES).find((candidate) => candidate.toLowerCase() === searchCity);
  if (!city) return true;
  if (city === "Bengaluru" || city === "Bangalore") return /\b(bengaluru|bangalore)\b/i.test(location);
  return new RegExp(`\\b${city}\\b`, "i").test(location);
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value == null ? [] : [value];
}

function plainDescription(job: FeedJob) {
  const value = (text(job.descriptionPlain) || text(job.description) || text(job.content))
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'");
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|div|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 10000);
}

function decodeHtmlEntities(value: string) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&hellip;/gi, "…")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&rsquo;/gi, "’")
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rdquo;/gi, "”")
    .replace(/&ldquo;/gi, "“")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)));
}

function stripHtml(value: string) {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function htmlAttributes(tag: string) {
  const attributes: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    attributes[match[1].toLowerCase()] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

function successFactorsTotal(html: string) {
  const match = /Results\s+(\d+)\s*[–-]\s*(\d+)\s+of\s+(\d+)/i.exec(stripHtml(html));
  if (!match) throw new Error("SuccessFactors search response did not include a result count");
  const total = Number(match[3]);
  if (!Number.isSafeInteger(total) || total < 0 || total > SUCCESSFACTORS_RESULT_CAP) {
    throw new Error("SuccessFactors results exceed the safe pagination limit");
  }
  return total;
}

function successFactorsListings(html: string, board: SuccessFactorsBoard) {
  const listings: FeedJob[] = [];
  for (const rowMatch of html.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
    if (!/\bdata-row\b/i.test(htmlAttributes(`<tr${rowMatch[1]}>`).class || "")) continue;
    const row = rowMatch[2];
    let title = "";
    let href = "";
    for (const anchor of row.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const attributes = htmlAttributes(`<a${anchor[1]}>`);
      if (!/\bjobTitle-link\b/i.test(attributes.class || "")) continue;
      title = stripHtml(anchor[2]);
      href = attributes.href || "";
      break;
    }
    if (!title || !href) continue;

    const dateMatch = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    let postedOn = "";
    for (const span of row.matchAll(dateMatch)) {
      if (/\bjobDate\b/i.test(htmlAttributes(`<span${span[1]}>`).class || "")) {
        postedOn = stripHtml(span[2]);
        break;
      }
    }
    const locationMatch = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    let location = "";
    for (const span of row.matchAll(locationMatch)) {
      if (/\bjobLocation\b/i.test(htmlAttributes(`<span${span[1]}>`).class || "")) {
        location = stripHtml(span[2]);
        break;
      }
    }

    const jobUrl = new URL(href, `https://${board.host}`);
    const jobId = /\/job\/.+\/(\d+)\/?$/.exec(jobUrl.pathname)?.[1];
    if (jobUrl.origin !== `https://${board.host}` || !jobId) {
      throw new Error("SuccessFactors returned a job link outside the verified careers board");
    }
    listings.push({ id: jobId, title, externalPath: jobUrl.pathname, location, first_published: postedOn });
  }
  return listings;
}

async function requestSuccessFactorsHtml(url: string, board: SuccessFactorsBoard, label: string) {
  const origin = `https://${board.host}`;
  if (new URL(url).origin !== origin) throw new Error("SuccessFactors URL escaped the verified careers host");
  const response = await fetch(url, {
    headers: { Accept: "text/html", "User-Agent": "LifeSciJobsIndia/1.0" },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
  if (response.url && new URL(response.url).origin !== origin) {
    throw new Error("SuccessFactors redirected outside the verified careers host");
  }
  return response.text();
}

function elementInnerByClass(html: string, element: string, className: string) {
  const cleanHtml = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  const openingPattern = new RegExp(`<${element}\\b(?=[^>]*\\bclass=["'][^"']*\\b${className}\\b)[^>]*>`, "i");
  const opening = openingPattern.exec(cleanHtml);
  if (!opening) return "";
  const contentStart = opening.index + opening[0].length;
  const tokens = new RegExp(`<\\/?${element}\\b[^>]*>`, "gi");
  tokens.lastIndex = contentStart;
  let depth = 1;
  let token: RegExpExecArray | null;
  while ((token = tokens.exec(cleanHtml))) {
    if (/^<\//.test(token[0])) {
      depth--;
      if (depth === 0) return cleanHtml.slice(contentStart, token.index);
    } else if (!/\/>$/.test(token[0])) {
      depth++;
    }
  }
  return "";
}

async function fetchSuccessFactorsJob(board: SuccessFactorsBoard, listing: FeedJob): Promise<FeedJob | null> {
  const path = text(listing.externalPath);
  const detailUrl = new URL(path, `https://${board.host}`);
  const html = await requestSuccessFactorsHtml(detailUrl.toString(), board, "SuccessFactors job detail");
  const applyMatch = [...html.matchAll(/<a\b[^>]*>/gi)].map((match) => htmlAttributes(match[0]))
    .find((attributes) => (attributes.href || "").startsWith("/talentcommunity/apply/"));
  const applyUrl = applyMatch?.href ? new URL(applyMatch.href, `https://${board.host}`) : null;
  if (!applyUrl || applyUrl.origin !== `https://${board.host}`) {
    throw new Error("SuccessFactors job detail did not include an official application link");
  }

  const locations = [...html.matchAll(/<meta\b[^>]*>/gi)].map((match) => htmlAttributes(match[0]))
    .filter((attributes) => attributes.itemprop === "streetaddress" && attributes.content)
    .map((attributes) => attributes.content.replace(/,\s*IN\b/gi, ", India"));
  const datePosted = [...html.matchAll(/<meta\b[^>]*>/gi)].map((match) => htmlAttributes(match[0]))
    .find((attributes) => attributes.itemprop === "dateposted")?.content;
  const description = elementInnerByClass(html, "span", "jobdescription");
  if (!description.trim()) throw new Error("SuccessFactors job detail did not include a description");
  const listedLocation = typeof listing.location === "string" ? listing.location : "";
  return {
    ...listing,
    location: locations.length ? locations.join("; ") : listedLocation.replace(/,\s*IN\b/gi, ", India"),
    first_published: datePosted || listing.first_published,
    applyUrl: applyUrl.toString(),
    description,
  };
}

async function fetchSuccessFactors(boardKey: string, today: string): Promise<FeedJob[]> {
  const board = parseSuccessFactorsBoardKey(boardKey);
  const searchPage = async (offset: number) => {
    const url = new URL(`https://${board.host}${board.path}/search/`);
    url.searchParams.set("q", "India");
    url.searchParams.set("searchby", "location");
    url.searchParams.set("startrow", String(offset));
    return requestSuccessFactorsHtml(url.toString(), board, "SuccessFactors search");
  };
  const firstHtml = await searchPage(0);
  const total = successFactorsTotal(firstHtml);
  const listings = successFactorsListings(firstHtml, board);
  if (listings.length !== Math.min(SUCCESSFACTORS_PAGE_SIZE, total)) {
    throw new Error("SuccessFactors first search page did not match its result count");
  }
  const offsets: number[] = [];
  for (let offset = SUCCESSFACTORS_PAGE_SIZE; offset < total; offset += SUCCESSFACTORS_PAGE_SIZE) offsets.push(offset);
  for (let index = 0; index < offsets.length; index += 5) {
    const pages = await Promise.all(offsets.slice(index, index + 5).map(async (offset) => {
      const html = await searchPage(offset);
      const pageListings = successFactorsListings(html, board);
      if (pageListings.length !== Math.min(SUCCESSFACTORS_PAGE_SIZE, total - offset)) {
        throw new Error(`SuccessFactors search page at ${offset} did not match its result count`);
      }
      return pageListings;
    }));
    listings.push(...pages.flat());
  }

  const recent = listings.filter((job) => isRecentSourceDate(job.first_published, today));
  const details: FeedJob[] = [];
  for (let index = 0; index < recent.length; index += 5) {
    const batch = recent.slice(index, index + 5);
    const batchDetails = await Promise.all(batch.map(async (job) => {
      try {
        return await fetchSuccessFactorsJob(board, job);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("returned HTTP 403")) throw error;
        console.warn(`SuccessFactors job detail is inaccessible; skipping ${job.externalPath}`);
        return null;
      }
    }));
    details.push(...batchDetails.filter((job): job is FeedJob => job !== null));
  }
  return details;
}

function isIndiaLocation(location: string) {
  const text = location.toLowerCase();
  return /\bindia\b/.test(text)
    || Object.keys(INDIA_CITIES).some((city) => new RegExp(`\\b${city}\\b`, "i").test(location))
    || INDIA_STATES.some((state) => new RegExp(`\\b${state}\\b`, "i").test(location));
}

function locationFields(location: string) {
  const city = Object.keys(INDIA_CITIES).find((candidate) =>
    new RegExp(`\\b${candidate}\\b`, "i").test(location),
  );
  return { city: city ? (city === "Bangalore" ? "Bengaluru" : city) : null, state: city ? INDIA_CITIES[city] : null };
}

function secureApplyUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function slugPart(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "job";
}

let activeWorkdayRequests = 0;
const workdayRequestWaiters: (() => void)[] = [];

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function acquireWorkdayRequestSlot() {
  if (activeWorkdayRequests < WORKDAY_MAX_CONCURRENT_REQUESTS) {
    activeWorkdayRequests++;
    return;
  }
  await new Promise<void>((resolve) => workdayRequestWaiters.push(resolve));
}

function releaseWorkdayRequestSlot() {
  const next = workdayRequestWaiters.shift();
  if (next) {
    next();
  } else {
    activeWorkdayRequests--;
  }
}

function retryAfterMilliseconds(value: string | null) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

async function requestWorkdayJson(request: () => Promise<Response>, provider: string): Promise<unknown> {
  for (let attempt = 0; attempt <= WORKDAY_MAX_RETRIES; attempt++) {
    await acquireWorkdayRequestSlot();
    let response: Response;
    try {
      response = await request();
    } finally {
      releaseWorkdayRequestSlot();
    }

    if (response.status === 429) {
      if (attempt === WORKDAY_MAX_RETRIES) throw new Error(`${provider} returned HTTP 429`);
      const retryAfter = retryAfterMilliseconds(response.headers.get("Retry-After"));
      const retryDelay = retryAfter ?? 500 * 2 ** attempt;
      if (retryDelay > WORKDAY_MAX_RETRY_AFTER_MS) {
        throw new Error(`${provider} returned HTTP 429 with Retry-After beyond the in-request retry window`);
      }
      const jitter = retryAfter === null ? Math.floor(Math.random() * 250) : 0;
      console.warn(`${provider} returned HTTP 429; retrying after ${retryDelay + jitter}ms`);
      await wait(retryDelay + jitter);
      continue;
    }
    if (!response.ok) throw new Error(`${provider} returned HTTP ${response.status}`);
    return response.json();
  }
  throw new Error(`${provider} request retry limit exceeded`);
}

async function requestJson(url: string, provider: string, init?: RequestInit): Promise<unknown> {
  const headers = new Headers({
    Accept: "application/json",
    "User-Agent": "LifeSciJobsIndia/1.0",
  });
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  const request = () => fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (provider.startsWith("Workday")) return requestWorkdayJson(request, provider);
  const response = await request();
  if (!response.ok) throw new Error(`${provider} returned HTTP ${response.status}`);
  return response.json();
}

function records(value: unknown, key: string, provider: string): Record<string, unknown>[] {
    if (!value || typeof value !== "object" || !Array.isArray((value as Record<string, unknown>)[key])) {
      throw new Error(`${provider} response did not contain a ${key} list`);
  }
    return (value as Record<string, Record<string, unknown>[]>)[key];
}

async function fetchGreenhouse(boardKey: string, today: string): Promise<FeedJob[]> {
    const board = encodeURIComponent(boardKey);
    const boardPayload = await requestJson(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs`, "Greenhouse");
    const jobs = records(boardPayload, "jobs", "Greenhouse") as FeedJob[];
    const candidates = jobs.filter((job) => job.id !== undefined && isRecentSourceDate(job.updated_at, today));
    const details: FeedJob[] = [];
    for (let index = 0; index < candidates.length; index += 5) {
      const batch = candidates.slice(index, index + 5);
      const batchDetails = await Promise.all(batch.map(async (job) => {
        const detailPayload = await requestJson(
          `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${encodeURIComponent(String(job.id))}`,
          "Greenhouse job detail",
        );
        if (!detailPayload || typeof detailPayload !== "object" || !("first_published" in detailPayload)) {
          throw new Error("Greenhouse job detail did not include first_published");
        }
        return detailPayload as FeedJob;
      }));
      details.push(...batchDetails);
    }
    return details;
}

type WorkdayFacet = { facetParameter: string; ids: string[] };

function findIndiaFacet(value: unknown): WorkdayFacet | null {
    const selections = new Map<string, string[]>();
    const visit = (item: unknown, inheritedFacetParameter?: string) => {
      if (Array.isArray(item)) {
        for (const child of item) visit(child, inheritedFacetParameter);
        return;
      }
      if (!item || typeof item !== "object") return;
      const record = item as Record<string, unknown>;
      const facetParameter = typeof record.facetParameter === "string"
        ? record.facetParameter
        : inheritedFacetParameter;
      const descriptor = typeof record.descriptor === "string" ? record.descriptor : "";
      const id = typeof record.id === "string" ? record.id : "";
      const isCountry = facetParameter?.toLowerCase().includes("country")
        && descriptor.toLowerCase() === "india";
      const isIndiaLocation = facetParameter?.toLowerCase().includes("location")
        && (descriptor.toLowerCase() === "india" || /,\s*india$/i.test(descriptor));
      if (facetParameter && id && (isCountry || isIndiaLocation)) {
        const ids = selections.get(facetParameter) || [];
        ids.push(id);
        selections.set(facetParameter, ids);
      }
      visit(record.values, facetParameter);
    };
    visit(value);
    const countryFacet = [...selections].find(([facetParameter]) => facetParameter.toLowerCase().includes("country"));
    if (countryFacet) return { facetParameter: countryFacet[0], ids: countryFacet[1] };
    const locationFacet = [...selections].find(([facetParameter]) => facetParameter.toLowerCase().includes("location"));
    if (locationFacet) {
      return { facetParameter: locationFacet[0], ids: locationFacet[1] };
    }
    return null;
}

async function fetchWorkday(boardKey: string, today: string, configuredSearchText?: string | null): Promise<FeedJob[]> {
    const board = parseWorkdayBoardKey(boardKey);
    const api = `https://${board.host}/wday/cxs/${encodeURIComponent(board.tenant)}/${encodeURIComponent(board.site)}`;
    const pageSize = 20;
    const searchTextOverride = configuredSearchText?.trim() || "";
    const fetchPage = async (
      offset: number,
      appliedFacets: Record<string, string[]> = {},
      searchText = "",
    ) => {
      const payload = await requestJson(`${api}/jobs`, "Workday", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appliedFacets, limit: pageSize, offset, searchText }),
      });
      const jobPostings = records(payload, "jobPostings", "Workday") as FeedJob[];
      const total = payload && typeof payload === "object" ? Number((payload as { total?: unknown }).total) : NaN;
      if (!Number.isFinite(total) || total < 0) throw new Error("Workday response did not contain a valid total count");
      const facets = payload && typeof payload === "object" ? (payload as { facets?: unknown }).facets : undefined;
      return { jobPostings, total, facets };
    };

    const initialPage = await fetchPage(0, {}, searchTextOverride);
    const indiaFacet = findIndiaFacet(initialPage.facets);
    let appliedFacets = indiaFacet ? { [indiaFacet.facetParameter]: indiaFacet.ids } : {};
    let searchText = searchTextOverride;
    let firstPage = searchTextOverride
      ? indiaFacet ? await fetchPage(0, appliedFacets, searchTextOverride) : initialPage
      : indiaFacet ? await fetchPage(0, appliedFacets) : await fetchPage(0, {}, "India");
    if (firstPage.total >= WORKDAY_RESULT_CAP) {
      if (searchTextOverride) {
        throw new Error(`Workday search text "${searchTextOverride}" did not narrow the board below the safe result cap`);
      }
      appliedFacets = {};
      searchText = "India";
      firstPage = await fetchPage(0, appliedFacets, searchText);
    }
    if (firstPage.total >= WORKDAY_RESULT_CAP) {
      throw new Error("Workday board could not be narrowed to India; refusing an unbounded fetch");
    }
    const listings = [...firstPage.jobPostings];
    if (Number.isFinite(firstPage.total) && firstPage.total > pageSize) {
      const offsets: number[] = [];
      for (let offset = pageSize; offset < firstPage.total; offset += pageSize) offsets.push(offset);
      for (let index = 0; index < offsets.length; index += 5) {
        const pages = await Promise.all(offsets.slice(index, index + 5).map((offset) => fetchPage(offset, appliedFacets, searchText)));
        for (const page of pages) listings.push(...page.jobPostings);
      }
    }

    const candidates = listings.filter((job) => job.externalPath && workdayPostedDate(text(job.postedOn), today));
    const details: FeedJob[] = [];
    for (let index = 0; index < candidates.length; index += 5) {
      const batch = candidates.slice(index, index + 5);
      const batchDetails = await Promise.all(batch.map(async (job) => {
        const jobUrl = new URL(String(job.externalPath), `https://${board.host}`);
        if (jobUrl.origin !== `https://${board.host}` || !jobUrl.pathname.startsWith("/job/")) {
          throw new Error("Workday returned a job path outside the official board");
        }
        let detailPayload: unknown;
        try {
          detailPayload = await requestJson(`${api}${jobUrl.pathname}`, "Workday job detail");
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "Workday job detail returned HTTP 403") throw error;
          console.warn(`Workday job detail is inaccessible; skipping ${jobUrl.toString()}`);
          return {
            id: String(job.externalPath),
            title: text(job.title),
            location: text(job.locationsText),
            postedOn: text(job.postedOn),
            applyUrl: jobUrl.toString(),
            description: "",
          };
        }
        if (!detailPayload || typeof detailPayload !== "object") {
          throw new Error("Workday job detail returned an invalid response");
        }
        const info = (detailPayload as { jobPostingInfo?: Record<string, unknown> }).jobPostingInfo;
        if (!info || typeof info !== "object") throw new Error("Workday job detail did not include jobPostingInfo");
        const externalUrl = text(info.externalUrl);
        let applyUrl = jobUrl.toString();
        if (externalUrl) {
          const officialJobUrl = new URL(externalUrl);
          if (officialJobUrl.origin !== `https://${board.host}` || !officialJobUrl.pathname.includes("/job/")) {
            throw new Error("Workday returned a job URL outside the official board");
          }
          applyUrl = officialJobUrl.toString();
        }
        return {
          id: text(info.jobReqId) || String(job.externalPath),
          title: text(info.title) || text(job.title),
          location: text(info.location) || text(job.locationsText),
          postedOn: text(info.postedOn) || text(job.postedOn),
          applyUrl,
          description: text(info.jobDescription),
        };
      }));
      details.push(...batchDetails);
    }
    return details;
}

type SmartRecruitersPage = { content: Record<string, unknown>[]; totalFound: number };

async function fetchSmartRecruiters(boardKey: string, today: string): Promise<FeedJob[]> {
    const board = encodeURIComponent(boardKey);
    const pageSize = 100;
    const fetchPage = async (offset: number): Promise<SmartRecruitersPage> => {
      const payload = await requestJson(
        `https://api.smartrecruiters.com/v1/companies/${board}/postings?limit=${pageSize}&offset=${offset}`,
        "SmartRecruiters",
      );
      const content = records(payload, "content", "SmartRecruiters");
      const totalFound = payload && typeof payload === "object" ? Number((payload as { totalFound?: unknown }).totalFound) : NaN;
      if (!Number.isFinite(totalFound) || totalFound < 0) {
        throw new Error("SmartRecruiters response did not contain a valid totalFound count");
      }
      return { content, totalFound };
    };

    const firstPage = await fetchPage(0);
    const postings = [...firstPage.content];
    if (Number.isFinite(firstPage.totalFound) && firstPage.totalFound > pageSize) {
      const offsets: number[] = [];
      for (let offset = pageSize; offset < firstPage.totalFound; offset += pageSize) offsets.push(offset);
      for (let index = 0; index < offsets.length; index += 5) {
        const pages = await Promise.all(offsets.slice(index, index + 5).map(fetchPage));
        for (const page of pages) postings.push(...page.content);
      }
    }

    const candidates = postings.filter((posting) =>
      posting.id && isRecentSourceDate(text(posting.releasedDate), today),
    );
    const details: FeedJob[] = [];
    for (let index = 0; index < candidates.length; index += 5) {
      const batch = candidates.slice(index, index + 5);
      const batchDetails = await Promise.all(batch.map(async (posting) => {
        const detailPayload = await requestJson(
          `https://api.smartrecruiters.com/v1/companies/${board}/postings/${encodeURIComponent(String(posting.id))}`,
          "SmartRecruiters job detail",
        );
        if (!detailPayload || typeof detailPayload !== "object") {
          throw new Error("SmartRecruiters job detail returned an invalid response");
        }
        const detail = detailPayload as Record<string, unknown>;
        const location = detail.location && typeof detail.location === "object"
          ? detail.location as Record<string, unknown>
          : {};
        const jobAd = detail.jobAd && typeof detail.jobAd === "object"
          ? detail.jobAd as { sections?: Record<string, { text?: string }> }
          : {};
        const sections = jobAd.sections || {};
        const description = [
          sections.jobDescription?.text,
          sections.qualifications?.text,
          sections.additionalInformation?.text,
        ].filter((value): value is string => typeof value === "string" && value.length > 0).join("\n");
        const employment = detail.typeOfEmployment && typeof detail.typeOfEmployment === "object"
          ? (detail.typeOfEmployment as { label?: unknown }).label
          : null;
        return {
          id: text(detail.id) || String(posting.id),
          title: text(detail.name) || text(posting.name),
          location: text(location.fullLocation) || [
            text(location.city),
            text(location.region),
            text(location.country),
          ].filter(Boolean).join(", "),
          isRemote: location.remote === true,
          applyUrl: text(detail.applyUrl),
          publishedAt: text(detail.releasedDate) || text(posting.releasedDate),
          description,
          employmentLabel: text(employment),
        };
      }));
      details.push(...batchDetails);
    }
    return details;
}

function cognizantApplyUrl(value: string) {
  const safeUrl = secureApplyUrl(value);
  if (!safeUrl) return null;
  const url = new URL(safeUrl);
  return url.origin === "https://careers.cognizant.com" && url.pathname.startsWith("/india-en/jobs/")
    ? url.toString()
    : null;
}

function validCognizantPublisherUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Cognizant RSS publisher URL was invalid");
  }
  if (url.origin !== "https://www.cognizant.com") {
    throw new Error("Cognizant RSS publisher URL did not match the official company site");
  }
}

async function fetchCognizant(boardKey: string, today: string): Promise<FeedJob[]> {
  if (boardKey !== COGNIZANT_BOARD_KEY) throw new Error("Cognizant feed key must be india-en");
  const response = await fetch(COGNIZANT_RSS_URL, {
    headers: {
      Accept: "application/rss+xml, application/xml, text/xml",
      "User-Agent": "LifeSciJobsIndia/1.0",
    },
    signal: AbortSignal.timeout(15000),
    cache: "force-cache",
    next: { revalidate: 300 },
  });
  if (!response.ok) throw new Error(`Cognizant RSS returned HTTP ${response.status}`);

  const parsed: unknown = cognizantRssParser.parse(await response.text());
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Cognizant RSS response was not a valid XML document");
  }
  const feedRoot = (parsed as Record<string, unknown>).source;
  if (!feedRoot || typeof feedRoot !== "object" || Array.isArray(feedRoot)) {
    throw new Error("Cognizant RSS response did not contain a source element");
  }
  const root = feedRoot as Record<string, unknown>;
  if (text(root.publisher).toLowerCase() !== "cognizant") {
    throw new Error("Cognizant RSS publisher did not match the verified company");
  }
  validCognizantPublisherUrl(text(root.publisherUrl));
  if (!("job" in root)) throw new Error("Cognizant RSS response did not contain job entries");

  return asArray(root.job).flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const job = value as Record<string, unknown>;
    const title = text(job.title).trim();
    const id = text(job.requisitionid) || text(job.apijobid) || text(job.referencenumber);
    const applyUrl = cognizantApplyUrl(text(job.url));
    if (
      !id
      || !title
      || !cognizantDomain(title)
      || text(job.country).trim().toLowerCase() !== "india"
      || !isRecentSourceDate(text(job.date), today)
      || !applyUrl
    ) return [];
    return [{
      id,
      title,
      city: text(job.city),
      state: text(job.state),
      country: text(job.country),
      applyUrl,
      publishedAt: text(job.date),
      description: text(job.description),
      employmentLabel: text(job.jobtype),
    }];
  });
}

async function fetchFeed(source: FeedSource, today: string): Promise<FeedJob[]> {
    if (source.provider === "greenhouse") return fetchGreenhouse(source.board_key, today);
    if (source.provider === "workday") return fetchWorkday(source.board_key, today, source.search_text);
    if (source.provider === "smartrecruiters") return fetchSmartRecruiters(source.board_key, today);
    if (source.provider === "successfactors") return fetchSuccessFactors(source.board_key, today);
    if (source.provider === "cognizant") return fetchCognizant(source.board_key, today);
    const board = encodeURIComponent(source.board_key);

  const endpoint = source.provider === "lever"
    ? `https://api.lever.co/v0/postings/${board}?mode=json`
    : `https://api.ashbyhq.com/posting-api/job-board/${board}`;
  const response = await fetch(endpoint, {
    headers: { Accept: "application/json", "User-Agent": "LifeSciJobsIndia/1.0" },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`${source.provider} returned HTTP ${response.status}`);
  const payload: unknown = await response.json();
  if (source.provider === "lever") {
    if (!Array.isArray(payload)) throw new Error("Lever response did not contain a jobs list");
    return payload as FeedJob[];
  }
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { jobs?: unknown }).jobs)) {
    throw new Error("Ashby response did not contain a jobs list");
  }
  return (payload as { jobs: FeedJob[] }).jobs;
}

function postedDate(source: FeedSource, job: FeedJob, today: string) {
  if (source.provider === "lever") return sourceDate(job.createdAt);
  if (source.provider === "ashby" || source.provider === "smartrecruiters") return sourceDate(job.publishedAt);
  if (source.provider === "workday") return workdayPostedDate(text(job.postedOn), today);
  if (source.provider === "cognizant") return sourceDate(job.publishedAt);
  return sourceDate(job.first_published);
}

function locationText(source: FeedSource, job: FeedJob) {
  if (source.provider === "lever") return text(job.categories?.location) || text(job.location);
  if (source.provider === "greenhouse") {
    return typeof job.location === "object" ? text(job.location?.name) : text(job.location);
  }
  if (source.provider === "smartrecruiters") {
    return typeof job.location === "object" ? text(job.location?.fullLocation) : text(job.location);
  }
  if (source.provider === "cognizant") {
    return [job.city, job.state, job.country].map(text).filter(Boolean).join(", ");
  }
  return text(job.location);
}

function applicationUrl(source: FeedSource, job: FeedJob) {
  if (source.provider === "lever") return secureApplyUrl(text(job.applyUrl) || text(job.hostedUrl));
  if (source.provider === "greenhouse") return secureApplyUrl(text(job.absolute_url));
  if (source.provider === "cognizant") return cognizantApplyUrl(text(job.applyUrl));
  return secureApplyUrl(text(job.applyUrl) || text(job.jobUrl));
}

async function loadActiveFeedSources(supabase: SupabaseClient) {
  const baseSourceColumns = "id, company_id, provider, board_key, domain, role_category, last_fetched_at, companies(slug)";
  const sourceResult = await supabase
    .from("company_job_sources")
    .select(`${baseSourceColumns}, search_text`)
    .eq("active", true)
    .eq("official_source_confirmed", true);
  let sources = (sourceResult.data || []) as FeedSource[];
  if (
    sourceResult.error
    && ["42703", "PGRST100", "PGRST204"].includes(sourceResult.error.code)
    && /search_text/i.test(sourceResult.error.message)
  ) {
    console.warn("Feed search filters are unavailable until the company_job_sources.search_text column is added.");
    const legacySourceResult = await supabase
      .from("company_job_sources")
      .select(baseSourceColumns)
      .eq("active", true)
      .eq("official_source_confirmed", true);
    if (legacySourceResult.error) {
      throw new Error(`Could not load active job feeds: ${legacySourceResult.error.message}`);
    }
    sources = (legacySourceResult.data || []) as FeedSource[];
  } else if (sourceResult.error) {
    throw new Error(`Could not load active job feeds: ${sourceResult.error.message}`);
  }
  return sources;
}

function selectWorkdaySources(sources: FeedSource[]) {
  const workdaySources = sources
    .filter((source) => source.provider === "workday")
    .sort((left, right) => {
      const leftFetchedAt = Date.parse(left.last_fetched_at ?? "");
      const rightFetchedAt = Date.parse(right.last_fetched_at ?? "");
      const leftTimestamp = Number.isFinite(leftFetchedAt) ? leftFetchedAt : 0;
      const rightTimestamp = Number.isFinite(rightFetchedAt) ? rightFetchedAt : 0;
      return leftTimestamp - rightTimestamp || left.id.localeCompare(right.id);
    });
  return {
    selected: workdaySources.slice(0, WORKDAY_FEEDS_PER_RUN),
    deferred: Math.max(0, workdaySources.length - WORKDAY_FEEDS_PER_RUN),
  };
}

export async function getWorkdayFeedConfigs(supabase: SupabaseClient) {
  const sources = await loadActiveFeedSources(supabase);
  const { selected, deferred } = selectWorkdaySources(sources);
  return {
    today: indiaDateKey(new Date()),
    sources: selected.map(({ id, board_key, search_text }) => ({ id, board_key, search_text })),
    deferred,
  };
}

function buildFeedRows(source: FeedSource, jobs: FeedJob[], today: string) {
  return jobs.flatMap((job) => {
    const title = text(job.title).trim();
    const location = locationText(source, job);
    const remote = Boolean(job.isRemote) || /remote|work from home/i.test(location);
    const date = postedDate(source, job, today);
    const applyUrl = applicationUrl(source, job);
    const description = plainDescription(job);
    const domain = source.provider === "cognizant" ? cognizantDomain(title) : source.domain;
    const matchesConfiguredCity = source.provider !== "workday"
      || workdayLocationMatchesSearchCity(source.search_text, location);
    if (!job.id || !title || !domain || !date || !isRecentIndiaDate(date, today) || !isIndiaLocation(location) || !matchesConfiguredCity || !applyUrl || !description) return [];
    const externalId = String(job.id);
    const suffix = createHash("sha256").update(`${source.id}:${externalId}`).digest("hex").slice(0, 10);
    const loc = locationFields(location);
    const companySlug = source.companies[0]?.slug || source.company_id;
    return [{
      company_id: source.company_id,
      title: title.slice(0, 160),
      slug: `${slugPart(title)}-${slugPart(companySlug).slice(0, 35)}-${suffix}`,
      domain,
      role_category: source.provider === "cognizant" ? null : source.role_category,
      description,
      responsibilities: [],
      skills: [],
      experience_min: null,
      experience_max: null,
      education: [],
      city: loc.city,
      state: loc.state,
      remote,
      job_type: text(job.employmentType) || text(job.employmentLabel) || text(job.categories?.commitment) || null,
      apply_url: applyUrl,
      apply_email: null,
      posted_date: date,
      last_date: null,
      last_verified_date: today,
      status: "live",
      source: "feed",
      source_id: source.id,
      external_id: externalId,
      verified: true,
      no_fee_declared: true,
    }];
  });
}

async function saveFeedJobs(supabase: SupabaseClient, source: FeedSource, jobs: FeedJob[], today: string) {
  const rows = buildFeedRows(source, jobs, today);
  let added = 0;
  if (rows.length) {
    const { data, error: insertError } = await supabase.from("jobs")
      .upsert(rows, { onConflict: "source_id,external_id", ignoreDuplicates: true })
      .select("id");
    if (insertError) throw new Error(`Could not save fetched jobs: ${insertError.message}`);
    added = data?.length || 0;

    const rowsByPostedDate = new Map<string, string[]>();
    for (const row of rows) {
      const externalIds = rowsByPostedDate.get(row.posted_date) || [];
      externalIds.push(row.external_id);
      rowsByPostedDate.set(row.posted_date, externalIds);
    }
    for (const [postedDate, externalIds] of rowsByPostedDate) {
      const { error: publicationError } = await supabase.from("jobs")
        .update({
          posted_date: postedDate,
          status: "live",
          verified: true,
          no_fee_declared: true,
          last_verified_date: today,
        })
        .eq("source_id", source.id)
        .eq("source", "feed")
        .in("external_id", externalIds)
        .neq("status", "rejected");
      if (publicationError) throw new Error(`Could not publish fetched jobs: ${publicationError.message}`);
    }
  }
  return { source: source.id, fetched: jobs.length, added, skipped: jobs.length - rows.length };
}

async function setFeedFetchStatus(supabase: SupabaseClient, sourceId: string, error: string | null) {
  return supabase.from("company_job_sources")
    .update({ last_fetched_at: new Date().toISOString(), last_fetch_error: error })
    .eq("id", sourceId);
}

async function processFeedSource(
  supabase: SupabaseClient,
  source: FeedSource,
  today: string,
  loadJobs: () => Promise<FeedJob[]>,
) {
  try {
    const jobs = await loadJobs();
    const result = await saveFeedJobs(supabase, source, jobs, today);
    const { error: updateError } = await setFeedFetchStatus(supabase, source.id, null);
    if (updateError) throw new Error(`Could not update feed status: ${updateError.message}`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown feed error";
    const { error: updateError } = await setFeedFetchStatus(supabase, source.id, message.slice(0, 500));
    if (updateError) console.error(`Could not record feed failure for ${source.id}:`, updateError.message);
    console.error(`Could not fetch feed ${source.id}:`, message);
    return { source: source.id, fetched: 0, added: 0, skipped: 0, error: message };
  }
}

export async function importWorkdayFeedResults(supabase: SupabaseClient, feedResults: WorkdayFeedResult[]) {
  const sources = await loadActiveFeedSources(supabase);
  const { selected, deferred } = selectWorkdaySources(sources);
  if (feedResults.length !== selected.length) {
    throw new WorkdayFeedInputError("Workday result count does not match the selected feed batch");
  }
  const selectedById = new Map(selected.map((source) => [source.id, source]));
  const seen = new Set<string>();
  const today = indiaDateKey(new Date());
  const results = await Promise.all(feedResults.map(async (feedResult) => {
    const source = selectedById.get(feedResult.sourceId);
    if (!source || seen.has(feedResult.sourceId)) {
      throw new WorkdayFeedInputError("Workday result contains an unselected or duplicate feed source");
    }
    seen.add(feedResult.sourceId);
    if (feedResult.error) {
      return processFeedSource(supabase, source, today, async () => {
        throw new Error(feedResult.error);
      });
    }
    if (!feedResult.jobs) throw new WorkdayFeedInputError("Workday result did not contain jobs or an error");
    return processFeedSource(supabase, source, today, async () => feedResult.jobs || []);
  }));
  return {
    today,
    sources: results.length,
    deferred,
    added: results.reduce((sum, item) => sum + item.added, 0),
    results,
  };
}

export async function fetchTodayJobs(supabase: SupabaseClient, options: { skipWorkday?: boolean } = {}) {
  const allSources = await loadActiveFeedSources(supabase);
  const { selected: selectedWorkdaySources } = selectWorkdaySources(allSources);
  const selectedWorkdayIds = new Set(selectedWorkdaySources.map((source) => source.id));
  const selectedSources = allSources.filter((source) => (
    source.provider !== "workday"
    || (!options.skipWorkday && selectedWorkdayIds.has(source.id))
  ));
  const deferredSources = allSources.length - selectedSources.length;
  const today = indiaDateKey(new Date());
  const results: { source: string; fetched: number; added: number; skipped: number; error?: string }[] = [];

  for (let index = 0; index < selectedSources.length; index += 5) {
    const batch = selectedSources.slice(index, index + 5);
    const batchResults = await Promise.all(batch.map((source) => processFeedSource(
      supabase,
      source,
      today,
      () => fetchFeed(source, today),
    )));
    results.push(...batchResults);
  }
  return {
    today,
    sources: results.length,
    deferred: deferredSources,
    added: results.reduce((sum, item) => sum + item.added, 0),
    results,
  };
}
