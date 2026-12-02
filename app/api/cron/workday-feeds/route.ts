import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getWorkdayFeedConfigs,
  importWorkdayFeedResults,
  WorkdayFeedInputError,
  type WorkdayFeedJob,
  type WorkdayFeedResult,
} from "@/lib/job-feeds";
import { isCronAuthorized } from "@/lib/cron-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function getCronError(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "Job-feed cron is not configured." }, { status: 503 });
  if (!isCronAuthorized(request, secret)) return Response.json({ error: "Unauthorized." }, { status: 401 });
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isWorkdayFeedJob(value: unknown): value is WorkdayFeedJob {
  if (!isRecord(value)) return false;
  const hasStringId = typeof value.id === "string" || typeof value.id === "number";
  return hasStringId
    && typeof value.title === "string"
    && typeof value.location === "string"
    && typeof value.postedOn === "string"
    && typeof value.applyUrl === "string"
    && typeof value.description === "string";
}

function parseWorkdayResults(value: unknown): WorkdayFeedResult[] | null {
  if (!isRecord(value) || !Array.isArray(value.results) || value.results.length > 2) return null;
  const results: WorkdayFeedResult[] = [];
  for (const result of value.results) {
    if (!isRecord(result) || typeof result.sourceId !== "string" || !result.sourceId) return null;
    if (result.error !== undefined) {
      if (typeof result.error !== "string" || result.error.length === 0 || result.jobs !== undefined) return null;
      results.push({ sourceId: result.sourceId, error: result.error.slice(0, 500) });
      continue;
    }
    if (!Array.isArray(result.jobs) || result.jobs.length > 300 || !result.jobs.every(isWorkdayFeedJob)) return null;
    results.push({ sourceId: result.sourceId, jobs: result.jobs });
  }
  return results;
}

function getSupabase(request: Request): { supabase: SupabaseClient } | { response: Response } {
  const authError = getCronError(request);
  if (authError) return { response: authError };
  const supabase = createSupabaseAdminClient();
  if (!supabase) return { response: Response.json({ error: "Supabase service credentials are not configured." }, { status: 503 }) };
  return { supabase };
}

export async function GET(request: Request) {
  const context = getSupabase(request);
  if ("response" in context) return context.response;
  try {
    const result = await getWorkdayFeedConfigs(context.supabase);
    return Response.json(result);
  } catch (error) {
    console.error("Could not load Workday feed configuration:", error);
    return Response.json({ error: "Could not load Workday feed configuration." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const context = getSupabase(request);
  if ("response" in context) return context.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON request body." }, { status: 400 });
  }
  const results = parseWorkdayResults(body);
  if (!results) return Response.json({ error: "Invalid Workday feed results." }, { status: 400 });
  try {
    const result = await importWorkdayFeedResults(context.supabase, results);
    return Response.json(result, { status: result.results.some((item) => "error" in item) ? 207 : 200 });
  } catch (error) {
    console.error("Could not import Workday feed results:", error);
    return Response.json(
      { error: "Could not import Workday feed results." },
      { status: error instanceof WorkdayFeedInputError ? 400 : 500 },
    );
  }
}
