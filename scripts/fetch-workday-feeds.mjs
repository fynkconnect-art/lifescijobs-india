import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const workdayResultCap = 2000;
const workdayDetailCap = 100;
const maxRetries = 2;
const maxRetryAfterMs = 10000;

function text(value) {
  return typeof value === "string" ? value : "";
}

function parseWorkdayBoardKey(value) {
  const myWorkdayJobsMatch = /^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/([a-z0-9_-]+)$/i.exec(value);
  if (myWorkdayJobsMatch) {
    return {
      host: `${myWorkdayJobsMatch[1]}.${myWorkdayJobsMatch[2]}.myworkdayjobs.com`,
      tenant: myWorkdayJobsMatch[1],
      site: myWorkdayJobsMatch[3],
    };
  }
  const myWorkdaySiteMatch = /^(wd\d+)\.myworkdaysite\.com\/([a-z0-9-]+)\/([a-z0-9_-]+)$/i.exec(value);
  if (myWorkdaySiteMatch) {
    return {
      host: `${myWorkdaySiteMatch[1]}.myworkdaysite.com`,
      tenant: myWorkdaySiteMatch[2],
      site: myWorkdaySiteMatch[3],
    };
  }
  throw new Error("Invalid Workday board key");
}

function retryAfterMilliseconds(value) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));
}

async function requestJson(url, init = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        "User-Agent": "LifeSciJobsIndia/1.0",
        ...init.headers,
      },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (response.status === 429) {
      if (attempt === maxRetries) throw new Error("Workday returned HTTP 429");
      const retryAfter = retryAfterMilliseconds(response.headers.get("Retry-After"));
      const delay = retryAfter ?? 500 * 2 ** attempt;
      if (delay > maxRetryAfterMs) {
        throw new Error("Workday returned HTTP 429 with Retry-After beyond the in-request retry window");
      }
      await wait(delay + (retryAfter === null ? Math.floor(Math.random() * 250) : 0));
      continue;
    }
    if (!response.ok) throw new Error(`Workday returned HTTP ${response.status}`);
    return response.json();
  }
  throw new Error("Workday request retry limit exceeded");
}

function findIndiaFacet(value) {
  const selections = new Map();
  const visit = (item, inheritedFacetParameter) => {
    if (Array.isArray(item)) {
      for (const child of item) visit(child, inheritedFacetParameter);
      return;
    }
    if (!item || typeof item !== "object") return;
    const facetParameter = typeof item.facetParameter === "string"
      ? item.facetParameter
      : inheritedFacetParameter;
    const descriptor = typeof item.descriptor === "string" ? item.descriptor : "";
    const id = typeof item.id === "string" ? item.id : "";
    const isCountry = facetParameter?.toLowerCase().includes("country")
      && descriptor.toLowerCase() === "india";
    const isIndiaLocation = facetParameter?.toLowerCase().includes("location")
      && (descriptor.toLowerCase() === "india" || /,\s*india$/i.test(descriptor));
    if (facetParameter && id && (isCountry || isIndiaLocation)) {
      const ids = selections.get(facetParameter) || [];
      ids.push(id);
      selections.set(facetParameter, ids);
    }
    visit(item.values, facetParameter);
  };
  visit(value);
  const countryFacet = [...selections].find(([facetParameter]) => facetParameter.toLowerCase().includes("country"));
  if (countryFacet) return { facetParameter: countryFacet[0], ids: countryFacet[1] };
  const locationFacet = [...selections].find(([facetParameter]) => facetParameter.toLowerCase().includes("location"));
  return locationFacet ? { facetParameter: locationFacet[0], ids: locationFacet[1] } : null;
}

function indiaDateDaysBefore(today, days) {
  const midnight = Date.parse(`${today}T00:00:00+05:30`);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(midnight - days * 24 * 60 * 60 * 1000));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function workdayPostedDate(value, today) {
  const postedOn = value.trim().toLowerCase();
  if (postedOn === "posted today") return today;
  if (postedOn === "posted yesterday") return indiaDateDaysBefore(today, 1);
  const match = /^posted (\d+) days? ago$/.exec(postedOn);
  const days = match ? Number(match[1]) : NaN;
  return Number.isInteger(days) && days > 0 && days <= 7
    ? indiaDateDaysBefore(today, days)
    : null;
}

