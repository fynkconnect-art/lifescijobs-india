"use client";

import { useEffect, useState } from "react";
import type { PharmaNewsItem } from "@/lib/news";

const SEEN_KEY = "pharmapatrika-pharma-news-seen";

function indiaDateKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function PharmaNewsPopup() {
  const [items, setItems] = useState<PharmaNewsItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (window.localStorage.getItem(SEEN_KEY) === indiaDateKey()) return;

    const controller = new AbortController();
    fetch("/api/news", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`News request returned HTTP ${response.status}`);
        const news = await response.json() as PharmaNewsItem[];
        if (!Array.isArray(news)) throw new Error("News response was not a list.");
        if (news.length) {
          window.localStorage.setItem(SEEN_KEY, indiaDateKey());
          setItems(news);
          setIsOpen(window.matchMedia("(min-width: 1200px)").matches);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error("Daily pharma-news popup could not load:", error);
      });

    return () => controller.abort();
  }, []);

  function closePanel() {
    setIsOpen(false);
  }

  if (!items.length) return null;

  return (
    <>
      <aside
        id="pharma-news-panel"
        className={`pharma-news-panel${isOpen ? " is-open" : ""}`}
        aria-labelledby="pharma-news-title"
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
        <div className="pharma-news-heading">
          <div>
            <p>DAILY PHARMA BRIEFING</p>
            <h2 id="pharma-news-title">Today in Pharma</h2>
          </div>
          <button className="pharma-news-close" type="button" onClick={closePanel} aria-label="Close pharma news">×</button>
        </div>
        <div className="pharma-news-list">
          {items.map((item) => (
            <article className="pharma-news-item" key={item.url}>
              <p className="pharma-news-meta">
                <span>{item.source}</span>
                <time dateTime={item.published_at}>
                  {new Intl.DateTimeFormat("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }).format(new Date(item.published_at))}
                </time>
              </p>
              <h3><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a></h3>
              {item.summary && <p className="pharma-news-summary">{item.summary}</p>}
            </article>
          ))}
        </div>
        <p className="pharma-news-attribution">Headlines and summaries from FDA, EMA and Express Pharma. Read full articles at the source.</p>
      </aside>
      {!isOpen && (
        <button
          className="pharma-news-tab"
          type="button"
          aria-controls="pharma-news-panel"
          aria-expanded={false}
          aria-label={`Open pharma news, ${items.length} articles`}
          onClick={() => setIsOpen(true)}
        >
          Today in Pharma <span>{items.length}</span>
        </button>
      )}
    </>
  );
}
