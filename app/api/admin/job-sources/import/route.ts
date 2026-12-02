import { requireUser } from "@/lib/auth";
import { parseCsv } from "@/lib/csv";
import { inferFeedDomain, normalizeCompanyName, parseSupportedDiscoveryCandidate, teamtailorCandidateMatchesCompany } from "@/lib/job-source-import";

const MAX_FILE_SIZE = 2_000_000;
const MAX_ROWS = 2_000;

export async function POST(request: Request) {
  const { supabase, user } = await requireUser(["admin"]);
  if (!supabase || !user) return new Response("Forbidden", { status: 403 });

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv")) {
    return new Response("Upload the job-source discovery CSV.", { status: 400 });
  }
  if (file.size > MAX_FILE_SIZE) return new Response("Discovery CSV must be 2 MB or smaller.", { status: 413 });

  let parsed: string[][];
  try {
    parsed = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid CSV.";
    return new Response(message, { status: 400 });
  }
  if (parsed.length < 2 || parsed.length > MAX_ROWS + 1) {
    return new Response(`CSV must contain between 1 and ${MAX_ROWS} data rows.`, { status: 400 });
  }

  const headers = parsed[0].map((header) => header.trim().toLowerCase());
  const index = (name: string) => headers.indexOf(name);
  const required = ["company_name", "discovery_status", "provider", "board_key", "provider_supported", "candidate_source_url"];
  const missing = required.filter((name) => index(name) < 0);
  if (missing.length) return new Response(`CSV is missing required columns: ${missing.join(", ")}.`, { status: 400 });
  const field = (row: string[], name: string) => {
    const position = index(name);
    return position < 0 ? "" : row[position] || "";
  };

  let skipped = 0;
  const candidates = new Map<string, { companyName: string; provider: string; boardKey: string }>();
  const conflictingKeys = new Set<string>();
  for (const row of parsed.slice(1)) {
    if (field(row, "discovery_status") !== "candidate_found" ||
        !["true", "1", "yes"].includes(field(row, "provider_supported").toLowerCase())) continue;

    const candidate = parseSupportedDiscoveryCandidate(Object.fromEntries(
      headers.map((header, position) => [header, row[position] || ""]),
    ));
    const companyName = field(row, "company_name").trim();
    if (!candidate || !companyName) {
      skipped++;
      continue;
    }

    const key = `${candidate.provider}:${candidate.boardKey}`;
    const previous = candidates.get(key);
    if (previous && normalizeCompanyName(previous.companyName) !== normalizeCompanyName(companyName)) {
      conflictingKeys.add(key);
    } else if (!previous) {
      candidates.set(key, { companyName, provider: candidate.provider, boardKey: candidate.boardKey || "" });
    }
  }

  const { data: companies, error: companiesError } = await supabase
    .from("companies")
    .select("id, name, company_type, segment, website, careers_url")
    .limit(1000);
  if (companiesError) {
    console.error("Could not load companies for feed import:", companiesError.message);
    return new Response("Could not match feed candidates to companies.", { status: 500 });
  }

  const companyMatches = new Map<string, typeof companies>();
  for (const company of companies || []) {
    const key = normalizeCompanyName(company.name);
    companyMatches.set(key, [...(companyMatches.get(key) || []), company]);
  }

  const inserts: {
    company_id: string;
    provider: string;
    board_key: string;
    domain: string;
    role_category: null;
    active: false;
    official_source_confirmed: false;
  }[] = [];
  for (const [key, candidate] of candidates) {
    if (conflictingKeys.has(key)) {
      skipped++;
      continue;
    }
    const matches = companyMatches.get(normalizeCompanyName(candidate.companyName)) || [];
    const company = matches.length === 1 ? matches[0] : null;
    const domain = company ? inferFeedDomain(company.company_type, company.segment) : null;
    if (
      !company
      || !domain
      || (candidate.provider === "teamtailor"
        && !teamtailorCandidateMatchesCompany(
          candidate.boardKey,
          [company.website, company.careers_url].filter((value): value is string => Boolean(value)),
        ))
    ) {
      skipped++;
      continue;
    }
    inserts.push({
      company_id: company.id,
      provider: candidate.provider,
      board_key: candidate.boardKey,
      domain,
      role_category: null,
      active: false,
      official_source_confirmed: false,
    });
  }

  let imported = 0;
  if (inserts.length) {
    const { data, error } = await supabase
      .from("company_job_sources")
      .upsert(inserts, { onConflict: "provider,board_key", ignoreDuplicates: true })
      .select("id");
    if (error) {
      console.error("Could not bulk import feed candidates:", error.message);
      return new Response("Could not import feed candidates.", { status: 500 });
    }
    imported = data?.length || 0;
    skipped += inserts.length - imported;
  }

  const destination = new URL("/admin", request.url);
  destination.searchParams.set("feedsImported", String(imported));
  destination.searchParams.set("feedsSkipped", String(skipped));
  return Response.redirect(destination, 303);
}
