import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupabaseAdminClient } from "../lib/supabase/admin";

test("admin client sends secret keys with Supabase authentication", async (t) => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalFetch = globalThis.fetch;
  const secretKey = "sb_secret_test_key";
  let requestHeaders: Headers | undefined;

  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = secretKey;
  globalThis.fetch = async (_input, init) => {
    requestHeaders = new Headers(init?.headers);
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };

  t.after(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
    globalThis.fetch = originalFetch;
  });

  const supabase = createSupabaseAdminClient();
  assert.ok(supabase);
  await supabase.from("jobs").select("id");

  assert.equal(requestHeaders?.get("apikey"), secretKey);
  assert.equal(requestHeaders?.get("authorization"), `Bearer ${secretKey}`);
});
