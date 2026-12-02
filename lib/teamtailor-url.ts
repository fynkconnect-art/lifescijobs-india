import { isIP } from "node:net";

export type TeamtailorBoard = {
  feedUrl: string;
  hostname: string;
};

function publicHostname(hostname: string) {
  return hostname.includes(".")
    && hostname !== "localhost"
    && !/\.(?:local|internal|localhost|test)$/i.test(hostname)
    && !isIP(hostname.replace(/^\[|\]$/g, ""));
}

function normalizedHostname(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !publicHostname(url.hostname)) return null;
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function parseTeamtailorBoardKey(value: string): TeamtailorBoard {
  let url: URL;
  try {
    url = new URL(value.includes("://") ? value : `https://${value}`);
  } catch {
    throw new Error("Teamtailor board key must be a public HTTPS jobs.rss URL");
  }

  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || (url.port && url.port !== "443")
    || url.search
    || url.hash
    || !publicHostname(url.hostname.toLowerCase())
    || (url.pathname !== "/" && url.pathname !== "/jobs.rss")
  ) {
    throw new Error("Teamtailor board key must be a public HTTPS jobs.rss URL");
  }

  url.pathname = "/jobs.rss";
  return { feedUrl: url.toString(), hostname: url.hostname.toLowerCase() };
}

export function isTeamtailorHostForCompany(board: TeamtailorBoard, companyUrls: string[]) {
  if (board.hostname.endsWith(".teamtailor.com")) return true;
  return companyUrls.some((companyUrl) => {
    const hostname = normalizedHostname(companyUrl);
    return hostname !== null
      && (board.hostname === hostname || board.hostname.endsWith(`.${hostname}`));
  });
}

export function isOfficialTeamtailorJobUrl(value: string, board: TeamtailorBoard, companyUrls: string[]) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || (url.port && url.port !== "443")
    || !publicHostname(url.hostname.toLowerCase())
  ) return false;

  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  const allowedHosts = [
    board.hostname.replace(/^www\./, ""),
    ...companyUrls.map(normalizedHostname).filter((value): value is string => value !== null),
  ];
  return hostname.endsWith(".teamtailor.com")
    || allowedHosts.some((allowedHost) =>
      hostname === allowedHost || hostname.endsWith(`.${allowedHost}`),
    );
}
