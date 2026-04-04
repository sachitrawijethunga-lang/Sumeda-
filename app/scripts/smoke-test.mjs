#!/usr/bin/env node

/*
 * Focused runtime smoke test for critical flows.
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 node scripts/smoke-test.mjs
 *
 * Optional authenticated flow:
 *   EMR_SMOKE_EMAIL=admin@example.com EMR_SMOKE_PASSWORD=secret node scripts/smoke-test.mjs
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const EMAIL = process.env.EMR_SMOKE_EMAIL || "";
const PASSWORD = process.env.EMR_SMOKE_PASSWORD || "";
const REQUEST_TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 10000);

let cookieJar = "";
let passed = 0;
let failed = 0;

const log = (msg) => console.log(msg);

function updateCookieJar(setCookieHeader) {
  if (!setCookieHeader) return;
  const cookiePair = setCookieHeader.split(";")[0]?.trim();
  if (!cookiePair || !cookiePair.includes("=")) return;

  const [name] = cookiePair.split("=");
  const cookies = new Map();

  if (cookieJar) {
    for (const part of cookieJar.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const [k, ...rest] = trimmed.split("=");
      cookies.set(k, rest.join("="));
    }
  }

  const [, ...valParts] = cookiePair.split("=");
  cookies.set(name, valParts.join("="));

  cookieJar = Array.from(cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function request(path, init = {}) {
  const headers = new Headers(init.headers || {});
  if (cookieJar) headers.set("Cookie", cookieJar);

  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Request to ${path} failed: ${reason}`);
  } finally {
    clearTimeout(timeout);
  }

  updateCookieJar(res.headers.get("set-cookie"));

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  return { res, body };
}

async function waitForServer(maxAttempts = 10, delayMs = 1000) {
  for (let i = 1; i <= maxAttempts; i += 1) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${BASE_URL}/api/health`, { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) return true;
    } catch {
      // Retry until max attempts reached.
    }

    if (i < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  return false;
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    log(`FAIL ${name}`);
    log(`  ${error instanceof Error ? error.message : String(error)}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function run() {
  log(`Running smoke tests against ${BASE_URL}`);

  const serverUp = await waitForServer();
  if (!serverUp) {
    log("FAIL Preflight: server is not reachable");
    log(`  Could not reach ${BASE_URL}/api/health after multiple retries.`);
    log("  Start the app first (for example: npm run dev), then rerun npm run smoke.");
    process.exit(1);
  }

  await test("GET /api/health returns ok", async () => {
    const { res, body } = await request("/api/health");
    expect(res.status === 200, `Expected 200, got ${res.status}`);
    expect(body?.status === "ok", `Expected {status:'ok'}, got ${JSON.stringify(body)}`);
  });

  await test("GET /api/auth/me without cookie returns 401", async () => {
    cookieJar = "";
    const { res } = await request("/api/auth/me");
    expect(res.status === 401, `Expected 401, got ${res.status}`);
  });

  await test("POST /api/auth/login with missing fields returns 400", async () => {
    const { res } = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(
      res.status === 400 || res.status === 429,
      `Expected 400 (or 429 when rate-limited), got ${res.status}`
    );
  });

  await test("POST /api/auth/login invalid credentials returns 401", async () => {
    const { res } = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "invalid-smoke-user@example.com",
        password: "wrong-password",
      }),
    });
    expect(
      res.status === 401 || res.status === 429,
      `Expected 401 (or 429 when rate-limited), got ${res.status}`
    );
  });

  await test("GET /api/fhir/Patient without auth is denied", async () => {
    const { res } = await request("/api/fhir/Patient?limit=1&offset=0");
    expect(res.status === 401, `Expected 401, got ${res.status}`);
  });

  await test("PATCH /api/fhir/Patient/:id without auth is denied", async () => {
    const { res } = await request("/api/fhir/Patient/not-a-uuid", {
      method: "PATCH",
      body: JSON.stringify({}),
    });
    expect(res.status === 401, `Expected 401, got ${res.status}`);
  });

  if (EMAIL && PASSWORD) {
    let authRateLimited = false;

    await test("POST /api/auth/login with valid creds returns cookie", async () => {
      cookieJar = "";
      const { res, body } = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
      });

      if (res.status === 429) {
        authRateLimited = true;
        return;
      }

      expect(res.status === 200, `Expected 200, got ${res.status}`);
      expect(body?.success === true, "Expected success=true in login response");
      expect(cookieJar.includes("emr_token="), "Expected emr_token cookie to be set");
    });

    if (authRateLimited) {
      log("SKIP Authenticated assertions (login endpoint is currently rate-limited; wait 15 minutes or use a fresh IP/session)");
    } else {
      await test("GET /api/auth/me with cookie returns 200", async () => {
        const { res, body } = await request("/api/auth/me");
        expect(res.status === 200, `Expected 200, got ${res.status}`);
        expect(body?.user?.email, "Expected user payload in /api/auth/me");
      });

      await test("GET /api/fhir/Patient with auth returns 200", async () => {
        const { res, body } = await request("/api/fhir/Patient?limit=1&offset=0");
        expect(res.status === 200, `Expected 200, got ${res.status}`);
        expect(Array.isArray(body?.data), "Expected response.data array");
      });

      await test("PATCH /api/fhir/Patient/invalid-id with auth returns 400", async () => {
        const { res } = await request("/api/fhir/Patient/not-a-uuid", {
          method: "PATCH",
          body: JSON.stringify({}),
        });
        expect(res.status === 400, `Expected 400, got ${res.status}`);
      });
    }

    await test("POST /api/auth/logout clears session", async () => {
      const { res } = await request("/api/auth/logout", { method: "POST" });
      expect(res.status === 200, `Expected 200, got ${res.status}`);
      const { res: meRes } = await request("/api/auth/me");
      expect(meRes.status === 401, `Expected 401 after logout, got ${meRes.status}`);
    });
  } else {
    log("SKIP Authenticated smoke flow (set EMR_SMOKE_EMAIL and EMR_SMOKE_PASSWORD to enable)");
  }

  log(`\nSmoke test summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((error) => {
  console.error("Smoke test runner crashed:", error);
  process.exit(1);
});
