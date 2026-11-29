import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchLatestPharmaNews, parseNewsFeed } from "../lib/news";

const feed = {
  source: "U.S. FDA",
  url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml",
};

test("RSS news parsing keeps attributed headlines and strips markup from summaries", () => {
  const xml = `<?xml version="1.0"?>
    <rss version="2.0"><channel><item>
      <title>FDA &amp; EMA announce an update</title>
      <link>http://www.fda.gov/news-events/press-announcements/example</link>
      <description><![CDATA[<p>New medicine &amp; safety information.</p>]]></description>
      <pubDate>Wed, 25 Nov 2026 10:00:00 GMT</pubDate>
    </item></channel></rss>`;

  const news = parseNewsFeed(xml, feed, new Date("2026-11-29T00:00:00Z"));

  assert.equal(news.length, 1);
  assert.equal(news[0].title, "FDA & EMA announce an update");
  assert.equal(news[0].summary, "New medicine & safety information.");
  assert.equal(news[0].source, "U.S. FDA");
  assert.equal(news[0].url, "https://www.fda.gov/news-events/press-announcements/example");
});

test("RSS news parsing excludes stale and off-source links", () => {
  const xml = `<rss><channel>
    <item>
      <title>Old update</title>
      <link>https://www.fda.gov/news/old</link>
      <pubDate>Wed, 1 Jan 2020 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Untrusted link</title>
      <link>https://www.fda.gov.evil.example/news</link>
      <pubDate>Wed, 25 Nov 2026 10:00:00 GMT</pubDate>
    </item>
  </channel></rss>`;

  assert.deepEqual(parseNewsFeed(xml, feed, new Date("2026-11-29T00:00:00Z")), []);
});

test("latest pharma news combines feeds and returns newest articles first", async () => {
  const now = Date.now();
  const fetcher: typeof fetch = async (input) => {
    const host = new URL(String(input)).hostname;
    const isFda = host === "www.fda.gov";
    const isEma = host === "www.ema.europa.eu";
    const source = isFda ? "www.fda.gov" : isEma ? "www.ema.europa.eu" : "www.expresspharma.in";
    const title = isFda ? "FDA announcement" : isEma ? "EMA announcement" : "India pharma announcement";
    const minutesAgo = isFda ? 10 : isEma ? 20 : 30;
    const publishedAt = new Date(now - minutesAgo * 60 * 1000).toUTCString();
    return new Response(`<rss><channel><item>
      <title>${title}</title>
      <link>https://${source}/news/example</link>
      <description>Official update</description>
      <pubDate>${publishedAt}</pubDate>
    </item></channel></rss>`);
  };

  const result = await fetchLatestPharmaNews(fetcher);

  assert.deepEqual(result.items.map((item) => item.title), ["FDA announcement", "EMA announcement", "India pharma announcement"]);
  assert.deepEqual(result.items.map((item) => item.source), ["U.S. FDA", "European Medicines Agency", "Express Pharma (India)"]);
});
