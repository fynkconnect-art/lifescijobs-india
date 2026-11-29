import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Job } from "@/lib/jobs";
import { createHmac } from "node:crypto";

export function createUnsubscribeToken(email: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const payload = Buffer.from(email).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export async function notifyMatchingAlerts(job: Job) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.ALERTS_FROM_EMAIL;
  const supabase = createSupabaseAdminClient();
  if (!apiKey || !from || !supabase) {
    console.info("Job alert email delivery is not configured; approved job remains published.");
    return;
  }
  const { data: alerts, error } = await supabase.from("alerts").select("email, domain, city, experience").eq("channel", "email");
  if (error) throw new Error(`Could not load matching alerts: ${error.message}`);
  const location = `${job.city || ""} ${job.state || ""}`.toLowerCase();
  const recipients = (alerts || []).filter((alert) => {
    const domainMatches = !alert.domain?.length || alert.domain.includes(job.domain);
    const cityMatches = !alert.city?.length || alert.city.some((city: string) => city.toLowerCase() === "remote" ? job.remote : location.includes(city.toLowerCase()));
    const alertLevel = alert.experience;
    const expMatches = !alertLevel || matchesExperience(job, alertLevel);
    return domainMatches && cityMatches && expMatches && alert.email;
  });
  const uniqueEmails = [...new Set(recipients.map((alert) => alert.email as string))];
  for (const email of uniqueEmails) {
    const token = createUnsubscribeToken(email);
    if (!token) throw new Error("Cannot include a working unsubscribe link: Supabase service role key is not configured.");
    const unsubscribeUrl = `${process.env.NEXT_PUBLIC_SITE_URL || ""}/alerts?token=${encodeURIComponent(token)}`;
    const oneClickUnsubscribeUrl = `${process.env.NEXT_PUBLIC_SITE_URL || ""}/api/alerts/unsubscribe?token=${encodeURIComponent(token)}`;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `New verified role: ${job.title}`,
        text: `${job.title} · ${job.domain}${job.city ? ` · ${job.city}` : ""}\n\nView the verified role: ${process.env.NEXT_PUBLIC_SITE_URL || ""}/jobs/${job.slug}\n\nYou received this because you subscribed to PharmaPatrika job alerts. Unsubscribe: ${unsubscribeUrl}`,
        headers: { "List-Unsubscribe": `<${oneClickUnsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
    });
    if (!response.ok) throw new Error(`Email provider rejected an alert (${response.status}): ${await response.text()}`);
  }

  function matchesExperience(job: Job, experience: string) {
    const minimum = job.experience_min ?? 0;
    const maximum = job.experience_max ?? 99;
    if (experience === "Fresher") return minimum === 0;
    const [low, high] = experience === "10+" ? [10, 99] : experience.split("-").map(Number);
    return minimum <= high && maximum >= low;
  }
}
