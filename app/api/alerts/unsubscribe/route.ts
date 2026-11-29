import { createHmac, timingSafeEqual } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function getEmail(token: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let actual: Buffer;
  try { actual = Buffer.from(signature, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const email = Buffer.from(payload, "base64url").toString("utf8");
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const form = await request.formData();
  const token = String(form.get("token") || new URL(request.url).searchParams.get("token") || "");
  const email = getEmail(token);
  const admin = createSupabaseAdminClient();
  if (!email || !admin) return new Response("Invalid unsubscribe link.", { status: 400 });
  const { error } = await admin.from("alerts").delete().eq("email", email).eq("channel", "email");
  if (error) {
    console.error("Could not unsubscribe email alerts:", error.message);
    return new Response("Unable to unsubscribe right now.", { status: 500 });
  }
  return Response.redirect(new URL("/alerts?unsubscribed=1", request.url), 303);
}
