const SUPPORTED_SUCCESSFACTORS_HOSTS = new Set([
  "careers.criver.com",
  "careers.lambda-cro.com",
]);

export type SuccessFactorsBoard = {
  host: string;
  path: string;
};

export function parseSuccessFactorsBoardKey(value: string): SuccessFactorsBoard {
  const match = /^(careers\.criver\.com|careers\.lambda-cro\.com)((?:\/[A-Za-z0-9_-]+)*)$/i.exec(value);
  if (!match || !SUPPORTED_SUCCESSFACTORS_HOSTS.has(match[1].toLowerCase())) {
    throw new Error("SuccessFactors board key must use a verified CRO careers host");
  }
  return { host: match[1].toLowerCase(), path: match[2] };
}
