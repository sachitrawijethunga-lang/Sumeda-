import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import cors from "cors";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import jwt, { JwtPayload } from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import { ZodError, z } from "zod";
import { DEFAULT_ADMIN_CONFIG } from "./constants.ts";
import {
  PatientSchema,
  PatientPatchSchema,
  EncounterSchema,
  EncounterPatchSchema,
  PrescriptionSchema,
  VitalsSchema,
  MedicationInventorySyncSchema,
} from "./shared/validation.ts";
import {
  deriveSriLankanDobAndGenderFromNic,
  isValidSriLankanNicOrPassport,
  normalizeNicOrPassport,
  validateNicDobAndGenderConsistency,
} from "./shared/patientIdentity.ts";
import {
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_MIN_LENGTH,
  isPasswordComplex,
} from "./shared/passwordPolicy.ts";
import {
  toFhirPatientResource,
  toFhirSearchBundle,
} from "./utils/fhirMappers.ts";
import { createAuthService } from "./lib/auth.service.ts";
import { closePrismaClient, getPrismaClient } from "./lib/prisma.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OPENMRS_URL = process.env.OPENMRS_URL || "http://openmrs:8080/openmrs";
const JWT_SECRET = process.env.JWT_SECRET;
const ENABLE_LEGACY_AUTH = process.env.ENABLE_LEGACY_AUTH === "true";
const REQUESTED_AUTH_STRATEGY = process.env.AUTH_STRATEGY || (process.env.NODE_ENV === "production" ? "openmrs-standard" : "hybrid");
const AUTH_STRATEGY_MODE =
  process.env.NODE_ENV === "production" && !ENABLE_LEGACY_AUTH && ["legacy-local", "hybrid"].includes(REQUESTED_AUTH_STRATEGY)
    ? "openmrs-standard"
    : REQUESTED_AUTH_STRATEGY;
const LEGACY_AUTH_EMAIL = process.env.LEGACY_AUTH_EMAIL || "";
const LEGACY_AUTH_PASSWORD = process.env.LEGACY_AUTH_PASSWORD || "";
const LEGACY_AUTH_DISPLAY_NAME = process.env.LEGACY_AUTH_DISPLAY_NAME || "";

const NOT_IMPLEMENTED_RESPONSE = { error: "Not implemented yet - Pending OpenMRS integration" };

const serializeError = (error: unknown) => {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }
  return { value: String(error) };
};

const logger = {
  info: (message: string, context?: Record<string, unknown>) => {
    console.log(JSON.stringify({ level: "info", message, ...context, ts: new Date().toISOString() }));
  },
  warn: (message: string, context?: Record<string, unknown>) => {
    console.warn(JSON.stringify({ level: "warn", message, ...context, ts: new Date().toISOString() }));
  },
  error: (message: string, error?: unknown, context?: Record<string, unknown>) => {
    console.error(
      JSON.stringify({
        level: "error",
        message,
        error: error ? serializeError(error) : undefined,
        ...context,
        ts: new Date().toISOString(),
      })
    );
  },
};

type AuthTokenPayload = JwtPayload & {
  sub: string;
  identifier: string;
  role: string;
  email: string;
  displayName?: string | null;
  patientId?: string | null;
};

type AuthenticatedRequest = express.Request & {
  authUser?: AuthTokenPayload;
};

type AuthUserRecord = {
  id: string;
  identifier: string;
  identifierType: string;
  email: string | null;
  username: string | null;
  phone: string | null;
  nic: string | null;
  passwordHash: string;
  role: string;
  slmcNumber: string | null;
  practitionerId: string | null;
  displayName: string | null;
  patientId: string | null;
  active: boolean;
  lastLoginAt?: string | null;
};

type QueueEventType =
  | "MARK_URGENT"
  | "UNMARK_URGENT"
  | "LATE_ARRIVAL"
  | "NO_SHOW"
  | "LEAVE_WAITING"
  | "LEAVE_TRIAGE"
  | "LEAVE_BEFORE_MEDICATION"
  | "RETURN_WAITING";

type DoctorScheduleApiPayload = {
  doctorName: string;
  workingDays: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotDuration: number;
  }>;
};

type StaffCodeApiPayload = {
  id: string;
  role: string;
};

type MedicationDispenseRequest = {
  encounterId: string;
  patientId: string;
  medicationCode: string;
  quantityValue: number;
  quantityUnit: string;
  inventoryId?: string;
  medicationRequestId?: string;
  performerPractitionerRoleId?: string;
  note?: string;
};

type PatientApiPayload = {
  id?: string;
  email?: string;
  nic?: string;
  title?: string;
  fullName?: string;
  dob?: string;
  sex?: "Male" | "Female";
  contactNumber?: string;
  address?: string;
  patientNumber?: string;
  existingRegNo?: string;
  bloodGroup?: string;
  occupation?: string;
  allergies?: unknown[];
  familyHistory?: unknown[];
  chronicConditions?: unknown[];
  regularMeds?: unknown[];
  resource?: unknown;
};

type AppointmentApiPayload = {
  patientId?: string;
  practitionerRoleId?: string;
  doctorName?: string;
  encounterId?: string;
  status?: string;
  appStatus?: string;
  startAt?: string;
  endAt?: string;
  date?: string;
  time?: string;
  reasonText?: string;
  reason?: string;
  queueNumber?: number;
  isWalkIn?: boolean;
  isUrgent?: boolean;
  isLate?: boolean;
  notes?: string;
  resource?: unknown;
};

type DiscrepancyReviewType = "REGISTER" | "LINK" | "LOGIN_VERIFY" | "IDENTITY_LOOKUP";
type DiscrepancyReviewStatus = "PENDING" | "APPROVED" | "REJECTED";

type DiscrepancyReviewRequest = {
  id: string;
  type: DiscrepancyReviewType;
  status: DiscrepancyReviewStatus;
  reason: string;
  email?: string;
  providedNic?: string;
  patientId?: string;
  requestedByUserId?: string;
  requestedByEmail?: string;
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string;
  reviewedByUserId?: string;
  reviewedByEmail?: string;
  reviewNote?: string;
  grantAccess?: boolean;
};

type QueueSettings = {
  consultationMinutes: number;
  lateGraceMinutes: number;
};

type DiscrepancySettings = {
  autoRestrictAccess: boolean;
  requireAdminApprovalForIdentityMismatch: boolean;
  allowApproveWithRestriction: boolean;
};

class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const getJwtSecret = () => {
  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET must be configured.");
  }

  return JWT_SECRET;
};

const resolveStaffRole = (rawRole?: string | null): "ADMIN" | "DOCTOR" | "NURSE" => {
  const normalized = (rawRole || "").trim().toUpperCase();
  if (normalized === "ADMIN" || normalized === "DOCTOR" || normalized === "NURSE") {
    return normalized;
  }
  return "ADMIN";
};

const authService = createAuthService({
  openmrsBaseUrl: OPENMRS_URL,
  defaultRole: resolveStaffRole(process.env.DEFAULT_STAFF_ROLE),
  strategyMode: AUTH_STRATEGY_MODE,
  legacyIdentifier: LEGACY_AUTH_EMAIL,
  legacyEmail: LEGACY_AUTH_EMAIL,
  legacyPassword: LEGACY_AUTH_PASSWORD,
  legacyDisplayName: LEGACY_AUTH_DISPLAY_NAME,
});

const OPENMRS_API_USERNAME = process.env.OPENMRS_API_USERNAME || process.env.OPENMRS_USERNAME || "admin";
const OPENMRS_API_PASSWORD = process.env.OPENMRS_API_PASSWORD || process.env.OPENMRS_PASSWORD || "";

const sanitizeAuditDetails = (value: unknown): unknown => {
  const hiddenKeys = new Set(["password", "token", "secret", "authorization", "cookie", "jwt"]);

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeAuditDetails(entry));
  }

  if (value && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(input)) {
      if (hiddenKeys.has(key.toLowerCase())) {
        output[key] = "[REDACTED]";
        continue;
      }
      output[key] = sanitizeAuditDetails(entry);
    }
    return output;
  }

  return value;
};

type OpenmrsPatientIdentifierType = {
  uuid: string;
  name?: string;
  required?: boolean;
  retired?: boolean;
};

type OpenmrsLocation = {
  uuid: string;
  name?: string;
  retired?: boolean;
};

type OpenmrsIdentifierSource = {
  uuid: string;
  name?: string;
  retired?: boolean;
};

type OpenmrsPatientCreateConfig = {
  identifierTypeUuid: string;
  locationUuid: string;
  identifierSourceUuid: string;
};

type OpenmrsPatientSummary = {
  uuid: string;
  display?: string;
  voided?: boolean;
  identifiers?: Array<{
    uuid?: string;
    identifier?: string;
    display?: string;
    preferred?: boolean;
    voided?: boolean;
    identifierType?: {
      uuid?: string;
      name?: string;
    };
    location?: {
      uuid?: string;
      name?: string;
    };
  }>;
  person?: {
    uuid?: string;
    gender?: string;
    birthdate?: string;
    preferredName?: {
      uuid?: string;
      givenName?: string;
      middleName?: string;
      familyName?: string;
    };
    preferredAddress?: {
      uuid?: string;
      address1?: string;
      address2?: string;
      cityVillage?: string;
      stateProvince?: string;
      country?: string;
      postalCode?: string;
    };
  };
};

type OpenmrsListResponse<T> = {
  results?: T[];
  totalCount?: number;
  links?: Array<{
    rel?: string;
    uri?: string;
  }>;
};

type OpenmrsConceptSummary = {
  uuid: string;
  display?: string;
  retired?: boolean;
  conceptClass?: {
    uuid?: string;
    name?: string;
  };
  names?: Array<{
    name?: string;
    conceptNameType?: string;
    locale?: string;
    localePreferred?: boolean;
    voided?: boolean;
  }>;
};

type InventorySnapshotItem = {
  id: string;
  openmrsConceptUuid: string;
  genericName: string;
  brand?: string;
  form?: string;
  strength?: string;
  unitCost: number;
  purchasePrice?: number;
  sellingPrice?: number;
  isActive: boolean;
  currentStock: number;
  totalValue: number;
  lots?: Array<{
    batchNumber: string;
    expiryDate: string | null;
    receivedQty: number;
    remainingQty: number;
    isBatchActive?: boolean;
    brand?: string;
    form?: string;
    strength?: string;
    purchasePrice?: number;
    sellingPrice?: number;
    note?: string;
  }>;
  lotCount?: number;
};

const InventoryReceiptSchema = z
  .object({
    itemId: z.string().trim().min(1).optional(),
    openmrsConceptUuid: z.string().trim().min(1).optional(),
    genericName: z.string().trim().min(1).optional(),
    brand: z.string().trim().min(1).max(120).optional(),
    form: z.string().trim().min(1).max(80).optional(),
    strength: z.string().trim().min(1).max(80).optional(),
    unitCost: z.coerce.number().finite().positive(),
    purchasePrice: z.coerce.number().finite().positive().optional(),
    sellingPrice: z.coerce.number().finite().positive().optional(),
    quantity: z.coerce.number().finite().positive(),
    batchNumber: z.string().trim().min(1).optional(),
    expiryDate: z.string().trim().min(1).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.itemId && !value.openmrsConceptUuid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["openmrsConceptUuid"],
        message: "openmrsConceptUuid is required when itemId is not provided.",
      });
    }

    if (!value.itemId && !value.genericName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["genericName"],
        message: "genericName is required when creating a new inventory item.",
      });
    }
  });

const InventoryToggleSchema = z.object({
  isActive: z.boolean().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});

const InventoryBatchToggleSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().min(1).max(500),
});

const InventoryCatalogCreateSchema = z.object({
  openmrsConceptUuid: z.string().trim().min(1),
  genericName: z.string().trim().min(1),
});

const InventoryAdjustmentSchema = z.object({
  itemId: z.string().trim().min(1),
  quantityDelta: z.coerce.number().finite().refine((value) => value !== 0, {
    message: "quantityDelta must be non-zero.",
  }),
  reason: z.string().trim().min(1).max(500),
});

type UiPatientRecord = PatientApiPayload & { id: string; active: boolean };

type PatientDiscoveryCache = {
  expiresAt: number;
  patients: UiPatientRecord[];
};

let openmrsPatientDiscoveryCache: PatientDiscoveryCache | null = null;

const getDefaultDiscoveryTokens = () =>
  Array.from({ length: 100 }, (_, index) => index.toString().padStart(2, "0"));

const OPENMRS_PATIENT_LIST_REPRESENTATION =
  "custom:(uuid,display,voided,identifiers:(uuid,identifier,display,preferred,voided,identifierType:(uuid,name),location:(uuid,name)),person:(uuid,gender,birthdate,preferredName:(uuid,givenName,middleName,familyName),preferredAddress:(uuid,address1,address2,cityVillage,stateProvince,country,postalCode)))";

const OPENMRS_PATIENT_DETAIL_REPRESENTATION = OPENMRS_PATIENT_LIST_REPRESENTATION;

let openmrsPatientCreateConfigCache: OpenmrsPatientCreateConfig | null = null;

const getOpenmrsRestBaseUrl = () => {
  const base = OPENMRS_URL.replace(/\/+$/, "");
  if (base.endsWith("/openmrs")) {
    return `${base}/ws/rest/v1`;
  }
  return `${base}/openmrs/ws/rest/v1`;
};

const parseOpenmrsErrorMessage = async (response: Response): Promise<string> => {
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

const openmrsRequest = async (pathName: string, init: RequestInit = {}) => {
  const url = `${getOpenmrsRestBaseUrl()}${pathName.startsWith("/") ? pathName : `/${pathName}`}`;
  const headers = new Headers(init.headers || {});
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

  return fetch(url, {
    ...init,
    headers,
    redirect: "follow",
  });
};

const splitPatientName = (payload: {
  fullName?: string;
  givenName?: string;
  familyName?: string;
}) => {
  const given = (payload.givenName || "").trim();
  const family = (payload.familyName || "").trim();
  if (given && family) {
    return { givenName: given, familyName: family };
  }

  const fullName = (payload.fullName || "").trim().replace(/\s+/g, " ");
  if (!fullName) {
    return { givenName: "Unknown", familyName: "Patient" };
  }

  const parts = fullName.split(" ");
  if (parts.length === 1) {
    return { givenName: parts[0], familyName: parts[0] };
  }

  return {
    givenName: parts[0],
    familyName: parts.slice(1).join(" "),
  };
};

const toOpenmrsGender = (value?: string): "M" | "F" | null => {
  const normalized = (value || "").trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "male" || normalized === "m") return "M";
  if (normalized === "female" || normalized === "f") return "F";
  return null;
};

const toUiSex = (value?: string): "Male" | "Female" => {
  const normalized = (value || "").trim().toUpperCase();
  return normalized === "F" ? "Female" : "Male";
};

const normalizeBirthdate = (value?: string): string | null => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString().slice(0, 10);
};

const parseIdentifierFromDisplay = (display?: string | null): string | null => {
  const text = (display || "").trim();
  if (!text) return null;
  const parts = text.split("=");
  if (parts.length < 2) {
    return text;
  }
  return parts.slice(1).join("=").trim() || null;
};

const toBoundedNumber = (
  rawValue: unknown,
  defaultValue: number,
  bounds: { min: number; max: number }
) => {
  const value = Array.isArray(rawValue) ? rawValue[0] : rawValue;
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return defaultValue;
  }

  const truncated = Math.trunc(parsed);
  if (truncated < bounds.min) {
    return bounds.min;
  }
  if (truncated > bounds.max) {
    return bounds.max;
  }
  return truncated;
};

const firstStringValue = (value: unknown): string => {
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === "string" && entry.trim()) {
        return entry.trim();
      }
    }
    return "";
  }

  return typeof value === "string" ? value.trim() : "";
};

const parseBooleanQuery = (value: unknown): boolean => {
  const normalized = firstStringValue(value).toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
};

const toNumeric = (value: unknown): number => {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  if (value && typeof value === "object") {
    const maybeDecimal = value as { toNumber?: () => number; toString?: () => string };
    if (typeof maybeDecimal.toNumber === "function") {
      const parsed = maybeDecimal.toNumber();
      return Number.isFinite(parsed) ? parsed : 0;
    }

    if (typeof maybeDecimal.toString === "function") {
      const parsed = Number(maybeDecimal.toString());
      return Number.isFinite(parsed) ? parsed : 0;
    }
  }

  return 0;
};

const parseOptionalDate = (value?: string): Date | null => {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
};

const englishCatalogPattern = /^[A-Za-z0-9\s.,()\-+\/:&'%]+$/;

const sanitizeEnglishCatalog = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const deduped = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") {
      continue;
    }

    const normalized = entry.trim().replace(/\s+/g, " ");
    if (!normalized || !englishCatalogPattern.test(normalized)) {
      continue;
    }

    deduped.add(normalized);
  }

  return Array.from(deduped.values());
};

const sanitizeAdminConfigCatalogs = <T extends Record<string, unknown>>(config: T) => {
  return {
    ...config,
    diagnosisCatalog: sanitizeEnglishCatalog(config.diagnosisCatalog),
    allergyCatalog: sanitizeEnglishCatalog(config.allergyCatalog),
    investigationCatalog: sanitizeEnglishCatalog(config.investigationCatalog),
  };
};

const isPrismaNotFoundError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: string }).code === "P2025";

const isEnglishLocale = (value?: string | null) => {
  const normalized = (value || "").trim().toLowerCase();
  return normalized === "en" || normalized.startsWith("en_") || normalized.startsWith("en-");
};

const resolveEnglishConceptName = (concept: OpenmrsConceptSummary): string | null => {
  const conceptNames = Array.isArray(concept.names)
    ? concept.names.filter((entry) => !entry?.voided)
    : [];

  const englishNames = conceptNames.filter(
    (entry) => typeof entry?.name === "string" && isEnglishLocale(entry?.locale)
  );

  const preferredEnglish =
    englishNames.find((entry) => entry?.localePreferred) ||
    englishNames.find((entry) => entry?.conceptNameType === "FULLY_SPECIFIED") ||
    englishNames[0];

  if (!preferredEnglish?.name) {
    return null;
  }

  return preferredEnglish.name.trim().replace(/\s+/g, " ");
};

const resolveConceptGenericName = (concept: OpenmrsConceptSummary): string => {
  const englishName = resolveEnglishConceptName(concept);
  if (englishName) {
    return englishName;
  }

  const conceptNames = Array.isArray(concept.names)
    ? concept.names.filter((entry) => !entry?.voided)
    : [];
  const preferredName =
    conceptNames.find((entry) => entry?.localePreferred && typeof entry.name === "string") ||
    conceptNames.find((entry) => entry?.conceptNameType === "FULLY_SPECIFIED" && typeof entry.name === "string") ||
    conceptNames.find((entry) => typeof entry.name === "string");

  const fallback = preferredName?.name || concept.display || concept.uuid;
  return fallback.trim().replace(/\s+/g, " ");
};

const normalizeConceptLabel = (value?: string | null) => (value || "").trim().replace(/\s+/g, " ");

const normalizeConceptClassName = (value?: string | null) => normalizeConceptLabel(value).toLowerCase();

const isConceptClassAllowed = (concept: OpenmrsConceptSummary, allowedClasses: string[]) => {
  const className = normalizeConceptClassName(concept.conceptClass?.name);
  return allowedClasses.some((allowedClass) => normalizeConceptClassName(allowedClass) === className);
};

const DRUG_STRENGTH_SUFFIX = /\s*(?:[-/,]?\s*)\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|gram(?:s)?|ml|mL|millilitre(?:s)?|milliliter(?:s)?|iu|units?)\b\s*$/i;
const DRUG_FORM_SUFFIX = /\s*(?:[-/,]?\s*)\b(?:tablet(?:s)?|tab(?:s)?|capsule(?:s)?|cap(?:s)?|syrup|suspension|solution|injection|inj(?:ection)?|cream|ointment|drop(?:s)?|inhaler|spray|gel|patch|suppository|lozenge(?:s)?|pill(?:s)?|oral solution|oral suspension|oral drops)\b\s*$/i;
const DRUG_DESCRIPTOR_PATTERN = /\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|gram(?:s)?|ml|mL|millilitre(?:s)?|milliliter(?:s)?|iu|units?)\b|\b(?:tablet(?:s)?|tab(?:s)?|capsule(?:s)?|cap(?:s)?|syrup|suspension|solution|injection|inj(?:ection)?|cream|ointment|drop(?:s)?|inhaler|spray|gel|patch|suppository|lozenge(?:s)?|pill(?:s)?|oral solution|oral suspension|oral drops)\b/i;

const stripDrugDescriptors = (value: string): string => {
  let cleaned = normalizeConceptLabel(value);
  let changed = true;

  while (changed) {
    changed = false;

    const parentheticalMatch = cleaned.match(/\s*\(([^()]*)\)\s*$/);
    if (parentheticalMatch && DRUG_DESCRIPTOR_PATTERN.test(parentheticalMatch[1])) {
      cleaned = normalizeConceptLabel(cleaned.replace(/\s*\(([^()]*)\)\s*$/, ""));
      changed = true;
      continue;
    }

    const next = normalizeConceptLabel(cleaned.replace(DRUG_STRENGTH_SUFFIX, "").replace(DRUG_FORM_SUFFIX, ""));
    if (next !== cleaned) {
      cleaned = next;
      changed = true;
    }
  }

  return cleaned;
};

const resolveDrugGenericNameFromLabel = (value: string): string => stripDrugDescriptors(value);

