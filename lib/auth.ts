import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function requireUser(allowedRoles: string[] = []) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, user: null, role: null };
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase, user: null, role: null };
  const { data: profile } = await supabase.from("user_profiles").select("role").eq("id", user.id).maybeSingle();
  const role = profile?.role || null;
  if (allowedRoles.length && (!role || !allowedRoles.includes(role))) {
    return { supabase, user: null, role };
  }
  return { supabase, user, role };
}
