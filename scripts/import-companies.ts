import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

type CompanyRow = {
  name: string;
  slug: string;
  segment: string | null;
  company_type: string | null;
  india_locations: string | null;
  hq: string | null;
  focus: string | null;
  website: string | null;
  careers_url: string | null;
  career_url_verified: boolean;
  career_url_verified_at: string | null;
  listed_on_exchange: boolean;
};

function cellValue(cell: ExcelJS.Cell) {
  const value = cell.value;
  if (value && typeof value === "object" && "hyperlink" in value) {
    return String(value.hyperlink || value.text || "").trim();
  }
  return cell.text.trim();
}

function getField(row: ExcelJS.Row, headers: Map<string, number>, ...names: string[]) {
  for (const name of names) {
    const column = headers.get(name.toLowerCase());
    if (column !== undefined) {
      const value = cellValue(row.getCell(column));
      if (value) return value;
    }
  }
  return "";
}

function officialUrl(value: string) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || /(^|\.)google\.|linkedin\.com|facebook\.com/i.test(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function booleanValue(value: string) {
  return ["yes", "true", "1", "listed"].includes(value.trim().toLowerCase());
}

function slugify(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
}

async function main() {
  const filePath = resolve(process.argv.find((argument) => !argument.startsWith("--") && /\.(xlsx|xls|csv)$/i.test(argument)) || "company-master.xlsx");
  const dryRun = process.argv.includes("--dry-run");
  const workbook = new ExcelJS.Workbook();
  if (filePath.toLowerCase().endsWith(".csv")) await workbook.csv.readFile(filePath);
  else await workbook.xlsx.readFile(filePath);

  const companiesBySlug = new Map<string, CompanyRow>();
  let sheetsRead = 0;
  for (const sheet of workbook.worksheets) {
  if (/^(readme|completion summary)$/i.test(sheet.name)) continue;
  const headerRow = sheet.getRow(1);
  const headers = new Map<string, number>();
  headerRow.eachCell({ includeEmpty: true }, (cell, column) => {
    const label = cell.text.trim().toLowerCase();
    if (label) headers.set(label, column);
  });
  if (!headers.has("company name")) continue;
  sheetsRead++;

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const rawName = getField(row, headers, "Company Name").replace(/^[^\p{L}\p{N}]+/u, "").trim();
    const recordId = getField(row, headers, "ID");
    if (!rawName || rawName.toLowerCase() === "company name" || recordId.toLowerCase() === rawName.toLowerCase()) continue;
    const slug = slugify(rawName);
    if (!slug) continue;

    const verifiedFlag = getField(row, headers, "Career URL Verified?", "Career URL Verified").trim().toLowerCase();
    const verifiedDateText = getField(row, headers, "Career Verified Date");
    const verifiedDate = verifiedDateText ? new Date(verifiedDateText) : null;
    const careerUrlValue = getField(row, headers, "Verified Career URL", "Careers URL", "Career URL", "Career Page", "Career Page (find link)", "Career/Search Link");
    const careersUrl = officialUrl(careerUrlValue);
    const careerUrlVerified = ["yes", "verified", "true"].includes(verifiedFlag) ||
      Boolean(verifiedDate && !Number.isNaN(verifiedDate.getTime()));
    const company: CompanyRow = {
      name: rawName,
      slug,
      segment: getField(row, headers, "Segment") || null,
      company_type: getField(row, headers, "Company Type") || null,
      india_locations: getField(row, headers, "India Locations") || null,
      hq: getField(row, headers, "Global HQ") || null,
      focus: getField(row, headers, "Specialization / Focus", "Focus") || null,
      website: officialUrl(getField(row, headers, "Website")),
      careers_url: careersUrl,
      career_url_verified: careerUrlVerified && Boolean(careersUrl),
      career_url_verified_at: verifiedDate && !Number.isNaN(verifiedDate.getTime())
        ? verifiedDate.toISOString().slice(0, 10)
        : null,
      listed_on_exchange: booleanValue(getField(row, headers, "Listed on Exchange", "Listed on Exchange?")),
    };
    const previous = companiesBySlug.get(slug);
    if (!previous) companiesBySlug.set(slug, company);
    else {
      for (const key of ["segment", "company_type", "india_locations", "hq", "focus", "website"] as const) {
        previous[key] ||= company[key];
      }
      if (!previous.careers_url && company.careers_url) {
        previous.careers_url = company.careers_url;
        previous.career_url_verified = company.career_url_verified;
        previous.career_url_verified_at = company.career_url_verified_at;
      }
    }
  }
  }

  const companies = [...companiesBySlug.values()];
  if (!sheetsRead || !companies.length) throw new Error("No company worksheets or company records were found.");
  console.log(`Read ${sheetsRead} worksheets; found ${companies.length} unique companies.`);
  console.log(`Found ${companies.filter((company) => company.careers_url).length} career URLs; ${companies.filter((company) => company.career_url_verified).length} are marked verified.`);
  if (dryRun) {
    console.log("Dry run complete; no database changes made.");
  } else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before importing.");
    const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error } = await supabase.from("companies").upsert(companies, { onConflict: "slug" });
    if (error) throw new Error(`Company import failed: ${error.message}`);
    console.log(`Imported ${companies.length} companies.`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
