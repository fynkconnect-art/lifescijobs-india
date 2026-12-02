import { timingSafeEqual } from "node:crypto";

export function isCronAuthorized(request: Request, secret: string) {
  const authorization = request.headers.get("authorization") || "";
  const supplied = Buffer.from(authorization.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return /^Bearer\s+/i.test(authorization)
    && supplied.length === expected.length
    && timingSafeEqual(supplied, expected);
}
