import { TodayJobsBoard } from "@/components/today-jobs-board";
import { getJobs } from "@/lib/jobs";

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

export default async function HomePage() {
  const today = indiaDateKey(new Date());
  const jobs = (await getJobs({})).filter((job) => job.posted_date === today);
  return <TodayJobsBoard jobs={jobs} today={today} />;
}