export async function fetchWorkdayJobs(source, today) {
  const board = parseWorkdayBoardKey(source.board_key);
  const api = `https://${board.host}/wday/cxs/${encodeURIComponent(board.tenant)}/${encodeURIComponent(board.site)}`;
  const searchTextOverride = source.search_text?.trim() || "";
  const fetchPage = async (offset, appliedFacets = {}, searchText = "") => {
    const payload = await requestJson(`${api}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appliedFacets, limit: 20, offset, searchText }),
    });
    if (!payload || !Array.isArray(payload.jobPostings)) {
      throw new Error("Workday response did not contain a jobPostings list");
    }
    const total = Number(payload.total);
    if (!Number.isFinite(total) || total < 0) {
      throw new Error("Workday response did not contain a valid total count");
    }
    return { jobPostings: payload.jobPostings, total, facets: payload.facets };
  };

  const initialPage = await fetchPage(0, {}, searchTextOverride);
  const indiaFacet = findIndiaFacet(initialPage.facets);
  let appliedFacets = indiaFacet ? { [indiaFacet.facetParameter]: indiaFacet.ids } : {};
  let searchText = searchTextOverride;
  let firstPage = searchTextOverride
    ? indiaFacet ? await fetchPage(0, appliedFacets, searchTextOverride) : initialPage
    : indiaFacet ? await fetchPage(0, appliedFacets) : await fetchPage(0, {}, "India");
  if (firstPage.total >= workdayResultCap) {
    if (searchTextOverride) {
      throw new Error(`Workday search text "${searchTextOverride}" did not narrow the board below the safe result cap`);
    }
    appliedFacets = {};
    searchText = "India";
    firstPage = await fetchPage(0, appliedFacets, searchText);
  }
  if (firstPage.total >= workdayResultCap) {
    throw new Error("Workday board could not be narrowed to India; refusing an unbounded fetch");
  }

  const listings = [...firstPage.jobPostings];
  if (firstPage.total > 20) {
    const offsets = [];
    for (let offset = 20; offset < firstPage.total; offset += 20) offsets.push(offset);
    for (let index = 0; index < offsets.length; index += 5) {
      const pages = await Promise.all(offsets.slice(index, index + 5).map(
        (offset) => fetchPage(offset, appliedFacets, searchText),
      ));
      for (const page of pages) listings.push(...page.jobPostings);
    }
  }

  const candidates = listings.filter((job) => job.externalPath && workdayPostedDate(text(job.postedOn), today));
  if (candidates.length > workdayDetailCap) {
    throw new Error(`Workday returned more than ${workdayDetailCap} recent postings; refusing an oversized import`);
  }
  const details = [];
  for (let index = 0; index < candidates.length; index += 5) {
    const batch = candidates.slice(index, index + 5);
    const batchDetails = await Promise.all(batch.map(async (job) => {
      const jobUrl = new URL(String(job.externalPath), `https://${board.host}`);
      if (jobUrl.origin !== `https://${board.host}` || !jobUrl.pathname.startsWith("/job/")) {
        throw new Error("Workday returned a job path outside the official board");
      }
      let detailPayload;
      try {
        detailPayload = await requestJson(`${api}${jobUrl.pathname}`);
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "Workday returned HTTP 403") throw error;
        return {
          id: String(job.externalPath),
          title: text(job.title),
          location: text(job.locationsText),
          postedOn: text(job.postedOn),
          applyUrl: jobUrl.toString(),
          description: "",
        };
      }
      const info = detailPayload?.jobPostingInfo;
      if (!info || typeof info !== "object") {
        throw new Error("Workday job detail did not include jobPostingInfo");
      }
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
        description: text(info.jobDescription).slice(0, 5000),
      };
    }));
    details.push(...batchDetails);
  }
  return details;
}

async function requestSite(path, secret, body) {
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl || !secret) throw new Error("SITE_URL and CRON_SECRET are required");
  const response = await fetch(`${siteUrl.replace(/\/+$/, "")}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(70000),
    cache: "no-store",
  });
  const textBody = await response.text();
  let data;
  try {
    data = textBody ? JSON.parse(textBody) : null;
  } catch {
    throw new Error(`Feed API returned invalid JSON (${response.status})`);
  }
  if (!response.ok) throw new Error(`Feed API returned HTTP ${response.status}`);
  return data;
}

export async function runWorkdaySync() {
  const secret = process.env.CRON_SECRET;
  const config = await requestSite("/api/cron/workday-feeds", secret);
  if (!config || !Array.isArray(config.sources) || config.sources.length > 2 || typeof config.today !== "string") {
    throw new Error("Feed API returned an invalid Workday configuration");
  }
  if (!config.sources.length) {
    console.log("No Workday feeds selected.");
    return;
  }
  const results = [];
  for (const source of config.sources) {
    try {
      results.push({ sourceId: source.id, jobs: await fetchWorkdayJobs(source, config.today) });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown Workday feed error";
      results.push({ sourceId: source.id, error: message.slice(0, 500) });
    }
  }
  const imported = await requestSite("/api/cron/workday-feeds", secret, { results });
  console.log(JSON.stringify(imported));
  if (imported?.results?.some((result) => result.error)) {
    throw new Error("One or more Workday feeds failed; check the response and admin dashboard.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runWorkdaySync().catch((error) => {
    console.error(error instanceof Error ? error.message : "Workday sync failed.");
    process.exitCode = 1;
  });
}
