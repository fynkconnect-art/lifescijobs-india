import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { indiaDateKey } from "@/lib/india-date";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return new Response("Job application is temporarily unavailable.", { status: 503 });
  const currentDate = indiaDateKey(new Date());
  const verifiedSince = indiaDateKey(new Date(Date.now() - 45 * 86400000));
  const { data: job } = await supabase.from("jobs").select("apply_url, apply_email").eq("id", id).eq("status", "live").eq("verified", true).gte("last_verified_date", verifiedSince).or(`last_date.is.null,last_date.gte.${currentDate}`).maybeSingle();
  if (!job || (!job.apply_url && !job.apply_email)) return new Response("Application link is unavailable.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: counts, error: countError } = await admin.from("jobs").select("apply_clicks").eq("id", id).maybeSingle();
    if (countError) console.error("Could not read application click count:", countError.message);
    else if (counts) {
      const { error } = await admin.from("jobs").update({ apply_clicks: counts.apply_clicks + 1 }).eq("id", id);
      if (error) console.error("Could not log application click:", error.message);
    }
  }
  return Response.redirect(job.apply_url || `mailto:${job.apply_email}`, 302);
}
