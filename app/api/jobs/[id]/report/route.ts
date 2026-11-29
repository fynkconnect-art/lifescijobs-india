import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const form = await request.formData();
  const reason = String(form.get("reason") || "").trim();
  const allowedReasons = ["Expired", "Incorrect information", "Suspicious or asks for money", "Other"];
  const supabase = await createSupabaseServerClient();
  const { data: job } = supabase ? await supabase.from("jobs").select("slug").eq("id", id).eq("status", "live").maybeSingle() : { data: null };
  if (!supabase || !job || !allowedReasons.includes(reason)) return new Response("Unable to submit report.", { status: 400 });
  const { error } = await supabase.from("reports").insert({ job_id: id, reason });
  if (error) {
    console.error("Could not save job report:", error.message);
    return new Response("Unable to submit report.", { status: 500 });
  }
  return Response.redirect(new URL(`/jobs/${job.slug}?reported=1`, request.url), 303);
}
