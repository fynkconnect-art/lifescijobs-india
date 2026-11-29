import { DOMAINS, EXPERIENCE } from "@/lib/constants";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const form = await request.formData();
  const email = String(form.get("email") || "").trim().toLowerCase();
  const domains = form.getAll("domain").map(String);
  const cities = [...form.getAll("city").map(String), ...String(form.get("otherCities") || "").split(",").map((city) => city.trim()).filter(Boolean)];
  const experience = String(form.get("experience") || "");
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const supabase = await createSupabaseServerClient();
  if (!supabase || !emailValid || !domains.length || domains.some((domain) => !DOMAINS.includes(domain as typeof DOMAINS[number])) ||
      cities.some((city) => city.length > 100) || !cities.length || !EXPERIENCE.includes(experience as typeof EXPERIENCE[number])) {
    return Response.redirect(new URL("/alerts?error=check-fields", request.url), 303);
  }
  const { error } = await supabase.from("alerts").insert({ email, domain: domains, city: cities, experience, channel: "email" });
  if (error) {
    console.error("Could not save job alert:", error.message);
    return Response.redirect(new URL("/alerts?error=save", request.url), 303);
  }
  return Response.redirect(new URL("/alerts?saved=1", request.url), 303);
}