const resolveDrugGenericName = (concept: OpenmrsConceptSummary): string => resolveDrugGenericNameFromLabel(resolveConceptGenericName(concept));

const resolveDrugStrengthFromLabel = (value: string): string => {
  const match = stripDrugDescriptors(value).match(/\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|gram(?:s)?|ml|mL|iu|units?)\b/i);
  if (match?.[0]) {
    return match[0].replace(/\s+/g, '');
  }

  const rawMatch = value.match(/\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|gram(?:s)?|ml|mL|iu|units?)\b/i);
  return rawMatch ? rawMatch[0].replace(/\s+/g, '') : '';
};

const resolvePatientSearchTerm = (query: express.Request["query"]) => {
  const candidates = [
    query.q,
    query.search,
    query.name,
    query.identifier,
    query.nic,
    query.patientNumber,
  ];

  for (const candidate of candidates) {
    const value = firstStringValue(candidate);
    if (value) {
      return value;
    }
  }

  return "";
};

const composeAddress = (address?: OpenmrsPatientSummary["person"] extends infer Person
  ? Person extends { preferredAddress?: infer Address }
    ? Address
    : never
  : never) => {
  if (!address || typeof address !== "object") {
    return "";
  }

  const parts = [
    (address as Record<string, unknown>).address1,
    (address as Record<string, unknown>).address2,
    (address as Record<string, unknown>).cityVillage,
    (address as Record<string, unknown>).stateProvince,
    (address as Record<string, unknown>).country,
    (address as Record<string, unknown>).postalCode,
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());

  return parts.join(", ");
};

const mapOpenmrsPatientToUi = (patient: OpenmrsPatientSummary): UiPatientRecord => {
  const preferredName = patient.person?.preferredName;
  const fullNameFromPerson = [
    preferredName?.givenName,
    preferredName?.middleName,
    preferredName?.familyName,
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ")
    .trim();

  const displayName = (patient.display || "").split("-")[0]?.trim() || "";
  const fullName = fullNameFromPerson || displayName || "Unknown Patient";

  const identifierRecords = Array.isArray(patient.identifiers) ? patient.identifiers : [];
  const preferredIdentifierRecord =
    identifierRecords.find((entry) => entry.preferred && typeof entry.identifier === "string" && entry.identifier.trim()) ||
    identifierRecords.find((entry) => typeof entry.identifier === "string" && entry.identifier.trim()) ||
    identifierRecords.find((entry) => typeof entry.display === "string" && entry.display.trim());

  const patientNumber =
    (preferredIdentifierRecord?.identifier || "").trim() ||
    parseIdentifierFromDisplay(preferredIdentifierRecord?.display) ||
    patient.uuid;

  const nic = identifierRecords
    .map((entry) => normalizeNicOrPassport(entry.identifier || parseIdentifierFromDisplay(entry.display) || ""))
    .find((value) => value && isValidSriLankanNicOrPassport(value));

  return {
    id: patient.uuid,
    active: !patient.voided,
    fullName,
    title: "",
    email: undefined,
    nic: nic || "",
    dob: normalizeBirthdate(patient.person?.birthdate) || "1900-01-01",
    sex: toUiSex(patient.person?.gender),
    contactNumber: "",
    address: composeAddress(patient.person?.preferredAddress),
    patientNumber,
    existingRegNo: undefined,
    bloodGroup: undefined,
    occupation: undefined,
    allergies: [],
    familyHistory: [],
    chronicConditions: [],
    regularMeds: [],
  };
};

const fetchOpenmrsPatientById = async (patientId: string) => {
  const query = new URLSearchParams({
    v: OPENMRS_PATIENT_DETAIL_REPRESENTATION,
  });
  const response = await openmrsRequest(`/patient/${patientId}?${query.toString()}`);

  if (response.status === 404) {
    throw new ApiError(404, "Patient not found.");
  }

  if (!response.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(response));
  }

  return (await response.json()) as OpenmrsPatientSummary;
};

const getOpenmrsPatientCreateConfig = async (): Promise<OpenmrsPatientCreateConfig> => {
  if (openmrsPatientCreateConfigCache) {
    return openmrsPatientCreateConfigCache;
  }

  const [identifierTypeResponse, locationResponse, identifierSourceResponse] = await Promise.all([
    openmrsRequest("/patientidentifiertype?v=custom:(uuid,name,required,retired)&limit=50"),
    openmrsRequest("/location?v=custom:(uuid,name,retired)&limit=20"),
    openmrsRequest("/idgen/identifiersource?v=custom:(uuid,name,retired)&limit=20"),
  ]);

  if (!identifierTypeResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(identifierTypeResponse));
  }
  if (!locationResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(locationResponse));
  }
  if (!identifierSourceResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(identifierSourceResponse));
  }

  const identifierTypePayload = (await identifierTypeResponse.json()) as {
    results?: OpenmrsPatientIdentifierType[];
  };
  const locationPayload = (await locationResponse.json()) as {
    results?: OpenmrsLocation[];
  };
  const identifierSourcePayload = (await identifierSourceResponse.json()) as {
    results?: OpenmrsIdentifierSource[];
  };

  const identifierTypes = Array.isArray(identifierTypePayload.results) ? identifierTypePayload.results : [];
  const locations = Array.isArray(locationPayload.results) ? locationPayload.results : [];
  const identifierSources = Array.isArray(identifierSourcePayload.results) ? identifierSourcePayload.results : [];

  const preferredIdentifierType =
    identifierTypes.find((item) => item.required && !item.retired) ||
    identifierTypes.find((item) => !item.retired);
  const preferredLocation = locations.find((item) => !item.retired);
  const preferredIdentifierSource = identifierSources.find((item) => !item.retired);

  if (!preferredIdentifierType?.uuid) {
    throw new ApiError(502, "Unable to resolve OpenMRS patient identifier type.");
  }
  if (!preferredLocation?.uuid) {
    throw new ApiError(502, "Unable to resolve OpenMRS location for patient registration.");
  }
  if (!preferredIdentifierSource?.uuid) {
    throw new ApiError(502, "Unable to resolve OpenMRS default identifier source.");
  }

  openmrsPatientCreateConfigCache = {
    identifierTypeUuid: preferredIdentifierType.uuid,
    locationUuid: preferredLocation.uuid,
    identifierSourceUuid: preferredIdentifierSource.uuid,
  };

  return openmrsPatientCreateConfigCache;
};

const generateOpenmrsIdentifier = async (identifierSourceUuid: string) => {
  const response = await openmrsRequest(`/idgen/identifiersource/${identifierSourceUuid}/identifier`, {
    method: "POST",
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(response));
  }

  const payload = (await response.json()) as {
    identifier?: string;
  };

  if (!payload.identifier) {
    throw new ApiError(502, "OpenMRS identifier source did not return an identifier value.");
  }

  return payload.identifier;
};

const authenticateToken = async (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  const token = req.cookies?.emr_token;
  if (!token) {
    res.status(401).json({ error: "Missing authentication token." });
    return;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthTokenPayload;
    const authUserRecord = await getAuthUserById(decoded.sub);
    if (!authUserRecord) {
      res.clearCookie("emr_token", {
        path: "/",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
      });
      res.status(401).json({ error: "Account session is not recognized. Please sign in again." });
      return;
    }

    if (!authUserRecord.active) {
      res.clearCookie("emr_token", {
        path: "/",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
      });
      res.status(403).json({ error: "Account access is restricted. Contact an administrator." });
      return;
    }

    req.authUser = {
      ...decoded,
      role: authUserRecord.role,
      identifier: authUserRecord.identifier,
      email: authUserRecord.email || authUserRecord.identifier,
      displayName: authUserRecord.displayName,
      patientId: authUserRecord.patientId,
    };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token." });
  }
};

const requireAdminRole = (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  if (!req.authUser || req.authUser.role !== "ADMIN") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
};

const requireStaffRole = (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  if (!req.authUser || !["ADMIN", "DOCTOR", "NURSE"].includes(req.authUser.role)) {
    res.status(403).json({ error: "Staff access required" });
    return;
  }
  next();
};

const isSecureRequest = (req: express.Request) => {
  if (req.secure) {
    return true;
  }

  const forwardedProto = req.headers["x-forwarded-proto"];
  const normalized = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  return typeof normalized === "string" && normalized.split(",")[0].trim().toLowerCase() === "https";
};

const getAuthCookieOptions = (req: express.Request) => ({
  path: "/",
  httpOnly: true,
  secure: isSecureRequest(req),
  sameSite: "strict" as const,
});

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const validateUuidParam = (paramName: string = "id") =>
  (req: any, res: express.Response, next: express.NextFunction) => {
    const paramValue = req.params[paramName];
    const id = Array.isArray(paramValue) ? paramValue[0] : paramValue;
    const trimmedId = typeof id === "string" ? id.trim() : "";

    if (!isUuid(trimmedId)) {
      res.status(400).json({ error: `Invalid ${paramName} format` });
      return;
    }

    req.params[paramName] = trimmedId;
    next();
  };

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  skipSuccessfulRequests: true,
  message: {
    error: "Too many failed login attempts. Please try again after 15 minutes.",
  },
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many failed login attempts. Please try again after 15 minutes." });
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const getLoginLimiterKey = (req: express.Request) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  return ip.trim().toLowerCase();
};

const toFallbackNameFromEmail = (email: string) => {
  const localPart = (email || "").split("@")[0] || email || "";
  const cleaned = localPart.replace(/[._-]+/g, " ").trim();
  if (!cleaned) return "User";
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
};

const AUTH_SCHEMA = "emrflex_inventory";
const USER_ACCOUNT_TABLE = `${AUTH_SCHEMA}.user_account`;
const STAFF_CODE_TABLE = `${AUTH_SCHEMA}.staff_code`;
const APP_SETTING_TABLE = `${AUTH_SCHEMA}.app_setting`;
const DISCREPANCY_TABLE = `${AUTH_SCHEMA}.discrepancy_review`;

const normalizeIdentifier = (value: string) => value.trim().toLowerCase();

const resolveIdentifierType = (identifier: string): "EMAIL" | "PHONE" | "NIC" => {
  const normalized = String(identifier || "").trim();
  if (!normalized) return "EMAIL";

  const normalizedPhone = normalizePhone(normalized);
  if (normalizedPhone) {
    return "PHONE";
  }

  if (isValidSriLankanNicOrPassport(normalized.toUpperCase())) {
    return "NIC";
  }

  return "EMAIL";
};

const normalizePhone = (value?: string | null): string | null => {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return null;

  if (/^07\d{8}$/.test(digits)) {
    return `+94${digits.slice(1)}`;
  }
  if (/^94\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  if (/^\+94\d{9}$/.test(String(value || "").trim())) {
    return String(value).trim();
  }

  return digits;
};

const mapAuthRow = (row: Record<string, unknown>): AuthUserRecord => ({
  id: String(row.id || ""),
  identifier: String(row.identifier || ""),
  identifierType: typeof row.identifier_type === "string" ? row.identifier_type : "EMAIL",
  email: typeof row.email === "string" ? row.email : null,
  username: typeof row.username === "string" ? row.username : null,
  phone: typeof row.phone === "string" ? row.phone : null,
  nic: typeof row.nic === "string" ? row.nic : null,
  passwordHash: String(row.password_hash || ""),
  role: String(row.role || "PATIENT").toUpperCase(),
  slmcNumber: typeof row.slmc_number === "string" ? row.slmc_number : null,
  practitionerId: typeof row.practitioner_id === "string" ? row.practitioner_id : null,
  displayName: typeof row.display_name === "string" ? row.display_name : null,
  patientId: typeof row.patient_id === "string" ? row.patient_id : null,
  active: row.active !== false,
  lastLoginAt: typeof row.last_login_at === "string" ? row.last_login_at : null,
});

const ensureSystemTables = async () => {
  const prisma = getPrismaClient();

  await prisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS ${AUTH_SCHEMA}`);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS ${USER_ACCOUNT_TABLE} (
      id TEXT PRIMARY KEY,
      identifier TEXT NOT NULL UNIQUE,
      identifier_type TEXT NOT NULL DEFAULT 'EMAIL',
      email TEXT,
      username TEXT UNIQUE,
      phone TEXT UNIQUE,
      nic TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      display_name TEXT,
      slmc_number TEXT,
      practitioner_id TEXT,
      patient_id TEXT,
      active BOOLEAN NOT NULL DEFAULT true,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(
    `ALTER TABLE ${USER_ACCOUNT_TABLE} ADD COLUMN IF NOT EXISTS identifier_type TEXT NOT NULL DEFAULT 'EMAIL'`
  );

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'user_account_email_key'
          AND conrelid = '${USER_ACCOUNT_TABLE}'::regclass
      ) THEN
        ALTER TABLE ${USER_ACCOUNT_TABLE} DROP CONSTRAINT user_account_email_key;
      END IF;
    END
    $$;
  `);

  await prisma.$executeRawUnsafe(`
    UPDATE ${USER_ACCOUNT_TABLE}
    SET identifier_type = CASE
      WHEN identifier ~ '^\\+?[0-9]{9,15}$' THEN 'PHONE'
      WHEN upper(identifier) ~ '^[0-9]{9}[VX]$' OR upper(identifier) ~ '^[0-9]{12}$' THEN 'NIC'
      ELSE 'EMAIL'
    END
    WHERE COALESCE(identifier_type, '') = '' OR identifier_type IS NULL
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS ${STAFF_CODE_TABLE} (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS ${APP_SETTING_TABLE} (
      setting_key TEXT PRIMARY KEY,
      setting_value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS ${DISCREPANCY_TABLE} (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT NOT NULL,
      email TEXT,
      provided_nic TEXT,
      patient_id TEXT,
      requested_by_user_id TEXT,
      requested_by_email TEXT,
      review_note TEXT,
      reviewed_by_user_id TEXT,
      reviewed_by_email TEXT,
      reviewed_at TIMESTAMPTZ,
      grant_access BOOLEAN,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS emrflex_inventory."AuditLog" (
      id TEXT PRIMARY KEY,
      "userId" TEXT,
      "entityType" TEXT NOT NULL,
      "entityId" TEXT NOT NULL,
      action TEXT NOT NULL,
      resource TEXT,
      reason TEXT NOT NULL,
      details JSONB,
      "actorUserId" TEXT,
      "actorEmail" TEXT,
      metadata JSONB,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(`ALTER TABLE emrflex_inventory."AuditLog" ADD COLUMN IF NOT EXISTS "userId" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE emrflex_inventory."AuditLog" ADD COLUMN IF NOT EXISTS resource TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE emrflex_inventory."AuditLog" ADD COLUMN IF NOT EXISTS details JSONB`);
};

type ConceptSearchCapabilities = {
  trigramEnabled: boolean;
  soundexEnabled: boolean;
};

const ensureConceptSearchInfrastructure = async (): Promise<ConceptSearchCapabilities> => {
  const prisma = getPrismaClient();

  let trigramEnabled = false;
  let soundexEnabled = false;

  try {
    await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
  } catch (error) {
    logger.warn("pg_trgm extension unavailable; continuing without trigram search", { error: String(error) });
  }

  try {
    await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS fuzzystrmatch`);
  } catch (error) {
    logger.warn("fuzzystrmatch extension unavailable; continuing without Soundex search", { error: String(error) });
  }

  try {
    await prisma.$executeRawUnsafe(`ALTER TABLE public.concept ADD COLUMN IF NOT EXISTS search_count INTEGER NOT NULL DEFAULT 0`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS concept_search_count_idx ON public.concept (search_count DESC)`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS concept_uuid_idx ON public.concept (uuid)`);
  } catch (error) {
    logger.warn("Could not ensure concept search_count/indexes", { error: String(error) });
  }

  try {
    const extRows = await prisma.$queryRawUnsafe<Array<{ extname: string }>>(
      `SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm', 'fuzzystrmatch')`
    );
    const extNames = new Set(extRows.map((row) => row.extname));
    trigramEnabled = extNames.has("pg_trgm");
    soundexEnabled = extNames.has("fuzzystrmatch");
  } catch (error) {
    logger.warn("Could not read enabled search extensions", { error: String(error) });
  }

  return { trigramEnabled, soundexEnabled };
};

const getAuthUserByIdentifier = async (identifier: string): Promise<AuthUserRecord | null> => {
  const normalized = normalizeIdentifier(identifier);
  const phone = normalizePhone(identifier);
  if (!normalized) return null;

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `
      SELECT id, identifier, identifier_type, email, username, phone, nic, password_hash, role, display_name, slmc_number, practitioner_id, patient_id, active, last_login_at
      FROM ${USER_ACCOUNT_TABLE}
      WHERE lower(identifier) = lower($1)
         OR lower(COALESCE(email, '')) = lower($1)
         OR lower(COALESCE(username, '')) = lower($1)
         OR lower(COALESCE(nic, '')) = lower($1)
         OR ($2::text IS NOT NULL AND phone = $2)
      LIMIT 1
    `,
    normalized,
    phone
  );

  if (!rows[0]) {
    return null;
  }

  return mapAuthRow(rows[0]);
};

const getAuthUserByEmail = async (email: string): Promise<AuthUserRecord | null> => getAuthUserByIdentifier(email);

const getAuthUserById = async (id: string): Promise<AuthUserRecord | null> => {
  if (!id.trim()) return null;

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `
      SELECT id, identifier, identifier_type, email, username, phone, nic, password_hash, role, display_name, slmc_number, practitioner_id, patient_id, active, last_login_at
      FROM ${USER_ACCOUNT_TABLE}
      WHERE id = $1
      LIMIT 1
    `,
    id.trim()
  );

  if (!rows[0]) {
    return null;
  }

  return mapAuthRow(rows[0]);
};

const resolveDisplayName = async (user: {
  identifier?: string;
  email?: string | null;
  displayName?: string | null;
}) => {
  const resolved = (user.displayName || "").trim();
  if (resolved) return resolved;
  const fallback = user.email || user.identifier || "User";
  return toFallbackNameFromEmail(fallback);
};

const updateLastLogin = async (userId: string) => {
  if (!userId.trim()) return;

  const prisma = getPrismaClient();
  await prisma.$executeRawUnsafe(
    `UPDATE ${USER_ACCOUNT_TABLE} SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
    userId.trim()
  );
};

const findPatientIdByIdentifier = async (identifier: string): Promise<string | null> => {
  const normalized = normalizeIdentifier(identifier || "");
  const phone = normalizePhone(identifier);
  if (!normalized) return null;

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Array<{ patient_id: string | null }>>(
    `
      SELECT patient_id
      FROM ${USER_ACCOUNT_TABLE}
      WHERE patient_id IS NOT NULL
        AND (
          lower(identifier) = lower($1)
          OR lower(COALESCE(email, '')) = lower($1)
          OR lower(COALESCE(username, '')) = lower($1)
          OR lower(COALESCE(nic, '')) = lower($1)
          OR ($2::text IS NOT NULL AND phone = $2)
        )
      LIMIT 1
    `,
    normalized,
    phone
  );

  return rows[0]?.patient_id || null;
};

const LoginRequestSchema = z.object({
  identifier: z.string().trim().optional(),
  username: z.string().trim().optional(),
  email: z.string().trim().optional(),
  nic: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
    .refine((value) => isPasswordComplex(value), PASSWORD_COMPLEXITY_MESSAGE),
});

const LegacyLoginRequestSchema = z.object({
  identifier: z.string().trim().optional(),
  username: z.string().trim().optional(),
  email: z.string().trim().optional(),
  nic: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  password: z.string().min(1),
});

const StaffRegistrationSchema = z.object({
  fullName: z.string().trim().min(3).max(120),
  role: z.enum(["ADMIN", "DOCTOR", "NURSE"]),
  secretCode: z.string().trim().min(1),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
    .refine((value) => isPasswordComplex(value), PASSWORD_COMPLEXITY_MESSAGE),
  confirmPassword: z.string().min(PASSWORD_MIN_LENGTH),
  identifier: z.string().trim().optional(),
  username: z.string().trim().optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().optional(),
  nic: z.string().trim().optional(),
  slmcNumber: z.string().trim().optional(),
  agreedToTerms: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.password !== value.confirmPassword) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["confirmPassword"],
      message: "Passwords do not match.",
    });
  }
});

const PatientRegistrationAuthSchema = z.object({
  fullName: z.string().trim().min(3).max(120),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
    .refine((value) => isPasswordComplex(value), PASSWORD_COMPLEXITY_MESSAGE),
  confirmPassword: z.string().min(PASSWORD_MIN_LENGTH),
  identifier: z.string().trim().optional(),
  username: z.string().trim().optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().optional(),
  nic: z.string().trim().optional(),
  dob: z.string().trim().optional(),
  sex: z.enum(["Male", "Female"]).optional(),
  agreedToTerms: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.password !== value.confirmPassword) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["confirmPassword"],
      message: "Passwords do not match.",
    });
  }
});

const LinkPatientRequestSchema = z.object({
  nic: z.string().trim().min(1),
  email: z.string().trim().email(),
  fullName: z.string().trim().min(3).max(120),
  dob: z.string().trim().min(1),
});

const ResetPasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
      .refine((value) => isPasswordComplex(value), PASSWORD_COMPLEXITY_MESSAGE),
    confirmPassword: z.string().min(PASSWORD_MIN_LENGTH),
  })
  .superRefine((value, ctx) => {
    if (value.newPassword !== value.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

const StaffAccessPatchSchema = z.object({
  active: z.boolean(),
  reason: z.string().trim().min(1).max(500).optional(),
});

const DiscrepancyPatchSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  grantAccess: z.boolean().optional(),
  reviewNote: z.string().trim().max(500).optional(),
});

const extractLoginIdentifier = (payload: Record<string, unknown>) => {
  const direct = firstStringValue(payload.identifier);
  if (direct) return normalizeIdentifier(direct);

  const fromUsername = firstStringValue(payload.username);
  if (fromUsername) return normalizeIdentifier(fromUsername);

  const fromEmail = firstStringValue(payload.email);
  if (fromEmail) return normalizeIdentifier(fromEmail);

  const fromNic = firstStringValue(payload.nic);
  if (fromNic) return normalizeIdentifier(fromNic);

  const fromPhone = firstStringValue(payload.phone);
  if (fromPhone) {
    return normalizePhone(fromPhone) || normalizeIdentifier(fromPhone);
  }

  return "";
};

const normalizeComparableName = (value?: string | null) =>
  (value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const assertStaffRole = (role: string): "ADMIN" | "DOCTOR" | "NURSE" => {
  const normalized = role.trim().toUpperCase();
  if (normalized === "ADMIN" || normalized === "DOCTOR" || normalized === "NURSE") {
    return normalized;
  }
  throw new ApiError(400, "Invalid staff role.");
};

const getSetting = async <T>(key: string, fallback: T): Promise<T> => {
  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Array<{ setting_value: unknown }>>(
    `SELECT setting_value FROM ${APP_SETTING_TABLE} WHERE setting_key = $1 LIMIT 1`,
    key
  );

  if (!rows[0]) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO ${APP_SETTING_TABLE} (setting_key, setting_value, updated_at) VALUES ($1, $2::jsonb, NOW())`,
      key,
      JSON.stringify(fallback)
    );
    return fallback;
  }

  return (rows[0].setting_value as T) ?? fallback;
};

