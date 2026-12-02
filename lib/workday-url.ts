export type WorkdayBoard = { host: string; tenant: string; site: string };

export function parseWorkdayBoardKey(value: string): WorkdayBoard {
  const match = /^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/([a-z0-9_-]+)$/i.exec(value);
  if (!match) throw new Error("Workday board key must be tenant.wdN.myworkdayjobs.com/site");
  return { host: `${match[1]}.${match[2]}.myworkdayjobs.com`, tenant: match[1], site: match[3] };
}

export function workdayApplicationUrl(board: WorkdayBoard, value: string): string | null {
  let url: URL;
  try {
    url = new URL(value, `https://${board.host}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.host !== board.host) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments[0] === "job") {
    url.pathname = `/en-US/${board.site}${url.pathname}`;
    return url.toString();
  }
  if (segments[0] === board.site && segments[1] === "job") {
    url.pathname = `/en-US${url.pathname}`;
    return url.toString();
  }
  if (/^[a-z]{2}-[A-Z]{2}$/i.test(segments[0] || "") && segments[1] === board.site && segments[2] === "job") {
    return url.toString();
  }
  return null;
}

export function isUnqualifiedWorkdayJobUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname.endsWith(".myworkdayjobs.com") &&
      url.pathname.startsWith("/job/");
  } catch {
    return false;
  }
}
