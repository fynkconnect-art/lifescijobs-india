import { DOMAINS } from "./constants";
import { detectJobSourceCandidate } from "./job-source-discovery";
import { isTeamtailorHostForCompany, parseTeamtailorBoardKey } from "./teamtailor-url";

export function normalizeCompanyName(value: string) {
  return value.normalize("NFKC").replace(/&/g, " and ").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

export function inferFeedDomain(companyType: string | null, segment: string | null) {
  const value = `${companyType || ""} ${segment || ""}`.toLowerCase();
  const mappings: [RegExp, typeof DOMAINS[number]][] = [
    [/\b(cro|clinical research|clinical trial|preclinical)\b/, "Clinical Research"],
    [/\b(pharma|pharmaceutical|manufactur|formulation)\b/, "Pharma Production"],
    [/\b(biotech|biopharma|vaccine)\b/, "Biotech Research"],
    [/\b(hospital|clinic)\b/, "Hospital & Clinical"],
    [/\b(diagnostic|pathology)\b/, "Diagnostics"],
    [/\b(medical device|medtech)\b/, "Medical Devices"],
    [/\b(healthcare it|health tech|rcm)\b/, "Healthcare IT"],
  ];
  return mappings.find(([pattern]) => pattern.test(value))?.[1] || null;
}

export function parseSupportedDiscoveryCandidate(row: Record<string, string>) {
  if (row.discovery_status !== "candidate_found" || !["true", "1", "yes"].includes((row.provider_supported || "").toLowerCase())) {
    return null;
  }
  const candidate = detectJobSourceCandidate(row.candidate_source_url || "");
  if (
    !candidate?.supported ||
    candidate.provider !== (row.provider || "").toLowerCase() ||
    candidate.boardKey !== row.board_key
  ) return null;
  return candidate;
}

export function teamtailorCandidateMatchesCompany(
  boardKey: string,
  companyUrls: string[],
) {
  try {
    return isTeamtailorHostForCompany(parseTeamtailorBoardKey(boardKey), companyUrls);
  } catch {
    return false;
  }
}
