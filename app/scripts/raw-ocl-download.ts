import "dotenv/config";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import { requireDangerConfirmation } from "./script-guards.ts";

type OclName = {
  name?: string;
  locale?: string;
  locale_preferred?: boolean;
  name_type?: string;
};

type OclDescription = {
  description?: string;
  locale?: string;
};

type OclConcept = {
  id?: string;
  external_id?: string;
  display_name?: string;
  retired?: boolean;
  names?: OclName[];
  descriptions?: OclDescription[];
};

const SCRIPT_NAME = "raw-ocl-download";
const CREATOR_USER_ID = Number(process.env.OPENMRS_CREATOR_USER_ID || "1");
const OCL_BASE = "https://api.openconceptlab.org/orgs/CIEL/sources/CIEL/concepts/";
const OCL_API_TOKEN = String(process.env.OCL_API_TOKEN || "").trim();
const OCL_VERSION_ID = String(process.env.OCL_VERSION_ID || "").trim();
const PAGE_SIZE = Math.max(100, Number.parseInt(process.env.OCL_PAGE_SIZE || "500", 10) || 500);
const OCL_PREFIX_ALLOW_SPACE = (process.env.OCL_PREFIX_ALLOW_SPACE || "false").toLowerCase() === "true";
const MAX_PREFIX_LENGTH_RAW = Number.parseInt(process.env.OCL_MAX_PREFIX_LENGTH || "0", 10) || 0;
const MAX_PREFIX_LENGTH = MAX_PREFIX_LENGTH_RAW > 0 ? MAX_PREFIX_LENGTH_RAW : null;
const PREFIX_ALPHA = "abcdefghijklmnopqrstuvwxyz".split("");
const PREFIX_DIGITS = "0123456789".split("");
const OCL_PREFIX_EXTRA_CHARS = Array.from(new Set(String(process.env.OCL_PREFIX_EXTRA_CHARS || "").split("").filter(Boolean)));
const PREFIX_CHARSET = [...PREFIX_ALPHA, ...PREFIX_DIGITS, ...(OCL_PREFIX_ALLOW_SPACE ? [" "] : []), ...OCL_PREFIX_EXTRA_CHARS];
const PREFIX_SINGLE_CHAR = [...PREFIX_ALPHA, ...PREFIX_DIGITS];
const escapeForRegexCharClass = (value: string) => value.replace(/[\\\]\[\-^]/g, "\\$&");
const isValidPrefix = (value: string) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return false;
  if (!/[a-z0-9]/.test(normalized)) return false;
  const charsetPattern = new RegExp(`^[a-z0-9${OCL_PREFIX_ALLOW_SPACE ? " " : ""}${OCL_PREFIX_EXTRA_CHARS.map(escapeForRegexCharClass).join("")}]+$`);
  if (!charsetPattern.test(normalized)) return false;
  if (!OCL_PREFIX_ALLOW_SPACE && /\s/.test(normalized)) return false;
  if (MAX_PREFIX_LENGTH !== null && normalized.length > MAX_PREFIX_LENGTH) return false;
  return true;
};
const OCL_OVERFLOW_ONLY = (process.env.OCL_OVERFLOW_ONLY || "false").toLowerCase() === "true";
const OCL_OVERFLOW_LOG_PATH = path.resolve(process.cwd(), process.env.OCL_OVERFLOW_LOG || "import-run.log");
const OCL_OVERFLOW_SOURCE = String(process.env.OCL_OVERFLOW_SOURCE || "api").trim().toLowerCase();
const OCL_ONLY_CLASSES = String(process.env.OCL_ONLY_CLASSES || "Diagnosis")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const OCL_MAX_PAGES_PER_PREFIX = Math.max(1, Number.parseInt(process.env.OCL_MAX_PAGES_PER_PREFIX || "5000", 10) || 5000);
const OCL_ONLY_PREFIXES = String(process.env.OCL_ONLY_PREFIXES || "")
  .split(",")
  .map((value) => value.trim().toLowerCase())
  .filter((value) => isValidPrefix(value));

const generateTwoCharPrefixes = (firstChar: string): string[] => {
  return PREFIX_CHARSET.map((c) => `${firstChar}${c}`);
};

const generateThreeCharPrefixes = (twoCharPrefix: string): string[] => {
  return PREFIX_CHARSET.map((c) => `${twoCharPrefix}${c}`);
};

const generateFourCharPrefixes = (threeCharPrefix: string): string[] => {
  return PREFIX_CHARSET.map((c) => `${threeCharPrefix}${c}`);
};

