import ExcelJS from "exceljs";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { discoverJobSources, type JobSourceDiscovery } from "../lib/job-source-discovery";

type Company = {
  name: string;
  careersUrl: string;
  careersUrlVerified: boolean;
};

const CAREER_URL_FIELDS = [
  "verified official career url",
  "verified career url",
  "current career/search link",
  "career page / search link",
  "career page (find link)",
  "career/search link",
  "careers url",
  "career url",
  "career page",
];
const VERIFIED_URL_FIELDS = new Set(["verified official career url", "verified career url"]);
const SKIPPED_SHEETS = /^(dashboard|readme|completion summary|roles master|jobs tracker)$/i;

function cellValue(cell: ExcelJS.Cell) {
  const value = cell.value;
  if (value && typeof value === "object" && "hyperlink" in value) {
    return String(value.hyperlink || value.text || "").trim();
  }
  return cell.text.trim();
}

function validCareerUrl(value: string) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      /(^|\.)google\.|(^|\.)linkedin\.com|(^|\.)facebook\.com/i.test(url.hostname)
    ) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function workbookCompanies(workbook: ExcelJS.Workbook) {
  const companies = new Map<string, Company>();
  let sheetsRead = 0;
  for (const sheet of workbook.worksheets) {
    if (SKIPPED_SHEETS.test(sheet.name)) continue;
    const headers = new Map<string, number>();
    sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, column) => {
      const header = cell.text.trim().toLowerCase();
      if (header) headers.set(header, column);
    });
    const nameColumn = headers.get("company name");
    if (nameColumn === undefined) continue;
    sheetsRead++;

    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      const row = sheet.getRow(rowNumber);
      const getValue = (field: string) => {
        const column = headers.get(field);
        return column === undefined ? "" : cellValue(row.getCell(column));
      };
      const name = cellValue(row.getCell(nameColumn)).replace(/^[^\p{L}\p{N}]+/u, "").trim();
      if (!name || name.toLowerCase() === "company name") continue;

      const urls = CAREER_URL_FIELDS.flatMap((field) => {
        const column = headers.get(field);
        return column === undefined ? [] : [{ field, url: validCareerUrl(cellValue(row.getCell(column))) }];
      }).filter((entry) => entry.url);
      const verifiedFlag = [
        "career url verified?",
        "career url verified",
        "career url verification",
        "verification status",
      ].map((field) => getValue(field).toLowerCase());
      const verifiedDate = ["career verified date", "verified date"].some((field) => {
        const value = getValue(field);
        return Boolean(value && !Number.isNaN(new Date(value).getTime()));
      });
      const careersUrlVerified = urls.some((entry) => VERIFIED_URL_FIELDS.has(entry.field)) ||
        verifiedFlag.some((value) => ["yes", "true", "verified", "verified official"].includes(value)) ||
        verifiedDate;
      const url = urls.find((entry) => VERIFIED_URL_FIELDS.has(entry.field))?.url || urls[0]?.url || "";
      const key = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const previous = companies.get(key);
      if (!previous) {
        companies.set(key, { name, careersUrl: url, careersUrlVerified: careersUrlVerified && Boolean(url) });
      } else if ((!previous.careersUrl || (!previous.careersUrlVerified && careersUrlVerified)) && url) {
        companies.set(key, { name: previous.name, careersUrl: url, careersUrlVerified: careersUrlVerified && Boolean(url) });
      }
    }
  }
  if (!sheetsRead || !companies.size) throw new Error("No company worksheets or company records were found.");
  return [...companies.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function csvCell(value: string | boolean) {
  const text = String(value);
  return `"${text.replace(/"/g, "\"\"")}"`;
}

function reportRows(company: Company, discovery: JobSourceDiscovery) {
  const candidates = discovery.candidates.length ? discovery.candidates : [null];
  return candidates.map((candidate) => [
    company.name,
    company.careersUrl,
    company.careersUrlVerified,
    discovery.status,
    candidate?.provider || "",
    candidate?.boardKey || "",
    candidate?.supported ?? false,
    candidate?.sourceUrl || "",
    discovery.finalUrl,
    discovery.detail,
    "NO",
  ].map(csvCell).join(","));
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, operation: (item: T, index: number) => Promise<R>) {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await operation(items[index], index);
    }
  }));
  return results;
}

function optionValue(args: string[], name: string) {
  const index = args.indexOf(name);
  return index < 0 ? "" : args[index + 1] || "";
}

async function main() {
  const args = process.argv.slice(2);
  const inputPath = args.find((argument) => /\.(xlsx|xls|csv)$/i.test(argument));
  if (!inputPath) throw new Error("Usage: npx tsx scripts/discover-job-sources.ts <company-workbook.xlsx> [--output report.csv] [--concurrency 4]");
  const outputPath = resolve(optionValue(args, "--output") || "job-source-discovery.csv");
  const concurrencyValue = Number(optionValue(args, "--concurrency") || 4);
  if (!Number.isInteger(concurrencyValue) || concurrencyValue < 1 || concurrencyValue > 8) {
    throw new Error("Concurrency must be an integer from 1 to 8.");
  }
  if (existsSync(outputPath)) throw new Error(`Output already exists; choose another path: ${outputPath}`);

  const workbook = new ExcelJS.Workbook();
  if (inputPath.toLowerCase().endsWith(".csv")) await workbook.csv.readFile(resolve(inputPath));
  else await workbook.xlsx.readFile(resolve(inputPath));
  const companies = workbookCompanies(workbook);
  console.log(`Found ${companies.length} unique companies; checking careers URLs with concurrency ${concurrencyValue}.`);

  const discoveries = await mapWithConcurrency(companies, concurrencyValue, async (company, index) => {
    const discovery = company.careersUrl
      ? await discoverJobSources(company.careersUrl)
      : {
        status: "no_careers_url",
        finalUrl: "",
        candidates: [],
        detail: "No usable careers URL in workbook",
      } satisfies JobSourceDiscovery;
    if ((index + 1) % 25 === 0 || index + 1 === companies.length) {
      console.log(`Checked ${index + 1}/${companies.length}`);
    }
    return discovery;
  });

  const headers = [
    "company_name",
    "careers_url",
    "careers_url_marked_verified",
    "discovery_status",
    "provider",
    "board_key",
    "provider_supported",
    "candidate_source_url",
    "final_careers_url",
    "details",
    "official_source_confirmed",
  ];
  const rows = discoveries.flatMap((discovery, index) => reportRows(companies[index], discovery));
  await writeFile(outputPath, `${headers.join(",")}\n${rows.join("\n")}\n`, { flag: "wx" });

  const statusCounts = new Map<string, number>();
  const providerCounts = new Map<string, number>();
  discoveries.forEach((discovery) => {
    statusCounts.set(discovery.status, (statusCounts.get(discovery.status) || 0) + 1);
    discovery.candidates.forEach((candidate) => {
      providerCounts.set(candidate.provider, (providerCounts.get(candidate.provider) || 0) + 1);
    });
  });
  console.log(`Wrote ${rows.length} review rows to ${outputPath}`);
  console.log("Discovery statuses:", Object.fromEntries(statusCounts));
  console.log("Detected platforms:", Object.fromEntries(providerCounts));
  console.log("No feeds were activated and no database records were changed.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
