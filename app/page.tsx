import { TodayJobsBoard } from "@/components/today-jobs-board";
import { indiaDateKey } from "@/lib/india-date";
import { getJobs } from "@/lib/jobs";

export default async function HomePage() {
  const today = indiaDateKey(new Date());
  const jobs = (await getJobs({})).filter((job) => job.posted_date === today);
  return <TodayJobsBoard jobs={jobs} today={today} />;
}
