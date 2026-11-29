import type { Metadata } from "next";
import { DOMAINS, EXPERIENCE, LOCATIONS } from "@/lib/constants";

export const metadata: Metadata = { title: "Create a life science job alert" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  return (
    <div className="container max-w-3xl py-10">
      <p className="text-sm font-semibold text-brand-700">Stay in the loop</p><h1 className="mt-1 text-3xl font-bold text-ink">Create a job alert</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">Get an email when a matching, verified life science job is published. You can unsubscribe from any alert email.</p>
      {params.saved && <p role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">Your alert is active. We’ll email you when a matching verified role is posted.</p>}
      {params.unsubscribed && <p role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">Your email alerts have been unsubscribed.</p>}
      {params.error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">We couldn’t save that alert. Check the required fields and try again.</p>}
      {params.token && <UnsubscribeLink token={params.token} />}
      <AlertForm />
    </div>
  );
}

function UnsubscribeLink({ token }: { token: string }) {
  return <form action="/api/alerts/unsubscribe" method="post" className="mt-5 rounded-xl border border-slate-200 bg-white p-5"><input type="hidden" name="token" value={token} /><p className="text-sm text-slate-600">Confirm that you want to stop all PharmaPatrika job alert emails.</p><button className="mt-3 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Unsubscribe</button></form>;
}

function AlertForm() {
  return (
    <form action="/api/alerts" method="post" className="mt-7 space-y-5 rounded-xl border border-slate-200 bg-white p-6">
      <label className="block text-sm font-semibold">Email address<input required type="email" name="email" autoComplete="email" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
      <fieldset><legend className="mb-2 text-sm font-semibold">Domains</legend><div className="grid gap-2 sm:grid-cols-2">{DOMAINS.map((domain) => <label key={domain} className="flex gap-2 text-sm text-slate-600"><input type="checkbox" name="domain" value={domain} className="accent-brand-600" />{domain}</label>)}</div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold">Preferred locations</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{LOCATIONS.map((city) => <label key={city} className="flex gap-2 text-sm text-slate-600"><input type="checkbox" name="city" value={city} className="accent-brand-600" />{city}</label>)}</div><label className="mt-3 block text-xs text-slate-500">Additional cities (comma separated)<input name="otherCities" placeholder="e.g. Kochi, Kolkata" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></label></fieldset>
      <label className="block text-sm font-semibold">Experience level<select required name="experience" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Choose one</option>{EXPERIENCE.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="flex items-start gap-2 text-xs leading-5 text-slate-500"><input type="checkbox" required className="mt-1 accent-brand-600" />I agree to receive job alert emails. WhatsApp alerts are not available in v1.</label>
      <button className="rounded-lg bg-brand-600 px-5 py-3 text-sm font-bold text-white hover:bg-brand-700">Create alert</button>
    </form>
  );
}
