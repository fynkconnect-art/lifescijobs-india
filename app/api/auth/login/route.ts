import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const form = await request.formData();
  const email = String(form.get("email") || "");
  const password = String(form.get("password") || "");
  const supabase = await createSupabaseServerClient();
  if (!supabase) return Response.redirect(new URL("/admin/login?error=setup", request.url), 303);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error("Account login failed:", error.message);
    return Response.redirect(new URL("/admin/login?error=login", request.url), 303);
  }
  return Response.redirect(new URL("/admin", request.url), 303);
}
