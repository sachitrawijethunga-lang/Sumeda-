import { logger } from "./logger.ts";
import { getRequestId } from "./request-context.ts";

const OPENMRS_URL = process.env.OPENMRS_URL || "http://openmrs:8080/openmrs";
const OPENMRS_API_USERNAME = process.env.OPENMRS_API_USERNAME || process.env.OPENMRS_USERNAME || "admin";
const OPENMRS_API_PASSWORD = process.env.OPENMRS_API_PASSWORD || process.env.OPENMRS_PASSWORD || "";

export const getOpenmrsRestBaseUrl = () => {
  const base = OPENMRS_URL.replace(/\/+$/, "");
  if (base.endsWith("/openmrs")) {
    return `${base}/ws/rest/v1`;
  }
  return `${base}/openmrs/ws/rest/v1`;
};

export const parseOpenmrsErrorMessage = async (response: Response): Promise<string> => {
  try {
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("application/json") || contentType.includes("+json")) {
      const payload = (await response.json()) as {
        error?: { message?: string };
      };
      if (payload?.error?.message) {
        return payload.error.message;
      }
    } else {
      const bodyText = await response.text();
      if (bodyText.trim()) {
        return bodyText.trim().slice(0, 300);
      }
    }
  } catch {
    // Fall through to generic message when parsing fails.
  }

  return `OpenMRS request failed with status ${response.status}.`;
};

export const openmrsRequest = async (pathName: string, init: RequestInit = {}) => {
  const url = `${getOpenmrsRestBaseUrl()}${pathName.startsWith("/") ? pathName : `/${pathName}`}`;
  const headers = new Headers(init.headers || {});
  const requestId = getRequestId();
  if (!headers.has("Authorization")) {
    const basic = Buffer.from(`${OPENMRS_API_USERNAME}:${OPENMRS_API_PASSWORD}`).toString("base64");
    headers.set("Authorization", `Basic ${basic}`);
  }
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (requestId && !headers.has("X-Request-Id")) {
    headers.set("X-Request-Id", requestId);
  }

  const startedAt = Date.now();
  try {
    const response = await fetch(url, {
      ...init,
      headers,
      redirect: "follow",
    });
    logger.info("OpenMRS request completed", {
      upstream: "openmrs",
      method: (init.method || "GET").toUpperCase(),
      pathName,
      statusCode: response.status,
      durationMs: Date.now() - startedAt,
    });
    return response;
  } catch (error) {
    logger.error("OpenMRS request failed", error, {
      upstream: "openmrs",
      method: (init.method || "GET").toUpperCase(),
      pathName,
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
};