const setSetting = async (key: string, value: unknown) => {
  const prisma = getPrismaClient();
  await prisma.$executeRawUnsafe(
    `
      INSERT INTO ${APP_SETTING_TABLE} (setting_key, setting_value, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (setting_key)
      DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()
    `,
    key,
    JSON.stringify(value ?? {})
  );
};

const createOrUpdateUserAccount = async (payload: {
  identifier: string;
  identifierType?: "EMAIL" | "PHONE" | "NIC";
  passwordHash: string;
  role: string;
  displayName: string;
  email?: string | null;
  username?: string | null;
  phone?: string | null;
  nic?: string | null;
  slmcNumber?: string | null;
  practitionerId?: string | null;
  patientId?: string | null;
  active?: boolean;
}) => {
  const prisma = getPrismaClient();
  const existing = await getAuthUserByIdentifier(payload.identifier);
  const identifierType = payload.identifierType || resolveIdentifierType(payload.identifier);

  if (existing) {
    await prisma.$executeRawUnsafe(
      `
        UPDATE ${USER_ACCOUNT_TABLE}
        SET identifier = $2,
            identifier_type = $3,
            email = $4,
            username = $5,
            phone = $6,
            nic = $7,
            password_hash = $8,
            role = $9,
            display_name = $10,
            slmc_number = $11,
            practitioner_id = $12,
            patient_id = $13,
            active = COALESCE($14, active),
            updated_at = NOW()
        WHERE id = $1
      `,
      existing.id,
      payload.identifier,
      identifierType,
      payload.email || null,
      payload.username || null,
      payload.phone || null,
      payload.nic || null,
      payload.passwordHash,
      payload.role.toUpperCase(),
      payload.displayName,
      payload.slmcNumber || null,
      payload.practitionerId || null,
      payload.patientId || null,
      typeof payload.active === "boolean" ? payload.active : null
    );
    return existing.id;
  }

  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `
      INSERT INTO ${USER_ACCOUNT_TABLE}
      (id, identifier, identifier_type, email, username, phone, nic, password_hash, role, display_name, slmc_number, practitioner_id, patient_id, active, created_at, updated_at)
      VALUES
      ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14, true), NOW(), NOW())
    `,
    id,
    payload.identifier,
    identifierType,
    payload.email || null,
    payload.username || null,
    payload.phone || null,
    payload.nic || null,
    payload.passwordHash,
    payload.role.toUpperCase(),
    payload.displayName,
    payload.slmcNumber || null,
    payload.practitionerId || null,
    payload.patientId || null,
    typeof payload.active === "boolean" ? payload.active : null
  );

  return id;
};

const resolveOpenmrsRoleUuid = async (roleName: string) => {
  const candidates = [roleName, `Organizational: ${roleName}`, "Provider", "Authenticated"];
  const normalize = (value?: string) =>
    (value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const parseRoles = (payload: unknown) => {
    const maybe = payload as {
      results?: Array<{ uuid?: string; name?: string; display?: string; retired?: boolean }>;
    };

    return Array.isArray(maybe?.results)
      ? maybe.results.filter((entry) => entry?.uuid && !entry?.retired)
      : [];
  };

  let roles: Array<{ uuid?: string; name?: string; display?: string; retired?: boolean }> = [];

  const searchResponse = await openmrsRequest(
    `/role?q=${encodeURIComponent(roleName)}&v=custom:(uuid,name,display)&limit=50`
  );
  if (searchResponse.ok) {
    roles = parseRoles(await searchResponse.json());
  }

  if (roles.length === 0) {
    const fullResponse = await openmrsRequest(`/role?v=custom:(uuid,name,display)&limit=100`);
    if (!fullResponse.ok) {
      logger.error(`Role resolve failed. ${fullResponse.status}`);
      throw new ApiError(502, `Unable to resolve OpenMRS role for ${roleName}.`);
    }
    roles = parseRoles(await fullResponse.json());
  }

  for (const candidate of candidates) {
    const normalizedCandidate = normalize(candidate);
    const exact = roles.find((role) => {
      const byName = normalize(role.name);
      const byDisplay = normalize(role.display);
      return byName === normalizedCandidate || byDisplay === normalizedCandidate;
    });
    if (exact?.uuid) {
      return exact.uuid;
    }

    const partial = roles.find((role) => {
      const byName = normalize(role.name);
      const byDisplay = normalize(role.display);
      return byName.includes(normalizedCandidate) || byDisplay.includes(normalizedCandidate);
    });
    if (partial?.uuid) {
      return partial.uuid;
    }
  }

  throw new ApiError(502, `Unable to resolve OpenMRS role for ${roleName}.`);
};

const createOpenmrsPerson = async (fullName: string) => {
  const { givenName, familyName } = splitPatientName({ fullName });
  const response = await openmrsRequest("/person?v=custom:(uuid,display)", {
    method: "POST",
    body: JSON.stringify({
      names: [{ givenName, familyName }],
      gender: "U",
    }),
  });

  if (!response.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(response));
  }

  const payload = (await response.json()) as { uuid?: string };
  if (!payload.uuid) {
    throw new ApiError(502, "OpenMRS person creation returned no UUID.");
  }

  return payload.uuid;
};

const createOpenmrsStaffIdentity = async (payload: {
  fullName: string;
  identifier: string;
  password: string;
  role: "DOCTOR" | "NURSE";
}) => {
  const baseFromIdentifier = normalizeIdentifier(payload.identifier)
    .split("@")[0]
    .replace(/[^a-z0-9._-]/gi, "_")
    .replace(/_+/g, "_")
    .replace(/^[_\-.]+|[_\-.]+$/g, "");
  const baseFromName = payload.fullName
    .toLowerCase()
    .replace(/[^a-z0-9._-]/gi, "_")
    .replace(/_+/g, "_")
    .replace(/^[_\-.]+|[_\-.]+$/g, "");
  const openmrsUsernameBase = (baseFromIdentifier || baseFromName || "emrflex_staff").slice(0, 40);
  const openmrsUsername = `${openmrsUsernameBase}_${Date.now().toString(36)}`.slice(0, 50);

  const personUuid = await createOpenmrsPerson(payload.fullName);
  const roleUuid = await resolveOpenmrsRoleUuid(payload.role === "DOCTOR" ? "Doctor" : "Nurse");

  const userResponse = await openmrsRequest("/user?v=custom:(uuid,username,display,person:(uuid))", {
    method: "POST",
    body: JSON.stringify({
      person: personUuid,
      username: openmrsUsername,
      password: payload.password,
      roles: [{ uuid: roleUuid }],
    }),
  });

  if (!userResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(userResponse));
  }

  const userPayload = (await userResponse.json()) as { uuid?: string };
  if (!userPayload.uuid) {
    throw new ApiError(502, "OpenMRS user creation returned no UUID.");
  }

  const providerResponse = await openmrsRequest("/provider?v=custom:(uuid,identifier,person:(uuid))", {
    method: "POST",
    body: JSON.stringify({
      person: personUuid,
      identifier: `PRV-${Date.now()}`,
    }),
  });

  if (!providerResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(providerResponse));
  }

  const providerPayload = (await providerResponse.json()) as { uuid?: string };
  if (!providerPayload.uuid) {
    throw new ApiError(502, "OpenMRS provider creation returned no UUID.");
  }

  return {
    userUuid: userPayload.uuid,
    providerUuid: providerPayload.uuid,
  };
};

const notImplemented = (_req: express.Request, res: express.Response) => {
  return res.status(501).json(NOT_IMPLEMENTED_RESPONSE);
};

