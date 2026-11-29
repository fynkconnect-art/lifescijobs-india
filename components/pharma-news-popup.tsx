"use client";

import { useEffect, useRef, useState } from "react";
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<PharmaNewsItem[]>([]);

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
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error("Daily pharma-news popup could not load:", error);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (items.length && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
    }
  }, [items]);

  function closePopup() {
    if (dialogRef.current?.open) dialogRef.current.close();
  }

  return (
    <dialog
      className="pharma-news-dialog"
      ref={dialogRef}
      aria-labelledby="pharma-news-title"
      onCancel={(event) => {
        event.preventDefault();
        closePopup();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closePopup();
      }}
    >
      <div className="pharma-news-heading">
        <div>
          <p>DAILY PHARMA BRIEFING</p>
          <h2 id="pharma-news-title">Today in Pharma</h2>
        </div>
        <button className="pharma-news-close" type="button" onClick={closePopup} aria-label="Close pharma news">×</button>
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
      <p className="pharma-news-attribution">Headlines and summaries from FDA and EMA. Read full articles at the source.</p>
    </dialog>
  );
}
