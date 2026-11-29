import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const form = await request.formData();
  const email = String(form.get("email") || "").trim();
  const password = String(form.get("password") || "");
  const supabase = await createSupabaseServerClient();
  if (!supabase || password.length < 10) return Response.redirect(new URL("/admin/login?mode=signup&error=setup", request.url), 303);
  const { error } = await supabase.auth.signUp({ email, password, options: { data: { requested_role: "employer" } } });
  if (error) {
    console.error("Employer account registration failed:", error.message);
    return Response.redirect(new URL("/admin/login?mode=signup&error=signup", request.url), 303);
  }
  return Response.redirect(new URL("/admin/login?registered=1", request.url), 303);
}