const notImplementedAsync = async (_req: express.Request, res: express.Response) => {
  return res.status(501).json(NOT_IMPLEMENTED_RESPONSE);
};

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const PORT = 3000;
  const isProduction = process.env.NODE_ENV === "production";

  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET must be configured before starting the server.");
  }

  if (isProduction && !process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be configured before starting the server in production.");
  }

  if (isProduction && !process.env.CORS_ORIGIN) {
    throw new Error("CORS_ORIGIN must be configured in production.");
  }

  if (AUTH_STRATEGY_MODE === "openmrs-standard" && !OPENMRS_API_PASSWORD) {
    throw new Error("OPENMRS_API_PASSWORD (or OPENMRS_PASSWORD) must be configured when using openmrs-standard auth.");
  }

  if (isProduction && ["legacy-local", "hybrid"].includes(AUTH_STRATEGY_MODE) && !ENABLE_LEGACY_AUTH) {
    throw new Error("Legacy auth strategies are disabled in production unless ENABLE_LEGACY_AUTH=true.");
  }

  await ensureSystemTables();
  const conceptSearchCapabilities = await ensureConceptSearchInfrastructure();

  // Keep imported schemas/helpers/types in-file during migration.
  void [
    DEFAULT_ADMIN_CONFIG,
    PatientSchema,
    PatientPatchSchema,
    EncounterSchema,
    EncounterPatchSchema,
    PrescriptionSchema,
    VitalsSchema,
    MedicationInventorySyncSchema,
    deriveSriLankanDobAndGenderFromNic,
    isValidSriLankanNicOrPassport,
    normalizeNicOrPassport,
    validateNicDobAndGenderConsistency,
    toFhirPatientResource,
    toFhirSearchBundle,
    __filename,
    __dirname,
    OPENMRS_URL,
    JWT_SECRET,
  ];

  const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
    hsts: false,
  }));
  app.use(cors({
    credentials: true,
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin not allowed by CORS policy"));
    },
  }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  const auditLogger = (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    const method = req.method.toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      next();
      return;
    }

    const startedAt = Date.now();
    res.on("finish", () => {
      const userId = req.authUser?.sub || "anonymous";
      const resource = req.route?.path ? `${req.baseUrl || ""}${String(req.route.path)}` : req.path;
      const details = {
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
        body: sanitizeAuditDetails(req.body || {}),
      };

      void getPrismaClient().auditLog.create({
        data: {
          userId,
          action: method,
          resource,
          details,
          entityType: "HTTP_REQUEST",
          entityId: randomUUID(),
          reason: `${method} ${resource}`,
          actorUserId: req.authUser?.sub || null,
          actorEmail: req.authUser?.email || null,
          metadata: details,
        },
      }).catch((error) => {
        logger.warn("Audit log write failed", {
          method,
          resource,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    });

    next();
  };

  app.use(auditLogger);

  app.get("/api/health", async (_req, res) => {
    res.json({ status: "ok", backend: "openmrs" });
  });

  const listPatientsHandler = async (req: express.Request, res: express.Response) => {
    try {
      const limit = toBoundedNumber(req.query.limit, 100, { min: 1, max: 200 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });
      const searchTerm = resolvePatientSearchTerm(req.query);
      const includeVoided = parseBooleanQuery(req.query.includeVoided);

      if (searchTerm) {
        const query = new URLSearchParams({
          v: OPENMRS_PATIENT_LIST_REPRESENTATION,
          q: searchTerm,
          limit: String(limit),
          startIndex: String(offset),
        });
        query.set("includeVoided", includeVoided ? "true" : "false");

        const response = await openmrsRequest(`/patient?${query.toString()}`);
        if (!response.ok) {
          throw new ApiError(502, await parseOpenmrsErrorMessage(response));
        }

        const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
        const results = Array.isArray(payload.results) ? payload.results : [];
        const visibleResults = includeVoided ? results : results.filter((entry) => !entry?.voided);
        const data = visibleResults
          .filter((entry): entry is OpenmrsPatientSummary => !!entry && typeof entry.uuid === "string")
          .map((entry) => mapOpenmrsPatientToUi(entry));

        const hasMoreFromLinks = Array.isArray(payload.links)
          ? payload.links.some((link) => (link.rel || "").toLowerCase() === "next")
          : false;
        const totalCountFromUpstream =
          typeof payload.totalCount === "number" && Number.isFinite(payload.totalCount)
            ? payload.totalCount
            : null;
        const hasMore =
          hasMoreFromLinks ||
          (totalCountFromUpstream !== null
            ? offset + data.length < totalCountFromUpstream
            : data.length === limit);
        const totalCount =
          totalCountFromUpstream !== null
            ? totalCountFromUpstream
            : hasMore
              ? offset + data.length + 1
              : offset + data.length;

        res.json({
          data,
          pagination: {
            totalCount,
            limit,
            offset,
            hasMore,
          },
        });
        return;
      }

      // OpenMRS ws/rest/v1/patient requires q; discover registry via token fan-out and de-duplicate.
      const discoveryTokensFromEnv = (process.env.OPENMRS_PATIENT_DISCOVERY_TOKENS || "")
        .split(",")
        .map((token) => token.trim())
        .filter((token) => token.length > 0);
      const discoveryTokens =
        discoveryTokensFromEnv.length > 0 ? discoveryTokensFromEnv : getDefaultDiscoveryTokens();
      const perTokenLimit = toBoundedNumber(process.env.OPENMRS_PATIENT_DISCOVERY_LIMIT, 100, {
        min: 1,
        max: 100,
      });
      const discoveryTtlMs = toBoundedNumber(process.env.OPENMRS_PATIENT_DISCOVERY_CACHE_MS, 60_000, {
        min: 5_000,
        max: 300_000,
      });

      let allPatients: UiPatientRecord[];
      const cacheIsValid =
        !!openmrsPatientDiscoveryCache && openmrsPatientDiscoveryCache.expiresAt > Date.now();

      if (cacheIsValid && openmrsPatientDiscoveryCache) {
        allPatients = openmrsPatientDiscoveryCache.patients;
      } else {
        const discoveryConcurrency = toBoundedNumber(process.env.OPENMRS_PATIENT_DISCOVERY_CONCURRENCY, 10, {
          min: 1,
          max: 20,
        });
        const patientMap = new Map<string, UiPatientRecord>();

        for (let index = 0; index < discoveryTokens.length; index += discoveryConcurrency) {
          const chunk = discoveryTokens.slice(index, index + discoveryConcurrency);
          const discoveryResponses = await Promise.all(
            chunk.map(async (token) => {
              const query = new URLSearchParams({
                v: OPENMRS_PATIENT_LIST_REPRESENTATION,
                q: token,
                limit: String(perTokenLimit),
                startIndex: "0",
              });
              query.set("includeVoided", includeVoided ? "true" : "false");
              const response = await openmrsRequest(`/patient?${query.toString()}`);
              return { token, response };
            })
          );

          for (const { token, response } of discoveryResponses) {
            if (!response.ok) {
              throw new ApiError(
                502,
                `Patient discovery query failed for token '${token}': ${await parseOpenmrsErrorMessage(response)}`
              );
            }

            const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
            const results = Array.isArray(payload.results) ? payload.results : [];
            for (const entry of results) {
              if (!entry || typeof entry.uuid !== "string") {
                continue;
              }
              if (!patientMap.has(entry.uuid)) {
                patientMap.set(entry.uuid, mapOpenmrsPatientToUi(entry));
              }
            }
          }
        }

        allPatients = Array.from(patientMap.values()).sort((a, b) => {
          const left = (a.fullName || "").toLowerCase();
          const right = (b.fullName || "").toLowerCase();
          return left.localeCompare(right);
        });

        openmrsPatientDiscoveryCache = {
          expiresAt: Date.now() + discoveryTtlMs,
          patients: allPatients,
        };
      }

      const visiblePatients = includeVoided ? allPatients : allPatients.filter((patient) => patient.active !== false);
      const totalCount = visiblePatients.length;
      const data = visiblePatients.slice(offset, offset + limit);
      const hasMore = offset + data.length < totalCount;

      // Deduplicate by name
      const seenNames = new Set<string>();
      const dedupedData: UiPatientRecord[] = [];
      for (const item of data) {
        const key = (item.fullName || "").toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          dedupedData.push(item);
        }
      }

      res.json({
        data: dedupedData,
        pagination: {
          totalCount,
          limit,
          offset,
          hasMore,
        },
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS patient list fetch failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const getPatientByIdHandler = async (req: express.Request, res: express.Response) => {
    try {
      const patientId = req.params.id as string;
      const includeVoided = parseBooleanQuery(req.query.includeVoided);
      const patient = await fetchOpenmrsPatientById(patientId);

      if (patient.voided && !includeVoided) {
        res.status(404).json({ error: "Patient not found." });
        return;
      }

      const mapped = mapOpenmrsPatientToUi(patient);
      res.json({
        ...mapped,
        openmrsUuid: mapped.id,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS patient read failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const patchPatientByIdHandler = async (req: express.Request, res: express.Response) => {
    try {
      const patientId = req.params.id as string;
      const parsed = PatientPatchSchema.parse(req.body || {});
      const currentPatient = await fetchOpenmrsPatientById(patientId);

      if (currentPatient.voided) {
        res.status(409).json({ error: "Cannot update a voided patient record." });
        return;
      }

      const personPayload: Record<string, unknown> = {};

      if (typeof parsed.fullName === "string" && parsed.fullName.trim()) {
        const { givenName, familyName } = splitPatientName({ fullName: parsed.fullName });
        const nextName: Record<string, unknown> = {
          givenName,
          familyName,
          preferred: true,
        };

        if (currentPatient.person?.preferredName?.uuid) {
          nextName.uuid = currentPatient.person.preferredName.uuid;
        }

        personPayload.names = [nextName];
      }

      if (typeof parsed.address === "string" && parsed.address.trim()) {
        const nextAddress: Record<string, unknown> = {
          address1: parsed.address.trim(),
          preferred: true,
        };

        if (currentPatient.person?.preferredAddress?.uuid) {
          nextAddress.uuid = currentPatient.person.preferredAddress.uuid;
        }

        personPayload.addresses = [nextAddress];
      }

      if (typeof parsed.sex === "string") {
        const mappedGender = toOpenmrsGender(parsed.sex);
        if (!mappedGender) {
          throw new ApiError(400, "Patient biological sex must be Male or Female.");
        }
        personPayload.gender = mappedGender;
      }

      if (typeof parsed.dob === "string") {
        const normalizedDob = normalizeBirthdate(parsed.dob);
        if (!normalizedDob) {
          throw new ApiError(400, "A valid patient date of birth is required.");
        }
        personPayload.birthdate = normalizedDob;
      }

      if (Object.keys(personPayload).length > 0) {
        const personUuid = currentPatient.person?.uuid || currentPatient.uuid;
        const personResponse = await openmrsRequest(`/person/${personUuid}`, {
          method: "POST",
          body: JSON.stringify(personPayload),
        });

        if (!personResponse.ok) {
          const message = await parseOpenmrsErrorMessage(personResponse);
          const status = personResponse.status >= 400 && personResponse.status < 500 ? 400 : 502;
          throw new ApiError(status, message);
        }
      }

      if (typeof parsed.patientNumber === "string" && parsed.patientNumber.trim()) {
        const nextIdentifier = parsed.patientNumber.trim();
        const preferredIdentifier =
          currentPatient.identifiers?.find((identifier) => !identifier.voided && identifier.preferred) ||
          currentPatient.identifiers?.find((identifier) => !identifier.voided);

        if (!preferredIdentifier?.uuid) {
          throw new ApiError(502, "Unable to resolve preferred patient identifier for update.");
        }

        const currentIdentifier = (preferredIdentifier.identifier || "").trim();
        if (currentIdentifier !== nextIdentifier) {
          const identifierPayload: Record<string, unknown> = {
            identifier: nextIdentifier,
            preferred: true,
          };

          if (preferredIdentifier.identifierType?.uuid) {
            identifierPayload.identifierType = preferredIdentifier.identifierType.uuid;
          }
          if (preferredIdentifier.location?.uuid) {
            identifierPayload.location = preferredIdentifier.location.uuid;
          }

          const identifierResponse = await openmrsRequest(
            `/patient/${patientId}/identifier/${preferredIdentifier.uuid}`,
            {
              method: "POST",
              body: JSON.stringify(identifierPayload),
            }
          );

          if (!identifierResponse.ok) {
            const message = await parseOpenmrsErrorMessage(identifierResponse);
            const status = identifierResponse.status >= 400 && identifierResponse.status < 500 ? 400 : 502;
            throw new ApiError(status, message);
          }
        }
      }

      const updatedPatient = await fetchOpenmrsPatientById(patientId);
      const mapped = mapOpenmrsPatientToUi(updatedPatient);

      openmrsPatientDiscoveryCache = null;

      res.json({
        ...mapped,
        title: typeof parsed.title === "string" ? parsed.title : mapped.title,
        email: typeof parsed.email === "string" ? parsed.email : mapped.email,
        nic: typeof parsed.nic === "string" ? parsed.nic : mapped.nic,
        contactNumber: typeof parsed.contactNumber === "string" ? parsed.contactNumber : mapped.contactNumber,
        existingRegNo: typeof parsed.existingRegNo === "string" ? parsed.existingRegNo : mapped.existingRegNo,
        bloodGroup: typeof parsed.bloodGroup === "string" ? parsed.bloodGroup : mapped.bloodGroup,
        occupation: typeof parsed.occupation === "string" ? parsed.occupation : mapped.occupation,
        allergies: Array.isArray(parsed.allergies) ? parsed.allergies : mapped.allergies,
        familyHistory: Array.isArray(parsed.familyHistory) ? parsed.familyHistory : mapped.familyHistory,
        chronicConditions: Array.isArray(parsed.chronicConditions) ? parsed.chronicConditions : mapped.chronicConditions,
        regularMeds: Array.isArray(parsed.regularMeds) ? parsed.regularMeds : mapped.regularMeds,
        openmrsUuid: mapped.id,
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS patient update failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const deletePatientByIdHandler = async (req: express.Request, res: express.Response) => {
    try {
      const patientId = req.params.id as string;
      const deleteReason =
        firstStringValue(req.query.reason) ||
        firstStringValue((req.body as Record<string, unknown> | undefined)?.reason);

      if (!deleteReason) {
        res.status(400).json({ error: "A reason is required to void a patient record." });
        return;
      }

      const existingPatient = await fetchOpenmrsPatientById(patientId);
      if (existingPatient.voided) {
        res.json({ success: true, id: patientId, voided: true });
        return;
      }

      const query = new URLSearchParams();
      if (deleteReason) {
        query.set("reason", deleteReason);
      }
      const endpoint = query.toString() ? `/patient/${patientId}?${query.toString()}` : `/patient/${patientId}`;

      const deleteResponse = await openmrsRequest(endpoint, {
        method: "DELETE",
      });

      if (deleteResponse.status === 404) {
        res.status(404).json({ error: "Patient not found." });
        return;
      }

      if (!(deleteResponse.ok || deleteResponse.status === 204)) {
        const message = await parseOpenmrsErrorMessage(deleteResponse);
        const status = deleteResponse.status >= 400 && deleteResponse.status < 500 ? 400 : 502;
        throw new ApiError(status, message);
      }

      openmrsPatientDiscoveryCache = null;

      res.json({
        success: true,
        id: patientId,
        voided: true,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS patient soft delete failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const unvoidPatientByIdHandler = async (req: express.Request, res: express.Response) => {
    try {
      const patientId = req.params.id as string;
      const existingPatient = await fetchOpenmrsPatientById(patientId);

      if (!existingPatient.voided) {
        const mapped = mapOpenmrsPatientToUi(existingPatient);
        res.json({
          success: true,
          id: patientId,
          voided: false,
          patient: {
            ...mapped,
            openmrsUuid: mapped.id,
          },
        });
        return;
      }

      const unvoidResponse = await openmrsRequest(`/patient/${patientId}`, {
        method: "POST",
        body: JSON.stringify({ voided: false }),
      });

      if (!unvoidResponse.ok) {
        const message = await parseOpenmrsErrorMessage(unvoidResponse);
        const status = unvoidResponse.status >= 400 && unvoidResponse.status < 500 ? 400 : 502;
        throw new ApiError(status, message);
      }

      const updatedPatient = await fetchOpenmrsPatientById(patientId);
      const mapped = mapOpenmrsPatientToUi(updatedPatient);
      openmrsPatientDiscoveryCache = null;

      res.json({
        success: true,
        id: patientId,
        voided: false,
        patient: {
          ...mapped,
          openmrsUuid: mapped.id,
        },
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS patient unvoid failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const getInventoryFormularyHandler = async (req: express.Request, res: express.Response) => {
    try {
      const limit = toBoundedNumber(req.query.limit, 200, { min: 1, max: 1000 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });
      const queryTerm = firstStringValue(req.query.q).toLowerCase();
      const representation =
        "custom:(uuid,display,retired,conceptClass:(uuid,name),names:(name,conceptNameType,locale,localePreferred,voided))";

      const isDrugConcept = (concept: OpenmrsConceptSummary) => isConceptClassAllowed(concept, ["Drug"]);

      const matchesQuery = (concept: OpenmrsConceptSummary, genericName: string) => {
        if (!queryTerm) {
          return true;
        }

        return (
          genericName.toLowerCase().includes(queryTerm) ||
          (concept.display || "").toLowerCase().includes(queryTerm)
        );
      };

      const mapAndGroup = (concepts: OpenmrsConceptSummary[]) => {
        const grouped = new Map<string, {
          genericName: string;
          concepts: Array<{ uuid: string; display: string; form?: string; conceptClass?: string }>;
          conceptUuids: string[];
        }>();

        const inferFormFromDisplay = (display: string) => {
          const normalized = (display || "").toLowerCase();
          const knownForms = ["tablet", "capsule", "syrup", "suspension", "liquid", "inhaler", "injection", "cream", "ointment", "drops"];
          const found = knownForms.find((item) => normalized.includes(item));
          if (!found) {
            return undefined;
          }
          return found.charAt(0).toUpperCase() + found.slice(1);
        };

        for (const concept of concepts) {
          const rawDisplay = resolveConceptGenericName(concept);
          const genericName = resolveDrugGenericNameFromLabel(rawDisplay);
          if (!genericName) {
            continue;
          }

          if (!matchesQuery(concept, genericName)) {
            continue;
          }

          const key = genericName.toLowerCase();
          const existing = grouped.get(key);
          const conceptDisplay = genericName;
          const form = inferFormFromDisplay(rawDisplay);

          if (!existing) {
            grouped.set(key, {
              genericName,
              concepts: [{ uuid: concept.uuid, display: conceptDisplay, form, conceptClass: concept.conceptClass?.name || "Drug" }],
              conceptUuids: [concept.uuid],
            });
            continue;
          }

          if (!existing.conceptUuids.includes(concept.uuid)) {
            existing.conceptUuids.push(concept.uuid);
            existing.concepts.push({ uuid: concept.uuid, display: conceptDisplay, form, conceptClass: concept.conceptClass?.name || "Drug" });
          }
        }

        return Array.from(grouped.values()).sort((a, b) => a.genericName.localeCompare(b.genericName));
      };

      const query = new URLSearchParams({
        class: "Drug",
        limit: String(Math.min(limit, 100)),
        startIndex: String(offset),
        locale: "en",
        v: representation,
      });

      const response = await openmrsRequest(`/concept?${query.toString()}`);
      if (!response.ok) {
        throw new ApiError(502, await parseOpenmrsErrorMessage(response));
      }

      const payload = (await response.json()) as OpenmrsListResponse<OpenmrsConceptSummary>;
      const results = Array.isArray(payload.results) ? payload.results : [];
      let drugConcepts = results.filter(isDrugConcept);

      // Fallback path: if OpenMRS class filtering returns no rows, scan concept pages
      // and locally filter Drug class concepts to keep formulary usable.
      if (drugConcepts.length === 0) {
        const fallbackPageSize = 100;
        const fallbackMaxPages = toBoundedNumber(process.env.OPENMRS_FORMULARY_FALLBACK_MAX_PAGES, 30, {
          min: 1,
          max: 200,
        });
        const scanned = new Map<string, OpenmrsConceptSummary>();

        for (let page = 0; page < fallbackMaxPages; page++) {
          const fallbackQuery = new URLSearchParams({
            limit: String(fallbackPageSize),
            startIndex: String(page * fallbackPageSize),
            locale: "en",
            v: representation,
          });

          const fallbackResponse = await openmrsRequest(`/concept?${fallbackQuery.toString()}`);
          if (!fallbackResponse.ok) {
            throw new ApiError(502, await parseOpenmrsErrorMessage(fallbackResponse));
          }

          const fallbackPayload = (await fallbackResponse.json()) as OpenmrsListResponse<OpenmrsConceptSummary>;
          const fallbackResults = Array.isArray(fallbackPayload.results) ? fallbackPayload.results : [];

          for (const concept of fallbackResults) {
            if (!isDrugConcept(concept)) {
              continue;
            }

            if (!scanned.has(concept.uuid)) {
              scanned.set(concept.uuid, concept);
            }
          }

          if (fallbackResults.length < fallbackPageSize) {
            break;
          }
        }

        drugConcepts = Array.from(scanned.values());
      }

      const groupedData = mapAndGroup(drugConcepts);
      const pagedData = groupedData.slice(offset, offset + limit);
      const totalCount = groupedData.length;
      const hasMore = offset + pagedData.length < totalCount;

      res.json({
        data: pagedData,
        pagination: {
          totalCount,
          limit,
          offset,
          hasMore,
        },
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Inventory formulary sync failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  // PostgreSQL fallback helper: queries concepts from the OpenMRS database
  const GP_CONCEPT_SET_ALIASES: Record<string, string> = {
    diagnoses: "GP_DIAGNOSES_SET",
    gp_diagnoses_set: "GP_DIAGNOSES_SET",
    drugs: "GP_DRUGS_SET",
    gp_drugs_set: "GP_DRUGS_SET",
    investigations: "GP_INVESTIGATIONS_SET",
    tests: "GP_INVESTIGATIONS_SET",
    gp_investigations_set: "GP_INVESTIGATIONS_SET",
    allergies: "GP_ALLERGIES_SET",
    gp_allergies_set: "GP_ALLERGIES_SET",
  };

  const normalizeSetFilter = (rawSet?: string | null) => {
    const trimmed = String(rawSet || "").trim();
    if (!trimmed) {
      return "";
    }
    const normalized = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    return GP_CONCEPT_SET_ALIASES[normalized] || trimmed;
  };

  const resolveConceptSetId = async (rawSet?: string | null) => {
    const normalized = normalizeSetFilter(rawSet);
    if (!normalized) {
      return null;
    }

    const prisma = getPrismaClient();
    const rows = await prisma.$queryRawUnsafe<
      Array<{ concept_id: number }>
    >(
      `
        SELECT c.concept_id
        FROM public.concept c
        JOIN public.concept_name cn ON cn.concept_id = c.concept_id
        WHERE c.retired = false
          AND c.is_set = true
          AND cn.voided = false
          AND (
            LOWER(cn.name) = LOWER($1)
            OR c.uuid = $1
          )
        ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
        LIMIT 1
      `,
      normalized
    );

    return rows[0]?.concept_id || null;
  };

  const queryConceptsFromPostgres = async (
    searchTerm: string,
    conceptClass: string,
    limit: number,
    offset: number,
    setConceptId?: number
  ) => {
    try {
      const prisma = getPrismaClient();
      const searchPattern = `%${searchTerm.toLowerCase()}%`;
      const condensedPattern = `%${searchTerm.toLowerCase().replace(/[^a-z0-9]+/g, "")}%`;
      const fuzzyClauses: string[] = [];
      if (conceptSearchCapabilities.trigramEnabled) {
        fuzzyClauses.push("similarity(LOWER(cn.name), REPLACE(LOWER($2), '%', '')) >= 0.3");
      }
      if (conceptSearchCapabilities.soundexEnabled) {
        fuzzyClauses.push("dmetaphone(LOWER(cn.name)) = dmetaphone(REPLACE(LOWER($2), '%', ''))");
      }
      const fuzzyPredicate = fuzzyClauses.length > 0 ? ` OR ${fuzzyClauses.join(" OR ")}` : "";
      const fuzzySort = conceptSearchCapabilities.trigramEnabled
        ? `similarity(LOWER(cn.name), REPLACE(LOWER($2), '%', '')) DESC,`
        : "";
      const query = `
        SELECT 
          c.concept_id,
          c.uuid as concept_uuid,
          cn.name as concept_name,
          cn.locale,
          cn.locale_preferred,
          COALESCE(c.search_count, 0) as search_count
        FROM public.concept c
        JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
        JOIN public.concept_name cn ON c.concept_id = cn.concept_id
        ${typeof setConceptId === "number" ? "JOIN public.concept_set cs ON cs.concept_id = c.concept_id" : ""}
        WHERE 
          LOWER(cc.name) = LOWER($1)
          AND c.retired = false
          AND cn.voided = false
          ${typeof setConceptId === "number" ? "AND cs.concept_set = $6" : ""}
          AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
          AND (
            LOWER(cn.name) ILIKE $2
            OR REGEXP_REPLACE(LOWER(cn.name), '[^a-z0-9]+', '', 'g') ILIKE $5
            ${fuzzyPredicate}
          )
        ORDER BY 
          COALESCE(c.search_count, 0) DESC,
          ${fuzzySort}
          cn.locale_preferred DESC NULLS LAST,
          cn.concept_name_id ASC
        LIMIT $3
        OFFSET $4
      `;

      const rows = await prisma.$queryRawUnsafe<
        Array<{
          concept_id: number;
          concept_uuid: string;
          concept_name: string;
          locale: string;
          locale_preferred: boolean | null;
          search_count: number;
        }>
      >(
        query,
        conceptClass,
        searchPattern,
        limit,
        offset,
        condensedPattern,
        ...(typeof setConceptId === "number" ? [setConceptId] : [])
      );

      // Group results by concept_id to get one entry per concept
      const grouped = new Map<string, {
        concept_uuid: string;
        concept_name: string;
        display: string;
      }>();

      for (const row of rows) {
        if (!grouped.has(row.concept_name.toLowerCase())) {
          grouped.set(row.concept_name.toLowerCase(), {
            concept_uuid: row.concept_uuid,
            concept_name: row.concept_name,
            display: row.concept_name,
          });
        }
      }

      const result_data = Array.from(grouped.values()).map((item) => ({
        uuid: item.concept_uuid,
        display: item.display,
        genericName: item.concept_name,
        strength: resolveDrugStrengthFromLabel(item.display),
        conceptClass,
      }));

      logger.info("PostgreSQL fallback query succeeded", { count: result_data.length });
      return result_data;
    } catch (error) {
      logger.error("PostgreSQL fallback query failed", error);
      return [];
    }
  };

  // PostgreSQL fallback helper: get total count of concepts for pagination
  const getConceptCountFromPostgres = async (searchTerm: string, conceptClass: string, setConceptId?: number) => {
    try {
      const prisma = getPrismaClient();
      const searchPattern = `%${searchTerm.toLowerCase()}%`;
      const condensedPattern = `%${searchTerm.toLowerCase().replace(/[^a-z0-9]+/g, "")}%`;

      const query = `
        SELECT COUNT(DISTINCT c.concept_id) as count
        FROM public.concept c
        JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
        JOIN public.concept_name cn ON c.concept_id = cn.concept_id
        ${typeof setConceptId === "number" ? "JOIN public.concept_set cs ON cs.concept_id = c.concept_id" : ""}
        WHERE 
          LOWER(cc.name) = LOWER($1)
          AND c.retired = false
          AND cn.voided = false
          ${typeof setConceptId === "number" ? "AND cs.concept_set = $4" : ""}
          AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
          AND (
            LOWER(cn.name) ILIKE $2
            OR REGEXP_REPLACE(LOWER(cn.name), '[^a-z0-9]+', '', 'g') ILIKE $3
            ${conceptSearchCapabilities.trigramEnabled ? "OR similarity(LOWER(cn.name), REPLACE(LOWER($2), '%', '')) >= 0.3" : ""}
            ${conceptSearchCapabilities.soundexEnabled ? "OR dmetaphone(LOWER(cn.name)) = dmetaphone(REPLACE(LOWER($2), '%', ''))" : ""}
          )
      `;

      const result = await prisma.$queryRawUnsafe<
        Array<{ count: bigint }>
      >(
        query,
        conceptClass,
        searchPattern,
        condensedPattern,
        ...(typeof setConceptId === "number" ? [setConceptId] : [])
      );

      return Number(result[0]?.count || 0);
    } catch (error) {
      logger.error("PostgreSQL count query failed", error);
      return 0;
    }
  };

  const getOpenmrsDrugSearchHandler = async (req: express.Request, res: express.Response) => {
    try {
      const searchTerm = firstStringValue(req.query.q);
      const setFilter = firstStringValue(req.query.set);
      if (!searchTerm) {
        res.status(400).json({ error: "q (search term) is required." });
        return;
      }

      const limit = toBoundedNumber(req.query.limit, 25, { min: 1, max: 100 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });

      // PostgreSQL Fallback: if OpenMRS returns empty results, query the database
      let finalData: Array<{ uuid: string; display: string; genericName: string; strength?: string; conceptClass?: string }> = [];
      let totalCount = 0;

      const setConceptId = setFilter ? await resolveConceptSetId(setFilter) : null;
      const forceSetFilter = Boolean(setFilter);

      if (forceSetFilter && !setConceptId) {
        res.json({
          data: [],
          pagination: {
            totalCount: 0,
            limit,
            offset,
            hasMore: false,
          },
        });
        return;
      }

      if (!forceSetFilter) {
        const query = new URLSearchParams({
          class: "Drug",
          q: searchTerm,
          limit: String(limit),
          startIndex: String(offset),
          locale: "en",
          v: "custom:(uuid,display,retired,conceptClass:(uuid,name),names:(name,conceptNameType,locale,localePreferred,voided))",
        });

        const response = await openmrsRequest(`/concept?${query.toString()}`);
        if (!response.ok) {
          throw new ApiError(502, await parseOpenmrsErrorMessage(response));
        }

        const payload = (await response.json()) as OpenmrsListResponse<OpenmrsConceptSummary>;
        const concepts = Array.isArray(payload.results) ? payload.results : [];
        const data = concepts
          .filter((concept) => isConceptClassAllowed(concept, ["Drug"]))
          .map((concept) => {
            const display = resolveConceptGenericName(concept);
            const genericName = resolveDrugGenericNameFromLabel(display);
            return {
              uuid: concept.uuid,
              display,
              genericName,
              strength: resolveDrugStrengthFromLabel(display),
              conceptClass: concept.conceptClass?.name || "Drug",
            };
          })
          .filter((item) => item.genericName.length > 0);

        finalData = data;
        const totalCountFromUpstream =
          typeof payload.totalCount === "number" && Number.isFinite(payload.totalCount)
            ? payload.totalCount
            : null;
        totalCount = totalCountFromUpstream !== null ? totalCountFromUpstream : offset + data.length;
      }

      if (forceSetFilter || finalData.length === 0) {
        logger.info("OpenMRS drug search returned empty, falling back to PostgreSQL", {
          searchTerm,
          limit,
          offset,
          setFilter,
        });

        finalData = await queryConceptsFromPostgres(searchTerm, "Drug", limit, offset, setConceptId || undefined);
        totalCount = await getConceptCountFromPostgres(searchTerm, "Drug", setConceptId || undefined);

        finalData = finalData
          .map((item) => {
            const display = normalizeConceptLabel(item.display || item.genericName || "");
            const genericName = resolveDrugGenericNameFromLabel(display);
            return {
              ...item,
              display,
              genericName,
              strength: resolveDrugStrengthFromLabel(display),
              conceptClass: item.conceptClass || "Drug",
            };
          })
          .filter((item) => item.genericName.length > 0);
      }

      // Deduplicate by name
      const seenNames = new Set<string>();
      const dedupedData = [];
      for (const item of finalData) {
        const key = item.genericName.toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          dedupedData.push(item);
        }
      }

      res.json({
        data: dedupedData,
        pagination: {
          totalCount,
          limit,
          offset,
          hasMore: offset + dedupedData.length < totalCount,
        },
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS drug search proxy failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const incrementConceptSearchCountByUuid = async (conceptUuid?: string | null, weight = 1) => {
    const uuid = String(conceptUuid || "").trim();
    if (!uuid) return;

    try {
      const prisma = getPrismaClient();
      await prisma.$executeRawUnsafe(
        `UPDATE public.concept SET search_count = COALESCE(search_count, 0) + $2 WHERE uuid::text = $1`,
        uuid,
        Math.max(1, Math.min(100, Math.trunc(weight)))
      );
    } catch (error) {
      logger.warn("Concept usage increment skipped", { conceptUuid: uuid, error: String(error) });
    }
  };

  const ConceptUsageHitSchema = z.object({
    conceptUuid: z.string().trim().min(1),
    weight: z.number().int().min(1).max(100).optional(),
  });

  const postConceptUsageHitHandler = async (req: express.Request, res: express.Response) => {
    try {
      const parsed = ConceptUsageHitSchema.parse(req.body || {});
      await incrementConceptSearchCountByUuid(parsed.conceptUuid, parsed.weight || 1);
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
        });
        return;
      }

      logger.error("Concept usage hit failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const searchConceptsByClass = async (
    searchTerm: string,
    classes: string[],
    limit: number,
    offset: number,
    setFilterRaw?: string
  ) => {
    const data: Array<{ uuid: string; display: string; genericName: string; strength?: string; conceptClass?: string }> = [];
    let totalCount = 0;

    const setConceptId = setFilterRaw ? await resolveConceptSetId(setFilterRaw) : null;
    const forceSetFilter = Boolean(setFilterRaw);
    if (forceSetFilter && !setConceptId) {
      return {
        data: [],
        pagination: {
          totalCount: 0,
          limit,
          offset,
          hasMore: false,
        },
      };
    }

    if (forceSetFilter) {
      for (const conceptClass of classes) {
        const classData = await queryConceptsFromPostgres(searchTerm, conceptClass, 1000, 0, setConceptId || undefined);
        data.push(...classData);
        totalCount += await getConceptCountFromPostgres(searchTerm, conceptClass, setConceptId || undefined);
      }
    } else {
      for (const conceptClass of classes) {
        const query = new URLSearchParams({
          class: conceptClass,
          q: searchTerm,
          limit: String(limit),
          startIndex: String(offset),
          locale: "en",
          v: "custom:(uuid,display,retired,conceptClass:(uuid,name),names:(name,conceptNameType,locale,localePreferred,voided))",
        });

        try {
          const response = await openmrsRequest(`/concept?${query.toString()}`);
          if (!response.ok) {
            continue;
          }

          const payload = (await response.json()) as OpenmrsListResponse<OpenmrsConceptSummary>;
          const concepts = Array.isArray(payload.results) ? payload.results : [];
          const classResults = concepts
            .filter((concept) => {
              if (!concept || concept.retired) {
                return false;
              }
              return isConceptClassAllowed(concept, [conceptClass]);
            })
            .map((concept) => {
              const display = resolveConceptGenericName(concept);
              const genericName = conceptClass.toLowerCase() === "drug" ? resolveDrugGenericNameFromLabel(display) : display;
              return {
                uuid: concept.uuid,
                display,
                genericName,
                strength: conceptClass.toLowerCase() === "drug" ? resolveDrugStrengthFromLabel(display) : undefined,
                conceptClass: concept.conceptClass?.name || conceptClass,
              };
            });

          data.push(...classResults);

          const totalCountFromUpstream =
            typeof payload.totalCount === "number" && Number.isFinite(payload.totalCount)
              ? payload.totalCount
              : null;

          if (totalCountFromUpstream !== null) {
            totalCount += totalCountFromUpstream;
          }
        } catch (error) {
          logger.warn(`OpenMRS concept search failed for class ${conceptClass}`, {
            error: String(error),
          });
        }
      }

      if (data.length === 0) {
        for (const conceptClass of classes) {
          const classData = await queryConceptsFromPostgres(searchTerm, conceptClass, limit, offset);
          data.push(...classData);
          totalCount += await getConceptCountFromPostgres(searchTerm, conceptClass);
        }
      } else if (totalCount === 0) {
        totalCount = offset + data.length;
      }
    }

    const dedupe = new Map<string, { uuid: string; display: string; genericName: string; strength?: string; conceptClass?: string }>();
    for (const item of data) {
      const key = item.genericName.toLowerCase();
      if (!dedupe.has(key)) {
        dedupe.set(key, item);
      }
    }

    const dedupedData = Array.from(dedupe.values());
    const pagedData = dedupedData.slice(offset, offset + limit);
    const resolvedTotalCount = Math.max(totalCount, dedupedData.length);

    return {
      data: pagedData,
      pagination: {
        totalCount: resolvedTotalCount,
        limit,
        offset,
        hasMore: offset + pagedData.length < resolvedTotalCount,
      },
    };
  };

  // Diagnoses search handler
  const getOpenmrsDiagnosesSearchHandler = async (req: express.Request, res: express.Response) => {
    try {
      const searchTerm = firstStringValue(req.query.q);
      if (!searchTerm) {
        res.status(400).json({ error: "q (search term) is required." });
        return;
      }

      const limit = toBoundedNumber(req.query.limit, 25, { min: 1, max: 100 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });
      const setFilter = firstStringValue(req.query.set);

      const payload = await searchConceptsByClass(searchTerm, ["Diagnosis"], limit, offset, setFilter || undefined);
      res.json(payload);
    } catch (error) {
      logger.error("Diagnoses search failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const getOpenmrsAllergiesSearchHandler = async (req: express.Request, res: express.Response) => {
    try {
      const searchTerm = firstStringValue(req.query.q);
      if (!searchTerm) {
        res.status(400).json({ error: "q (search term) is required." });
        return;
      }

      const limit = toBoundedNumber(req.query.limit, 25, { min: 1, max: 100 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });
      const setFilter = firstStringValue(req.query.set);

      const payload = await searchConceptsByClass(
        searchTerm,
        ["Allergy", "Finding", "Symptom/Finding", "Diagnosis", "Drug"],
        limit,
        offset,
        setFilter || undefined
      );
      res.json(payload);
    } catch (error) {
      logger.error("Allergy search failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  // Lab Tests/Investigations search handler
  const getOpenmrsTestsSearchHandler = async (req: express.Request, res: express.Response) => {
    try {
      const searchTerm = firstStringValue(req.query.q);
      if (!searchTerm) {
        res.status(400).json({ error: "q (search term) is required." });
        return;
      }

      const limit = toBoundedNumber(req.query.limit, 25, { min: 1, max: 100 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });
      const setFilter = firstStringValue(req.query.set);

      const payload = await searchConceptsByClass(
        searchTerm,
        ["Test", "Procedure", "LabSet", "Misc Order"],
        limit,
        offset,
        setFilter || undefined
      );
      res.json(payload);
    } catch (error) {
      logger.error("Tests search failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const getInventoryHandler = async (req: express.Request, res: express.Response) => {
    try {
      const includeInactive = parseBooleanQuery(req.query.includeInactive);
      const prisma = getPrismaClient();

      const formularyRows = await prisma.$queryRawUnsafe<Array<{
        id: string;
        openmrsConceptUuid: string;
        genericName: string;
        unitCost: unknown;
        isActive: boolean;
        currentStock: unknown;
      }>>(
        `
          SELECT
            i.id,
            i."openmrsConceptUuid",
            i."genericName",
            i."unitCost",
            i."isActive",
            COALESCE(SUM(sl.quantity), 0) AS "currentStock"
          FROM emrflex_inventory."InventoryItem" i
          LEFT JOIN emrflex_inventory."StockLedger" sl
            ON sl."itemId" = i.id
          ${includeInactive ? "" : "WHERE i.\"isActive\" = true"}
          GROUP BY i.id, i."openmrsConceptUuid", i."genericName", i."unitCost", i."isActive"
          ORDER BY i."genericName" ASC
        `
      );

      const formularyItems = formularyRows.map((row) => ({
        id: row.id,
        openmrsConceptUuid: row.openmrsConceptUuid,
        genericName: row.genericName,
        unitCost: row.unitCost,
        isActive: row.isActive,
        currentStock: toNumeric(row.currentStock),
      }));

      const ledgers = await prisma.stockLedger.findMany({
        where: {
          itemId: {
            in: formularyItems.map((item) => item.id),
          },
        },
        orderBy: [{ createdAt: "asc" }],
      });

      const receiptLogs = await prisma.auditLog.findMany({
        where: {
          entityType: "INVENTORY_RECEIPT",
          entityId: {
            in: formularyItems.map((item) => item.id),
          },
        },
        orderBy: [{ createdAt: "desc" }],
      });

      const receiptMetaByItemBatch = new Map<string, { brand?: string; form?: string; strength?: string; purchasePrice?: number; sellingPrice?: number; note?: string }>();
      for (const log of receiptLogs) {
        const metadata = (log.metadata || {}) as Record<string, unknown>;
        const batch = firstStringValue(metadata.batchNumber) || "UNSPECIFIED";
        const key = `${log.entityId}::${batch}`;
        if (!receiptMetaByItemBatch.has(key)) {
          receiptMetaByItemBatch.set(key, {
            brand: firstStringValue(metadata.brand) || undefined,
            form: firstStringValue(metadata.form) || undefined,
            strength: firstStringValue(metadata.strength) || undefined,
            purchasePrice: toNumeric(metadata.purchasePrice),
            sellingPrice: toNumeric(metadata.sellingPrice),
            note: firstStringValue(metadata.note) || undefined,
          });
        }
      }

      const batchStatusLogs = await prisma.auditLog.findMany({
        where: {
          entityType: "INVENTORY_BATCH",
          entityId: {
            in: formularyItems.map((item) => item.id),
          },
        },
        orderBy: [{ createdAt: "desc" }],
      });

      const batchStatusByItemBatch = new Map<string, boolean>();
      for (const log of batchStatusLogs) {
        const metadata = (log.metadata || {}) as Record<string, unknown>;
        const batchNumber = firstStringValue(metadata.batchNumber) || "UNSPECIFIED";
        const key = `${log.entityId}::${batchNumber}`;
        if (batchStatusByItemBatch.has(key)) {
          continue;
        }
        batchStatusByItemBatch.set(key, log.action === "INVENTORY_BATCH_ENABLE");
      }

      const ledgersByItem = new Map<string, typeof ledgers>();
      for (const ledger of ledgers) {
        const current = ledgersByItem.get(ledger.itemId) || [];
        current.push(ledger);
        ledgersByItem.set(ledger.itemId, current);
      }

      const data: InventorySnapshotItem[] = formularyItems.map((item) => {
        const itemLedgers = ledgersByItem.get(item.id) || [];
        const receipts = itemLedgers
          .filter((entry) => entry.transactionType === "RECEIPT" && toNumeric(entry.quantity) > 0)
          .map((entry) => ({
            batchNumber: entry.batchNumber || "UNSPECIFIED",
            expiryDate: entry.expiryDate ? entry.expiryDate.toISOString() : null,
            receivedQty: toNumeric(entry.quantity),
            remainingQty: toNumeric(entry.quantity),
          }))
          .sort((a, b) => {
            const left = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
            const right = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
            return left - right;
          });

        const totalOutgoing = itemLedgers
          .filter((entry) => toNumeric(entry.quantity) < 0)
          .reduce((sum, entry) => sum + Math.abs(toNumeric(entry.quantity)), 0);

        let remainingToAllocate = totalOutgoing;
        const allocatedLots = receipts.map((lot) => {
          if (remainingToAllocate <= 0) {
            return lot;
          }

          const consumed = Math.min(lot.remainingQty, remainingToAllocate);
          remainingToAllocate -= consumed;
          return {
            ...lot,
            remainingQty: Math.max(0, lot.remainingQty - consumed),
          };
        });

        const lots = allocatedLots
          .filter((lot) => lot.receivedQty > 0)
          .map((lot) => {
            const meta = receiptMetaByItemBatch.get(`${item.id}::${lot.batchNumber}`);
            const isBatchActive = batchStatusByItemBatch.get(`${item.id}::${lot.batchNumber}`) ?? true;
            return {
              batchNumber: lot.batchNumber,
              expiryDate: lot.expiryDate,
              receivedQty: lot.receivedQty,
              remainingQty: lot.remainingQty,
              isBatchActive,
              brand: meta?.brand,
              form: meta?.form,
              strength: meta?.strength,
              purchasePrice: meta?.purchasePrice,
              sellingPrice: meta?.sellingPrice,
              note: meta?.note,
            };
          });

        const currentStock = item.currentStock;
        const unitCost = toNumeric(item.unitCost);
        const firstLotMeta = lots[0];
        const totalValue = currentStock > 0 ? unitCost * currentStock : 0;
        return {
          id: item.id,
          openmrsConceptUuid: item.openmrsConceptUuid,
          genericName: item.genericName,
          strength: firstLotMeta?.strength,
          purchasePrice: firstLotMeta?.purchasePrice ?? unitCost,
          sellingPrice: firstLotMeta?.sellingPrice ?? unitCost,
          unitCost,
          isActive: item.isActive,
          currentStock,
          totalValue,
          lots,
          lotCount: lots.filter((lot) => lot.remainingQty > 0).length,
        };
      });

      const totalInventoryValue = data.reduce((sum, item) => sum + item.totalValue, 0);

      res.json({
        data,
        summary: {
          totalItems: data.length,
          totalInventoryValue,
        },
      });
    } catch (error) {
      logger.error("Inventory snapshot fetch failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const postInventoryReceiptHandler = async (req: express.Request, res: express.Response) => {
    try {
      const parsed = InventoryReceiptSchema.parse(req.body || {});
      const authUser = (req as AuthenticatedRequest).authUser;
      const prisma = getPrismaClient();

      const expiryDate = parseOptionalDate(parsed.expiryDate);
      if (parsed.expiryDate && !expiryDate) {
        res.status(400).json({ error: "expiryDate must be a valid date." });
        return;
      }

      const receipt = await prisma.$transaction(async (tx) => {
        let inventoryItem = parsed.itemId
          ? await tx.inventoryItem.findUnique({ where: { id: parsed.itemId } })
          : null;

        if (!inventoryItem && parsed.openmrsConceptUuid) {
          inventoryItem = await tx.inventoryItem.findUnique({
            where: { openmrsConceptUuid: parsed.openmrsConceptUuid },
          });
        }

        if (!inventoryItem) {
          inventoryItem = await tx.inventoryItem.create({
            data: {
              openmrsConceptUuid: parsed.openmrsConceptUuid!,
              genericName: parsed.genericName!,
              unitCost: parsed.purchasePrice || parsed.unitCost,
              isActive: true,
            },
          });
        } else {
          inventoryItem = await tx.inventoryItem.update({
            where: { id: inventoryItem.id },
            data: {
              genericName: parsed.genericName || inventoryItem.genericName,
              unitCost: parsed.purchasePrice || parsed.unitCost,
              isActive: true,
            },
          });
        }

        await tx.stockLedger.create({
          data: {
            itemId: inventoryItem.id,
            transactionType: "RECEIPT",
            quantity: parsed.quantity,
            batchNumber: parsed.batchNumber,
            expiryDate,
            note: parsed.note,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "INVENTORY_RECEIPT",
            entityId: inventoryItem.id,
            action: "INVENTORY_RECEIPT",
            reason: parsed.note || "Inventory receipt recorded.",
            actorUserId: authUser?.sub,
            actorEmail: authUser?.email,
            metadata: {
              openmrsConceptUuid: inventoryItem.openmrsConceptUuid,
              genericName: inventoryItem.genericName,
              brand: parsed.brand || null,
              form: parsed.form || null,
              strength: parsed.strength || null,
              purchasePrice: parsed.purchasePrice ?? parsed.unitCost,
              sellingPrice: parsed.sellingPrice ?? parsed.purchasePrice ?? parsed.unitCost,
              quantity: parsed.quantity,
              batchNumber: parsed.batchNumber || null,
              expiryDate: parsed.expiryDate || null,
            },
          },
        });

        const aggregate = await tx.stockLedger.aggregate({
          where: { itemId: inventoryItem.id },
          _sum: { quantity: true },
        });

        const currentStock = toNumeric(aggregate._sum.quantity);
        const unitCost = toNumeric(inventoryItem.unitCost);

        return {
          id: inventoryItem.id,
          openmrsConceptUuid: inventoryItem.openmrsConceptUuid,
          genericName: inventoryItem.genericName,
          brand: parsed.brand,
          form: parsed.form,
          strength: parsed.strength,
          unitCost,
          purchasePrice: parsed.purchasePrice ?? parsed.unitCost,
          sellingPrice: parsed.sellingPrice ?? parsed.purchasePrice ?? parsed.unitCost,
          isActive: inventoryItem.isActive,
          currentStock,
          totalValue: currentStock > 0 ? currentStock * unitCost : 0,
        };
      });

      res.status(201).json(receipt);
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      logger.error("Inventory receipt failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const postInventoryAdjustmentHandler = async (req: express.Request, res: express.Response) => {
    try {
      const parsed = InventoryAdjustmentSchema.parse(req.body || {});
      const authUser = (req as AuthenticatedRequest).authUser;
      const prisma = getPrismaClient();

      const adjusted = await prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.findUnique({ where: { id: parsed.itemId } });
        if (!item) {
          throw new ApiError(404, "Inventory item not found.");
        }

        const aggregate = await tx.stockLedger.aggregate({
          where: { itemId: item.id },
          _sum: { quantity: true },
        });

        const currentStock = toNumeric(aggregate._sum.quantity);
        const nextStock = currentStock + parsed.quantityDelta;
        if (nextStock < 0) {
          throw new ApiError(409, "Adjustment would reduce stock below zero.");
        }

        await tx.stockLedger.create({
          data: {
            itemId: item.id,
            transactionType: "ADJUSTMENT",
            quantity: parsed.quantityDelta,
            note: parsed.reason,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "INVENTORY_ITEM",
            entityId: item.id,
            action: "INVENTORY_ADJUST",
            reason: parsed.reason,
            actorUserId: authUser?.sub,
            actorEmail: authUser?.email,
            metadata: {
              openmrsConceptUuid: item.openmrsConceptUuid,
              genericName: item.genericName,
              quantityDelta: parsed.quantityDelta,
              previousStock: currentStock,
              newStock: nextStock,
            },
          },
        });

        const unitCost = toNumeric(item.unitCost);

        return {
          id: item.id,
          openmrsConceptUuid: item.openmrsConceptUuid,
          genericName: item.genericName,
          unitCost,
          isActive: item.isActive,
          currentStock: nextStock,
          totalValue: nextStock > 0 ? nextStock * unitCost : 0,
        };
      });

      res.json(adjusted);
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Inventory adjustment failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const patchInventoryToggleHandler = async (req: express.Request, res: express.Response) => {
    try {
      const itemId = req.params.id as string;
      const parsed = InventoryToggleSchema.parse(req.body || {});
      const authUser = (req as AuthenticatedRequest).authUser;
      const prisma = getPrismaClient();

      const existing = await prisma.inventoryItem.findUnique({ where: { id: itemId } });
      if (!existing) {
        res.status(404).json({ error: "Inventory item not found." });
        return;
      }

      const nextIsActive = typeof parsed.isActive === "boolean" ? parsed.isActive : !existing.isActive;

      if (existing.isActive && !nextIsActive && !parsed.reason) {
        res.status(400).json({ error: "A reason is required when disabling an inventory item." });
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.update({
          where: { id: itemId },
          data: {
            isActive: nextIsActive,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: "INVENTORY_ITEM",
            entityId: item.id,
            action: nextIsActive ? "INVENTORY_ENABLE" : "INVENTORY_DISABLE",
            reason: parsed.reason || (nextIsActive ? "Inventory item enabled." : "Inventory item disabled."),
            actorUserId: authUser?.sub,
            actorEmail: authUser?.email,
            metadata: {
              openmrsConceptUuid: item.openmrsConceptUuid,
              genericName: item.genericName,
              previousIsActive: existing.isActive,
              nextIsActive,
            },
          },
        });

        return item;
      }) as { id: string; isActive: boolean };

      res.json({
        id: updated.id,
        isActive: updated.isActive,
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (isPrismaNotFoundError(error)) {
        res.status(404).json({ error: "Inventory item not found." });
        return;
      }

      logger.error("Inventory toggle failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const patchInventoryBatchToggleHandler = async (req: express.Request, res: express.Response) => {
    try {
      const itemId = req.params.id as string;
      const rawBatchNumber = Array.isArray(req.params.batchNumber) ? req.params.batchNumber[0] : req.params.batchNumber;
      const batchNumber = decodeURIComponent(rawBatchNumber || "").trim();
      const parsed = InventoryBatchToggleSchema.parse(req.body || {});
      const authUser = (req as AuthenticatedRequest).authUser;
      const prisma = getPrismaClient();

      if (!batchNumber) {
        res.status(400).json({ error: "batchNumber is required." });
        return;
      }

      const existing = await prisma.inventoryItem.findUnique({ where: { id: itemId } });
      if (!existing) {
        res.status(404).json({ error: "Inventory item not found." });
        return;
      }

      await prisma.auditLog.create({
        data: {
          entityType: "INVENTORY_BATCH",
          entityId: itemId,
          action: parsed.isActive ? "INVENTORY_BATCH_ENABLE" : "INVENTORY_BATCH_DISABLE",
          reason: parsed.reason,
          actorUserId: authUser?.sub,
          actorEmail: authUser?.email,
          metadata: {
            openmrsConceptUuid: existing.openmrsConceptUuid,
            genericName: existing.genericName,
            batchNumber,
            isBatchActive: parsed.isActive,
          },
        },
      });

      res.json({ id: itemId, batchNumber, isActive: parsed.isActive });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      logger.error("Inventory batch toggle failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  const postInventoryCatalogHandler = async (req: express.Request, res: express.Response) => {
    try {
      const parsed = InventoryCatalogCreateSchema.parse(req.body || {});
      const prisma = getPrismaClient();

      const existing = await prisma.inventoryItem.findUnique({
        where: { openmrsConceptUuid: parsed.openmrsConceptUuid },
      });

      if (existing) {
        const updated = await prisma.inventoryItem.update({
          where: { id: existing.id },
          data: {
            genericName: parsed.genericName,
            isActive: true,
          },
        });

        const aggregate = await prisma.stockLedger.aggregate({
          where: { itemId: updated.id },
          _sum: { quantity: true },
        });
        const currentStock = toNumeric(aggregate._sum.quantity);
        const unitCost = toNumeric(updated.unitCost);
        await incrementConceptSearchCountByUuid(parsed.openmrsConceptUuid);

        res.json({
          created: false,
          item: {
            id: updated.id,
            openmrsConceptUuid: updated.openmrsConceptUuid,
            genericName: updated.genericName,
            unitCost,
            isActive: updated.isActive,
            currentStock,
            totalValue: currentStock > 0 ? currentStock * unitCost : 0,
          },
        });
        return;
      }

      const created = await prisma.inventoryItem.create({
        data: {
          openmrsConceptUuid: parsed.openmrsConceptUuid,
          genericName: parsed.genericName,
          unitCost: 0,
          isActive: true,
        },
      });

      await incrementConceptSearchCountByUuid(parsed.openmrsConceptUuid);

      res.status(201).json({
        created: true,
        item: {
          id: created.id,
          openmrsConceptUuid: created.openmrsConceptUuid,
          genericName: created.genericName,
          unitCost: toNumeric(created.unitCost),
          isActive: created.isActive,
          currentStock: 0,
          totalValue: 0,
        },
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      logger.error("Inventory catalog approval failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  app.post("/api/auth/login", loginLimiter, async (req, res) => {
    try {
      const strictLogin = LoginRequestSchema.safeParse(req.body || {});
      const legacyLogin = strictLogin.success ? null : LegacyLoginRequestSchema.safeParse(req.body || {});

      if (!strictLogin.success && (!legacyLogin || !legacyLogin.success)) {
        res.status(400).json({
          error: "Validation failed",
          details: strictLogin.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const parsedLogin = strictLogin.success ? strictLogin.data : (legacyLogin!.data as z.infer<typeof LegacyLoginRequestSchema>);
      const loginIdentifier = extractLoginIdentifier(parsedLogin);
      const password = parsedLogin.password;

      logger.info("Login attempt", {
        identifier: loginIdentifier,
        passwordLength: password?.length,
      });

      if (!loginIdentifier || !password) {
        res.status(400).json({ error: "identifier and password are required." });
        return;
      }

      let localUser = await getAuthUserByIdentifier(loginIdentifier);

      if (localUser) {
        if (!localUser.active) {
          res.status(403).json({ error: "Account access is restricted. Contact an administrator." });
          return;
        }

        const passwordMatch = await bcrypt.compare(password, localUser.passwordHash);
        if (!passwordMatch) {
          res.status(401).json({ error: "Invalid credentials." });
          return;
        }

        if (!isPasswordComplex(password)) {
          res.status(403).json({
            error: "Password reset required. Contact admin to reset your password.",
            requiresPasswordReset: true,
          });
          return;
        }
      } else {
        if (!isPasswordComplex(password)) {
          res.status(400).json({ error: PASSWORD_COMPLEXITY_MESSAGE });
          return;
        }

        const authResult = await authService.authenticate({
          identifier: loginIdentifier,
          password,
        });

        if (authResult.ok === false) {
          if (authResult.code === "INVALID_CREDENTIALS") {
            res.status(401).json({ error: authResult.message });
            return;
          }

          const status = authResult.code === "UPSTREAM_UNAVAILABLE" ? 503 : 502;
          logger.error("Auth strategy execution failed", undefined, {
            mode: AUTH_STRATEGY_MODE,
            code: authResult.code,
            ...authResult.context,
          });
          res.status(status).json({ error: authResult.message });
          return;
        }

        const authPasswordHash = await bcrypt.hash(password, 12);
        const externalUser = authResult.user;
        const upstreamIdentifier = normalizeIdentifier(externalUser.identifier || loginIdentifier);
        const localUserId = await createOrUpdateUserAccount({
          identifier: upstreamIdentifier,
          identifierType: resolveIdentifierType(upstreamIdentifier),
          email: externalUser.email || (upstreamIdentifier.includes("@") ? upstreamIdentifier : null),
          passwordHash: authPasswordHash,
          role: externalUser.role,
          displayName: externalUser.displayName || toFallbackNameFromEmail(upstreamIdentifier),
          patientId: externalUser.patientId || null,
          active: true,
        });

        localUser = await getAuthUserById(localUserId);
        if (!localUser) {
          throw new ApiError(500, "Failed to persist authenticated user.");
        }
      }

      await updateLastLogin(localUser.id);
      loginLimiter.resetKey(getLoginLimiterKey(req));

      const resolvedDisplayName = await resolveDisplayName({
        identifier: localUser.identifier,
        email: localUser.email,
        displayName: localUser.displayName,
      });

      const tokenPayload: AuthTokenPayload = {
        sub: localUser.id,
        identifier: localUser.identifier,
        role: localUser.role,
        email: localUser.email || localUser.identifier,
        displayName: resolvedDisplayName,
        patientId: localUser.patientId,
      };

      const token = jwt.sign(tokenPayload, getJwtSecret(), {
        expiresIn: "30m",
      });

      res.cookie("emr_token", token, {
        ...getAuthCookieOptions(req),
        maxAge: 30 * 60 * 1000,
      });

      res.json({
        success: true,
        user: {
          id: tokenPayload.sub,
          identifier: tokenPayload.identifier,
          email: tokenPayload.email,
          role: tokenPayload.role,
          name: tokenPayload.displayName || toFallbackNameFromEmail(tokenPayload.identifier || tokenPayload.email),
          patientId: tokenPayload.patientId ?? null,
          practitionerId: localUser.practitionerId || null,
          active: localUser.active !== false,
        },
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Auth login failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/auth/me", authenticateToken, async (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ error: "Unauthorized." });
      return;
    }

    const account = await getAuthUserById(authUser.sub);
    if (!account || !account.active) {
      res.clearCookie("emr_token", getAuthCookieOptions(req));
      res.status(401).json({ error: "Unauthorized." });
      return;
    }

    res.json({
      user: {
        id: authUser.sub,
        identifier: authUser.identifier,
        email: authUser.email,
        role: authUser.role,
        name: account.displayName || authUser.displayName || toFallbackNameFromEmail(authUser.identifier || authUser.email),
        patientId: account.patientId ?? authUser.patientId ?? null,
        practitionerId: account.practitionerId || null,
        active: account.active,
      },
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    res.clearCookie("emr_token", getAuthCookieOptions(req));
    res.json({ success: true, message: "Logged out successfully" });
  });

  app.post("/api/auth/reset-password", authenticateToken, async (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser) {
        res.status(401).json({ error: "Unauthorized." });
        return;
      }

      const parsed = ResetPasswordSchema.parse(req.body || {});
      const account = await getAuthUserById(authUser.sub);
      if (!account || !account.active) {
        res.status(401).json({ error: "Unauthorized." });
        return;
      }

      const currentMatches = await bcrypt.compare(parsed.currentPassword, account.passwordHash);
      if (!currentMatches) {
        res.status(401).json({ error: "Current password is incorrect." });
        return;
      }

      if (parsed.currentPassword === parsed.newPassword) {
        res.status(400).json({ error: "New password must be different from current password." });
        return;
      }

      const nextHash = await bcrypt.hash(parsed.newPassword, 12);
      const prisma = getPrismaClient();
      await prisma.$executeRawUnsafe(
        `UPDATE ${USER_ACCOUNT_TABLE} SET password_hash = $2, active = true, updated_at = NOW() WHERE id = $1`,
        account.id,
        nextHash
      );

      res.json({ success: true, message: "Password updated successfully." });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      logger.error("Reset password failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  const createPatientHandler = async (req: express.Request, res: express.Response) => {
    try {
      const parsed = PatientSchema.parse(req.body || {});
      const { identifierTypeUuid, locationUuid, identifierSourceUuid } = await getOpenmrsPatientCreateConfig();

      const generatedIdentifier = await generateOpenmrsIdentifier(identifierSourceUuid);
      const { givenName, familyName } = splitPatientName({
        fullName: parsed.fullName,
      });

      const gender = toOpenmrsGender(parsed.sex || undefined);
      if (!gender) {
        throw new ApiError(400, "Patient biological sex is required as Male or Female.");
      }

      const birthdate = normalizeBirthdate(parsed.dob);
      if (!birthdate) {
        throw new ApiError(400, "A valid patient date of birth is required.");
      }

      const personPayload: Record<string, unknown> = {
        names: [
          {
            givenName,
            familyName,
          },
        ],
        gender,
        birthdate,
      };

      if (parsed.address && parsed.address.trim()) {
        personPayload.addresses = [
          {
            address1: parsed.address.trim(),
          },
        ];
      }

      const openmrsPatientPayload = {
        person: personPayload,
        identifiers: [
          {
            identifier: generatedIdentifier,
            identifierType: identifierTypeUuid,
            location: locationUuid,
            preferred: true,
          },
        ],
      };

      const createResponse = await openmrsRequest(
        "/patient?v=custom:(uuid,display,identifiers:(uuid,identifier,display),person:(uuid,display,gender,birthdate,age,preferredName:(givenName,familyName)))",
        {
          method: "POST",
          body: JSON.stringify(openmrsPatientPayload),
        }
      );

      if (!createResponse.ok) {
        const message = await parseOpenmrsErrorMessage(createResponse);
        const status = createResponse.status === 400 ? 400 : createResponse.status === 401 ? 502 : 502;
        throw new ApiError(status, message);
      }

      const created = (await createResponse.json()) as {
        uuid: string;
        identifiers?: Array<{
          identifier?: string;
          display?: string;
        }>;
        person?: {
          gender?: string;
          birthdate?: string;
          preferredName?: {
            givenName?: string;
            familyName?: string;
          };
        };
      };

      const preferredIdentifier =
        created.identifiers?.[0]?.identifier ||
        parseIdentifierFromDisplay(created.identifiers?.[0]?.display) ||
        generatedIdentifier;

      const preferredName = created.person?.preferredName;
      const resolvedFullName = [preferredName?.givenName, preferredName?.familyName]
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .join(" ") || parsed.fullName;

      const responsePayload = {
        id: created.uuid,
        openmrsUuid: created.uuid,
        fullName: resolvedFullName,
        title: parsed.title || "",
        email: parsed.email || undefined,
        nic: parsed.nic || "",
        dob: normalizeBirthdate(created.person?.birthdate) || birthdate,
        sex: toUiSex(created.person?.gender),
        contactNumber: parsed.contactNumber,
        address: parsed.address || "",
        patientNumber: preferredIdentifier,
        existingRegNo: parsed.existingRegNo || undefined,
        bloodGroup: parsed.bloodGroup || undefined,
        occupation: parsed.occupation || undefined,
        allergies: Array.isArray(parsed.allergies) ? parsed.allergies : [],
        familyHistory: Array.isArray(parsed.familyHistory) ? parsed.familyHistory : [],
        chronicConditions: Array.isArray(parsed.chronicConditions) ? parsed.chronicConditions : [],
        regularMeds: Array.isArray(parsed.regularMeds) ? parsed.regularMeds : [],
        active: true,
      };

      openmrsPatientDiscoveryCache = null;

      res.status(201).json(responsePayload);
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("OpenMRS patient creation failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  };

  app.post("/api/patients", authenticateToken, createPatientHandler);
  app.post("/api/fhir/Patient", authenticateToken, createPatientHandler);

  app.post("/api/auth/register-staff", async (req, res) => {
    try {
      const parsed = StaffRegistrationSchema.parse(req.body || {});
      const role = assertStaffRole(parsed.role);
      const identifier = extractLoginIdentifier(parsed);

      if (!identifier) {
        res.status(400).json({ error: "An identifier is required (username, email, NIC, or phone)." });
        return;
      }

      if (!parsed.agreedToTerms) {
        res.status(400).json({ error: "You must agree to the terms and conditions." });
        return;
      }

      const prisma = getPrismaClient();
      const codeRows = await prisma.$queryRawUnsafe<Array<{ id: string; role: string; active: boolean }>>(
        `SELECT id, role, active FROM ${STAFF_CODE_TABLE} WHERE LOWER(id) = LOWER($1) LIMIT 1`,
        parsed.secretCode.trim()
      );
      const matchedCode = codeRows[0];
      if (!matchedCode || !matchedCode.active || (matchedCode.role || "").toUpperCase() !== role) {
        res.status(403).json({ error: "Invalid or inactive secret code for the selected role." });
        return;
      }

      const duplicate = await getAuthUserByIdentifier(identifier);
      if (duplicate) {
        res.status(409).json({ error: "An account with this identifier already exists." });
        return;
      }

      if (role === "DOCTOR" && !firstStringValue(parsed.slmcNumber)) {
        res.status(400).json({ error: "SLMC Number is required for doctor registration." });
        return;
      }

      let practitionerId: string | null = null;
      if (role === "DOCTOR" || role === "NURSE") {
        const synced = await createOpenmrsStaffIdentity({
          fullName: parsed.fullName,
          identifier,
          password: parsed.password,
          role,
        });
        practitionerId = synced.providerUuid;
      }

      const passwordHash = await bcrypt.hash(parsed.password, 12);
      const userId = await createOrUpdateUserAccount({
        identifier,
        email: parsed.email ? normalizeIdentifier(parsed.email) : null,
        username: parsed.username ? normalizeIdentifier(parsed.username) : null,
        phone: normalizePhone(parsed.phone) || null,
        nic: parsed.nic ? normalizeIdentifier(parsed.nic) : null,
        passwordHash,
        role,
        displayName: parsed.fullName,
        slmcNumber: parsed.slmcNumber || null,
        practitionerId,
        active: false,
      });

      const created = await getAuthUserById(userId);
      res.status(201).json({
        id: userId,
        identifier,
        email: created?.email || null,
        role,
        name: created?.displayName || parsed.fullName,
        active: false,
        practitionerId,
        approvalStatus: "PENDING_ADMIN_APPROVAL",
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Staff registration failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/auth/register-patient", async (req, res) => {
    try {
      const parsed = PatientRegistrationAuthSchema.parse(req.body || {});
      const identifier = extractLoginIdentifier(parsed);

      if (!identifier) {
        res.status(400).json({ error: "An identifier is required (username, email, NIC, or phone)." });
        return;
      }

      if (!parsed.agreedToTerms) {
        res.status(400).json({ error: "You must agree to terms and conditions." });
        return;
      }

      const duplicate = await getAuthUserByIdentifier(identifier);
      if (duplicate) {
        res.status(409).json({ error: "An account with this identifier already exists." });
        return;
      }

      const passwordHash = await bcrypt.hash(parsed.password, 12);
      const patientId = await findPatientIdByIdentifier(identifier);

      const userId = await createOrUpdateUserAccount({
        identifier,
        email: parsed.email ? normalizeIdentifier(parsed.email) : null,
        username: parsed.username ? normalizeIdentifier(parsed.username) : null,
        phone: normalizePhone(parsed.phone) || null,
        nic: parsed.nic ? normalizeIdentifier(parsed.nic) : null,
        passwordHash,
        role: "PATIENT",
        displayName: parsed.fullName,
        patientId,
        active: true,
      });

      res.status(201).json({
        id: userId,
        identifier,
        role: "PATIENT",
        patientId: patientId || null,
        active: true,
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Patient auth registration failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/auth/link-patient", authenticateToken, async (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser) {
        res.status(401).json({ error: "Unauthorized." });
        return;
      }

      const parsed = LinkPatientRequestSchema.parse(req.body || {});
      const normalizedNic = normalizeNicOrPassport(parsed.nic);
      const normalizedEmail = normalizeIdentifier(parsed.email);
      const normalizedFullName = normalizeComparableName(parsed.fullName);
      const normalizedDob = normalizeBirthdate(parsed.dob);

      if (!normalizedNic || !normalizedDob) {
        res.status(400).json({ error: "NIC and DOB are required." });
        return;
      }

      const authEmail = normalizeIdentifier(authUser.email || authUser.identifier || "");
      if (!authEmail || authEmail !== normalizedEmail) {
        const prisma = getPrismaClient();
        await prisma.$executeRawUnsafe(
          `UPDATE ${USER_ACCOUNT_TABLE} SET active = false, updated_at = NOW() WHERE id = $1`,
          authUser.sub
        );
        await prisma.$executeRawUnsafe(
          `
            INSERT INTO ${DISCREPANCY_TABLE}
              (id, type, status, reason, email, provided_nic, patient_id, requested_by_user_id, requested_by_email, created_at, updated_at)
            VALUES
              ($1, 'LOGIN_VERIFY', 'PENDING', $2, $3, $4, NULL, $5, $6, NOW(), NOW())
          `,
          randomUUID(),
          "Email mismatch during patient self-link.",
          normalizedEmail,
          normalizedNic,
          authUser.sub,
          authUser.email || authUser.identifier || null
        );

        res.status(403).json({
          error: "Your details do not match. Please contact admin for review.",
          requiresAdminReview: true,
        });
        return;
      }

      const query = new URLSearchParams({
        v: OPENMRS_PATIENT_LIST_REPRESENTATION,
        q: normalizedNic,
        limit: "20",
      });
      const response = await openmrsRequest(`/patient?${query.toString()}`);
      if (!response.ok) {
        throw new ApiError(502, await parseOpenmrsErrorMessage(response));
      }

      const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
      const rows = Array.isArray(payload.results) ? payload.results : [];

      const matched = rows
        .map((row) => mapOpenmrsPatientToUi(row))
        .filter((row) => normalizeNicOrPassport(row.nic || "") === normalizedNic)
        .filter((row) => normalizeComparableName(row.fullName) === normalizedFullName)
        .filter((row) => normalizeBirthdate(row.dob) === normalizedDob);

      const prisma = getPrismaClient();

      if (matched.length !== 1) {
        await prisma.$executeRawUnsafe(
          `UPDATE ${USER_ACCOUNT_TABLE} SET active = false, updated_at = NOW() WHERE id = $1`,
          authUser.sub
        );

        await prisma.$executeRawUnsafe(
          `
            INSERT INTO ${DISCREPANCY_TABLE}
              (id, type, status, reason, email, provided_nic, patient_id, requested_by_user_id, requested_by_email, created_at, updated_at)
            VALUES
              ($1, 'LOGIN_VERIFY', 'PENDING', $2, $3, $4, NULL, $5, $6, NOW(), NOW())
          `,
          randomUUID(),
          "Identity mismatch during patient self-link.",
          normalizedEmail,
          normalizedNic,
          authUser.sub,
          authUser.email || authUser.identifier || null
        );

        res.status(403).json({
          error: "Your details do not match. Please contact admin for review.",
          requiresAdminReview: true,
        });
        return;
      }

      const patientId = matched[0].id;

      await prisma.$executeRawUnsafe(
        `UPDATE ${USER_ACCOUNT_TABLE} SET patient_id = $2, active = true, updated_at = NOW() WHERE id = $1`,
        authUser.sub,
        patientId
      );

      res.json({
        success: true,
        patientId,
        message: "Your clinic record has been synced.",
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Patient link failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/patients", authenticateToken, listPatientsHandler);
  app.get("/api/patients/search", authenticateToken, listPatientsHandler);
  app.get("/api/patients/:id", authenticateToken, validateUuidParam("id"), getPatientByIdHandler);
  app.patch("/api/patients/:id", authenticateToken, validateUuidParam("id"), patchPatientByIdHandler);
  app.delete("/api/patients/:id", authenticateToken, validateUuidParam("id"), deletePatientByIdHandler);

  app.get("/api/inventory/formulary", authenticateToken, requireStaffRole, getInventoryFormularyHandler);
  app.get("/api/inventory/logs", authenticateToken, requireAdminRole, async (req, res) => {
    try {
      const logs = await getPrismaClient().auditLog.findMany({
        where: { entityType: { in: ["INVENTORY_ITEM", "INVENTORY_RECEIPT"] } },
        orderBy: { createdAt: "desc" },
        take: 100
      });
      res.json(logs);
    } catch (e) {
      res.status(500).json({error: "Failed to fetch logs"});
    }
  });

  app.get("/api/inventory", authenticateToken, requireStaffRole, getInventoryHandler);
  app.post("/api/inventory/receipt", authenticateToken, requireAdminRole, postInventoryReceiptHandler);
  app.post("/api/inventory/adjust", authenticateToken, requireAdminRole, postInventoryAdjustmentHandler);
  app.get("/api/openmrs/concepts/drugs/search", authenticateToken, requireAdminRole, getOpenmrsDrugSearchHandler);
  app.get("/api/openmrs/concepts/diagnoses/search", authenticateToken, requireStaffRole, getOpenmrsDiagnosesSearchHandler);
  app.get("/api/openmrs/concepts/allergies/search", authenticateToken, requireStaffRole, getOpenmrsAllergiesSearchHandler);
  app.get("/api/openmrs/concepts/tests/search", authenticateToken, requireStaffRole, getOpenmrsTestsSearchHandler);
  app.post("/api/openmrs/concepts/usage/hit", authenticateToken, requireStaffRole, postConceptUsageHitHandler);
  app.post("/api/inventory/catalog", authenticateToken, requireAdminRole, postInventoryCatalogHandler);
  app.patch("/api/inventory/:id/toggle", authenticateToken, requireAdminRole, patchInventoryToggleHandler);
  app.patch("/api/inventory/:id/batch/:batchNumber/toggle", authenticateToken, requireAdminRole, patchInventoryBatchToggleHandler);

  app.get("/api/admin/doctors", authenticateToken, requireStaffRole, async (req, res) => {
    try {
      const includeDisabled = parseBooleanQuery(req.query.includeDisabled);
      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          SELECT id, identifier, email, role, display_name, active, patient_id, slmc_number, practitioner_id
          FROM ${USER_ACCOUNT_TABLE}
          WHERE role = 'DOCTOR'
            AND ($1::boolean = true OR active = true)
          ORDER BY display_name ASC NULLS LAST, identifier ASC
        `,
        includeDisabled
      );

      res.json(
        rows.map((row) => ({
          id: String(row.id || ""),
          uid: String(row.id || ""),
          email: String(row.email || row.identifier || ""),
          name: String(row.display_name || row.identifier || "Doctor"),
          role: "DOCTOR",
          active: row.active !== false,
          patientId: row.patient_id ? String(row.patient_id) : undefined,
          slmcNumber: row.slmc_number ? String(row.slmc_number) : undefined,
          practitionerId: row.practitioner_id ? String(row.practitioner_id) : undefined,
        }))
      );
    } catch (error) {
      logger.error("Failed to list doctors", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/staff-users", authenticateToken, requireAdminRole, async (_req, res) => {
    try {
      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          SELECT id, identifier, email, role, display_name, active
          FROM ${USER_ACCOUNT_TABLE}
          WHERE role IN ('ADMIN', 'DOCTOR', 'NURSE')
          ORDER BY role, display_name ASC NULLS LAST, identifier ASC
        `
      );

      res.json(
        rows.map((row) => ({
          id: String(row.id || ""),
          email: String(row.email || row.identifier || ""),
          role: String(row.role || "").toUpperCase(),
          name: String(row.display_name || row.identifier || "Staff"),
          active: row.active !== false,
        }))
      );
    } catch (error) {
      logger.error("Failed to list staff users", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/admin/staff-users/:id/access", authenticateToken, requireAdminRole, validateUuidParam("id"), async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = StaffAccessPatchSchema.parse(req.body || {});
      if (parsed.active === false && !parsed.reason) {
        res.status(400).json({ error: "A reason is required to restrict staff access." });
        return;
      }

      const userId = req.params.id as string;
      const prisma = getPrismaClient();

      if (parsed.active === false && req.authUser?.sub === userId) {
        res.status(400).json({ error: "You cannot restrict your own account." });
        return;
      }

      if (parsed.active === false) {
        const protectedRows = await prisma.$queryRawUnsafe<Array<{ identifier: string }>>(
          `SELECT identifier FROM ${USER_ACCOUNT_TABLE} WHERE id = $1 LIMIT 1`,
          userId
        );
        const targetIdentifier = normalizeIdentifier(protectedRows[0]?.identifier || "");
        if (targetIdentifier === "admin@emrflex.local") {
          res.status(400).json({ error: "Bootstrap admin access cannot be restricted." });
          return;
        }
      }

      const updatedRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          UPDATE ${USER_ACCOUNT_TABLE}
          SET active = $2, updated_at = NOW()
          WHERE id = $1
          RETURNING id, identifier, email, role, display_name, active
        `,
        userId,
        parsed.active
      );

      if (!updatedRows[0]) {
        res.status(404).json({ error: "Staff user not found." });
        return;
      }

      await prisma.$executeRawUnsafe(
        `INSERT INTO ${AUTH_SCHEMA}.auditlog (id, entitytype, entityid, action, reason, actoruserid, actoremail, metadata, createdat)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())`,
        randomUUID(),
        "STAFF_USER",
        userId,
        parsed.active ? "STAFF_ACCESS_GRANTED" : "STAFF_ACCESS_RESTRICTED",
        parsed.reason || "Access state updated",
        req.authUser?.sub || null,
        req.authUser?.email || null,
        JSON.stringify({ active: parsed.active })
      ).catch(() => undefined);

      const row = updatedRows[0];
      res.json({
        id: String(row.id || ""),
        email: String(row.email || row.identifier || ""),
        role: String(row.role || "").toUpperCase(),
        name: String(row.display_name || row.identifier || "Staff"),
        active: row.active !== false,
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      logger.error("Failed to update staff access", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/discrepancy-requests", authenticateToken, requireAdminRole, async (_req, res) => {
    try {
      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          SELECT id, type, status, reason, email, provided_nic, patient_id, requested_by_user_id, requested_by_email,
                 review_note, reviewed_by_user_id, reviewed_by_email, reviewed_at, grant_access, created_at, updated_at
          FROM ${DISCREPANCY_TABLE}
          ORDER BY created_at DESC
        `
      );

      res.json(
        rows.map((row) => ({
          id: String(row.id || ""),
          type: String(row.type || "REGISTER"),
          status: String(row.status || "PENDING"),
          reason: String(row.reason || ""),
          email: row.email ? String(row.email) : undefined,
          providedNic: row.provided_nic ? String(row.provided_nic) : undefined,
          patientId: row.patient_id ? String(row.patient_id) : undefined,
          requestedByUserId: row.requested_by_user_id ? String(row.requested_by_user_id) : undefined,
          requestedByEmail: row.requested_by_email ? String(row.requested_by_email) : undefined,
          reviewNote: row.review_note ? String(row.review_note) : undefined,
          reviewedByUserId: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : undefined,
          reviewedByEmail: row.reviewed_by_email ? String(row.reviewed_by_email) : undefined,
          reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
          grantAccess: typeof row.grant_access === "boolean" ? row.grant_access : undefined,
          createdAt: String(row.created_at || new Date().toISOString()),
          updatedAt: String(row.updated_at || new Date().toISOString()),
        }))
      );
    } catch (error) {
      logger.error("Failed to list discrepancy requests", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/admin/discrepancy-requests/:id", authenticateToken, requireAdminRole, async (req: AuthenticatedRequest, res) => {
    try {
      const requestId = firstStringValue(req.params.id);
      if (!requestId) {
        res.status(400).json({ error: "Invalid request id." });
        return;
      }

      const parsed = DiscrepancyPatchSchema.parse(req.body || {});
      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          UPDATE ${DISCREPANCY_TABLE}
          SET status = $2,
              grant_access = $3,
              review_note = $4,
              reviewed_by_user_id = $5,
              reviewed_by_email = $6,
              reviewed_at = NOW(),
              updated_at = NOW()
          WHERE id = $1
          RETURNING id, type, status, reason, email, provided_nic, patient_id, requested_by_user_id, requested_by_email,
                    review_note, reviewed_by_user_id, reviewed_by_email, reviewed_at, grant_access, created_at, updated_at
        `,
        requestId,
        parsed.status,
        parsed.grantAccess ?? false,
        parsed.reviewNote || null,
        req.authUser?.sub || null,
        req.authUser?.email || null
      );

      if (!rows[0]) {
        res.status(404).json({ error: "Discrepancy request not found." });
        return;
      }

      const row = rows[0];

      if (parsed.status === "APPROVED" && parsed.grantAccess && row.requested_by_user_id) {
        await prisma.$executeRawUnsafe(
          `
            UPDATE ${USER_ACCOUNT_TABLE}
            SET active = true,
                patient_id = COALESCE($2, patient_id),
                updated_at = NOW()
            WHERE id = $1
          `,
          String(row.requested_by_user_id),
          row.patient_id ? String(row.patient_id) : null
        );
      }

      res.json({
        id: String(row.id || ""),
        type: String(row.type || "REGISTER"),
        status: String(row.status || "PENDING"),
        reason: String(row.reason || ""),
        email: row.email ? String(row.email) : undefined,
        providedNic: row.provided_nic ? String(row.provided_nic) : undefined,
        patientId: row.patient_id ? String(row.patient_id) : undefined,
        requestedByUserId: row.requested_by_user_id ? String(row.requested_by_user_id) : undefined,
        requestedByEmail: row.requested_by_email ? String(row.requested_by_email) : undefined,
        reviewNote: row.review_note ? String(row.review_note) : undefined,
        reviewedByUserId: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : undefined,
        reviewedByEmail: row.reviewed_by_email ? String(row.reviewed_by_email) : undefined,
        reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
        grantAccess: typeof row.grant_access === "boolean" ? row.grant_access : undefined,
        createdAt: String(row.created_at || new Date().toISOString()),
        updatedAt: String(row.updated_at || new Date().toISOString()),
      });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({ error: "Validation failed" });
        return;
      }

      logger.error("Failed to review discrepancy request", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/config", authenticateToken, requireStaffRole, async (_req, res) => {
    try {
      const config = await getSetting("admin_config", DEFAULT_ADMIN_CONFIG);
      res.json(sanitizeAdminConfigCatalogs(config as unknown as Record<string, unknown>));
    } catch (error) {
      logger.error("Failed to fetch admin config", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/portal/config", authenticateToken, async (_req, res) => {
    try {
      const config = await getSetting("admin_config", DEFAULT_ADMIN_CONFIG);
      const sanitizedConfig = sanitizeAdminConfigCatalogs(config as unknown as Record<string, unknown>);
      const doctorSchedules = await getSetting("doctor_schedules", [] as DoctorScheduleApiPayload[]);
      res.json({
        doctors: Array.isArray((sanitizedConfig as any).doctors) ? (sanitizedConfig as any).doctors : [],
        portalSettings: (sanitizedConfig as any).portalSettings || DEFAULT_ADMIN_CONFIG.portalSettings,
        doctorSchedules,
      });
    } catch (error) {
      logger.error("Failed to fetch portal config", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.put("/api/admin/config", authenticateToken, requireAdminRole, async (req, res) => {
    try {
      const nextConfig = (req.body || {}) as typeof DEFAULT_ADMIN_CONFIG;
      const sanitizedConfig = sanitizeAdminConfigCatalogs(nextConfig as unknown as Record<string, unknown>);
      await setSetting("admin_config", sanitizedConfig);
      res.json(sanitizedConfig);
    } catch (error) {
      logger.error("Failed to save admin config", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/admin/config/allergy-catalog", authenticateToken, requireStaffRole, async (req, res) => {
    try {
      const item = firstStringValue((req.body as Record<string, unknown> | undefined)?.item).trim();
      if (!item) {
        res.status(400).json({ error: "item is required." });
        return;
      }

      const normalized = item.replace(/\s+/g, " ");
      if (!englishCatalogPattern.test(normalized)) {
        res.status(400).json({ error: "Allergy text contains unsupported characters." });
        return;
      }

      const currentConfig = await getSetting("admin_config", DEFAULT_ADMIN_CONFIG as unknown as Record<string, unknown>);
      const existingCatalog = sanitizeEnglishCatalog((currentConfig as Record<string, unknown>).allergyCatalog);
      const hasItem = existingCatalog.some((entry) => entry.toLowerCase() === normalized.toLowerCase());
      const nextCatalog = hasItem ? existingCatalog : [...existingCatalog, normalized];

      const nextConfig = sanitizeAdminConfigCatalogs({
        ...(currentConfig as Record<string, unknown>),
        allergyCatalog: nextCatalog,
      });

      await setSetting("admin_config", nextConfig);
      res.json({
        added: !hasItem,
        item: normalized,
        allergyCatalog: nextCatalog,
      });
    } catch (error) {
      logger.error("Failed to append allergy catalog item", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/dev/seed", notImplemented);
  app.post("/api/dev/clear", notImplemented);
  app.get("/api/admin/doctor-schedules", authenticateToken, requireStaffRole, async (_req, res) => {
    try {
      const schedules = await getSetting("doctor_schedules", [] as DoctorScheduleApiPayload[]);
      res.json(Array.isArray(schedules) ? schedules : []);
    } catch (error) {
      logger.error("Failed to fetch doctor schedules", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.put("/api/admin/doctor-schedules", authenticateToken, requireAdminRole, async (req, res) => {
    try {
      const payload = Array.isArray(req.body) ? req.body : [];
      await setSetting("doctor_schedules", payload);
      res.json(payload);
    } catch (error) {
      logger.error("Failed to save doctor schedules", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/staff-codes", authenticateToken, requireAdminRole, async (_req, res) => {
    try {
      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<Array<{ id: string; role: string; active: boolean }>>(
        `SELECT id, role, active FROM ${STAFF_CODE_TABLE} WHERE active = true ORDER BY updated_at DESC, id ASC`
      );
      res.json(rows.map((row) => ({ id: row.id, role: String(row.role || "").toUpperCase() })));
    } catch (error) {
      logger.error("Failed to fetch staff codes", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/admin/staff-codes", authenticateToken, requireAdminRole, async (req, res) => {
    try {
      const payload = req.body as StaffCodeApiPayload;
      const id = firstStringValue(payload?.id);
      const role = firstStringValue(payload?.role).toUpperCase();
      if (!id || !["ADMIN", "DOCTOR", "NURSE"].includes(role)) {
        res.status(400).json({ error: "id and valid role are required." });
        return;
      }

      const prisma = getPrismaClient();
      const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM ${STAFF_CODE_TABLE} WHERE LOWER(id) = LOWER($1) LIMIT 1`,
        id
      );
      const resolvedId = existing[0]?.id || id;

      await prisma.$executeRawUnsafe(
        `
          INSERT INTO ${STAFF_CODE_TABLE} (id, role, active, created_at, updated_at)
          VALUES ($1, $2, true, NOW(), NOW())
          ON CONFLICT (id)
          DO UPDATE SET role = EXCLUDED.role, active = true, updated_at = NOW()
        `,
        resolvedId,
        role
      );

      res.status(201).json({ id: resolvedId, role });
    } catch (error) {
      logger.error("Failed to save staff code", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.delete("/api/admin/staff-codes/:id", authenticateToken, requireAdminRole, async (req, res) => {
    try {
      const codeId = firstStringValue(req.params.id);
      const reason = firstStringValue(req.query.reason);
      if (!codeId) {
        res.status(400).json({ error: "Code id is required." });
        return;
      }
      if (!reason) {
        res.status(400).json({ error: "A reason is required to remove a staff code." });
        return;
      }

      const prisma = getPrismaClient();
      await prisma.$executeRawUnsafe(
        `UPDATE ${STAFF_CODE_TABLE} SET active = false, updated_at = NOW() WHERE LOWER(id) = LOWER($1)`,
        codeId
      );

      res.json({ success: true, id: codeId });
    } catch (error) {
      logger.error("Failed to delete staff code", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  const APPOINTMENT_STORE_KEY = "fhir_appointments";
  const ENCOUNTER_STORE_KEY = "fhir_encounters";
  const MEDICATION_INVENTORY_STORE_KEY = "fhir_medication_inventory";
  const MEDICATION_ACTIVITY_STORE_KEY = "fhir_medication_activity";

  const loadStoredAppointments = async () => {
    const stored = await getSetting<Record<string, unknown>[]>(APPOINTMENT_STORE_KEY, []);
    return Array.isArray(stored) ? stored : [];
  };

  const saveStoredAppointments = async (rows: Record<string, unknown>[]) => {
    await setSetting(APPOINTMENT_STORE_KEY, rows);
  };

  const loadStoredEncounters = async () => {
    const stored = await getSetting<Record<string, unknown>[]>(ENCOUNTER_STORE_KEY, []);
    return Array.isArray(stored) ? stored : [];
  };

  const saveStoredEncounters = async (rows: Record<string, unknown>[]) => {
    await setSetting(ENCOUNTER_STORE_KEY, rows);
  };

  const loadStoredMedicationInventory = async () => {
    const stored = await getSetting<Record<string, unknown>[]>(MEDICATION_INVENTORY_STORE_KEY, []);
    return Array.isArray(stored) ? stored : [];
  };

  const saveStoredMedicationInventory = async (rows: Record<string, unknown>[]) => {
    await setSetting(MEDICATION_INVENTORY_STORE_KEY, rows);
  };

  const appendMedicationActivity = async (entry: Record<string, unknown>) => {
    const current = await getSetting<Record<string, unknown>[]>(MEDICATION_ACTIVITY_STORE_KEY, []);
    const next = [entry, ...(Array.isArray(current) ? current : [])].slice(0, 500);
    await setSetting(MEDICATION_ACTIVITY_STORE_KEY, next);
  };

  const toAppStatus = (value: unknown) => {
    const normalized = firstStringValue(value).toUpperCase();
    if (["PENDING", "CONFIRMED", "ARRIVED", "CANCELLED", "COMPLETED"].includes(normalized)) {
      return normalized;
    }
    return "PENDING";
  };

  const appStatusToFhirStatus = (appStatus: string) => {
    if (appStatus === "PENDING") return "proposed";
    if (appStatus === "CONFIRMED") return "booked";
    if (appStatus === "ARRIVED") return "arrived";
    if (appStatus === "CANCELLED") return "cancelled";
    return "fulfilled";
  };

  const buildStartAt = (payload: AppointmentApiPayload) => {
    const explicit = firstStringValue(payload.startAt);
    if (explicit) {
      const parsed = new Date(explicit);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }

    const date = firstStringValue(payload.date);
    const time = firstStringValue(payload.time) || "09:00";
    if (!date) {
      return new Date().toISOString();
    }

    const parsed = new Date(`${date}T${time}:00`);
    if (Number.isNaN(parsed.getTime())) {
      return new Date().toISOString();
    }

    return parsed.toISOString();
  };

  const normalizeMedicationInventoryItem = (raw: Record<string, unknown>, existing?: Record<string, unknown>) => {
    const id = firstStringValue(raw.id) || firstStringValue(existing?.id) || randomUUID();
    const medicationCode =
      firstStringValue(raw.medicationCode) ||
      firstStringValue(raw.name) ||
      firstStringValue(existing?.medicationCode) ||
      firstStringValue(existing?.name);
    const quantityOnHand = toNumeric(raw.quantityOnHand ?? raw.stockQuantity ?? existing?.quantityOnHand);

    return {
      id,
      medicationCode,
      name: firstStringValue(raw.name) || firstStringValue(existing?.name) || medicationCode,
      brand: firstStringValue(raw.brand) || firstStringValue(existing?.brand),
      form: firstStringValue(raw.form) || firstStringValue(existing?.form) || firstStringValue(raw.unit) || "Unit",
      unit: firstStringValue(raw.unit) || firstStringValue(existing?.unit) || firstStringValue(raw.form) || "Unit",
      strength: firstStringValue(raw.strength) || firstStringValue(existing?.strength),
      batchId: firstStringValue(raw.batchId) || firstStringValue(existing?.batchId),
      quantityOnHand,
      purchasePrice: toNumeric(raw.purchasePrice ?? existing?.purchasePrice),
      sellingPrice: toNumeric(raw.sellingPrice ?? existing?.sellingPrice),
      expiryDate: firstStringValue(raw.expiryDate) || firstStringValue(existing?.expiryDate),
      active: raw.active !== false,
      updatedAt: new Date().toISOString(),
    };
  };

  app.get("/api/fhir/Patient/check-nic/:nic", authenticateToken, async (req, res) => {
    try {
      const nic = normalizeNicOrPassport(firstStringValue(req.params.nic) || "");
      if (!nic) {
        res.status(400).json({ error: "A valid NIC/passport is required." });
        return;
      }

      const query = new URLSearchParams({
        v: OPENMRS_PATIENT_LIST_REPRESENTATION,
        q: nic,
        limit: "20",
      });
      const response = await openmrsRequest(`/patient?${query.toString()}`);
      if (!response.ok) {
        throw new ApiError(502, await parseOpenmrsErrorMessage(response));
      }

      const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
      const rows = Array.isArray(payload.results) ? payload.results : [];
      const matched = rows
        .map((row) => mapOpenmrsPatientToUi(row))
        .filter((row) => normalizeNicOrPassport(row.nic || "") === nic || normalizeNicOrPassport(row.patientNumber || "") === nic);

      res.json({
        exists: matched.length > 0,
        patientId: matched[0]?.id,
        matches: matched.length,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("NIC lookup failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/Patient/by-nic/:nic", authenticateToken, async (req, res) => {
    try {
      const nic = normalizeNicOrPassport(firstStringValue(req.params.nic) || "");
      if (!nic) {
        res.status(400).json({ error: "A valid NIC/passport is required." });
        return;
      }

      const query = new URLSearchParams({
        v: OPENMRS_PATIENT_LIST_REPRESENTATION,
        q: nic,
        limit: "20",
      });
      const response = await openmrsRequest(`/patient?${query.toString()}`);
      if (!response.ok) {
        throw new ApiError(502, await parseOpenmrsErrorMessage(response));
      }

      const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
      const rows = Array.isArray(payload.results) ? payload.results : [];
      const matched = rows
        .map((row) => mapOpenmrsPatientToUi(row))
        .filter((row) => normalizeNicOrPassport(row.nic || "") === nic || normalizeNicOrPassport(row.patientNumber || "") === nic);

      if (!matched[0]) {
        res.status(404).json({ error: "No patient found for the supplied NIC/passport." });
        return;
      }

      res.json(matched[0]);
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Patient by NIC lookup failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/Patient/by-identity", authenticateToken, async (req, res) => {
    try {
      const nic = normalizeNicOrPassport(firstStringValue(req.query.nic));
      const email = normalizeIdentifier(firstStringValue(req.query.email));

      if (!nic && !email) {
        res.status(400).json({ error: "Provide NIC/passport or email." });
        return;
      }

      if (email) {
        const prisma = getPrismaClient();
        const linkedByEmail = await prisma.$queryRawUnsafe<Array<{ patient_id: string }>>(
          `SELECT patient_id FROM ${USER_ACCOUNT_TABLE} WHERE lower(email) = lower($1) AND patient_id IS NOT NULL LIMIT 2`,
          email
        );

        if (linkedByEmail.length > 1) {
          res.status(409).json({
            error: "Multiple records found. Admin review is required.",
            requiresAdminReview: true,
          });
          return;
        }

        if (linkedByEmail[0]?.patient_id) {
          res.json({ patientId: linkedByEmail[0].patient_id, matchSource: "email" });
          return;
        }
      }

      if (!nic) {
        res.status(404).json({ error: "No linked patient record found." });
        return;
      }

      const query = new URLSearchParams({
        v: OPENMRS_PATIENT_LIST_REPRESENTATION,
        q: nic,
        limit: "20",
      });
      const response = await openmrsRequest(`/patient?${query.toString()}`);
      if (!response.ok) {
        throw new ApiError(502, await parseOpenmrsErrorMessage(response));
      }

      const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
      const rows = Array.isArray(payload.results) ? payload.results : [];
      const matched = rows
        .map((row) => mapOpenmrsPatientToUi(row))
        .filter((row) => normalizeNicOrPassport(row.nic || "") === nic || normalizeNicOrPassport(row.patientNumber || "") === nic);

      if (matched.length > 1) {
        res.status(409).json({
          error: "Multiple records match this identity. Admin review is required.",
          requiresAdminReview: true,
        });
        return;
      }

      if (!matched[0]) {
        res.status(404).json({ error: "No matching patient was found." });
        return;
      }

      res.json({ patientId: matched[0].id, matchSource: "nic" });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Patient identity lookup failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });
  app.get("/api/fhir/Patient", authenticateToken, listPatientsHandler);
  app.get("/api/fhir/Patient/:id", authenticateToken, validateUuidParam("id"), getPatientByIdHandler);
  app.patch("/api/fhir/Patient/:id", authenticateToken, validateUuidParam("id"), patchPatientByIdHandler);
  app.delete("/api/fhir/Patient/:id", authenticateToken, validateUuidParam("id"), deletePatientByIdHandler);
  app.post("/api/fhir/Patient/:id/unvoid", authenticateToken, requireAdminRole, validateUuidParam("id"), unvoidPatientByIdHandler);

  app.get("/api/fhir/Appointment", authenticateToken, async (_req, res) => {
    try {
      const rows = await loadStoredAppointments();
      const queueSettingsConfig = await getSetting("admin_config", DEFAULT_ADMIN_CONFIG as unknown as Record<string, unknown>);
      const queueSettingsRaw =
        queueSettingsConfig && typeof queueSettingsConfig === "object"
          ? ((queueSettingsConfig as Record<string, unknown>).queueSettings as Partial<QueueSettings> | undefined)
          : undefined;
      const consultationMinutes = toBoundedNumber(queueSettingsRaw?.consultationMinutes, 12, { min: 3, max: 120 });
      const lateGraceMinutes = toBoundedNumber(queueSettingsRaw?.lateGraceMinutes, 15, { min: 0, max: 180 });

      const today = new Date().toISOString().slice(0, 10);
      const activeStatuses = new Set(["CONFIRMED", "ARRIVED"]);
      const isArrivedBooked = (entry: { appStatus: string; isWalkIn: boolean }) => entry.appStatus === "ARRIVED" && !entry.isWalkIn;
      const isArrivedWalkIn = (entry: { appStatus: string; isWalkIn: boolean }) => entry.appStatus === "ARRIVED" && entry.isWalkIn;
      const byPriority = (
        left: { appStatus: string; isWalkIn: boolean; queueNumber: number; createdAt: string; startAt: string },
        right: { appStatus: string; isWalkIn: boolean; queueNumber: number; createdAt: string; startAt: string }
      ) => {
        const leftRank = isArrivedBooked(left) ? 0 : isArrivedWalkIn(left) ? 1 : left.isWalkIn ? 3 : 2;
        const rightRank = isArrivedBooked(right) ? 0 : isArrivedWalkIn(right) ? 1 : right.isWalkIn ? 3 : 2;
        if (leftRank !== rightRank) {
          return leftRank - rightRank;
        }

        const leftQueue = left.queueNumber > 0 ? left.queueNumber : Number.MAX_SAFE_INTEGER;
        const rightQueue = right.queueNumber > 0 ? right.queueNumber : Number.MAX_SAFE_INTEGER;
        if (leftQueue !== rightQueue) {
          return leftQueue - rightQueue;
        }

        const leftTs = new Date(left.createdAt || left.startAt).getTime();
        const rightTs = new Date(right.createdAt || right.startAt).getTime();
        return leftTs - rightTs;
      };

      const waiting = rows
        .filter((row) => firstStringValue(row.date) === today)
        .filter((row) => activeStatuses.has(toAppStatus(firstStringValue(row.appStatus))))
        .map((row) => ({
          id: firstStringValue(row.id),
          queueNumber: toNumeric(row.queueNumber),
          isWalkIn: row.isWalkIn === true,
          appStatus: toAppStatus(firstStringValue(row.appStatus)),
          createdAt: firstStringValue(row.createdAt) || firstStringValue(row.startAt),
          startAt: firstStringValue(row.startAt),
        }))
        .filter((row) => row.id)
        .sort(byPriority);

      const nowServing = waiting[0]?.queueNumber && waiting[0].queueNumber > 0 ? waiting[0].queueNumber : undefined;
      let maxQueueNumber = Math.max(0, ...rows.map((row) => toNumeric(row.queueNumber)));
      let shouldPersist = false;

      if (typeof nowServing === "number") {
        for (const row of rows) {
          if (firstStringValue(row.date) !== today || row.isWalkIn === true) {
            continue;
          }

          const appStatus = toAppStatus(firstStringValue(row.appStatus));
          if (appStatus !== "CONFIRMED") {
            continue;
          }

          const queueNumber = toNumeric(row.queueNumber);
          if (!Number.isFinite(queueNumber) || queueNumber <= 0 || queueNumber >= nowServing) {
            continue;
          }

          const scheduledAt = new Date(firstStringValue(row.startAt)).getTime();
          if (!Number.isFinite(scheduledAt) || Date.now() - scheduledAt < lateGraceMinutes * 60 * 1000) {
            continue;
          }

          maxQueueNumber += 1;
          row.queueNumber = maxQueueNumber;
          row.updatedAt = new Date().toISOString();
          const currentResource =
            row.resource && typeof row.resource === "object"
              ? (row.resource as { appData?: Record<string, unknown> })
              : {};
          const appData = { ...(currentResource.appData || {}) };
          appData.isLate = true;
          appData.queueCategory = "LATE_WALK_IN";
          appData.queueLifecycleStatus = "LATE_REQUEUED";
          row.resource = { appData };
          shouldPersist = true;
        }
      }

      if (shouldPersist) {
        await saveStoredAppointments(rows);
      }

      const waitingAfterRequeue = rows
        .filter((row) => firstStringValue(row.date) === today)
        .filter((row) => activeStatuses.has(toAppStatus(firstStringValue(row.appStatus))))
        .map((row) => ({
          id: firstStringValue(row.id),
          queueNumber: toNumeric(row.queueNumber),
          isWalkIn: row.isWalkIn === true,
          appStatus: toAppStatus(firstStringValue(row.appStatus)),
          createdAt: firstStringValue(row.createdAt) || firstStringValue(row.startAt),
          startAt: firstStringValue(row.startAt),
        }))
        .filter((row) => row.id)
        .sort(byPriority);

      const nowServingAfterRequeue =
        waitingAfterRequeue[0]?.queueNumber && waitingAfterRequeue[0].queueNumber > 0
          ? waitingAfterRequeue[0].queueNumber
          : undefined;
      const queueIndex = new Map<string, number>();
      waitingAfterRequeue.forEach((entry, index) => {
        queueIndex.set(entry.id, index);
      });

      const enriched = rows.map((row) => {
        const rowId = firstStringValue(row.id);
        if (!rowId) {
          return row;
        }

        const idx = queueIndex.get(rowId);
        if (idx === undefined) {
          return row;
        }

        const currentResource =
          row.resource && typeof row.resource === "object"
            ? (row.resource as { appData?: Record<string, unknown> })
            : {};
        const appData = { ...(currentResource.appData || {}) };
        appData.queuePosition = idx + 1;
        appData.nowServingNumber = nowServingAfterRequeue;
        appData.peopleAhead = idx;
        appData.estimatedWaitMinutes = idx * consultationMinutes;
        if (!appData.queueCategory) {
          appData.queueCategory = row.isWalkIn ? "WALK_IN" : "BOOKED";
        }

        return {
          ...row,
          resource: {
            appData,
          },
        };
      });

      const sorted = enriched.sort((a, b) => {
        const left = new Date(firstStringValue(a.startAt) || firstStringValue(a.createdAt)).getTime();
        const right = new Date(firstStringValue(b.startAt) || firstStringValue(b.createdAt)).getTime();
        return right - left;
      });
      res.json(sorted);
    } catch (error) {
      logger.error("Failed to list appointments", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/fhir/Appointment", authenticateToken, async (req, res) => {
    try {
      const payload = (req.body || {}) as AppointmentApiPayload;
      const patientId = firstStringValue(payload.patientId);
      if (!patientId) {
        res.status(400).json({ error: "patientId is required." });
        return;
      }

      const appStatus = toAppStatus(payload.appStatus || payload.status || (payload.isWalkIn ? "CONFIRMED" : "PENDING"));
      const startAt = buildStartAt(payload);
      const rows = await loadStoredAppointments();

      const queueDate = firstStringValue(payload.date) || startAt.slice(0, 10);
      const existingQueue = rows
        .filter((row) => firstStringValue(row.date) === queueDate)
        .map((row) => toNumeric(row.queueNumber));
      const nextQueueNumber = Math.max(0, ...existingQueue) + 1;

      const appData =
        payload.resource && typeof payload.resource === "object" && payload.resource !== null
          ? ((payload.resource as { appData?: Record<string, unknown> }).appData || {})
          : {};

      const created: Record<string, unknown> = {
        id: randomUUID(),
        patientId,
        practitionerRoleId: firstStringValue(payload.practitionerRoleId),
        doctorName: firstStringValue(payload.doctorName),
        encounterId: firstStringValue(payload.encounterId) || undefined,
        status: appStatusToFhirStatus(appStatus),
        appStatus,
        startAt,
        endAt: firstStringValue(payload.endAt) || undefined,
        date: queueDate,
        time: firstStringValue(payload.time) || startAt.slice(11, 16),
        reasonText: firstStringValue(payload.reasonText || payload.reason),
        queueNumber: toNumeric(payload.queueNumber) > 0 ? toNumeric(payload.queueNumber) : nextQueueNumber,
        isWalkIn: payload.isWalkIn === true,
        createdAt: new Date().toISOString(),
        resource: {
          appData: {
            ...appData,
            doctorName: firstStringValue(payload.doctorName) || firstStringValue(appData.doctorName),
            practitionerRoleId: firstStringValue(payload.practitionerRoleId) || firstStringValue(appData.practitionerRoleId),
            date: queueDate,
            time: firstStringValue(payload.time) || startAt.slice(11, 16),
            reason: firstStringValue(payload.reason),
            notes: firstStringValue(payload.notes || appData.notes),
            patientName: firstStringValue(appData.patientName),
          },
        },
      };

      rows.unshift(created);
      await saveStoredAppointments(rows);
      res.status(201).json(created);
    } catch (error) {
      logger.error("Failed to create appointment", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/fhir/Appointment/:id", authenticateToken, validateUuidParam("id"), async (req, res) => {
    try {
      const aptId = req.params.id as string;
      const rows = await loadStoredAppointments();
      const idx = rows.findIndex((row) => firstStringValue(row.id) === aptId);
      if (idx < 0) {
        res.status(404).json({ error: "Appointment not found." });
        return;
      }

      const payload = (req.body || {}) as AppointmentApiPayload;
      const current = rows[idx];
      const nextAppStatus = payload.appStatus || payload.status ? toAppStatus(payload.appStatus || payload.status) : toAppStatus(current.appStatus);
      const currentResource =
        current.resource && typeof current.resource === "object"
          ? (current.resource as { appData?: Record<string, unknown> })
          : {};
      const appData = currentResource.appData || {};

      const next: Record<string, unknown> = {
        ...current,
        appStatus: nextAppStatus,
        status: appStatusToFhirStatus(nextAppStatus),
        queueNumber: payload.queueNumber !== undefined ? toNumeric(payload.queueNumber) : toNumeric(current.queueNumber),
        updatedAt: new Date().toISOString(),
        resource: {
          appData: {
            ...appData,
            ...(payload.notes ? { notes: payload.notes } : {}),
          },
        },
      };

      rows[idx] = next;
      await saveStoredAppointments(rows);
      res.json(next);
    } catch (error) {
      logger.error("Failed to update appointment", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/fhir/Appointment/:id/queue-event", authenticateToken, validateUuidParam("id"), async (req, res) => {
    try {
      const aptId = req.params.id as string;
      const event = firstStringValue((req.body as Record<string, unknown> | undefined)?.event).toUpperCase();
      if (!event) {
        res.status(400).json({ error: "event is required." });
        return;
      }

      const rows = await loadStoredAppointments();
      const idx = rows.findIndex((row) => firstStringValue(row.id) === aptId);
      if (idx < 0) {
        res.status(404).json({ error: "Appointment not found." });
        return;
      }

      const current = rows[idx];
      const currentResource =
        current.resource && typeof current.resource === "object"
          ? (current.resource as { appData?: Record<string, unknown> })
          : {};
      const appData = { ...(currentResource.appData || {}) };
      let appStatus = toAppStatus(current.appStatus);

      if (event === "MARK_URGENT") {
        appData.isUrgent = true;
        appData.queueCategory = "URGENT";
      } else if (event === "UNMARK_URGENT") {
        appData.isUrgent = false;
        appData.queueCategory = appData.isLate ? "LATE_WALK_IN" : (current.isWalkIn ? "WALK_IN" : "BOOKED");
      } else if (event === "LATE_ARRIVAL") {
        appData.isLate = true;
        appData.queueCategory = "LATE_WALK_IN";
      } else if (event === "NO_SHOW") {
        appStatus = "CANCELLED";
        appData.queueLifecycleStatus = "NO_SHOW";
      } else if (event.startsWith("LEAVE_")) {
        appData.queueLifecycleStatus = event;
        appData.departureLog = firstStringValue((req.body as Record<string, unknown>).reason) || event;
      } else if (event === "RETURN_WAITING") {
        appData.queueLifecycleStatus = "RETURN_WAITING";
      }

      const next: Record<string, unknown> = {
        ...current,
        appStatus,
        status: appStatusToFhirStatus(appStatus),
        updatedAt: new Date().toISOString(),
        resource: {
          appData,
        },
      };

      rows[idx] = next;
      await saveStoredAppointments(rows);
      res.json(next);
    } catch (error) {
      logger.error("Failed to update appointment queue event", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/Encounter", authenticateToken, async (_req, res) => {
    try {
      const rows = await loadStoredEncounters();
      const sorted = rows.sort((a, b) => {
        const left = new Date(firstStringValue(a.date)).getTime();
        const right = new Date(firstStringValue(b.date)).getTime();
        return right - left;
      });
      res.json(sorted);
    } catch (error) {
      logger.error("Failed to list encounters", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/fhir/Encounter", authenticateToken, async (req, res) => {
    try {
      const parsed = EncounterSchema.parse(req.body || {});
      const encounterId = isUuid(parsed.id || "") ? parsed.id! : randomUUID();
      const created: Record<string, unknown> = {
        ...parsed,
        id: encounterId,
        date: firstStringValue(parsed.date) || new Date().toISOString(),
        version: 1,
      };

      const rows = await loadStoredEncounters();
      rows.unshift(created);
      await saveStoredEncounters(rows);
      res.status(201).json(created);
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      logger.error("Failed to create encounter", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/fhir/Encounter/:id", authenticateToken, validateUuidParam("id"), async (req, res) => {
    try {
      const encounterId = req.params.id as string;
      const parsed = EncounterPatchSchema.parse(req.body || {});
      const rows = await loadStoredEncounters();
      const idx = rows.findIndex((row) => firstStringValue(row.id) === encounterId);
      if (idx < 0) {
        res.status(404).json({ error: "Encounter not found." });
        return;
      }

      const current = rows[idx];
      const currentVersion = toNumeric(current.version);
      if (parsed.version !== undefined && currentVersion > 0 && parsed.version !== currentVersion) {
        res.status(409).json({ error: "Encounter has been updated by another user. Please refresh and retry." });
        return;
      }

      const next: Record<string, unknown> = {
        ...current,
        ...parsed,
        id: encounterId,
        patientId: firstStringValue(parsed.patientId) || firstStringValue(current.patientId),
        version: currentVersion + 1,
      };

      rows[idx] = next;
      await saveStoredEncounters(rows);
      res.json(next);
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({ error: "Validation failed" });
        return;
      }

      logger.error("Failed to patch encounter", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/Encounter/:id", authenticateToken, validateUuidParam("id"), async (req, res) => {
    try {
      const encounterId = req.params.id as string;
      const rows = await loadStoredEncounters();
      const encounter = rows.find((row) => firstStringValue(row.id) === encounterId);
      if (!encounter) {
        res.status(404).json({ error: "Encounter not found." });
        return;
      }

      res.json(encounter);
    } catch (error) {
      logger.error("Failed to read encounter", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/MedicationInventory", authenticateToken, async (_req, res) => {
    try {
      const rows = await loadStoredMedicationInventory();
      res.json(rows);
    } catch (error) {
      logger.error("Failed to list medication inventory", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/MedicationInventory/activity", authenticateToken, async (_req, res) => {
    try {
      const rows = await getSetting<Record<string, unknown>[]>(MEDICATION_ACTIVITY_STORE_KEY, []);
      res.json(Array.isArray(rows) ? rows : []);
    } catch (error) {
      logger.error("Failed to list medication activity", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.delete("/api/fhir/MedicationInventory", authenticateToken, async (_req, res) => {
    try {
      await saveStoredMedicationInventory([]);
      await setSetting(MEDICATION_ACTIVITY_STORE_KEY, []);
      res.status(204).send();
    } catch (error) {
      logger.error("Failed to clear medication inventory", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.put("/api/fhir/MedicationInventory/sync", authenticateToken, async (req: AuthenticatedRequest, res) => {
    try {
      const incoming = Array.isArray(req.body) ? (req.body as Record<string, unknown>[]) : [];
      const existing = await loadStoredMedicationInventory();
      const existingMap = new Map(existing.map((row) => [firstStringValue(row.id), row]));

      const normalized = incoming
        .map((row) => normalizeMedicationInventoryItem(row, existingMap.get(firstStringValue(row.id))))
        .filter((row) => firstStringValue(row.medicationCode));

      for (const item of normalized) {
        const previous = existingMap.get(firstStringValue(item.id));
        const previousQty = toNumeric(previous?.quantityOnHand);
        const nextQty = toNumeric(item.quantityOnHand);
        const delta = nextQty - previousQty;
        if (delta !== 0) {
          await appendMedicationActivity({
            id: randomUUID(),
            medicationId: item.id,
            medicationCode: item.medicationCode,
            transactionType: delta > 0 ? "RECEIPT" : "ADJUSTMENT",
            quantityDelta: delta,
            previousQty,
            nextQty,
            actorUserId: req.authUser?.sub || null,
            actorEmail: req.authUser?.email || null,
            note: firstStringValue((incoming.find((entry) => firstStringValue(entry.id) === firstStringValue(item.id)) || {}).reason),
            createdAt: new Date().toISOString(),
          });
        }
      }

      await saveStoredMedicationInventory(normalized);
      res.json(normalized);
    } catch (error) {
      logger.error("Failed to sync medication inventory", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/fhir/MedicationDispense", authenticateToken, async (req: AuthenticatedRequest, res) => {
    try {
      const payload = req.body as MedicationDispenseRequest;
      const encounterId = firstStringValue(payload?.encounterId);
      const patientId = firstStringValue(payload?.patientId);
      const medicationCode = firstStringValue(payload?.medicationCode);
      const quantityValue = toNumeric(payload?.quantityValue);

      if (!encounterId || !patientId || !medicationCode || quantityValue <= 0) {
        res.status(400).json({ error: "encounterId, patientId, medicationCode and positive quantityValue are required." });
        return;
      }

      const inventoryRows = await loadStoredMedicationInventory();
      const inventoryId = firstStringValue(payload?.inventoryId);
      const idx = inventoryRows.findIndex((row) => {
        if (inventoryId) {
          return firstStringValue(row.id) === inventoryId;
        }
        return firstStringValue(row.medicationCode) === medicationCode;
      });

      if (idx < 0) {
        res.status(404).json({ error: "Medication inventory batch was not found." });
        return;
      }

      const row = inventoryRows[idx];
      const currentQty = toNumeric(row.quantityOnHand);
      if (currentQty < quantityValue) {
        res.status(409).json({ error: `Insufficient stock. Available=${currentQty}, requested=${quantityValue}.` });
        return;
      }

      const nextQty = currentQty - quantityValue;
      const updatedRow: Record<string, unknown> = {
        ...row,
        quantityOnHand: nextQty,
        updatedAt: new Date().toISOString(),
      };

      inventoryRows[idx] = updatedRow;
      await saveStoredMedicationInventory(inventoryRows);

      await appendMedicationActivity({
        id: randomUUID(),
        medicationId: firstStringValue(updatedRow.id),
        medicationCode,
        transactionType: "DISPENSE",
        quantityDelta: -quantityValue,
        previousQty: currentQty,
        nextQty,
        encounterId,
        patientId,
        actorUserId: req.authUser?.sub || null,
        actorEmail: req.authUser?.email || null,
        note: firstStringValue(payload.note),
        createdAt: new Date().toISOString(),
      });

      res.status(201).json({
        id: randomUUID(),
        encounterId,
        patientId,
        medicationCode,
        inventoryId: firstStringValue(updatedRow.id),
        quantityValue,
        quantityUnit: firstStringValue(payload.quantityUnit) || firstStringValue(updatedRow.unit) || "Unit",
        note: firstStringValue(payload.note),
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      logger.error("Failed to create medication dispense", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist"), { index: false }));
    app.get(/.*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    logger.info("Server started", { url: `http://localhost:${PORT}` });
  });
}

startServer().catch(async (err) => {
  logger.error("Error starting server", err);
  await closePrismaClient();
  process.exit(1);
});

process.on("SIGINT", async () => {
  await closePrismaClient();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await closePrismaClient();
  process.exit(0);
});
