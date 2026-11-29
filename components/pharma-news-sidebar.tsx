"use client";

import { useEffect, useState } from "react";
import type { PharmaNewsItem } from "@/lib/news";

export function PharmaNewsSidebar() {
  const [items, setItems] = useState<PharmaNewsItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadNews() {
      try {
        const response = await fetch("/api/news", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(`News request returned HTTP ${response.status}`);
        const news = await response.json() as PharmaNewsItem[];
        if (!Array.isArray(news)) throw new Error("News response was not a list.");
        setItems(news);
        setHasError(false);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Pharma news sidebar could not load:", error);
          setHasError(true);
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    void loadNews();
    const interval = window.setInterval(() => void loadNews(), 60 * 60 * 1000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  return (
    <aside className="pharma-news-sidebar" aria-labelledby="pharma-news-title">
      <div className="pharma-news-sidebar-heading">
        <div>
          <p>DAILY PHARMA BRIEFING</p>
          <h2 id="pharma-news-title">Today in Pharma</h2>
        </div>
        <span className="pharma-news-auto-label">Auto-updated</span>
      </div>
      {isLoading && <p className="pharma-news-status">Loading latest headlines…</p>}
      {!isLoading && hasError && !items.length && (
        <p className="pharma-news-status">News is temporarily unavailable. Please check back soon.</p>
      )}
      {!isLoading && !hasError && !items.length && (
        <p className="pharma-news-status">No recent headlines right now. Please check back later.</p>
      )}
      {!!items.length && (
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
      )}
      {hasError && !!items.length && <p className="pharma-news-status">Couldn’t refresh. Showing latest loaded headlines.</p>}
      <p className="pharma-news-attribution">Headlines and summaries from FDA, EMA and Express Pharma. Read full articles at the source.</p>
    </aside>
  );
}
