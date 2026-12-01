export type WorkdayBoard = { host: string; tenant: string; site: string };

export function parseWorkdayBoardKey(value: string): WorkdayBoard {
  const myWorkdayJobsMatch = /^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/([a-z0-9_-]+)$/i.exec(value);
  if (myWorkdayJobsMatch) {
    return {
      host: `${myWorkdayJobsMatch[1]}.${myWorkdayJobsMatch[2]}.myworkdayjobs.com`,
      tenant: myWorkdayJobsMatch[1],
      site: myWorkdayJobsMatch[3],
    };
  }

  const myWorkdaySiteMatch = /^(wd\d+)\.myworkdaysite\.com\/([a-z0-9-]+)\/([a-z0-9_-]+)$/i.exec(value);
  if (myWorkdaySiteMatch) {
    return {
      host: `${myWorkdaySiteMatch[1]}.myworkdaysite.com`,
      tenant: myWorkdaySiteMatch[2],
      site: myWorkdaySiteMatch[3],
    };
  }

  throw new Error("Workday board key must be tenant.wdN.myworkdayjobs.com/site or wdN.myworkdaysite.com/tenant/site");
}
