import { XMLParser } from "fast-xml-parser";

export type PharmaNewsItem = {
  title: string;
  source: string;
  summary: string;
  url: string;
  published_at: string;
};

type NewsFeed = {
  source: string;
  url: string;
};

type ParsedNewsItem = PharmaNewsItem;

const NEWS_FEEDS: NewsFeed[] = [
  {
    source: "U.S. FDA",
    url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml",
  },
  {
    source: "European Medicines Agency",
    url: "https://www.ema.europa.eu/en/news.xml",
  },
  {
    source: "Express Pharma (India)",
    url: "https://www.expresspharma.in/feed/",
  },
];

const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
}

function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object" && "#text" in value) {
    return text((value as { "#text": unknown })["#text"]);
  }
  return "";
}

function cleanText(value: unknown, maxLength: number): string {
  return text(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function parseNewsFeed(xml: string, feed: NewsFeed, fetchedAt = new Date()): ParsedNewsItem[] {
  const parsed = parser.parse(xml) as { rss?: { channel?: { item?: unknown } } };
  const items = asArray(parsed.rss?.channel?.item);
  const feedHost = new URL(feed.url).hostname;
  const oldestAllowed = fetchedAt.getTime() - 14 * 24 * 60 * 60 * 1000;

  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const title = cleanText(record.title, 240);
    const summary = cleanText(record.description, 420);
    const publishedDate = new Date(text(record.pubDate));
    const publishedAt = Number.isNaN(publishedDate.getTime()) ? fetchedAt : publishedDate;
    let url: URL;

    try {
      url = new URL(text(record.link), feed.url);
    } catch {
      return [];
    }

    if (
      !title
      || url.hostname !== feedHost
      || !["http:", "https:"].includes(url.protocol)
      || publishedAt.getTime() < oldestAllowed
      || publishedAt.getTime() > fetchedAt.getTime() + 24 * 60 * 60 * 1000
    ) {
      return [];
    }

    url.protocol = "https:";
    return [{
      title,
      source: feed.source,
      summary,
      url: url.toString(),
      published_at: publishedAt.toISOString(),
    }];
  });
}

export async function fetchLatestPharmaNews(fetcher: typeof fetch = fetch) {
  const fetchedAt = new Date();
  const feedResults = await Promise.all(NEWS_FEEDS.map(async (feed) => {
    try {
      const response = await fetcher(feed.url, {
        cache: "force-cache",
        headers: { "user-agent": "PharmaPatrika/1.0 (daily public RSS reader)" },
        signal: AbortSignal.timeout(10000),
        next: { revalidate: 3600 },
      });
      if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
      return { feed, items: parseNewsFeed(await response.text(), feed, fetchedAt) };
    } catch (error) {
      console.error(`Pharma news feed failed (${feed.source}):`, error);
      return { feed, items: [], error: "Could not read this source." };
    }
  }));
  if (feedResults.every((result) => result.error)) {
    throw new Error("All pharma news sources are unavailable.");
  }

  return {
    items: feedResults
      .flatMap((result) => result.items)
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
      .slice(0, 4),
  };
}
