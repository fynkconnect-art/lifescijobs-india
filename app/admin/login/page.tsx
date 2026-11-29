import Link from "next/link";

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const signup = params.mode === "signup";
  return (
    <div className="container max-w-lg py-12">
      <p className="text-sm font-semibold text-brand-700">Employer and admin access</p><h1 className="mt-1 text-3xl font-bold text-ink">{signup ? "Create employer account" : "Sign in"}</h1>
      {params.error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">We couldn’t complete that request. Check your details or contact the site admin.</p>}
      {params.registered && <p role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">Account request received. Verify your email, then sign in.</p>}
      <form action={signup ? "/api/auth/signup" : "/api/auth/login"} method="post" className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <label className="block text-sm font-semibold">Email<input required type="email" name="email" autoComplete="email" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
        <label className="block text-sm font-semibold">Password<input required type="password" name="password" minLength={signup ? 10 : 1} autoComplete={signup ? "new-password" : "current-password"} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" />{signup && <span className="mt-1 block text-xs font-normal text-slate-500">Use at least 10 characters.</span>}</label>
        <button className="w-full rounded-lg bg-brand-600 px-4 py-3 font-bold text-white">{signup ? "Create account" : "Sign in"}</button>
        <p className="text-center text-sm text-slate-500">{signup ? "Already registered?" : "Employer new here?"} <Link className="font-semibold text-brand-700" href={signup ? "/admin/login" : "/admin/login?mode=signup"}>{signup ? "Sign in" : "Create an employer account"}</Link></p>
        <p className="text-xs leading-5 text-slate-400">New accounts receive employer access only. Admin access is granted separately by the site owner.</p>
      </form>
    </div>
  );
}
