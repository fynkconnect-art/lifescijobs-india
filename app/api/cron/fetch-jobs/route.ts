import { fetchTodayJobs } from "@/lib/job-feeds";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isCronAuthorized } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "Job-feed cron is not configured." }, { status: 503 });
  if (!isCronAuthorized(request, secret)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) return Response.json({ error: "Supabase service credentials are not configured." }, { status: 503 });
  try {
    const skipWorkday = new URL(request.url).searchParams.get("skipWorkday") === "true";
    const result = await fetchTodayJobs(supabase, { skipWorkday });
    return Response.json(result, { status: result.results.some((item) => item.error) ? 207 : 200 });
  } catch (error) {
    console.error("Daily job-feed fetch failed:", error);
    return Response.json({ error: "Could not fetch daily job feeds." }, { status: 500 });
  }
}