const checkPrefixWouldExceed10k = async (oclClass: string, prefix: string): Promise<boolean> => {
  try {
    const params = new URLSearchParams({
      source: "CIEL",
      concept_class: oclClass,
      q: `${prefix}*`,
      retired: "false",
      limit: "1",
      page: "1",
    });

    if (OCL_VERSION_ID) {
      params.set("version", OCL_VERSION_ID);
    }

    const url = `${OCL_BASE}?${params.toString()}`;
    
    const response = await fetch(url, {
      headers: getOclRequestHeaders(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const bodyText = await response.text();
    
    // Check if response explicitly indicates the 10k result window cap.
    if (bodyText && /10000\s+results\s+are\s+available/i.test(bodyText)) {
      console.log(`[${SCRIPT_NAME}] PREFIX CHECK: [${prefix.toUpperCase()}] would exceed 10k - will expand`);
      return true;
    }

    // Parse structured count fields when present.
    const payload = JSON.parse(bodyText);
    if (payload && typeof payload === "object") {
      const detail = (payload as { detail?: string }).detail;
      if (typeof detail === "string" && /10000\s+results\s+are\s+available/i.test(detail)) {
        console.log(`[${SCRIPT_NAME}] PREFIX CHECK: [${prefix.toUpperCase()}] would exceed 10k - will expand`);
        return true;
      }

      const countKeys = ["num_found", "total", "count", "total_results"] as const;
      for (const key of countKeys) {
        const raw = (payload as Record<string, unknown>)[key];
        const n = typeof raw === "number" ? raw : Number(raw);
        if (Number.isFinite(n) && n >= 10000) {
          console.log(`[${SCRIPT_NAME}] PREFIX CHECK: [${prefix.toUpperCase()}] reports ${n} results - will expand`);
          return true;
        }
      }
    }

    // Fallback probe: request page 21 at limit 500.
    // If the API returns the 10k-window error, this prefix exceeds the retrievable window.
    const probeParams = new URLSearchParams({
      source: "CIEL",
      concept_class: oclClass,
      q: `${prefix}*`,
      retired: "false",
      limit: "500",
      page: "21",
    });

    if (OCL_VERSION_ID) {
      probeParams.set("version", OCL_VERSION_ID);
    }

    const probeUrl = `${OCL_BASE}?${probeParams.toString()}`;
    const probeResp = await fetch(probeUrl, {
      headers: getOclRequestHeaders(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const probeText = await probeResp.text();

    if (/10000\s+results\s+are\s+available|Only 10000 results are available/i.test(probeText)) {
      console.log(`[${SCRIPT_NAME}] PREFIX CHECK: [${prefix.toUpperCase()}] page-21 probe hit 10k window - will expand`);
      return true;
    }

    return false;
  } catch (error) {
    // If pre-check fails, assume we should try the prefix (don't expand prematurely)
    return false;
  }
};

const PREFIX_PAIRS = (() => {
  const chars = "abcdefghijklmnopqrstuvwxyz".split("");
  const pairs: string[] = [];
  for (const c1 of chars) {
    for (const c2 of chars) {
      pairs.push(`${c1}${c2}`);
    }
  }
  return pairs;
})();

const PREFIX_TRIPLE = (() => {
  const chars = "abcdefghijklmnopqrstuvwxyz".split("");
  const nums = "0123456789".split("");
  const allChars = [...chars, ...nums];
  const trips: string[] = [];
  for (const c1 of chars) {
    for (const c2 of chars) {
      for (const c3 of allChars) {
        trips.push(`${c1}${c2}${c3}`);
      }
    }
  }
  return trips;
})();

const REQUEST_DELAY_MS = Math.max(0, Number.parseInt(process.env.OCL_REQUEST_DELAY_MS || "180", 10) || 180);
const RETRY_DELAY_MS = 5000;
// 0 means unlimited retries for retryable errors (e.g., 429).
const RETRY_MAX_ATTEMPTS = Math.max(0, Number.parseInt(process.env.OCL_RETRY_MAX_ATTEMPTS || "0", 10) || 0);
const REQUEST_TIMEOUT_MS = 30000;
const MAX_SEEN_CODES = 100000;
const PROGRESS_FILE = path.resolve(process.cwd(), "scripts", "progress.json");
const CURL_STATUS_MARKER = "__CURL_STATUS__";
const execFileAsync = promisify(execFile);
const OCL_DIRECT_VERSION_PAGING = (process.env.OCL_DIRECT_VERSION_PAGING || "true").toLowerCase() !== "false";
const OCL_PREFIX_PRECHECK = (process.env.OCL_PREFIX_PRECHECK || "false").toLowerCase() === "true";

const TARGET_OCL_CLASSES = [
  "Anatomy",
  "ConvSet",
  "Finding",
  "Frequency",
  "LabSet",
  "MedSet",
  "Misc",
  "Misc Order",
  "Pharmacologic Drug Class",
  "Procedure",
  "Question",
  "Specimen",
  "Symptom",
  "Symptom/Finding",
  "Test",
  "Units of Measure",
  "Diagnosis",
  "Drug",
];

const FALLBACK_CLASS_CANDIDATES: Record<string, string[]> = {
  "symptom finding": ["Symptom/Finding", "Symptom", "Finding"],
  "lab set": ["LabSet", "Test", "Procedure"],
  "med set": ["MedSet", "Drug", "ConvSet"],
  "pharmacologic drug class": ["Pharmacologic Drug Class", "Drug"],
  "drug form": ["Drug Form", "ConvSet"],
  "medical supply": ["Medical Supply", "Misc", "Procedure"],
};

const seenOclCodes = new Set<string>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const loadProgressState = async (): Promise<ProgressState | null> => {
  try {
    const content = await fs.readFile(PROGRESS_FILE, "utf8");
    const parsed = JSON.parse(content) as Partial<ProgressState>;

    if (
      typeof parsed.classIndex !== "number" ||
      typeof parsed.searchIndex !== "number" ||
      typeof parsed.offset !== "number"
    ) {
      return null;
    }

    return {
      classIndex: Math.max(0, Math.trunc(parsed.classIndex)),
      searchIndex: Math.max(0, Math.trunc(parsed.searchIndex)),
      offset: Math.max(0, Math.trunc(parsed.offset)),
    };
  } catch {
    return null;
  }
};

const saveProgressState = async (state: ProgressState) => {
  const payload = JSON.stringify(state, null, 2);
  await fs.writeFile(PROGRESS_FILE, `${payload}\n`, "utf8");
};

const clearProgressState = async () => {
  try {
    await fs.unlink(PROGRESS_FILE);
  } catch {
    // Nothing to clear.
  }
};

class MaxResultWindowError extends Error {
  constructor(public readonly oclClass: string, public readonly prefix: string) {
    super(`MAX LIMIT REACHED FOR PREFIX: [${prefix.toUpperCase()}]`);
  }
}

type ProgressState = {
  classIndex: number;
  searchIndex: number;
  offset: number;
  hitTenKLimit?: boolean;
};

const normalizeLocale = (value?: string | null) => {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "und";
  }
  return normalized.slice(0, 50);
};

const deterministicUuid = (seed: string) => {
  const hex = createHash("sha1").update(seed).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

const getOclRequestHeaders = (): HeadersInit => {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (OCL_API_TOKEN) {
    headers.Authorization = `Token ${OCL_API_TOKEN}`;
  }

  return headers;
};

const fetchViaCurl = async (url: string) => {
  const timeoutSeconds = Math.max(5, Math.ceil(REQUEST_TIMEOUT_MS / 1000));
  const curlArgs = [
    "-sS",
    "--connect-timeout",
    "10",
    "--max-time",
    String(timeoutSeconds),
    "-H",
    "Accept: application/json",
  ];

  if (OCL_API_TOKEN) {
    curlArgs.push("-H", `Authorization: Token ${OCL_API_TOKEN}`);
  }

  curlArgs.push(url, "-w", `\\n${CURL_STATUS_MARKER}%{http_code}`);

  const { stdout } = await execFileAsync("curl", curlArgs, {
    maxBuffer: 20 * 1024 * 1024,
  });

  const markerIndex = stdout.lastIndexOf(`\n${CURL_STATUS_MARKER}`);
  if (markerIndex < 0) {
    throw new Error("curl response missing status marker");
  }

  const bodyText = stdout.slice(0, markerIndex);
  const statusText = stdout.slice(markerIndex + (`\n${CURL_STATUS_MARKER}`).length).trim();
  const status = Number.parseInt(statusText, 10);

  if (!Number.isFinite(status) || status <= 0) {
    throw new Error(`curl returned invalid HTTP status: ${statusText}`);
  }

  return { status, bodyText };
};

const fetchOclPageOnce = async (oclClass: string, prefix: string, offset: number): Promise<OclConcept[]> => {
  const params = new URLSearchParams({
    source: "CIEL",
    concept_class: oclClass,
    q: `${prefix}*`,
    retired: "false",
    verbose: "true",
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });

  if (OCL_VERSION_ID) {
    params.set("version", OCL_VERSION_ID);
  }

  const url = `${OCL_BASE}?${params.toString()}`;
  let status = 0;
  let bodyText = "";

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const response = await fetch(url, {
      headers: getOclRequestHeaders(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    status = response.status;
    bodyText = await response.text();

    if (status === 429) {
      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterSeconds = Number.parseInt(retryAfterHeader || "0", 10);
      throw new Error(`RETRYABLE_HTTP_429:${Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 0}`);
    }
  } catch (error) {
    const fallback = await fetchViaCurl(url);
    status = fallback.status;
    bodyText = fallback.bodyText;

    if (status === 429) {
      throw new Error("RETRYABLE_HTTP_429:0");
    }

    if (status >= 500) {
      throw new Error(`RETRYABLE_HTTP_${status}`);
    }

    if (status < 200 || status >= 300) {
      throw new Error(
        `OCL fetch failed for class ${oclClass} prefix ${prefix} offset ${offset} (HTTP ${status}): ${bodyText.slice(0, 300)}`
      );
    }
  }

  if (status === 400 && /10000\s+results\s+are\s+available/i.test(bodyText)) {
    throw new MaxResultWindowError(oclClass, prefix);
  }

  if (status >= 500) {
    throw new Error(`RETRYABLE_HTTP_${status}`);
  }

  if (status < 200 || status >= 300) {
    throw new Error(
      `OCL fetch failed for class ${oclClass} prefix ${prefix} offset ${offset} (HTTP ${status}): ${bodyText.slice(0, 300)}`
    );
  }

  const payload = JSON.parse(bodyText) as unknown;
  if (Array.isArray(payload)) {
    return payload as OclConcept[];
  }

  if (payload && typeof payload === "object" && Array.isArray((payload as { results?: unknown[] }).results)) {
    return (payload as { results: OclConcept[] }).results;
  }

  // Check for 10k limit error in detail field and throw to trigger prefix fallback
  if (payload && typeof payload === "object") {
    const detail = (payload as { detail?: unknown }).detail;
    if (typeof detail === "string" && /10000\s+results\s+are\s+available/i.test(detail)) {
      throw new Error(detail);
    }
  }

  return [];
};

const fetchOclVersionPageOnce = async (oclClass: string, page: number, prefix?: string): Promise<OclConcept[]> => {
  const params = new URLSearchParams({
    source: "CIEL",
    version: OCL_VERSION_ID,
    concept_class: oclClass,
    retired: "false",
    verbose: "true",
    limit: String(PAGE_SIZE),
    page: String(page),
  });

  if (prefix) {
    params.set("q", `${prefix}*`);
  }

  const url = `${OCL_BASE}?${params.toString()}`;
  let status = 0;
  let bodyText = "";

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const response = await fetch(url, {
      headers: getOclRequestHeaders(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    status = response.status;
    bodyText = await response.text();

    if (status === 429) {
      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterSeconds = Number.parseInt(retryAfterHeader || "0", 10);
      throw new Error(`RETRYABLE_HTTP_429:${Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 0}`);
    }
  } catch {
    const fallback = await fetchViaCurl(url);
    status = fallback.status;
    bodyText = fallback.bodyText;

    if (status === 429) {
      throw new Error("RETRYABLE_HTTP_429:0");
    }

    if (status >= 500) {
      throw new Error(`RETRYABLE_HTTP_${status}`);
    }

    // Check for 10k limit error BEFORE throwing generic HTTP error
    if (bodyText && /10000\s+results\s+are\s+available/i.test(bodyText)) {
      throw new Error(`Only 10000 results are available for class=${oclClass} prefix=${prefix || "ALL"} page=${page}`);
    }

    if (status < 200 || status >= 300) {
      throw new Error(
        `OCL version fetch failed for class ${oclClass} prefix ${prefix || "ALL"} page ${page} (HTTP ${status}): ${bodyText.slice(0, 300)}`
      );
    }
  }

  if (status >= 500) {
    throw new Error(`RETRYABLE_HTTP_${status}`);
  }

  // Check for 10k limit error BEFORE throwing generic HTTP error
  if (bodyText && /10000\s+results\s+are\s+available/i.test(bodyText)) {
    throw new Error(`Only 10000 results are available for class=${oclClass} prefix=${prefix || "ALL"} page=${page}`);
  }

  if (status < 200 || status >= 300) {
    throw new Error(
      `OCL version fetch failed for class ${oclClass} prefix ${prefix || "ALL"} page ${page} (HTTP ${status}): ${bodyText.slice(0, 300)}`
    );
  }

  const payload = JSON.parse(bodyText) as unknown;
  if (Array.isArray(payload)) {
    return payload as OclConcept[];
  }

  if (payload && typeof payload === "object" && Array.isArray((payload as { results?: unknown[] }).results)) {
    return (payload as { results: OclConcept[] }).results;
  }

  // Check for 10k limit error in detail field and throw to trigger prefix fallback
  if (payload && typeof payload === "object") {
    const detail = (payload as { detail?: unknown }).detail;
    if (typeof detail === "string" && /10000\s+results\s+are\s+available/i.test(detail)) {
      throw new Error(detail);
    }
  }

  return [];
};

const fetchOclPage = async (oclClass: string, prefix: string, offset: number): Promise<OclConcept[]> => {
  let lastError: unknown;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetchOclPageOnce(oclClass, prefix, offset);
    } catch (error) {
      if (error instanceof MaxResultWindowError) {
        throw error;
      }

      const message = error instanceof Error ? error.message : String(error);
      const isRetryable =
        message.startsWith("RETRYABLE_HTTP_") ||
        /fetch failed|ECONNRESET|ETIMEDOUT|timeout|aborted/i.test(message);

      const reachedRetryLimit = RETRY_MAX_ATTEMPTS > 0 && attempt >= RETRY_MAX_ATTEMPTS;
      if (!isRetryable || reachedRetryLimit) {
        throw error;
      }

      lastError = error;
      // Special handling for 429 (rate limit): honor Retry-After when present.
      const isRateLimit = message.includes("RETRYABLE_HTTP_429");
      const retryAfterSeconds = isRateLimit
        ? Number.parseInt((message.split(":")[1] || "0").trim(), 10)
        : 0;
      const retryAfterMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : 0;
      const baseWaitMs = isRateLimit ? Math.max(RETRY_DELAY_MS * 3, retryAfterMs) : RETRY_DELAY_MS;
      const waitMs = baseWaitMs * (2 ** (attempt - 1));
      const retryTag = RETRY_MAX_ATTEMPTS > 0 ? `${attempt}/${RETRY_MAX_ATTEMPTS}` : `${attempt}/unlimited`;
      console.warn(
        `[${SCRIPT_NAME}] Retry ${retryTag} for class=${oclClass} prefix=${prefix} offset=${offset} after error: ${message}. Waiting ${waitMs}ms.`
      );
      await sleep(waitMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
};

const fetchOclVersionPage = async (oclClass: string, page: number, prefix?: string): Promise<OclConcept[]> => {
  let lastError: unknown;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetchOclVersionPageOnce(oclClass, page, prefix);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      
      // 10k limit errors should NOT be retried - they need to trigger prefix fallback
      const is10kLimitError = /10000\s+results\s+are\s+available/i.test(message);
      
      const isRetryable =
        !is10kLimitError && (
          message.startsWith("RETRYABLE_HTTP_") ||
          /fetch failed|ECONNRESET|ETIMEDOUT|timeout|aborted/i.test(message)
        );

      const reachedRetryLimit = RETRY_MAX_ATTEMPTS > 0 && attempt >= RETRY_MAX_ATTEMPTS;
      if (!isRetryable || reachedRetryLimit) {
        throw error;
      }

      lastError = error;
      const isRateLimit = message.includes("RETRYABLE_HTTP_429");
      const retryAfterSeconds = isRateLimit
        ? Number.parseInt((message.split(":")[1] || "0").trim(), 10)
        : 0;
      const retryAfterMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : 0;
      const baseWaitMs = isRateLimit ? Math.max(RETRY_DELAY_MS * 3, retryAfterMs) : RETRY_DELAY_MS;
      const waitMs = baseWaitMs * (2 ** (attempt - 1));
      const retryTag = RETRY_MAX_ATTEMPTS > 0 ? `${attempt}/${RETRY_MAX_ATTEMPTS}` : `${attempt}/unlimited`;
      console.warn(
        `[${SCRIPT_NAME}] Retry ${retryTag} for class=${oclClass} prefix=${prefix || "ALL"} page=${page} after error: ${message}. Waiting ${waitMs}ms.`
      );
      await sleep(waitMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
};

const resolveSchema = async (client: Client): Promise<string> => {
  const schemaResult = await client.query<{ table_schema: string }>(`
    SELECT t.table_schema
    FROM information_schema.tables t
    WHERE t.table_name IN ('concept', 'concept_name', 'concept_description', 'concept_class', 'concept_datatype')
    GROUP BY t.table_schema
    HAVING COUNT(DISTINCT t.table_name) = 5
    ORDER BY
      CASE
        WHEN t.table_schema = 'emrflex_inventory' THEN 0
        WHEN t.table_schema = 'public' THEN 1
        ELSE 2
      END,
      t.table_schema
    LIMIT 1
  `);

  if (!schemaResult.rowCount || !schemaResult.rows[0]?.table_schema) {
    throw new Error("Unable to detect OpenMRS schema containing concept tables.");
  }

  return schemaResult.rows[0].table_schema;
};

const resolveNaDatatypeId = async (client: Client, schema: string): Promise<number> => {
  const naResult = await client.query<{ concept_datatype_id: number }>(
    `SELECT concept_datatype_id FROM ${schema}.concept_datatype WHERE lower(name) = lower($1) LIMIT 1`,
    ["N/A"]
  );

  if (naResult.rows[0]?.concept_datatype_id) {
    return naResult.rows[0].concept_datatype_id;
  }

  const codedResult = await client.query<{ concept_datatype_id: number }>(
    `SELECT concept_datatype_id FROM ${schema}.concept_datatype WHERE lower(name) = lower($1) LIMIT 1`,
    ["Coded"]
  );

  if (!codedResult.rows[0]?.concept_datatype_id) {
    throw new Error("No usable concept datatype found (N/A or Coded).");
  }

  return codedResult.rows[0].concept_datatype_id;
};

const resolveOpenmrsClassMap = async (client: Client, schema: string) => {
  const rows = await client.query<{ concept_class_id: number; name: string }>(
    `SELECT concept_class_id, name FROM ${schema}.concept_class ORDER BY concept_class_id`
  );

  const map = new Map<string, { id: number; name: string }>();
  for (const row of rows.rows) {
    map.set(row.name.toLowerCase(), { id: row.concept_class_id, name: row.name });
  }
  return map;
};

const resolveClassId = (oclClass: string, classMap: Map<string, { id: number; name: string }>) => {
  const direct = classMap.get(oclClass.toLowerCase());
  if (direct) {
    return direct;
  }

  const fallback = FALLBACK_CLASS_CANDIDATES[oclClass.toLowerCase()] || [];
  for (const candidate of fallback) {
    const mapped = classMap.get(candidate.toLowerCase());
    if (mapped) {
      return mapped;
    }
  }

  return null;
};

const expandPrefixForRetry = (prefix: string): string[] => {
  // Strictly expand prefixes by one character using configured charset.
  if (MAX_PREFIX_LENGTH !== null && prefix.length >= MAX_PREFIX_LENGTH) {
    return [];
  }

  return PREFIX_CHARSET.map((c) => `${prefix}${c}`);
};

const getPrefixesForClass = (oclClass: string, overflowOnlyPrefixes?: string[]) => {
  if (OCL_ONLY_PREFIXES.length > 0) {
    return OCL_ONLY_PREFIXES;
  }

  if (Array.isArray(overflowOnlyPrefixes) && overflowOnlyPrefixes.length > 0) {
    return overflowOnlyPrefixes;
  }

  // Diagnosis and Drug: start with single characters (a-z, 0-9)
  // Will intelligently expand on 10k/429 errors
  if (oclClass.toLowerCase() === "diagnosis" || oclClass.toLowerCase() === "drug") {
    return PREFIX_SINGLE_CHAR;
  }

  return PREFIX_ALPHA;
};

const parseOverflowPrefixesFromLog = async () => {
  const byClass = new Map<string, Set<string>>();
  const byClassDirectCap = new Set<string>();

  try {
    const logText = await fs.readFile(OCL_OVERFLOW_LOG_PATH, "utf8");
    const lines = logText.split(/\r?\n/);

    for (const line of lines) {
      const directMatch = line.match(/Direct page mode hit 10k cap for class=([A-Za-z/\- ]+)/i);
      if (directMatch?.[1]) {
        byClassDirectCap.add(directMatch[1].trim().toLowerCase());
      }

      const prefixMatch = line.match(/Prefix \[([^\]]+)\] hit 10k limit for class \[([^\]]+)\]/i);
      const maxLimitMatch = line.match(/MAX LIMIT REACHED FOR PREFIX:\s*\[([^\]]+)\]\s*in class\s*\[([^\]]+)\]/i);
      if (!prefixMatch && !maxLimitMatch) continue;

      const prefix = String(prefixMatch?.[1] || maxLimitMatch?.[1] || "").trim().toLowerCase();
      const klass = String(prefixMatch?.[2] || maxLimitMatch?.[2] || "").trim().toLowerCase();
      if (!isValidPrefix(prefix)) continue;
      if (!klass) continue;

      if (!byClass.has(klass)) {
        byClass.set(klass, new Set<string>());
      }
      byClass.get(klass)!.add(prefix);
    }
  } catch (error) {
    console.warn(`[${SCRIPT_NAME}] Could not parse overflow log at ${OCL_OVERFLOW_LOG_PATH}: ${error instanceof Error ? error.message : String(error)}`);
  }

  return { byClass, byClassDirectCap };
};

const discoverOverflowPrefixesViaApi = async (oclClass: string) => {
  const overflow = new Set<string>();

  for (const prefix of PREFIX_SINGLE_CHAR) {
    const exceeds = await checkPrefixWouldExceed10k(oclClass, prefix);
    if (exceeds) {
      overflow.add(prefix);
    }
    await sleep(REQUEST_DELAY_MS);
  }

  return Array.from(overflow.values()).sort();
};

const resolveConceptSeq = async (client: Client, schema: string, table: string, idColumn: string) => {
  const result = await client.query<{ seq_name: string | null }>(
    `SELECT pg_get_serial_sequence($1, $2) AS seq_name`,
    [`${schema}.${table}`, idColumn]
  );

  const seq = result.rows[0]?.seq_name;
  if (!seq) {
    throw new Error(`No serial sequence found for ${schema}.${table}.${idColumn}`);
  }

  return seq;
};

const syncSequenceToTableMax = async (
  client: Client,
  schema: string,
  table: string,
  idColumn: string,
  sequenceName: string
) => {
  const maxResult = await client.query<{ max_id: string }>(
    `SELECT COALESCE(MAX(${idColumn}), 0)::text AS max_id FROM ${schema}.${table}`
  );

  const maxId = Number(maxResult.rows[0]?.max_id || 0);
  await client.query(`SELECT setval($1::regclass, GREATEST($2, 1), true)`, [sequenceName, maxId]);
};

type ConceptPageInput = {
  conceptCode: string;
  displayName: string;
  conceptUuid: string;
};

const batchUpsertConceptsAndResolveIds = async (
  client: Client,
  schema: string,
  conceptSeq: string,
  datatypeId: number,
  classId: number,
  concepts: ConceptPageInput[]
) => {
  if (concepts.length === 0) {
    return { insertedCount: 0, idByUuid: new Map<string, number>() };
  }

  let paramIndex = 1;
  const values: unknown[] = [conceptSeq, datatypeId, classId, CREATOR_USER_ID];
  const valueClauses: string[] = [];

  for (const concept of concepts) {
    const shortName = concept.displayName.trim() ? concept.displayName.trim().slice(0, 255) : null;
    valueClauses.push(`(nextval($1::regclass), FALSE, $${paramIndex + 4}, NULL, NULL, $2, $3, FALSE, $4, NOW(), 'CIEL-RAW', $${paramIndex + 5})`);
    values.push(shortName, concept.conceptUuid);
    paramIndex += 2;
  }

  const insertResult = await client.query<{ inserted_count: string }>(
    `
      WITH inserted AS (
        INSERT INTO ${schema}.concept
          (concept_id, retired, short_name, description, form_text, datatype_id, class_id, is_set, creator, date_created, version, uuid)
        VALUES
          ${valueClauses.join(", ")}
        ON CONFLICT (uuid) DO NOTHING
        RETURNING uuid
      )
      SELECT COUNT(*)::text AS inserted_count FROM inserted
    `,
    values
  );

  const uuids = concepts.map((c) => c.conceptUuid);
  const idsResult = await client.query<{ concept_id: number; uuid: string }>(
    `SELECT concept_id, uuid::text AS uuid FROM ${schema}.concept WHERE uuid::text = ANY($1::text[])`,
    [uuids]
  );

  const idByUuid = new Map<string, number>();
  for (const row of idsResult.rows) {
    idByUuid.set(row.uuid, row.concept_id);
  }

  return {
    insertedCount: Number(insertResult.rows[0]?.inserted_count || 0),
    idByUuid,
  };
};

type BatchNameInsert = {
  conceptId: number;
  value: string;
  locale: string;
  localePreferred: boolean;
  nameType: string;
  conceptUuid: string;
  nameIndex: number;
};

const batchInsertConceptNames = async (
  client: Client,
  schema: string,
  conceptNameSeq: string,
  names: BatchNameInsert[]
) => {
  if (names.length === 0) return;

  let paramIndex = 1;
  const values: unknown[] = [conceptNameSeq];
  const valueClauses: string[] = [];

  for (const name of names) {
    const uuid = deterministicUuid(`ocl:concept_name:${name.conceptUuid}:${name.locale}:${name.value}:${name.nameIndex}`);
    const clause = `(nextval($1::regclass), $${paramIndex + 1}, $${paramIndex + 2}, $${paramIndex + 3}, $${paramIndex + 4}, $${paramIndex + 5}, NOW(), $${paramIndex + 6}, FALSE, $${paramIndex + 7})`;
    valueClauses.push(clause);
    values.push(
      name.conceptId,
      name.value,
      name.locale,
      name.localePreferred,
      CREATOR_USER_ID,
      name.nameType,
      uuid
    );
    paramIndex += 7;
  }

  await client.query(
    `
      INSERT INTO ${schema}.concept_name
        (concept_name_id, concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
      VALUES
        ${valueClauses.join(", ")}
      ON CONFLICT (uuid) DO NOTHING
    `,
    values
  );
};

type BatchDescriptionInsert = {
  conceptId: number;
  value: string;
  locale: string;
  conceptUuid: string;
  descriptionIndex: number;
};

const batchInsertConceptDescriptions = async (
  client: Client,
  schema: string,
  conceptDescriptionSeq: string,
  descriptions: BatchDescriptionInsert[]
) => {
  if (descriptions.length === 0) return;

  let paramIndex = 1;
  const values: unknown[] = [conceptDescriptionSeq];
  const valueClauses: string[] = [];

  for (const description of descriptions) {
    const uuid = deterministicUuid(
      `ocl:concept_description:${description.conceptUuid}:${description.locale}:${description.value}:${description.descriptionIndex}`
    );
    const clause = `(nextval($1::regclass), $${paramIndex + 1}, $${paramIndex + 2}, $${paramIndex + 3}, $${paramIndex + 4}, NOW(), $${paramIndex + 5})`;
    valueClauses.push(clause);
    values.push(description.conceptId, description.value, description.locale, CREATOR_USER_ID, uuid);
    paramIndex += 5;
  }

  await client.query(
    `
      INSERT INTO ${schema}.concept_description
        (concept_description_id, concept_id, description, locale, creator, date_created, uuid)
      VALUES
        ${valueClauses.join(", ")}
      ON CONFLICT (uuid) DO NOTHING
    `,
    values
  );
};

const main = async () => {
  requireDangerConfirmation(SCRIPT_NAME);

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const schema = await resolveSchema(client);
    const datatypeId = await resolveNaDatatypeId(client, schema);
    const classMap = await resolveOpenmrsClassMap(client, schema);
    const conceptSeq = await resolveConceptSeq(client, schema, "concept", "concept_id");
    const conceptNameSeq = await resolveConceptSeq(client, schema, "concept_name", "concept_name_id");
    const conceptDescriptionSeq = await resolveConceptSeq(client, schema, "concept_description", "concept_description_id");

    // OpenMRS imports can leave serial sequences behind table maxima.
    await syncSequenceToTableMax(client, schema, "concept", "concept_id", conceptSeq);
    await syncSequenceToTableMax(client, schema, "concept_name", "concept_name_id", conceptNameSeq);
    await syncSequenceToTableMax(client, schema, "concept_description", "concept_description_id", conceptDescriptionSeq);

    const oclClasses = TARGET_OCL_CLASSES;

    console.log(`[${SCRIPT_NAME}] Using schema '${schema}' with datatype_id=${datatypeId}.`);
    console.log(`[${SCRIPT_NAME}] Using OCL page size=${PAGE_SIZE}.`);
    console.log(`[${SCRIPT_NAME}] Prefix charset: ${JSON.stringify(PREFIX_CHARSET.join(""))}; maxPrefixLength=${MAX_PREFIX_LENGTH === null ? "unlimited" : MAX_PREFIX_LENGTH}.`);

    const initialProgress = await loadProgressState();
    const overflowMeta = OCL_OVERFLOW_ONLY && OCL_OVERFLOW_SOURCE === "log" ? await parseOverflowPrefixesFromLog() : null;

    let totalFetched = 0;
    let totalInserted = 0;
    let totalNames = 0;
    let totalDescriptions = 0;

    for (let classIndex = 0; classIndex < oclClasses.length; classIndex += 1) {
      if (initialProgress && classIndex < initialProgress.classIndex) {
        continue;
      }

      const oclClass = oclClasses[classIndex];
      
      // Process only explicitly selected classes (default: Diagnosis).
      const classesToProcess = OCL_ONLY_CLASSES.map((value) => value.toLowerCase());
      if (!classesToProcess.includes(oclClass.toLowerCase())) {
        console.log(`[${SCRIPT_NAME}] Skipping class '${oclClass}' (not selected).`);
        continue;
      }
      
      const classResolution = resolveClassId(oclClass, classMap);
      if (!classResolution) {
        console.warn(`[${SCRIPT_NAME}] Skipping class '${oclClass}' because no OpenMRS concept_class mapping is available.`);
        continue;
      }

      let classFetched = 0;
      let classInserted = 0;
      let classNames = 0;
      let classDescriptions = 0;
      let classPages = 0;

      let needsPrefixFallback = true;
      // Skip direct version mode if we already hit the 10k limit for this class on a previous run
      const classAlreadyHitTenKLimit = initialProgress && classIndex === initialProgress.classIndex && initialProgress.hitTenKLimit;
      if (!OCL_OVERFLOW_ONLY && OCL_VERSION_ID && OCL_DIRECT_VERSION_PAGING && !classAlreadyHitTenKLimit) {
        console.log(`[${SCRIPT_NAME}] Using direct version page mode for class=${oclClass} (version=${OCL_VERSION_ID}).`);

        // Resume from saved page number if we've already started this class
        let page = (initialProgress && classIndex === initialProgress.classIndex)
          ? Math.max(1, Math.floor(initialProgress.offset / PAGE_SIZE) + 1)
          : 1;
        
        if (initialProgress && classIndex === initialProgress.classIndex && page > 1) {
          console.log(`[${SCRIPT_NAME}] Resuming direct version paging for class=${oclClass} from page=${page}.`);
        }

        while (true) {
          if (page > OCL_MAX_PAGES_PER_PREFIX) {
            console.warn(`[${SCRIPT_NAME}] Reached max pages (${OCL_MAX_PAGES_PER_PREFIX}) for class=${oclClass} in direct mode; moving on.`);
            break;
          }

          await saveProgressState({ classIndex, searchIndex: 0, offset: (page - 1) * PAGE_SIZE });

          let rows: OclConcept[] = [];
          try {
            rows = await fetchOclVersionPage(oclClass, page);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (/10000\s+results\s+are\s+available/i.test(message)) {
              console.warn(
                `[${SCRIPT_NAME}] Direct page mode hit 10k cap for class=${oclClass}; switching to prefix fallback.`
              );
              // Save progress with flag indicating we hit the limit, so on resume we skip direct mode
              await saveProgressState({ classIndex, searchIndex: 0, offset: (page - 1) * PAGE_SIZE, hitTenKLimit: true });
              break;
            }
            throw error;
          }

          classPages += 1;
          await sleep(REQUEST_DELAY_MS);

          if (rows.length === 0) {
            needsPrefixFallback = false;
            break;
          }

          await client.query("BEGIN");
          try {
            let pageAddedNew = 0;
            const batchNames: BatchNameInsert[] = [];
            const batchDescriptions: BatchDescriptionInsert[] = [];
            const pageConcepts: Array<ConceptPageInput & { names: OclName[]; descriptions: OclDescription[] }> = [];

            for (const row of rows) {
              const oclCode = String(row.id || row.external_id || "").trim();
              if (!oclCode) continue;
              if (seenOclCodes.has(oclCode)) continue;

              seenOclCodes.add(oclCode);
              if (seenOclCodes.size > MAX_SEEN_CODES) {
                seenOclCodes.clear();
                console.warn(`[${SCRIPT_NAME}] Cleared seenOclCodes cache to control memory usage.`);
              }

              if (row.retired) continue;

              const names = Array.isArray(row.names) ? row.names : [];
              const descriptions = Array.isArray(row.descriptions) ? row.descriptions : [];
              const fallbackDisplay = String(row.display_name || "").trim();
              if (names.length === 0 && !fallbackDisplay) continue;

              const conceptUuid = deterministicUuid(`ocl:concept:${oclCode}`);
              pageConcepts.push({
                conceptCode: oclCode,
                displayName: fallbackDisplay || String(names[0]?.name || ""),
                conceptUuid,
                names,
                descriptions,
              });
            }

            const { insertedCount, idByUuid } = await batchUpsertConceptsAndResolveIds(
              client,
              schema,
              conceptSeq,
              datatypeId,
              classResolution.id,
              pageConcepts
            );

            classFetched += pageConcepts.length;
            classInserted += insertedCount;
            pageAddedNew += insertedCount;

            for (const concept of pageConcepts) {
              const conceptId = idByUuid.get(concept.conceptUuid);
              if (!conceptId) continue;

              const namesToInsert = concept.names.length > 0
                ? concept.names
                : [{ name: concept.displayName, locale: "und", locale_preferred: true }];

              for (let idx = 0; idx < namesToInsert.length; idx += 1) {
                const n = namesToInsert[idx];
                const value = String(n.name || "").trim();
                if (!value) continue;

                batchNames.push({
                  conceptId,
                  value,
                  locale: normalizeLocale(n.locale),
                  localePreferred: Boolean(n.locale_preferred),
                  nameType: String(n.name_type || "FULLY_SPECIFIED").slice(0, 50),
                  conceptUuid: concept.conceptUuid,
                  nameIndex: idx,
                });
                classNames += 1;
              }

              for (let idx = 0; idx < concept.descriptions.length; idx += 1) {
                const d = concept.descriptions[idx];
                const value = String(d.description || "").trim();
                if (!value) continue;

                batchDescriptions.push({
                  conceptId,
                  value,
                  locale: normalizeLocale(d.locale),
                  conceptUuid: concept.conceptUuid,
                  descriptionIndex: idx,
                });
                classDescriptions += 1;
              }
            }

            if (batchNames.length > 0) {
              await batchInsertConceptNames(client, schema, conceptNameSeq, batchNames);
            }
            if (batchDescriptions.length > 0) {
              await batchInsertConceptDescriptions(client, schema, conceptDescriptionSeq, batchDescriptions);
            }

            await client.query("COMMIT");
            console.log(`[Class: ${oclClass}] [Version: ${OCL_VERSION_ID}] [Page: ${page}] - Added New: ${pageAddedNew}`);
          } catch (pageError) {
            await client.query("ROLLBACK");
            throw pageError;
          }

          page += 1;
        }
      }

      if (!needsPrefixFallback) {
        totalFetched += classFetched;
        totalInserted += classInserted;
        totalNames += classNames;
        totalDescriptions += classDescriptions;

        console.log(
          `[Class: ${oclClass}] COMPLETE -> pages=${classPages}, fetched=${classFetched}, inserted=${classInserted}, names=${classNames}, descriptions=${classDescriptions}`
        );

        continue;
      }

      if (OCL_VERSION_ID) {
        console.log(`[${SCRIPT_NAME}] Using version-scoped prefix page mode for class=${oclClass} (version=${OCL_VERSION_ID}).`);
      }
      
      // For Diagnosis and Drug: use intelligent prefix expansion (single-letter -> 2-letter if 10k hit)
      // For others: use simple single-letter prefixes
      const useIntelligentExpansion = oclClass.toLowerCase() === "diagnosis" || oclClass.toLowerCase() === "drug";
      
      if (useIntelligentExpansion) {
        const classKey = oclClass.toLowerCase();
        let overflowOnlyCandidates: string[] = [];

        if (OCL_OVERFLOW_ONLY && OCL_OVERFLOW_SOURCE === "api") {
          overflowOnlyCandidates = await discoverOverflowPrefixesViaApi(oclClass);
        } else if (OCL_OVERFLOW_ONLY && overflowMeta?.byClass.get(classKey)) {
          overflowOnlyCandidates = Array.from(overflowMeta.byClass.get(classKey)!)
            .filter((prefix) => isValidPrefix(prefix))
            .sort((a, b) => (a.length === b.length ? a.localeCompare(b) : a.length - b.length));
        }

        if (OCL_OVERFLOW_ONLY && overflowOnlyCandidates.length === 0) {
          if (OCL_OVERFLOW_SOURCE === "api") {
            console.log(`[${SCRIPT_NAME}] Skipping class '${oclClass}' in overflow-only API mode (no >10k prefixes found).`);
            continue;
          }

          if (overflowMeta?.byClassDirectCap.has(classKey)) {
            // Class hit 10k but no specific overflow prefix lines recorded; start with A-Z+0-9.
            overflowOnlyCandidates.push(...PREFIX_SINGLE_CHAR);
          } else {
            console.log(`[${SCRIPT_NAME}] Skipping class '${oclClass}' in overflow-only mode (no >10k prefixes found in log).`);
            continue;
          }
        }

        let classPrefixes = getPrefixesForClass(oclClass, overflowOnlyCandidates.length > 0 ? overflowOnlyCandidates : undefined);
        if (OCL_OVERFLOW_ONLY) {
          console.log(`[${SCRIPT_NAME}] Overflow-only mode for ${oclClass}: ${classPrefixes.length} prefix(es) from metadata.`);
        }
        let searchIndex = 0;
        
        while (searchIndex < classPrefixes.length) {
          if (initialProgress && classIndex === initialProgress.classIndex && searchIndex < initialProgress.searchIndex) {
            searchIndex += 1;
            continue;
          }

          const searchTerm = classPrefixes[searchIndex];
          let skipCurrentPrefix = false;
          
          // Optional pre-check. Keep disabled by default to avoid false positives from broad q-search matching.
          const wouldExceed10k = OCL_PREFIX_PRECHECK
            ? await checkPrefixWouldExceed10k(oclClass, searchTerm)
            : false;
          
          if (wouldExceed10k) {
            // Prefix would exceed 10k; expand it immediately
            console.log(`[${SCRIPT_NAME}] PRE-CHECK detected [${searchTerm.toUpperCase()}] exceeds 10k - expanding...`);
            
            const expandedPrefixes = expandPrefixForRetry(searchTerm);
            
            if (expandedPrefixes.length > 0) {
              // Insert expanded prefixes at current position
              classPrefixes.splice(searchIndex, 1, ...expandedPrefixes);
              console.log(`[${SCRIPT_NAME}] Expanded [${searchTerm.toUpperCase()}] to ${expandedPrefixes.length} sub-prefixes`);
              // Don't increment searchIndex; process the first expanded prefix
              continue;
            }

            console.warn(
              `[${SCRIPT_NAME}] [${searchTerm.toUpperCase()}] cannot be expanded further${MAX_PREFIX_LENGTH !== null ? ` (max prefix length ${MAX_PREFIX_LENGTH})` : ""} and still exceeds 10k. Skipping this prefix for current pass.`
            );
            skipCurrentPrefix = true;
          } else if (OCL_OVERFLOW_ONLY && OCL_OVERFLOW_SOURCE === "api") {
            // In API overflow-only mode, skip any prefix that does not overflow.
            console.log(`[${SCRIPT_NAME}] PREFIX CHECK: [${searchTerm.toUpperCase()}] is below 10k - skipping.`);
            searchIndex += 1;
            continue;
          }
          
          let page =
            initialProgress &&
            classIndex === initialProgress.classIndex &&
            searchIndex === initialProgress.searchIndex
              ? Math.max(1, Math.floor(initialProgress.offset / PAGE_SIZE) + 1)
              : 1;

          if (
            initialProgress &&
            classIndex === initialProgress.classIndex &&
            searchIndex === initialProgress.searchIndex
          ) {
            console.log(
              `[${SCRIPT_NAME}] Resuming from class=${oclClass}, prefix=${searchTerm.toUpperCase()}, page=${page}.`
            );
          }

          let prefixHit10kLimit = false;
          while (true) {
            if (page > OCL_MAX_PAGES_PER_PREFIX) {
              console.warn(`[${SCRIPT_NAME}] Reached max pages (${OCL_MAX_PAGES_PER_PREFIX}) for class=${oclClass} prefix=${searchTerm.toUpperCase()}; moving to next prefix.`);
              break;
            }

            await saveProgressState({ classIndex, searchIndex, offset: (page - 1) * PAGE_SIZE });

            let rows: OclConcept[] = [];
            try {
              rows = OCL_VERSION_ID
                ? await fetchOclVersionPage(oclClass, page, searchTerm)
                : await fetchOclPage(oclClass, searchTerm, (page - 1) * PAGE_SIZE);
            } catch (error) {
              // Handle MaxResultWindowError from offset-based pagination
              if (error instanceof MaxResultWindowError) {
                console.warn(`[${SCRIPT_NAME}] MAX LIMIT REACHED FOR PREFIX: [${searchTerm.toUpperCase()}] in class [${oclClass}]`);
                const expanded = expandPrefixForRetry(searchTerm);
                if (expanded.length > 0) {
                  classPrefixes.splice(searchIndex, 1, ...expanded);
                  console.log(`[${SCRIPT_NAME}] Hit 10k for [${searchTerm.toUpperCase()}], expanding to ${expanded.length} sub-prefixes`);
                  prefixHit10kLimit = true;
                  break;
                }

                console.warn(
                  `[${SCRIPT_NAME}] 10k limit reached at non-expandable prefix [${searchTerm.toUpperCase()}]${MAX_PREFIX_LENGTH !== null ? ` (max prefix length ${MAX_PREFIX_LENGTH})` : ""}. Skipping this prefix for current pass.`
                );
                skipCurrentPrefix = true;
                break;
              }
              
              // Handle 10k limit error from version-scoped pagination
              const message = error instanceof Error ? error.message : String(error);
              if (/10000\s+results\s+are\s+available|Only 10000 results are available/i.test(message)) {
                console.warn(`[${SCRIPT_NAME}] Prefix [${searchTerm.toUpperCase()}] hit 10k limit for class [${oclClass}].`);
                const expanded = expandPrefixForRetry(searchTerm);
                if (expanded.length > 0) {
                  classPrefixes.splice(searchIndex, 1, ...expanded);
                  console.log(`[${SCRIPT_NAME}] Hit 10k for [${searchTerm.toUpperCase()}], expanding to ${expanded.length} sub-prefixes`);
                  prefixHit10kLimit = true;
                  break;
                }

                console.warn(
                  `[${SCRIPT_NAME}] 10k limit reached at non-expandable prefix [${searchTerm.toUpperCase()}]${MAX_PREFIX_LENGTH !== null ? ` (max prefix length ${MAX_PREFIX_LENGTH})` : ""}. Skipping this prefix for current pass.`
                );
                skipCurrentPrefix = true;
                break;
              }
              
              throw error;
            }

          classPages += 1;
          await sleep(REQUEST_DELAY_MS);

          if (rows.length === 0) {
            break;
          }

          // Wrap entire page processing in a transaction for efficiency
          await client.query("BEGIN");
          try {
            let pageAddedNew = 0;
            const batchNames: BatchNameInsert[] = [];
            const batchDescriptions: BatchDescriptionInsert[] = [];
            const pageConcepts: Array<ConceptPageInput & { names: OclName[]; descriptions: OclDescription[] }> = [];
            
            for (const row of rows) {
              const oclCode = String(row.id || row.external_id || "").trim();
              if (!oclCode) {
                continue;
              }

              if (seenOclCodes.has(oclCode)) {
                continue;
              }

              seenOclCodes.add(oclCode);
              if (seenOclCodes.size > MAX_SEEN_CODES) {
                seenOclCodes.clear();
                console.warn(`[${SCRIPT_NAME}] Cleared seenOclCodes cache to control memory usage.`);
              }

              if (row.retired) {
                continue;
              }

              const names = Array.isArray(row.names) ? row.names : [];
              const descriptions = Array.isArray(row.descriptions) ? row.descriptions : [];
              const fallbackDisplay = String(row.display_name || "").trim();

              if (names.length === 0 && !fallbackDisplay) {
                continue;
              }

              const conceptUuid = deterministicUuid(`ocl:concept:${oclCode}`);
              pageConcepts.push({
                conceptCode: oclCode,
                displayName: fallbackDisplay || String(names[0]?.name || ""),
                conceptUuid,
                names,
                descriptions,
              });
            }

            const { insertedCount, idByUuid } = await batchUpsertConceptsAndResolveIds(
              client,
              schema,
              conceptSeq,
              datatypeId,
              classResolution.id,
              pageConcepts
            );

            classFetched += pageConcepts.length;
            classInserted += insertedCount;
            pageAddedNew += insertedCount;

            for (const concept of pageConcepts) {
              const conceptId = idByUuid.get(concept.conceptUuid);
              if (!conceptId) {
                continue;
              }

              const namesToInsert = concept.names.length > 0
                ? concept.names
                : [{ name: concept.displayName, locale: "und", locale_preferred: true }];
              for (let idx = 0; idx < namesToInsert.length; idx += 1) {
                const n = namesToInsert[idx];
                const value = String(n.name || "").trim();
                if (!value) continue;
                
                batchNames.push({
                  conceptId,
                  value,
                  locale: normalizeLocale(n.locale),
                  localePreferred: Boolean(n.locale_preferred),
                  nameType: String(n.name_type || "FULLY_SPECIFIED").slice(0, 50),
                  conceptUuid: concept.conceptUuid,
                  nameIndex: idx,
                });
                classNames += 1;
              }

              for (let idx = 0; idx < concept.descriptions.length; idx += 1) {
                const d = concept.descriptions[idx];
                const value = String(d.description || "").trim();
                if (!value) continue;

                batchDescriptions.push({
                  conceptId,
                  value,
                  locale: normalizeLocale(d.locale),
                  conceptUuid: concept.conceptUuid,
                  descriptionIndex: idx,
                });
                classDescriptions += 1;
              }
            }

            // Batch insert all names from this page
            if (batchNames.length > 0) {
              await batchInsertConceptNames(client, schema, conceptNameSeq, batchNames);
            }

            if (batchDescriptions.length > 0) {
              await batchInsertConceptDescriptions(client, schema, conceptDescriptionSeq, batchDescriptions);
            }

            await client.query("COMMIT");
            if (OCL_VERSION_ID) {
              console.log(`[Class: ${oclClass}] [Prefix: ${searchTerm.toUpperCase()}] [Page: ${page}] - Added New: ${pageAddedNew}`);
            } else {
              console.log(`[Class: ${oclClass}] [Prefix: ${searchTerm.toUpperCase()}] [Offset: ${(page - 1) * PAGE_SIZE}] - Added New: ${pageAddedNew}`);
            }
          } catch (pageError) {
            await client.query("ROLLBACK");
            throw pageError;
          }

          page += 1;
        }

        if (skipCurrentPrefix) {
          // Do not rotate to the tail in this run; that can create endless loops on hard overflow prefixes.
          searchIndex += 1;
          continue;
        }

        // Only increment if we didn't expand the prefix (prefixHit10kLimit stays false if we expanded)
        if (!prefixHit10kLimit) {
          searchIndex += 1;
        }
        }
      }

      totalFetched += classFetched;
      totalInserted += classInserted;
      totalNames += classNames;
      totalDescriptions += classDescriptions;

      console.log(
        `[${SCRIPT_NAME}] Class ${oclClass} -> OpenMRS ${classResolution.name}: fetched ${classFetched}, inserted ${classInserted}, names ${classNames}, descriptions ${classDescriptions}, pages ${classPages}.`
      );
    }

    console.log(
      `[${SCRIPT_NAME}] Completed. Total fetched: ${totalFetched}, total inserted: ${totalInserted}, names processed: ${totalNames}, descriptions processed: ${totalDescriptions}.`
    );
    await clearProgressState();
  } catch (error) {
    throw error;
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error(`[${SCRIPT_NAME}] Failed:`, error instanceof Error ? error.message : error);
  process.exit(1);
});
