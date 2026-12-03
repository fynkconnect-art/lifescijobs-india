import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { parseWorkdayBoardKey, workdayApplicationUrl } from "./workday-url";
import { parseSuccessFactorsBoardKey, type SuccessFactorsBoard } from "./successfactors-url";
import {
  isOfficialTeamtailorJobUrl,
  isTeamtailorHostForCompany,
  parseTeamtailorBoardKey,
} from "./teamtailor-url";

type FeedSource = {
  id: string;
  company_id: string;
  provider: "lever" | "ashby" | "greenhouse" | "workday" | "smartrecruiters" | "successfactors" | "teamtailor" | "cognizant";
  board_key: string;
  domain: string;
  role_category: string | null;
  last_fetched_at: string | null;
  last_fetch_error: string | null;
  companies: FeedCompany[] | FeedCompany | null;
};

type FeedCompany = {
  slug: string;
  website?: string | null;
  careers_url?: string | null;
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
};

const FEED_LOOKBACK_DAYS = 7;
const WORKDAY_RESULT_CAP = 2000;
const WORKDAY_UNFILTERED_SCAN_LIMIT = 500;
const MAX_WORKDAY_FEEDS_PER_RUN = 2;
const WORKDAY_RATE_LIMIT_COOLDOWN_MS = 60 * 60 * 1000;
const SUCCESSFACTORS_RESULT_CAP = 500;
const SUCCESSFACTORS_PAGE_SIZE = 10;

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

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function sourceCompany(source: FeedSource) {
  return Array.isArray(source.companies) ? source.companies[0] || null : source.companies;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function array(value: unknown) {
  return value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
}

function xmlText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  const record = object(value);
  return record ? xmlText(record["#text"]) : "";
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
  const state = city
    ? INDIA_CITIES[city]
    : INDIA_STATES.find((candidate) => new RegExp(`\\b${candidate}\\b`, "i").test(location));
  return { city: city ? (city === "Bangalore" ? "Bengaluru" : city) : null, state: state || null };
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
const queuedWorkdayRequests: (() => void)[] = [];

async function withWorkdayRequestLimit<T>(operation: () => Promise<T>) {
  if (activeWorkdayRequests >= 2) {
    await new Promise<void>((resolve) => queuedWorkdayRequests.push(resolve));
  }
  activeWorkdayRequests++;
  try {
    return await operation();
  } finally {
    activeWorkdayRequests--;
    queuedWorkdayRequests.shift()?.();
  }
}

function retryAfterMilliseconds(response: Response) {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function requestJson(url: string, provider: string, init?: RequestInit): Promise<unknown> {
    const headers = new Headers({
      Accept: "application/json",
      "User-Agent": "LifeSciJobsIndia/1.0",
    });
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    const isWorkday = provider.startsWith("Workday");
    const send = () => fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      response = isWorkday
        ? await withWorkdayRequestLimit(send)
        : await send();
      if (!isWorkday || response.status !== 429 || attempt > 0) break;
      const retryAfter = retryAfterMilliseconds(response);
      const wait = retryAfter === null ? 1000 : retryAfter;
      if (wait > 5000) {
        await response.body?.cancel();
        break;
      }
      await response.body?.cancel();
      await delay(Math.max(100, wait));
    }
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

async function fetchWorkday(boardKey: string, today: string): Promise<FeedJob[]> {
    const board = parseWorkdayBoardKey(boardKey);
    const api = `https://${board.host}/wday/cxs/${encodeURIComponent(board.tenant)}/${encodeURIComponent(board.site)}`;
    const pageSize = 20;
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

    const initialPage = await fetchPage(0);
    const indiaFacet = findIndiaFacet(initialPage.facets);
    let appliedFacets = indiaFacet ? { [indiaFacet.facetParameter]: indiaFacet.ids } : {};
    let searchText = "";
    let firstPage = initialPage;
    if (indiaFacet) {
      firstPage = await fetchPage(0, appliedFacets);
    } else if (initialPage.total > WORKDAY_UNFILTERED_SCAN_LIMIT) {
      searchText = "India";
      firstPage = await fetchPage(0, appliedFacets, searchText);
    }
    if (firstPage.total >= WORKDAY_RESULT_CAP && !searchText) {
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
      for (let index = 0; index < offsets.length; index += 2) {
        const pages = await Promise.all(offsets.slice(index, index + 2).map((offset) => fetchPage(offset, appliedFacets, searchText)));
        for (const page of pages) listings.push(...page.jobPostings);
      }
    }

    const candidates = listings.filter((job) => job.externalPath && workdayPostedDate(text(job.postedOn), today));
    const details: FeedJob[] = [];
    for (let index = 0; index < candidates.length; index += 2) {
      const batch = candidates.slice(index, index + 2);
      const batchDetails = await Promise.all(batch.map(async (job) => {
        const jobUrl = new URL(String(job.externalPath), `https://${board.host}`);
        if (jobUrl.origin !== `https://${board.host}` || !jobUrl.pathname.startsWith("/job/")) {
          throw new Error("Workday returned a job path outside the official board");
        }
        const applicationPageUrl = workdayApplicationUrl(board, jobUrl.pathname);
        if (!applicationPageUrl) throw new Error("Workday returned a job path that could not be linked to its public board");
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
            applyUrl: applicationPageUrl,
            description: "",
          };
        }
        if (!detailPayload || typeof detailPayload !== "object") {
          throw new Error("Workday job detail returned an invalid response");
        }
        const info = (detailPayload as { jobPostingInfo?: Record<string, unknown> }).jobPostingInfo;
        if (!info || typeof info !== "object") throw new Error("Workday job detail did not include jobPostingInfo");
        return {
          id: text(info.jobReqId) || String(job.externalPath),
          title: text(info.title) || text(job.title),
          location: text(info.location) || text(job.locationsText),
          postedOn: text(info.postedOn) || text(job.postedOn),
          applyUrl: applicationPageUrl,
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

async function fetchFeed(source: FeedSource, today: string): Promise<FeedJob[]> {
    if (source.provider === "greenhouse") return fetchGreenhouse(source.board_key, today);
    if (source.provider === "workday") return fetchWorkday(source.board_key, today);
    if (source.provider === "smartrecruiters") return fetchSmartRecruiters(source.board_key, today);
    if (source.provider === "successfactors") return fetchSuccessFactors(source.board_key, today);
    if (source.provider === "teamtailor") {
      const board = parseTeamtailorBoardKey(source.board_key);
      const company = sourceCompany(source);
      const companyUrls = [company?.website, company?.careers_url]
        .filter((value): value is string => Boolean(value));
      if (!isTeamtailorHostForCompany(board, companyUrls)) {
        throw new Error("Teamtailor feed host does not match the company’s official website");
      }
      const response = await fetch(board.feedUrl, {
        headers: { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "LifeSciJobsIndia/1.0" },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Teamtailor returned HTTP ${response.status}`);
      if (!response.body) throw new Error("Teamtailor RSS response was empty");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > 5_000_000) {
          await reader.cancel();
          throw new Error("Teamtailor RSS response exceeded 5 MB");
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const xml = new TextDecoder().decode(bytes);
      if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
        throw new Error("Teamtailor returned invalid or unsafe RSS XML");
      }
      const parsed: unknown = new XMLParser({
        ignoreAttributes: true,
        parseTagValue: false,
        removeNSPrefix: true,
        trimValues: true,
      }).parse(xml);
      const channel = object(object(parsed)?.rss)?.channel;
      if (!object(channel)) throw new Error("Teamtailor response did not contain an RSS channel");
      return array(object(channel)?.item).flatMap((rawItem): FeedJob[] => {
        const item = object(rawItem);
        if (!item) return [];
        const locations = array(object(item.locations)?.location).map((rawLocation) => {
          const location = object(rawLocation);
          if (!location) return xmlText(rawLocation);
          const name = xmlText(location.name);
          return name || [
            xmlText(location.city),
            xmlText(location.region),
            xmlText(location.country),
          ].filter(Boolean).join(", ");
        }).filter(Boolean);
        const location = locations.join(" | ") || xmlText(item.location);
        const link = xmlText(item.link);
        const id = xmlText(item.guid) || link;
        if (!id || !link || !isOfficialTeamtailorJobUrl(link, board, companyUrls)) return [];
        const remoteStatus = xmlText(item.remoteStatus).toLowerCase();
        return [{
          id,
          title: xmlText(item.title),
          location,
          isRemote: remoteStatus.includes("remote"),
          applyUrl: link,
          publishedAt: xmlText(item.pubDate),
          description: xmlText(item.description) || xmlText(item.encoded),
          employmentLabel: xmlText(item.employmentType),
        }];
      });
    }
    if (source.provider === "cognizant") {
      throw new Error("Cognizant source has no supported public job-feed adapter");
    }
    if (source.provider !== "lever" && source.provider !== "ashby") {
      throw new Error(`Unsupported job-feed provider: ${source.provider}`);
    }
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
  if (source.provider === "ashby" || source.provider === "smartrecruiters" || source.provider === "teamtailor") {
    return sourceDate(job.publishedAt);
  }
  if (source.provider === "workday") return workdayPostedDate(text(job.postedOn), today);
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
  return text(job.location);
}

function applicationUrl(source: FeedSource, job: FeedJob) {
  if (source.provider === "lever") return secureApplyUrl(text(job.applyUrl) || text(job.hostedUrl));
  if (source.provider === "greenhouse") return secureApplyUrl(text(job.absolute_url));
  return secureApplyUrl(text(job.applyUrl) || text(job.jobUrl));
}

export async function fetchTodayJobs(supabase: SupabaseClient) {
  const { data: sources, error } = await supabase
    .from("company_job_sources")
    .select("id, company_id, provider, board_key, domain, role_category, last_fetched_at, last_fetch_error, companies(slug, website, careers_url)")
    .eq("active", true)
    .eq("official_source_confirmed", true);
  if (error) throw new Error(`Could not load active job feeds: ${error.message}`);
  const today = indiaDateKey(new Date());
  const { error: expireError } = await supabase.from("jobs")
    .update({ status: "expired" })
    .eq("source", "feed")
    .in("status", ["pending", "live"])
    .lt("posted_date", today);
  if (expireError) throw new Error(`Could not expire older feed jobs: ${expireError.message}`);
  const results: { source: string; fetched: number; added: number; skipped: number; error?: string; deferred?: true }[] = [];
  const feedSources = (sources || []) as FeedSource[];
  const workdaySources = feedSources.filter((source) => source.provider === "workday");
  const rateLimitedRecently = workdaySources.some((source) => {
    if (!source.last_fetch_error?.includes("returned HTTP 429") || !source.last_fetched_at) return false;
    const lastFetchedAt = Date.parse(source.last_fetched_at);
    const elapsed = Date.now() - lastFetchedAt;
    return Number.isFinite(lastFetchedAt) && elapsed >= 0 && elapsed < WORKDAY_RATE_LIMIT_COOLDOWN_MS;
  });
  const selectedWorkdaySources = new Set((rateLimitedRecently ? [] : workdaySources
    .sort((left, right) => {
      const leftFetched = left.last_fetched_at ? Date.parse(left.last_fetched_at) : 0;
      const rightFetched = right.last_fetched_at ? Date.parse(right.last_fetched_at) : 0;
      return leftFetched - rightFetched;
    })
    .slice(0, MAX_WORKDAY_FEEDS_PER_RUN)
    ).map((source) => source.id));
  const deferredWorkdaySources = feedSources.filter((source) =>
    source.provider === "workday" && !selectedWorkdaySources.has(source.id),
  );
  const scheduledSources = feedSources.filter((source) =>
    source.provider !== "workday" || selectedWorkdaySources.has(source.id),
  );

  for (let index = 0; index < scheduledSources.length; index += 5) {
    const batch = scheduledSources.slice(index, index + 5);
    const batchResults = await Promise.all(batch.map(async (source) => {
      try {
        const jobs = await fetchFeed(source, today);
        const rows = jobs.flatMap((job) => {
          const title = text(job.title).trim();
          const location = locationText(source, job);
          const remote = Boolean(job.isRemote) || /remote|work from home/i.test(location);
          const date = postedDate(source, job, today);
          const applyUrl = applicationUrl(source, job);
          const description = plainDescription(job);
          if (!job.id || !title || !isRecentIndiaDate(date, today) || !isIndiaLocation(location) || !applyUrl || !description) return [];
          const externalId = String(job.id);
          const suffix = createHash("sha256").update(`${source.id}:${externalId}`).digest("hex").slice(0, 10);
          const loc = locationFields(location);
          const companySlug = sourceCompany(source)?.slug || source.company_id;
          return [{
            company_id: source.company_id,
            title: title.slice(0, 160),
            slug: `${slugPart(title)}-${slugPart(companySlug).slice(0, 35)}-${suffix}`,
            domain: source.domain,
            role_category: source.role_category,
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
            last_verified_date: date === today ? today : null,
            status: date === today ? "live" : "pending",
            source: "feed",
            source_id: source.id,
            external_id: externalId,
            verified: date === today,
            no_fee_declared: false,
          }];
        });
        let added = 0;
        if (rows.length) {
          const { data, error: insertError } = await supabase.from("jobs")
            .upsert(rows, { onConflict: "source_id,external_id", ignoreDuplicates: true })
            .select("id");
          if (insertError) throw new Error(`Could not save fetched jobs: ${insertError.message}`);
          added = data?.length || 0;

          const todayExternalIds = rows
            .filter((row) => row.posted_date === today)
            .map((row) => row.external_id);
          if (todayExternalIds.length) {
            const { error: publishError } = await supabase.from("jobs")
              .update({ status: "live", verified: true, last_verified_date: today })
              .eq("source_id", source.id)
              .eq("posted_date", today)
              .eq("status", "pending")
              .in("external_id", todayExternalIds);
            if (publishError) throw new Error(`Could not auto-publish today's official jobs: ${publishError.message}`);
          }
        }
        const { error: updateError } = await supabase.from("company_job_sources")
          .update({ last_fetched_at: new Date().toISOString(), last_fetch_error: null })
          .eq("id", source.id);
        if (updateError) throw new Error(`Could not update feed status: ${updateError.message}`);
        return { source: source.id, fetched: jobs.length, added, skipped: jobs.length - rows.length };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown feed error";
        const { error: updateError } = await supabase.from("company_job_sources")
          .update({ last_fetched_at: new Date().toISOString(), last_fetch_error: message.slice(0, 500) })
          .eq("id", source.id);
        if (updateError) console.error(`Could not record feed failure for ${source.id}:`, updateError.message);
        console.error(`Could not fetch feed ${source.id}:`, message);
        return { source: source.id, fetched: 0, added: 0, skipped: 0, error: message };
      }
    }));
    results.push(...batchResults);
  }
  results.push(...deferredWorkdaySources.map((source) => ({
    source: source.id,
    fetched: 0,
    added: 0,
    skipped: 0,
    deferred: true as const,
  })));
  return {
    today,
    sources: results.length,
    deferred: deferredWorkdaySources.length,
    added: results.reduce((sum, item) => sum + item.added, 0),
    results,
  };
}
