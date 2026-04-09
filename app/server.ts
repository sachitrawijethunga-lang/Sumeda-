import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import cors from "cors";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import jwt, { JwtPayload } from "jsonwebtoken";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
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
import { ApiError } from "./lib/api-error.ts";
import { createAuthService } from "./lib/auth.service.ts";
import {
  applyMedicationDispenseToRows,
  normalizeMedicationInventoryItem,
  normalizeMedicationLookupKey,
  syncMedicationInventoryRows,
} from "./lib/medication-inventory.ts";
import {
  openmrsRequest,
  parseOpenmrsErrorMessage,
} from "./lib/openmrs-client.ts";
import {
  fetchOpenmrsPatientById,
  generateOpenmrsIdentifier,
  getOpenmrsPatientCreateConfig,
  type OpenmrsPatientSummary,
} from "./lib/openmrs-patient.service.ts";
import { registerAppointmentRoutes } from "./lib/routes/appointment.routes.ts";
import { registerEncounterRoutes } from "./lib/routes/encounter.routes.ts";
import { closePrismaClient, getPrismaClient } from "./lib/prisma.ts";
import { registerMedicationInventoryRoutes } from "./lib/routes/medication-inventory.routes.ts";
import { logger, serializeError } from "./lib/logger.ts";
import { getRequestId, withRequestContext } from "./lib/request-context.ts";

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
  requestId?: string;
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

type PatientLinkCandidate = {
  patientId: string;
  fullName: string;
  patientNumber?: string;
  nic?: string;
  dob?: string;
  sex?: "Male" | "Female";
  score: number;
  matchReasons: string[];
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
const PATIENT_PROFILE_STORE_KEY = "patient_profile_overrides";

const getDefaultDiscoveryTokens = () =>
  Array.from({ length: 100 }, (_, index) => index.toString().padStart(2, "0"));

const OPENMRS_PATIENT_LIST_REPRESENTATION =
  "custom:(uuid,display,voided,identifiers:(uuid,identifier,display,preferred,voided,identifierType:(uuid,name),location:(uuid,name)),person:(uuid,gender,birthdate,preferredName:(uuid,givenName,middleName,familyName),preferredAddress:(uuid,address1,address2,cityVillage,stateProvince,country,postalCode)))";

const OPENMRS_PATIENT_DETAIL_REPRESENTATION = OPENMRS_PATIENT_LIST_REPRESENTATION;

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

const ALLERGY_SOURCE_CLASSES = ["Allergy", "Finding", "Symptom/Finding", "Symptom"] as const;

const ALLERGY_PRIORITY_PATTERN = /\b(allergy|allergic|hypersensitivity|intolerance)\b/i;

const isPriorityAllergyTerm = (value?: string | null): boolean =>
  ALLERGY_PRIORITY_PATTERN.test(normalizeConceptLabel(value || ""));

const sanitizeAllergyCatalog = (entries: unknown): string[] => sanitizeEnglishCatalog(entries);

const resolveAllergyCatalogFromConceptClass = async (limit = 300): Promise<string[]> => {
  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    `
      SELECT DISTINCT ON (LOWER(cn.name)) cn.name
      FROM public.concept c
      JOIN public.concept_class cc ON cc.concept_class_id = c.class_id
      JOIN public.concept_name cn ON cn.concept_id = c.concept_id
      WHERE c.retired = false
        AND cn.voided = false
        AND LOWER(cc.name) = ANY($2::text[])
        AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
      ORDER BY LOWER(cn.name), cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
      LIMIT $1
    `,
    limit,
    ALLERGY_SOURCE_CLASSES.map((item) => item.toLowerCase())
  );

  const rawNames = rows.map((row) => normalizeConceptLabel(row.name)).filter(Boolean);
  return sanitizeAllergyCatalog(rawNames);
};

const hydrateAdminCatalogFallbacks = async <T extends Record<string, unknown>>(config: T): Promise<T> => {
  const sanitized = sanitizeAdminConfigCatalogs(config);
  const allergyCatalog = sanitizeAllergyCatalog(sanitized.allergyCatalog);
  return {
    ...sanitized,
    allergyCatalog,
  } as T;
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

const resolveDrugDisplayNameFromSummary = (concept: OpenmrsConceptSummary): string => {
  const conceptNames = Array.isArray(concept.names)
    ? concept.names.filter((entry) => !entry?.voided)
    : [];

  const englishNames = conceptNames.filter(
    (entry) => typeof entry?.name === "string" && isEnglishLocale(entry?.locale)
  );

  const preferredEnglish =
    englishNames.find((entry) => entry?.conceptNameType === "FULLY_SPECIFIED") ||
    englishNames.find((entry) => entry?.localePreferred) ||
    englishNames[0];

  if (preferredEnglish?.name) {
    return normalizeConceptLabel(preferredEnglish.name);
  }

  const preferredAny =
    conceptNames.find((entry) => entry?.conceptNameType === "FULLY_SPECIFIED" && typeof entry.name === "string") ||
    conceptNames.find((entry) => entry?.localePreferred && typeof entry.name === "string") ||
    conceptNames.find((entry) => typeof entry.name === "string");

  if (preferredAny?.name) {
    return normalizeConceptLabel(preferredAny.name);
  }

  return normalizeConceptLabel(concept.display || concept.uuid);
};

const normalizeConceptLabel = (value?: string | null) => (value || "").trim().replace(/\s+/g, " ");

const normalizeConceptClassName = (value?: string | null) => normalizeConceptLabel(value).toLowerCase();

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isUuidLike = (value?: string | null) => UUID_PATTERN.test(String(value || "").trim());

const isConceptClassAllowed = (concept: OpenmrsConceptSummary, allowedClasses: string[]) => {
  const className = normalizeConceptClassName(concept.conceptClass?.name);
  return allowedClasses.some((allowedClass) => normalizeConceptClassName(allowedClass) === className);
};

const resolveDrugDisplayByConceptUuid = async (conceptUuid?: string | null): Promise<string | null> => {
  const uuid = String(conceptUuid || "").trim();
  if (!uuid) {
    return null;
  }

  // Handle MOHLK UUID references (e.g., mohlk-00700103)
  if (uuid.startsWith("mohlk-")) {
    const mohlkId = uuid.replace(/^mohlk-/, "");
    const prisma = getPrismaClient();
    const mohlkRows = await prisma.$queryRawUnsafe<Array<{ display_name: string }>>(
      `SELECT display_name FROM emrflex_inventory.mohlk_drug WHERE id = $1 LIMIT 1`,
      mohlkId
    );
    const candidate = mohlkRows[0]?.display_name;
    if (candidate) {
      return normalizeConceptLabel(candidate);
    }
    return null;
  }

  if (!isUuidLike(uuid)) {
    return null;
  }

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    `
      SELECT cn.name
      FROM public.concept c
      JOIN public.concept_class cc ON cc.concept_class_id = c.class_id
      JOIN public.concept_name cn ON cn.concept_id = c.concept_id
      WHERE c.uuid::text = $1
        AND c.retired = false
        AND cn.voided = false
        AND LOWER(cc.name) = 'drug'
        AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
      ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
      LIMIT 1
    `,
    uuid
  );

  const candidate = rows[0]?.name;
  if (!candidate) {
    return null;
  }

  return normalizeConceptLabel(candidate);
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
  const rawMatch = value.match(/\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|gram(?:s)?|ml|mL|iu|units?)\b/i);
  return rawMatch ? rawMatch[0].replace(/\s+/g, '') : '';
};

const inferFormFromDisplay = (display: string) => {
  const normalized = (display || "").toLowerCase();
  const knownForms = ["tablet", "capsule", "syrup", "suspension", "liquid", "inhaler", "injection", "cream", "ointment", "drops"];
  const found = knownForms.find((item) => normalized.includes(item));
  if (!found) {
    return undefined;
  }
  return found.charAt(0).toUpperCase() + found.slice(1);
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

type StoredPatientProfile = {
  email?: string;
  nic?: string;
  contactNumber?: string;
  address?: string;
  existingRegNo?: string;
  bloodGroup?: string;
  occupation?: string;
  allergies?: unknown[];
  familyHistory?: unknown[];
  chronicConditions?: unknown[];
  regularMeds?: unknown[];
};

const toOptionalTrimmedString = (value: unknown): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : undefined;
};

const sanitizeStoredPatientProfile = (raw: Record<string, unknown>): StoredPatientProfile => ({
  email: toOptionalTrimmedString(raw.email),
  nic: toOptionalTrimmedString(raw.nic),
  contactNumber: toOptionalTrimmedString(raw.contactNumber),
  address: toOptionalTrimmedString(raw.address),
  existingRegNo: toOptionalTrimmedString(raw.existingRegNo),
  bloodGroup: toOptionalTrimmedString(raw.bloodGroup),
  occupation: toOptionalTrimmedString(raw.occupation),
  allergies: Array.isArray(raw.allergies) ? raw.allergies : undefined,
  familyHistory: Array.isArray(raw.familyHistory) ? raw.familyHistory : undefined,
  chronicConditions: Array.isArray(raw.chronicConditions) ? raw.chronicConditions : undefined,
  regularMeds: Array.isArray(raw.regularMeds) ? raw.regularMeds : undefined,
});

const sanitizeStoredPatientProfileStore = (raw: unknown): Record<string, StoredPatientProfile> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const next: Record<string, StoredPatientProfile> = {};
  for (const [patientId, payload] of Object.entries(raw as Record<string, unknown>)) {
    if (!isUuidLike(patientId) || !payload || typeof payload !== "object" || Array.isArray(payload)) {
      continue;
    }
    next[patientId] = sanitizeStoredPatientProfile(payload as Record<string, unknown>);
  }

  return next;
};

const mergePatientWithProfile = (patient: UiPatientRecord, profile?: StoredPatientProfile): UiPatientRecord => {
  if (!profile) {
    return patient;
  }

  return {
    ...patient,
    email: profile.email ?? patient.email,
    nic: profile.nic ?? patient.nic,
    contactNumber: profile.contactNumber ?? patient.contactNumber,
    address: profile.address ?? patient.address,
    existingRegNo: profile.existingRegNo ?? patient.existingRegNo,
    bloodGroup: profile.bloodGroup ?? patient.bloodGroup,
    occupation: profile.occupation ?? patient.occupation,
    allergies: Array.isArray(profile.allergies) ? profile.allergies : patient.allergies,
    familyHistory: Array.isArray(profile.familyHistory) ? profile.familyHistory : patient.familyHistory,
    chronicConditions: Array.isArray(profile.chronicConditions) ? profile.chronicConditions : patient.chronicConditions,
    regularMeds: Array.isArray(profile.regularMeds) ? profile.regularMeds : patient.regularMeds,
  };
};

const getPatientProfileStore = async (): Promise<Record<string, StoredPatientProfile>> => {
  const stored = await getSetting<Record<string, unknown>>(PATIENT_PROFILE_STORE_KEY, {});
  return sanitizeStoredPatientProfileStore(stored);
};

const applyPatientProfileOverrides = async (rows: UiPatientRecord[]): Promise<UiPatientRecord[]> => {
  if (!Array.isArray(rows) || rows.length === 0) {
    return rows;
  }

  const store = await getPatientProfileStore();
  return rows.map((row) => mergePatientWithProfile(row, store[row.id]));
};

const upsertPatientProfileOverride = async (
  patientId: string,
  patch: Partial<StoredPatientProfile>
): Promise<StoredPatientProfile> => {
  const store = await getPatientProfileStore();
  const current = store[patientId] || {};
  const merged = sanitizeStoredPatientProfile({ ...current, ...patch });
  const nextStore = {
    ...store,
    [patientId]: merged,
  };
  await setSetting(PATIENT_PROFILE_STORE_KEY, nextStore);
  return merged;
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

const getRequestAuthUser = (req: express.Request): AuthTokenPayload | undefined =>
  (req as AuthenticatedRequest).authUser;

const isPatientOwnRecordAccess = (req: express.Request, targetPatientId: string): boolean => {
  const authUser = getRequestAuthUser(req);
  if (!authUser) {
    return false;
  }
  if (["ADMIN", "DOCTOR", "NURSE"].includes(authUser.role)) {
    return true;
  }
  if (authUser.role !== "PATIENT") {
    return false;
  }
  const linkedPatientId = String(authUser.patientId || "").trim();
  return linkedPatientId.length > 0 && linkedPatientId === String(targetPatientId || "").trim();
};

const requirePatientLinkForPatientRole = (req: express.Request, res: express.Response): string | null => {
  const authUser = getRequestAuthUser(req);
  if (!authUser || authUser.role !== "PATIENT") {
    return null;
  }
  const linkedPatientId = String(authUser.patientId || "").trim();
  if (!linkedPatientId) {
    res.status(403).json({ error: "Patient account is not linked to a patient profile." });
    return "__FORBIDDEN__";
  }
  return linkedPatientId;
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
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS requested_by_user_id TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS requested_by_email TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS review_note TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS reviewed_by_user_id TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS reviewed_by_email TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await prisma.$executeRawUnsafe(`ALTER TABLE ${DISCREPANCY_TABLE} ADD COLUMN IF NOT EXISTS grant_access BOOLEAN`);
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

  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS emrflex_inventory.mohlk_drug (
        id            TEXT PRIMARY KEY,
        display_name  TEXT NOT NULL,
        generic_name  TEXT NOT NULL,
        strength      TEXT,
        form          TEXT,
        source_uuid     TEXT,
        has_price_match BOOLEAN DEFAULT false,
        price         TEXT,
        source        TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    logger.info("Created or verified emrflex_inventory.mohlk_drug table");
  } catch (error) {
    logger.warn("Could not ensure emrflex_inventory.mohlk_drug table", { error: String(error) });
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

const findPatientIdByExactName = async (fullName: string): Promise<string | null> => {
  const normalizedName = normalizeComparableName(fullName || "");
  if (!normalizedName) return null;

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Array<{ patient_uuid: string }>>(
    `
      SELECT CAST(pe.uuid AS text) AS patient_uuid
      FROM public.patient p
      JOIN public.person pe ON pe.person_id = p.patient_id
      LEFT JOIN LATERAL (
        SELECT pnx.given_name, pnx.middle_name, pnx.family_name
        FROM public.person_name pnx
        WHERE pnx.person_id = pe.person_id
          AND pnx.voided = false
        ORDER BY pnx.preferred DESC NULLS LAST, pnx.person_name_id ASC
        LIMIT 1
      ) pn ON true
      WHERE p.voided = false
        AND lower(trim(regexp_replace(concat_ws(' ', COALESCE(pn.given_name, ''), COALESCE(pn.middle_name, ''), COALESCE(pn.family_name, '')), '\\s+', ' ', 'g'))) = lower($1)
      LIMIT 2
    `,
    normalizedName
  );

  if (rows.length === 1 && rows[0]?.patient_uuid) {
    return String(rows[0].patient_uuid);
  }

  return null;
};

const resolvePatientIdForApprovedAccess = async (input: {
  providedNic?: string | null;
  email?: string | null;
  requestedByEmail?: string | null;
}): Promise<string | null> => {
  const normalizedNic = normalizeNicOrPassport(input.providedNic || "");
  const normalizedEmails = [input.email, input.requestedByEmail]
    .map((value) => normalizeIdentifier(value || ""))
    .filter((value): value is string => value.length > 0);

  if (normalizedNic) {
    try {
      const query = new URLSearchParams({
        v: OPENMRS_PATIENT_LIST_REPRESENTATION,
        q: normalizedNic,
        limit: "20",
      });
      const response = await openmrsRequest(`/patient?${query.toString()}`);
      if (response.ok) {
        const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
        const rows = Array.isArray(payload.results) ? payload.results : [];
        const nicMatched = rows
          .map((entry) => mapOpenmrsPatientToUi(entry))
          .filter((entry) => {
            const nicMatch = normalizeNicOrPassport(entry.nic || "") === normalizedNic;
            const numberMatch = normalizeNicOrPassport(entry.patientNumber || "") === normalizedNic;
            return nicMatch || numberMatch;
          });

        if (nicMatched.length === 1) {
          return nicMatched[0].id;
        }
      }
    } catch (error) {
      logger.warn("Patient resolution via OpenMRS NIC lookup failed", {
        nic: normalizedNic,
        error: serializeError(error),
      });
    }
  }

  if (normalizedEmails.length > 0) {
    const prisma = getPrismaClient();
    for (const email of normalizedEmails) {
      const linkedByEmail = await prisma.$queryRawUnsafe<Array<{ patient_id: string }>>(
        `SELECT patient_id FROM ${USER_ACCOUNT_TABLE} WHERE lower(email) = lower($1) AND patient_id IS NOT NULL LIMIT 2`,
        email
      );
      if (linkedByEmail.length === 1 && linkedByEmail[0]?.patient_id) {
        return String(linkedByEmail[0].patient_id);
      }
    }
  }

  return null;
};

const resolvePatientIdFromApprovedDiscrepancy = async (input: {
  email?: string | null;
  requestedByEmail?: string | null;
  providedNic?: string | null;
  displayName?: string | null;
}): Promise<string | null> => {
  const normalizedNic = normalizeNicOrPassport(input.providedNic || "");
  const normalizedEmails = [input.email, input.requestedByEmail]
    .map((value) => normalizeIdentifier(value || ""))
    .filter((value): value is string => value.length > 0);

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRawUnsafe<Array<{ patient_id: string | null; email: string | null; requested_by_email: string | null; provided_nic: string | null }>>(
    `
      SELECT patient_id, email, requested_by_email, provided_nic
      FROM ${DISCREPANCY_TABLE}
      WHERE status = 'APPROVED'
        AND COALESCE(grant_access, false) = true
        AND (
          ($1::text <> '' AND lower(COALESCE(email, '')) = lower($1))
          OR ($2::text <> '' AND lower(COALESCE(requested_by_email, '')) = lower($2))
          OR ($3::text <> '' AND lower(COALESCE(provided_nic, '')) = lower($3))
        )
      ORDER BY reviewed_at DESC NULLS LAST, created_at DESC
      LIMIT 10
    `,
    normalizedEmails[0] || "",
    normalizedEmails[1] || normalizedEmails[0] || "",
    normalizedNic || ""
  );

  for (const row of rows) {
    if (row?.patient_id && String(row.patient_id).trim().length > 0) {
      return String(row.patient_id).trim();
    }
  }

  const resolvedViaIdentity = await resolvePatientIdForApprovedAccess({
    providedNic: normalizedNic || undefined,
    email: normalizedEmails[0] || undefined,
    requestedByEmail: normalizedEmails[1] || undefined,
  });
  if (resolvedViaIdentity) {
    return resolvedViaIdentity;
  }

  if (input.displayName) {
    const resolvedByName = await findPatientIdByExactName(input.displayName);
    if (resolvedByName) {
      return resolvedByName;
    }
  }

  return null;
};

const getPatientLinkCandidates = async (input: {
  nic?: string | null;
  email?: string | null;
  phone?: string | null;
  fullName?: string | null;
  dob?: string | null;
  sex?: "Male" | "Female" | null;
}): Promise<PatientLinkCandidate[]> => {
  const normalizedNic = normalizeNicOrPassport(input.nic || "");
  const normalizedEmail = normalizeIdentifier(input.email || "");
  const normalizedPhone = normalizePhone(input.phone || "");
  const normalizedName = normalizeComparableName(input.fullName || "");
  const normalizedDob = normalizeBirthdate(input.dob || "");
  const normalizedSex = input.sex || null;

  const candidateMap = new Map<string, UiPatientRecord>();

  const upsertCandidates = (rows: UiPatientRecord[]) => {
    for (const row of rows) {
      if (row?.id) {
        candidateMap.set(row.id, row);
      }
    }
  };

  const fetchByOpenmrsQuery = async (queryValue: string) => {
    if (!queryValue) {
      return;
    }

    try {
      const query = new URLSearchParams({
        v: OPENMRS_PATIENT_LIST_REPRESENTATION,
        q: queryValue,
        limit: "25",
      });
      const response = await openmrsRequest(`/patient?${query.toString()}`);
      if (!response.ok) {
        return;
      }
      const payload = (await response.json()) as OpenmrsListResponse<OpenmrsPatientSummary>;
      const rows = Array.isArray(payload.results) ? payload.results.map((entry) => mapOpenmrsPatientToUi(entry)) : [];
      upsertCandidates(rows);
    } catch (error) {
      logger.warn("OpenMRS candidate search failed", {
        query: queryValue,
        error: serializeError(error),
      });
    }
  };

  if (normalizedNic) {
    await fetchByOpenmrsQuery(normalizedNic);
  }
  if (normalizedName) {
    await fetchByOpenmrsQuery(normalizedName);
  }

  const prisma = getPrismaClient();
  const seededPatientIds = new Set<string>();
  if (normalizedEmail || normalizedPhone || normalizedNic) {
    const linkedRows = await prisma.$queryRawUnsafe<Array<{ patient_id: string | null }>>(
      `
        SELECT patient_id
        FROM ${USER_ACCOUNT_TABLE}
        WHERE patient_id IS NOT NULL
          AND (
            ($1::text <> '' AND lower(COALESCE(email, '')) = lower($1))
            OR ($2::text IS NOT NULL AND phone = $2)
            OR ($3::text <> '' AND lower(COALESCE(nic, '')) = lower($3))
            OR ($3::text <> '' AND lower(identifier) = lower($3))
          )
        LIMIT 50
      `,
      normalizedEmail || "",
      normalizedPhone,
      normalizedNic || ""
    );

    for (const row of linkedRows) {
      if (row?.patient_id) {
        seededPatientIds.add(String(row.patient_id));
      }
    }
  }

  for (const patientId of seededPatientIds) {
    try {
      const patient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);
      upsertCandidates([mapOpenmrsPatientToUi(patient)]);
    } catch {
      // Ignore stale links that no longer resolve in OpenMRS.
    }
  }

  const candidateIds = Array.from(candidateMap.keys());
  const linkedIdentitySignals = new Map<string, { emails: Set<string>; phones: Set<string>; nics: Set<string> }>();
  if (candidateIds.length > 0) {
    const linkRows = await prisma.$queryRawUnsafe<Array<{ patient_id: string; email: string | null; phone: string | null; nic: string | null; identifier: string }>>(
      `
        SELECT patient_id, email, phone, nic, identifier
        FROM ${USER_ACCOUNT_TABLE}
        WHERE patient_id = ANY($1::text[])
      `,
      candidateIds
    );

    for (const row of linkRows) {
      const patientId = String(row.patient_id || "");
      if (!patientId) {
        continue;
      }
      const existing = linkedIdentitySignals.get(patientId) || { emails: new Set<string>(), phones: new Set<string>(), nics: new Set<string>() };
      const email = normalizeIdentifier(row.email || "");
      const phone = normalizePhone(row.phone || "");
      const nic = normalizeNicOrPassport(row.nic || row.identifier || "");
      if (email) {
        existing.emails.add(email);
      }
      if (phone) {
        existing.phones.add(phone);
      }
      if (nic) {
        existing.nics.add(nic);
      }
      linkedIdentitySignals.set(patientId, existing);
    }
  }

  const scored: PatientLinkCandidate[] = Array.from(candidateMap.values()).map((candidate) => {
    let score = 0;
    const matchReasons: string[] = [];
    const candidateFullName = typeof candidate.fullName === "string" && candidate.fullName.trim().length > 0
      ? candidate.fullName.trim()
      : "Unknown Patient";

    const candidateName = normalizeComparableName(candidate.fullName || "");
    const candidateDob = normalizeBirthdate(candidate.dob || "");
    const candidateNic = normalizeNicOrPassport(candidate.nic || "");
    const candidatePatientNumberNic = normalizeNicOrPassport(candidate.patientNumber || "");

    const linkedSignals = linkedIdentitySignals.get(candidate.id) || { emails: new Set<string>(), phones: new Set<string>(), nics: new Set<string>() };

    if (normalizedNic && (candidateNic === normalizedNic || candidatePatientNumberNic === normalizedNic || linkedSignals.nics.has(normalizedNic))) {
      score += 8;
      matchReasons.push("NIC match");
    }

    if (normalizedEmail && linkedSignals.emails.has(normalizedEmail)) {
      score += 8;
      matchReasons.push("Email match");
    }

    if (normalizedPhone && linkedSignals.phones.has(normalizedPhone)) {
      score += 8;
      matchReasons.push("Phone match");
    }

    if (normalizedName && candidateName) {
      if (candidateName === normalizedName) {
        score += 3;
        matchReasons.push("Full name match");
      } else if (candidateName.includes(normalizedName) || normalizedName.includes(candidateName)) {
        score += 1;
        matchReasons.push("Name similar");
      }
    }

    if (normalizedDob && candidateDob && candidateDob === normalizedDob) {
      score += 3;
      matchReasons.push("DOB match");
    }

    if (normalizedSex && candidate.sex && candidate.sex === normalizedSex) {
      score += 1;
      matchReasons.push("Sex match");
    }

    return {
      patientId: candidate.id,
      fullName: candidateFullName,
      patientNumber: candidate.patientNumber,
      nic: candidate.nic,
      dob: candidate.dob,
      sex: candidate.sex,
      score,
      matchReasons,
    };
  });

  return scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
};

const validateEncounterPrescriptionDurations = (prescriptions: unknown): string | null => {
  if (!Array.isArray(prescriptions)) {
    return null;
  }

  for (let index = 0; index < prescriptions.length; index += 1) {
    const item = prescriptions[index] as Record<string, unknown>;
    const medicationName = firstStringValue(item.medicationName) || firstStringValue(item.medicationCode);
    const durationValue = toNumeric(item.durationValue);
    const durationUnit = firstStringValue(item.durationUnit);

    if (!medicationName) {
      return `Prescription #${index + 1}: medication name is required.`;
    }

    if (!Number.isFinite(durationValue) || durationValue <= 0 || !durationUnit) {
      return `Prescription #${index + 1} (${medicationName}): duration value and duration unit are required.`;
    }
  }

  return null;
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

const LinkPatientRequestSchema = z
  .object({
    nic: z.string().trim().optional(),
    email: z.string().trim().email().optional(),
    phone: z.string().trim().optional(),
    fullName: z.string().trim().min(3).max(120),
    dob: z.string().trim().optional(),
    sex: z.enum(["Male", "Female"]).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.nic?.trim() && !value.email?.trim() && !value.phone?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nic"],
        message: "Provide NIC/passport, email, or phone to link your account.",
      });
    }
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
  patientId: z.string().trim().optional(),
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
  const parsedPort = Number(process.env.PORT || 3000);
  const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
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
    hsts: isProduction
      ? {
          maxAge: 60 * 60 * 24 * 365,
          includeSubDomains: true,
          preload: true,
        }
      : false,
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

      logger.warn("Blocked request from disallowed CORS origin", { origin });
      callback(null, false);
    },
  }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use((req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    const incomingRequestId = (req.headers["x-request-id"] || req.headers["x-correlation-id"] || "").toString().trim();
    const requestId = incomingRequestId || randomUUID();
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    withRequestContext(requestId, () => {
      const startedAt = Date.now();
      logger.info("HTTP request started", {
        method: req.method,
        path: req.originalUrl || req.url,
        ip: req.ip,
      });

      res.on("finish", () => {
        logger.info("HTTP request completed", {
          method: req.method,
          path: req.originalUrl || req.url,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          userId: req.authUser?.sub || null,
          role: req.authUser?.role || null,
        });
      });

      next();
    });
  });

  app.use((req, res, next) => {
    const path = (req.path || "").toLowerCase();
    const isProbePath =
      path.includes("phpunit") ||
      path.includes("eval-stdin.php") ||
      path.endsWith(".env") ||
      path.endsWith(".php") ||
      path.endsWith(".asp") ||
      path.endsWith(".aspx");

    if (isProbePath) {
      logger.warn("Blocked suspicious probe request", {
        method: req.method,
        path: req.originalUrl || req.url,
        ip: req.ip,
      });
      res.status(404).type("text/plain").send("Not found");
      return;
    }

    next();
  });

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
      }).catch((error: unknown) => {
        logger.error("CRITICAL: Audit log write failed", {
          method,
          resource,
          error: error instanceof Error ? error.message : String(error),
        });
        if (isProduction) {
          console.error("🚨 ALERT: Audit logging failure on mutation");
        }
      });
    });

    next();
  };

  app.use(auditLogger);

  const readLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 Mins
    max: (req) => {
      const authUser = (req as AuthenticatedRequest).authUser;
      return authUser?.role === "ADMIN" ? 1000 : 500;
    },
    message: { error: "Too many requests, please try again later." },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === "/api/health",
    keyGenerator: (req) => {
      const authUser = (req as AuthenticatedRequest).authUser;
      if (authUser?.identifier) return authUser.identifier;
      return ipKeyGenerator(req.ip || req.socket.remoteAddress || "unknown");
    },
  });

  // Apply to GET requests (excluding /api/health)
  app.use((req, res, next) => {
    if (req.method === "GET" && req.path !== "/api/health") {
      readLimiter(req, res, next);
    } else {
      next();
    }
  });

  app.get("/api/health", async (_req, res) => {
    res.json({ status: "ok", backend: "openmrs" });
  });

  const listPatientsHandler = async (req: express.Request, res: express.Response) => {
    try {
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const limit = toBoundedNumber(req.query.limit, 100, { min: 1, max: 200 });
      const offset = toBoundedNumber(req.query.offset ?? req.query.startIndex, 0, {
        min: 0,
        max: 500000,
      });
      const searchTerm = resolvePatientSearchTerm(req.query);
      const includeVoided = parseBooleanQuery(req.query.includeVoided);

      if (authUser?.role === "PATIENT" && patientScopedId) {
        const patient = await fetchOpenmrsPatientById(patientScopedId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);
        if (patient.voided && !includeVoided) {
          res.json({
            data: [],
            pagination: {
              totalCount: 0,
              limit: 1,
              offset: 0,
              hasMore: false,
            },
          });
          return;
        }

        const mapped = mapOpenmrsPatientToUi(patient);
        const hydrated = (await applyPatientProfileOverrides([mapped]))[0] || mapped;
        res.json({
          data: [hydrated],
          pagination: {
            totalCount: 1,
            limit: 1,
            offset: 0,
            hasMore: false,
          },
        });
        return;
      }

      logger.info("listPatientsHandler called", { searchTerm, includeVoided, limit, offset });

      if (!searchTerm && includeVoided) {
        logger.info("Using PostgreSQL voided patients query");
        const prisma = getPrismaClient();
        try {
          const rows = await prisma.$queryRawUnsafe<
            Array<{
              patient_uuid: string;
              given_name: string | null;
              middle_name: string | null;
              family_name: string | null;
              gender: string | null;
              birthdate: string | null;
              identifier: string | null;
            }>
          >(
            `
              SELECT
                CAST(pe.uuid AS text) AS patient_uuid,
                pn.given_name,
                pn.middle_name,
                pn.family_name,
                pe.gender,
                CAST(pe.birthdate AS text) AS birthdate,
                pid.identifier
              FROM public.patient p
              JOIN public.person pe ON pe.person_id = p.patient_id
              LEFT JOIN LATERAL (
                SELECT pnx.given_name, pnx.middle_name, pnx.family_name
                FROM public.person_name pnx
                WHERE pnx.person_id = pe.person_id
                  AND pnx.voided = false
                ORDER BY pnx.preferred DESC NULLS LAST, pnx.person_name_id ASC
                LIMIT 1
              ) pn ON true
              LEFT JOIN LATERAL (
                SELECT pix.identifier
                FROM public.patient_identifier pix
                WHERE pix.patient_id = p.patient_id
                  AND pix.voided = false
                ORDER BY pix.preferred DESC NULLS LAST, pix.patient_identifier_id ASC
                LIMIT 1
              ) pid ON true
              WHERE p.voided = true
              ORDER BY LOWER(COALESCE(pn.family_name, '')), LOWER(COALESCE(pn.given_name, '')), patient_uuid
              LIMIT $1 OFFSET $2
            `,
            limit,
            offset
          );

          const countRows = await prisma.$queryRawUnsafe<Array<{ count: string }>>(
            `SELECT COUNT(*)::text AS count FROM public.patient WHERE voided = true`
          );

          const data: UiPatientRecord[] = rows.map((row) => {
            const fullName = [row.given_name, row.middle_name, row.family_name]
              .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
              .join(" ")
              .trim();

            return {
              id: String(row.patient_uuid || ""),
              active: false,
              fullName: fullName || "Unknown Patient",
              title: "",
              email: undefined,
              nic: "",
              dob: normalizeBirthdate(row.birthdate || "") || "1900-01-01",
              sex: toUiSex(row.gender || undefined),
              contactNumber: "",
              address: "",
              patientNumber: String(row.identifier || row.patient_uuid || ""),
              existingRegNo: undefined,
              bloodGroup: undefined,
              occupation: undefined,
              allergies: [],
              familyHistory: [],
              chronicConditions: [],
              regularMeds: [],
            };
          });

          const hydratedData = await applyPatientProfileOverrides(data);
          const totalCount = Number(countRows[0]?.count || 0);
          const hasMore = offset + data.length < totalCount;

          logger.info("PostgreSQL voided patients query succeeded", { rowCount: rows.length, totalCount });

          res.json({
            data: hydratedData,
            pagination: {
              totalCount,
              limit,
              offset,
              hasMore,
            },
          });
          return;
        } catch (dbError) {
          logger.error("PostgreSQL voided patients query failed", dbError);
          throw dbError;
        }
      }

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
        const hydratedData = await applyPatientProfileOverrides(data);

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
            ? offset + hydratedData.length < totalCountFromUpstream
            : hydratedData.length === limit);
        const totalCount =
          totalCountFromUpstream !== null
            ? totalCountFromUpstream
            : hasMore
              ? offset + hydratedData.length + 1
              : offset + hydratedData.length;

        res.json({
          data: hydratedData,
          pagination: {
            totalCount,
            limit,
            offset,
            hasMore,
          },
        });
        return;
      }

      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<
        Array<{
          patient_uuid: string;
          given_name: string | null;
          middle_name: string | null;
          family_name: string | null;
          gender: string | null;
          birthdate: string | null;
          identifier: string | null;
          voided: boolean;
        }>
      >(
        `
          SELECT
            CAST(pe.uuid AS text) AS patient_uuid,
            pn.given_name,
            pn.middle_name,
            pn.family_name,
            pe.gender,
            CAST(pe.birthdate AS text) AS birthdate,
            pid.identifier,
            p.voided
          FROM public.patient p
          JOIN public.person pe ON pe.person_id = p.patient_id
          LEFT JOIN LATERAL (
            SELECT pnx.given_name, pnx.middle_name, pnx.family_name
            FROM public.person_name pnx
            WHERE pnx.person_id = pe.person_id
              AND pnx.voided = false
            ORDER BY pnx.preferred DESC NULLS LAST, pnx.person_name_id ASC
            LIMIT 1
          ) pn ON true
          LEFT JOIN LATERAL (
            SELECT pix.identifier
            FROM public.patient_identifier pix
            WHERE pix.patient_id = p.patient_id
              AND pix.voided = false
            ORDER BY pix.preferred DESC NULLS LAST, pix.patient_identifier_id ASC
            LIMIT 1
          ) pid ON true
          WHERE p.voided = $3
          ORDER BY LOWER(COALESCE(pn.family_name, '')), LOWER(COALESCE(pn.given_name, '')), patient_uuid
          LIMIT $1 OFFSET $2
        `,
        limit,
        offset,
        includeVoided
      );

      const countRows = await prisma.$queryRawUnsafe<Array<{ count: string }>>(
        `SELECT COUNT(*)::text AS count FROM public.patient WHERE voided = $1`,
        includeVoided
      );

      const data: UiPatientRecord[] = rows.map((row) => {
        const fullName = [row.given_name, row.middle_name, row.family_name]
          .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
          .join(" ")
          .trim();

        return {
          id: String(row.patient_uuid || ""),
          active: !row.voided,
          fullName: fullName || "Unknown Patient",
          title: "",
          email: undefined,
          nic: "",
          dob: normalizeBirthdate(row.birthdate || "") || "1900-01-01",
          sex: toUiSex(row.gender || undefined),
          contactNumber: "",
          address: "",
          patientNumber: String(row.identifier || row.patient_uuid || ""),
          existingRegNo: undefined,
          bloodGroup: undefined,
          occupation: undefined,
          allergies: [],
          familyHistory: [],
          chronicConditions: [],
          regularMeds: [],
        };
      });

      const hydratedPage = await applyPatientProfileOverrides(data);
      const totalCount = Number(countRows[0]?.count || 0);
      const hasMore = offset + hydratedPage.length < totalCount;

      res.json({
        data: hydratedPage,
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
      if (!isPatientOwnRecordAccess(req, patientId)) {
        res.status(403).json({ error: "Access denied for requested patient record." });
        return;
      }
      const includeVoided = parseBooleanQuery(req.query.includeVoided);
      const patient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);

      if (patient.voided && !includeVoided) {
        res.status(404).json({ error: "Patient not found." });
        return;
      }

      const mapped = mapOpenmrsPatientToUi(patient);
      const hydrated = (await applyPatientProfileOverrides([mapped]))[0] || mapped;
      res.json({
        ...hydrated,
        openmrsUuid: hydrated.id,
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
      if (!isPatientOwnRecordAccess(req, patientId)) {
        res.status(403).json({ error: "Access denied for requested patient record." });
        return;
      }
      const parsed = PatientPatchSchema.parse(req.body || {});
      const currentPatient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);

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

      const updatedPatient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);
      const mapped = mapOpenmrsPatientToUi(updatedPatient);
      const currentProfileStore = await getPatientProfileStore();
      const currentProfile = currentProfileStore[patientId] || {};

      const nextProfile = await upsertPatientProfileOverride(patientId, {
        email: typeof parsed.email === "string" ? parsed.email : currentProfile.email,
        nic: typeof parsed.nic === "string" ? parsed.nic : currentProfile.nic,
        contactNumber: typeof parsed.contactNumber === "string" ? parsed.contactNumber : currentProfile.contactNumber,
        address: typeof parsed.address === "string" ? parsed.address : currentProfile.address,
        existingRegNo: typeof parsed.existingRegNo === "string" ? parsed.existingRegNo : currentProfile.existingRegNo,
        bloodGroup: typeof parsed.bloodGroup === "string" ? parsed.bloodGroup : currentProfile.bloodGroup,
        occupation: typeof parsed.occupation === "string" ? parsed.occupation : currentProfile.occupation,
        allergies: Array.isArray(parsed.allergies) ? parsed.allergies : currentProfile.allergies,
        familyHistory: Array.isArray(parsed.familyHistory) ? parsed.familyHistory : currentProfile.familyHistory,
        chronicConditions: Array.isArray(parsed.chronicConditions) ? parsed.chronicConditions : currentProfile.chronicConditions,
        regularMeds: Array.isArray(parsed.regularMeds) ? parsed.regularMeds : currentProfile.regularMeds,
      });

      const hydrated = mergePatientWithProfile(mapped, nextProfile);

      openmrsPatientDiscoveryCache = null;

      res.json({
        ...hydrated,
        title: typeof parsed.title === "string" ? parsed.title : mapped.title,
        email: hydrated.email,
        nic: hydrated.nic,
        contactNumber: hydrated.contactNumber,
        existingRegNo: hydrated.existingRegNo,
        bloodGroup: hydrated.bloodGroup,
        occupation: hydrated.occupation,
        allergies: hydrated.allergies,
        familyHistory: hydrated.familyHistory,
        chronicConditions: hydrated.chronicConditions,
        regularMeds: hydrated.regularMeds,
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
      if (!isPatientOwnRecordAccess(req, patientId)) {
        res.status(403).json({ error: "Access denied for requested patient record." });
        return;
      }
      const deleteReason =
        firstStringValue(req.query.reason) ||
        firstStringValue((req.body as Record<string, unknown> | undefined)?.reason);

      if (!deleteReason) {
        res.status(400).json({ error: "A reason is required to void a patient record." });
        return;
      }

      const existingPatient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);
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
      const existingPatient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);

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

      const updatedPatient = await fetchOpenmrsPatientById(patientId, OPENMRS_PATIENT_DETAIL_REPRESENTATION);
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

      // Only approved, active formulary items should appear in Receive Stock.
      const prisma = getPrismaClient();
      const whereClause = queryTerm
        ? {
            isActive: true,
            OR: [
              { genericName: { contains: queryTerm, mode: "insensitive" as const } },
              { openmrsConceptUuid: { contains: queryTerm, mode: "insensitive" as const } },
            ],
          }
        : { isActive: true };

      const [approvedItems, totalCount] = await Promise.all([
        prisma.inventoryItem.findMany({
          where: whereClause,
          orderBy: [{ genericName: "asc" }],
        }),
        prisma.inventoryItem.count({ where: whereClause }),
      ]);

      // Group by generic name to match frontend expectations
      const grouped = new Map<string, {
        genericName: string;
        concepts: Array<{ uuid: string; display: string; strength?: string; form?: string; conceptClass?: string }>;
        conceptUuids: string[];
      }>();

      for (const row of approvedItems) {
        const genericName = normalizeConceptLabel(row.genericName || "");
        if (!genericName) {
          continue;
        }
        const key = genericName.toLowerCase();
        const existing = grouped.get(key);
        const conceptUuid = String(row.openmrsConceptUuid || "").trim();

        if (!conceptUuid) {
          continue;
        }

        if (!existing) {
          grouped.set(key, {
            genericName,
            concepts: [{
              uuid: conceptUuid,
              display: genericName,
              conceptClass: "Drug",
            }],
            conceptUuids: [conceptUuid],
          });
          continue;
        }

        if (!existing.conceptUuids.includes(conceptUuid)) {
          existing.conceptUuids.push(conceptUuid);
          existing.concepts.push({
            uuid: conceptUuid,
            display: genericName,
            conceptClass: "Drug",
          });
        }
      }

      const groupedData = Array.from(grouped.values()).sort((a, b) => a.genericName.localeCompare(b.genericName));
      const pagedData = groupedData.slice(offset, offset + limit);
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
      const escapeLike = (val: string) => val.replace(/([%_\\])/g, '\\$1');
      const searchPattern = `%${escapeLike(searchTerm).toLowerCase()}%`;
      const condensedPattern = `%${escapeLike(searchTerm).toLowerCase().replace(/[^a-z0-9]+/g, "")}%`;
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
          cn.concept_name_type as concept_name_type,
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
          CASE WHEN UPPER(COALESCE(cn.concept_name_type, '')) = 'FULLY_SPECIFIED' THEN 0 ELSE 1 END ASC,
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
          concept_name_type: string | null;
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
        const key = `${row.concept_uuid}`;
        if (!grouped.has(key)) {
          grouped.set(key, {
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

      const includeMohlk =
        req.query.includeMohlk === undefined ? true : parseBooleanQuery(req.query.includeMohlk);
      
      // mohlkOnly flag: return ONLY MOHLK approved drugs, no OpenMRS fallback
      const mohlkOnly = parseBooleanQuery(req.query.mohlkOnly);

      // Prefer canonical OpenMRS/OCL concepts for formulary selection.
      let finalData: Array<{ uuid: string; display: string; genericName: string; strength?: string; conceptClass?: string }> = [];
      let totalCount = 0;
      let mohlkData: Array<{ uuid: string; display: string; genericName: string; strength?: string; conceptClass?: string }> = [];
      let mohlkTotal = 0;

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

      // Always pull MOHLK hits first for priority ordering.
      if (!forceSetFilter && includeMohlk) {
        const prisma = getPrismaClient();
        const searchPattern = `%${searchTerm.toLowerCase()}%`;
        const fetchLimit = Math.min(limit + offset, 200);

        const mohlkRows = await prisma.$queryRawUnsafe<Array<{
          id: string;
          display_name: string;
          generic_name: string;
          strength: string | null;
          form: string | null;
          ciel_uuid: string | null;
        }>>(
          `
            SELECT
              md.id,
              md.display_name,
              md.generic_name,
              md.strength,
              md.form,
              md.ciel_uuid
            FROM emrflex_inventory.mohlk_drug md
            WHERE LOWER(md.display_name) ILIKE $1
               OR LOWER(md.generic_name) ILIKE $1
            ORDER BY md.display_name ASC
            LIMIT $2
          `,
          searchPattern,
          fetchLimit
        );

        const mohlkCountResult = await prisma.$queryRawUnsafe<Array<{ count: string }>>(
          `
            SELECT COUNT(*)::text AS count
            FROM emrflex_inventory.mohlk_drug md
            WHERE LOWER(md.display_name) ILIKE $1
               OR LOWER(md.generic_name) ILIKE $1
          `,
          searchPattern
        );

        mohlkTotal = Number(mohlkCountResult[0]?.count || 0);
        mohlkData = mohlkRows.map((row) => ({
          // Preserve true UUID when mapped, otherwise create deterministic local concept key.
          uuid: row.ciel_uuid || `mohlk-${row.id}`,
          display: row.display_name,
          // Keep full ministry/OCL label to retain name + dose + form in admin add flow.
          genericName: row.display_name,
          strength: row.strength || undefined,
          conceptClass: "Drug",
        }));
      }

      // If mohlkOnly flag is set, skip OpenMRS search and use only MOHLK results
      if (!mohlkOnly && !forceSetFilter) {
        const fetchLimit = Math.min(limit + offset, 200);
        try {
          const query = new URLSearchParams({
            class: "Drug",
            q: searchTerm,
            limit: String(fetchLimit),
            startIndex: "0",
            locale: "en",
            v: "custom:(uuid,display,retired,conceptClass:(uuid,name),names:(name,conceptNameType,locale,localePreferred,voided))",
          });

          const response = await openmrsRequest(`/concept?${query.toString()}`);
          if (!response.ok) {
            logger.warn("OpenMRS drug search response not ok; using PostgreSQL fallback", {
              status: response.status,
              searchTerm,
            });
          } else {
            const payload = (await response.json()) as OpenmrsListResponse<OpenmrsConceptSummary>;
            const concepts = Array.isArray(payload.results) ? payload.results : [];
            const data = concepts
              .filter((concept) => isConceptClassAllowed(concept, ["Drug"]))
              .map((concept) => {
                const display = resolveDrugDisplayNameFromSummary(concept);
                const genericName = display;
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
        } catch (error) {
          logger.warn("OpenMRS drug search request failed; using PostgreSQL fallback", {
            searchTerm,
            error: String(error),
          });
        }
      }

      if (!mohlkOnly && (forceSetFilter || finalData.length === 0)) {
        logger.info("OpenMRS drug search returned empty, falling back to PostgreSQL", {
          searchTerm,
          limit,
          offset,
          setFilter,
        });

        const fetchLimit = Math.min(limit + offset, 200);
        finalData = await queryConceptsFromPostgres(searchTerm, "Drug", fetchLimit, 0, setConceptId || undefined);
        totalCount = await getConceptCountFromPostgres(searchTerm, "Drug", setConceptId || undefined);

        finalData = finalData
          .map((item) => {
            const display = normalizeConceptLabel(item.display || item.genericName || "");
            const genericName = display;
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

      if (!forceSetFilter && !mohlkOnly) {
        finalData = [...mohlkData, ...finalData];
      } else if (mohlkOnly) {
        // When mohlkOnly is true, use ONLY MOHLK data (no OpenMRS fallback)
        finalData = mohlkData;
      }

      // Deduplicate by UUID so different forms/doses with different concept UUIDs remain selectable.
      const seenConcepts = new Set<string>();
      const dedupedData: Array<{ uuid: string; display: string; genericName: string; strength?: string; conceptClass?: string }> = [];
      for (const item of finalData) {
        const key = String(item.uuid || "").trim().toLowerCase() || `${item.genericName.toLowerCase()}::${item.display.toLowerCase()}`;
        if (!seenConcepts.has(key)) {
          seenConcepts.add(key);
          dedupedData.push(item);
        }
      }

      const pagedData = dedupedData.slice(offset, offset + limit);
      const resolvedTotalCount = mohlkOnly
        ? mohlkTotal
        : forceSetFilter
        ? Math.max(totalCount, dedupedData.length)
        : Math.max(mohlkTotal + totalCount, dedupedData.length);

      res.json({
        data: pagedData,
        pagination: {
          totalCount: resolvedTotalCount,
          limit,
          offset,
          hasMore: offset + pagedData.length < resolvedTotalCount,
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
              const resolvedDisplay = conceptClass.toLowerCase() === "drug" ? resolveDrugDisplayNameFromSummary(concept) : display;
              return {
                uuid: concept.uuid,
                display: resolvedDisplay,
                genericName,
                strength: conceptClass.toLowerCase() === "drug" ? resolveDrugStrengthFromLabel(resolvedDisplay) : undefined,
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
        [...ALLERGY_SOURCE_CLASSES],
        limit,
        offset,
        setFilter || undefined
      );

      // Filter to only include allergy-related concepts (allergy, allergic, hypersensitivity, intolerance)
      const allergyKeywordPattern = /(allergy|allergic|hypersensitivity|intolerance)/i;
      const allergyFilteredData = payload.data.filter(
        (item) =>
          allergyKeywordPattern.test(item.display || "") ||
          allergyKeywordPattern.test(item.genericName || "")
      );

      const sortedData = [...allergyFilteredData].sort((a, b) => {
        const aPriority = isPriorityAllergyTerm(a.display || a.genericName) ? 0 : 1;
        const bPriority = isPriorityAllergyTerm(b.display || b.genericName) ? 0 : 1;
        if (aPriority !== bPriority) {
          return aPriority - bPriority;
        }
        return (a.display || a.genericName).localeCompare(b.display || b.genericName);
      });

      const pagedData = sortedData.slice(offset, offset + limit);
      const resolvedTotalCount = Math.max(allergyFilteredData.length, sortedData.length);
      res.json({
        ...payload,
        data: pagedData,
        pagination: {
          ...payload.pagination,
          totalCount: resolvedTotalCount,
          hasMore: offset + pagedData.length < resolvedTotalCount,
        },
      });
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
        ["Test", "Procedure", "LabSet", "ConvSet", "Misc Order"],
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
        fullConceptName: string | null;
        strength: string | null;
        form: string | null;
        unitCost: unknown;
        isActive: boolean;
        currentStock: unknown;
      }>>(
        `
          SELECT
            i.id,
            i."openmrsConceptUuid",
            i."genericName",
            i."fullConceptName",
            i."strength",
            i."form",
            i."unitCost",
            i."isActive",
            COALESCE(SUM(sl.quantity), 0) AS "currentStock"
          FROM emrflex_inventory."InventoryItem" i
          LEFT JOIN emrflex_inventory."StockLedger" sl
            ON sl."itemId" = i.id
          ${includeInactive ? "" : "WHERE i.\"isActive\" = true"}
          GROUP BY i.id, i."openmrsConceptUuid", i."genericName", i."fullConceptName", i."strength", i."form", i."unitCost", i."isActive"
          ORDER BY i."genericName" ASC
        `
      );

      const formularyItems = formularyRows.map((row) => ({
        id: row.id,
        openmrsConceptUuid: row.openmrsConceptUuid,
        genericName: row.genericName,
        fullConceptName: row.fullConceptName,
        strength: row.strength,
        form: row.form,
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

      type StockLedgerLike = {
        transactionType: string;
        quantity: unknown;
        batchNumber: string | null;
        expiryDate: Date | null;
      };

      type InventoryLot = {
        batchNumber: string;
        expiryDate: string | null;
        receivedQty: number;
        remainingQty: number;
      };

      const data: InventorySnapshotItem[] = formularyItems.map((item) => {
        const itemLedgers = (ledgersByItem.get(item.id) || []) as StockLedgerLike[];
        const receipts: InventoryLot[] = itemLedgers
          .filter((entry: StockLedgerLike) => entry.transactionType === "RECEIPT" && toNumeric(entry.quantity) > 0)
          .map((entry: StockLedgerLike) => ({
            batchNumber: entry.batchNumber || "UNSPECIFIED",
            expiryDate: entry.expiryDate ? entry.expiryDate.toISOString() : null,
            receivedQty: toNumeric(entry.quantity),
            remainingQty: toNumeric(entry.quantity),
          }))
          .sort((a: InventoryLot, b: InventoryLot) => {
            const left = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
            const right = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
            return left - right;
          });

        const totalOutgoing = itemLedgers
          .filter((entry: StockLedgerLike) => toNumeric(entry.quantity) < 0)
          .reduce((sum: number, entry: StockLedgerLike) => sum + Math.abs(toNumeric(entry.quantity)), 0);

        let remainingToAllocate = totalOutgoing;
        const allocatedLots: InventoryLot[] = receipts.map((lot: InventoryLot) => {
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
          .filter((lot: InventoryLot) => lot.receivedQty > 0)
          .map((lot: InventoryLot) => {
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
          fullConceptName: item.fullConceptName,
          strength: firstLotMeta?.strength,
          purchasePrice: firstLotMeta?.purchasePrice ?? unitCost,
          sellingPrice: firstLotMeta?.sellingPrice ?? unitCost,
          unitCost,
          isActive: item.isActive,
          currentStock,
          totalValue,
          lots,
          lotCount: lots.filter((lot: { remainingQty: number }) => lot.remainingQty > 0).length,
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

      const receipt = await prisma.$transaction(async (tx: any) => {
        const conceptDisplayName = await resolveDrugDisplayByConceptUuid(parsed.openmrsConceptUuid);
        const resolvedDisplayName = normalizeConceptLabel(conceptDisplayName || parsed.genericName || "");
        const approvedDisplayName =
          resolvedDisplayName || normalizeConceptLabel(parsed.genericName || parsed.openmrsConceptUuid || "");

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
              genericName: approvedDisplayName,
              unitCost: parsed.purchasePrice || parsed.unitCost,
              isActive: true,
            },
          });
        } else {
          inventoryItem = await tx.inventoryItem.update({
            where: { id: inventoryItem.id },
            data: {
              genericName: approvedDisplayName || inventoryItem.genericName,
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

      const adjusted = await prisma.$transaction(async (tx: any) => {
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

      const updated = await prisma.$transaction(async (tx: any) => {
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

      const oclDisplayName = await resolveDrugDisplayByConceptUuid(parsed.openmrsConceptUuid);
      const fullString = normalizeConceptLabel(oclDisplayName || parsed.genericName);
      // Persist the full approved label so Admin Config and Receive Stock keep dose/form context.
      const approvedDisplayName = fullString || normalizeConceptLabel(parsed.genericName);

      const existing = await prisma.inventoryItem.findUnique({
        where: { openmrsConceptUuid: parsed.openmrsConceptUuid },
      });

      if (existing) {
        const updated = await prisma.inventoryItem.update({
          where: { id: existing.id },
          data: {
            genericName: approvedDisplayName,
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
            fullConceptName: ('fullConceptName' in updated ? (updated as typeof updated & { fullConceptName?: string | null }).fullConceptName : null) || approvedDisplayName,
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
          genericName: approvedDisplayName,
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
          fullConceptName: ('fullConceptName' in created ? (created as typeof created & { fullConceptName?: string | null }).fullConceptName : null) || approvedDisplayName,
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
        identifierType: resolveIdentifierType(loginIdentifier),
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

        if (localUser.role === "PATIENT" && !localUser.patientId) {
          const resolvedPatientId =
            (await findPatientIdByIdentifier(loginIdentifier)) ||
            (localUser.email ? await findPatientIdByIdentifier(localUser.email) : null) ||
            (localUser.nic ? await findPatientIdByIdentifier(localUser.nic) : null) ||
            (await resolvePatientIdFromApprovedDiscrepancy({
              email: localUser.email,
              requestedByEmail: localUser.email,
              providedNic: localUser.nic,
              displayName: localUser.displayName,
            }));

          if (resolvedPatientId) {
            const prisma = getPrismaClient();
            await prisma.$executeRawUnsafe(
              `UPDATE ${USER_ACCOUNT_TABLE} SET patient_id = $2, active = true, updated_at = NOW() WHERE id = $1`,
              localUser.id,
              resolvedPatientId
            );

            const refreshedUser = await getAuthUserById(localUser.id);
            if (refreshedUser) {
              localUser = refreshedUser;
            }
          }

          if (!localUser.patientId) {
            res.status(403).json({
              error: "Your account is approved but not linked to a patient record yet. Please contact admin.",
              requiresAdminReview: true,
            });
            return;
          }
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

      await upsertPatientProfileOverride(created.uuid, {
        email: parsed.email || undefined,
        nic: parsed.nic || undefined,
        contactNumber: parsed.contactNumber || undefined,
        address: parsed.address || undefined,
        existingRegNo: parsed.existingRegNo || undefined,
        bloodGroup: parsed.bloodGroup || undefined,
        occupation: parsed.occupation || undefined,
        allergies: Array.isArray(parsed.allergies) ? parsed.allergies : [],
        familyHistory: Array.isArray(parsed.familyHistory) ? parsed.familyHistory : [],
        chronicConditions: Array.isArray(parsed.chronicConditions) ? parsed.chronicConditions : [],
        regularMeds: Array.isArray(parsed.regularMeds) ? parsed.regularMeds : [],
      });

      const authReq = req as AuthenticatedRequest;
      if (authReq.authUser?.role === "PATIENT" && authReq.authUser?.sub) {
        const prisma = getPrismaClient();
        await prisma.$executeRawUnsafe(
          `UPDATE ${USER_ACCOUNT_TABLE} SET patient_id = $2, active = true, updated_at = NOW() WHERE id = $1`,
          authReq.authUser.sub,
          created.uuid
        );
      }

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

  app.post("/api/patients", authenticateToken, requireStaffRole, createPatientHandler);
  app.post("/api/fhir/Patient", authenticateToken, requireStaffRole, createPatientHandler);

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

      const tokenPayload: AuthTokenPayload = {
        sub: userId,
        identifier,
        role: "PATIENT",
        email: parsed.email ? normalizeIdentifier(parsed.email) : identifier,
        displayName: parsed.fullName,
        patientId: patientId || null,
      };

      const token = jwt.sign(tokenPayload, getJwtSecret(), {
        expiresIn: "30m",
      });

      res.cookie("emr_token", token, {
        ...getAuthCookieOptions(req),
        maxAge: 30 * 60 * 1000,
      });

      res.status(201).json({
        success: true,
        id: userId,
        identifier,
        role: "PATIENT",
        patientId: patientId || null,
        active: true,
        user: {
          id: tokenPayload.sub,
          identifier: tokenPayload.identifier,
          email: tokenPayload.email,
          role: tokenPayload.role,
          name: tokenPayload.displayName,
          patientId: tokenPayload.patientId,
          practitionerId: null,
          active: true,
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
      const normalizedNic = normalizeNicOrPassport(parsed.nic || "");
      const normalizedEmail = normalizeIdentifier(parsed.email || "");
      const normalizedPhone = normalizePhone(parsed.phone || "");
      const normalizedFullName = normalizeComparableName(parsed.fullName);
      const normalizedDob = normalizeBirthdate(parsed.dob || "");
      const normalizedSex = parsed.sex;

      if (!normalizedNic && !normalizedEmail && !normalizedPhone) {
        res.status(400).json({ error: "Provide NIC/passport, email, or phone to link your account." });
        return;
      }

      const prisma = getPrismaClient();
      const candidates = await getPatientLinkCandidates({
        nic: normalizedNic,
        email: normalizedEmail,
        phone: normalizedPhone,
        fullName: normalizedFullName,
        dob: normalizedDob,
        sex: normalizedSex || null,
      });

      const bestCandidate = candidates[0];
      const secondCandidate = candidates[1];
      const hasPrimaryMatch = Boolean(
        bestCandidate?.matchReasons.some((reason) => reason === "NIC match" || reason === "Email match" || reason === "Phone match")
      );
      const supportiveMatchCount = bestCandidate
        ? bestCandidate.matchReasons.filter((reason) => reason === "Full name match" || reason === "DOB match" || reason === "Sex match").length
        : 0;
      const isConfidentSingleMatch = Boolean(
        bestCandidate &&
          hasPrimaryMatch &&
          supportiveMatchCount >= 1 &&
          (!secondCandidate || bestCandidate.score - secondCandidate.score >= 2)
      );

      if (!isConfidentSingleMatch || !bestCandidate) {
        const candidatePatientId = bestCandidate?.patientId || null;
        await prisma.$executeRawUnsafe(
          `
            INSERT INTO ${DISCREPANCY_TABLE}
              (id, type, status, reason, email, provided_nic, patient_id, requested_by_user_id, requested_by_email, created_at, updated_at)
            VALUES
              ($1, 'LOGIN_VERIFY', 'PENDING', $2, $3, $4, $5, $6, $7, NOW(), NOW())
          `,
          randomUUID(),
          "Identity mismatch during patient self-link. Awaiting admin-assisted linking.",
          normalizedEmail,
          normalizedNic,
          candidatePatientId,
          authUser.sub,
          authUser.email || authUser.identifier || null
        );

        res.status(202).json({
          message: "Your details are queued for admin review. You can sign in while verification is in progress.",
          requiresAdminReview: true,
        });
        return;
      }

      const patientId = bestCandidate.patientId;

      await prisma.$executeRawUnsafe(
        `UPDATE ${USER_ACCOUNT_TABLE} SET patient_id = $2, active = true, updated_at = NOW() WHERE id = $1`,
        authUser.sub,
        patientId
      );

      const tokenPayload: AuthTokenPayload = {
        sub: authUser.sub,
        identifier: authUser.identifier,
        role: "PATIENT",
        email: authUser.email || authUser.identifier,
        displayName: authUser.displayName || authUser.identifier,
        patientId,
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

  app.get("/api/admin/patient-users", authenticateToken, requireAdminRole, async (_req, res) => {
    try {
      const prisma = getPrismaClient();
      const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          SELECT id, identifier, email, nic, role, display_name, patient_id, active, last_login_at
          FROM ${USER_ACCOUNT_TABLE}
          WHERE role = 'PATIENT'
          ORDER BY display_name ASC NULLS LAST, identifier ASC
        `
      );

      res.json(
        rows.map((row) => ({
          id: String(row.id || ""),
          identifier: String(row.identifier || ""),
          email: row.email ? String(row.email) : "",
          nic: row.nic ? String(row.nic) : "",
          role: "PATIENT",
          name: String(row.display_name || row.identifier || "Patient"),
          patientId: row.patient_id ? String(row.patient_id) : undefined,
          active: row.active !== false,
          lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
        }))
      );
    } catch (error) {
      logger.error("Failed to list patient users", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/admin/patient-users/:id/access", authenticateToken, requireAdminRole, validateUuidParam("id"), async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = StaffAccessPatchSchema.parse(req.body || {});
      if (parsed.active === false && !parsed.reason) {
        res.status(400).json({ error: "A reason is required to restrict patient access." });
        return;
      }

      const userId = req.params.id as string;
      const prisma = getPrismaClient();

      const updatedRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `
          UPDATE ${USER_ACCOUNT_TABLE}
          SET active = $2, updated_at = NOW()
          WHERE id = $1 AND role = 'PATIENT'
          RETURNING id, identifier, email, nic, display_name, patient_id, active, last_login_at
        `,
        userId,
        parsed.active
      );

      if (!updatedRows[0]) {
        res.status(404).json({ error: "Patient user not found." });
        return;
      }

      await prisma.$executeRawUnsafe(
        `INSERT INTO ${AUTH_SCHEMA}.auditlog (id, entitytype, entityid, action, reason, actoruserid, actoremail, metadata, createdat)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())`,
        randomUUID(),
        "PATIENT_USER",
        userId,
        parsed.active ? "PATIENT_ACCESS_GRANTED" : "PATIENT_ACCESS_RESTRICTED",
        parsed.reason || "Access state updated",
        req.authUser?.sub || null,
        req.authUser?.email || null,
        JSON.stringify({ active: parsed.active })
      ).catch(() => undefined);

      const row = updatedRows[0];
      res.json({
        id: String(row.id || ""),
        identifier: String(row.identifier || ""),
        email: row.email ? String(row.email) : "",
        nic: row.nic ? String(row.nic) : "",
        role: "PATIENT",
        name: String(row.display_name || row.identifier || "Patient"),
        patientId: row.patient_id ? String(row.patient_id) : undefined,
        active: row.active !== false,
        lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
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

      logger.error("Failed to update patient access", error);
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

      const enrichedRows = await Promise.all(
        rows.map(async (row) => {
          const requestedByUserId = row.requested_by_user_id ? String(row.requested_by_user_id) : undefined;
          let accountSignals: { fullName?: string | null; email?: string | null; nic?: string | null; phone?: string | null } = {};

          if (requestedByUserId) {
            const accountRows = await prisma.$queryRawUnsafe<Array<{ display_name: string | null; email: string | null; nic: string | null; phone: string | null }>>(
              `SELECT display_name, email, nic, phone FROM ${USER_ACCOUNT_TABLE} WHERE id = $1 LIMIT 1`,
              requestedByUserId
            );
            if (accountRows[0]) {
              accountSignals = {
                fullName: accountRows[0].display_name,
                email: accountRows[0].email,
                nic: accountRows[0].nic,
                phone: accountRows[0].phone,
              };
            }
          }

          const candidates = await getPatientLinkCandidates({
            nic: String(row.provided_nic || accountSignals.nic || ""),
            email: String(row.email || row.requested_by_email || accountSignals.email || ""),
            phone: String(accountSignals.phone || ""),
            fullName: String(accountSignals.fullName || ""),
            dob: null,
            sex: null,
          });

          return {
            id: String(row.id || ""),
            type: String(row.type || "REGISTER"),
            status: String(row.status || "PENDING"),
            reason: String(row.reason || ""),
            email: row.email ? String(row.email) : undefined,
            providedNic: row.provided_nic ? String(row.provided_nic) : undefined,
            patientId: row.patient_id ? String(row.patient_id) : undefined,
            requestedByUserId,
            requestedByEmail: row.requested_by_email ? String(row.requested_by_email) : undefined,
            reviewNote: row.review_note ? String(row.review_note) : undefined,
            reviewedByUserId: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : undefined,
            reviewedByEmail: row.reviewed_by_email ? String(row.reviewed_by_email) : undefined,
            reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
            grantAccess: typeof row.grant_access === "boolean" ? row.grant_access : undefined,
            createdAt: String(row.created_at || new Date().toISOString()),
            updatedAt: String(row.updated_at || new Date().toISOString()),
            candidateMatches: candidates.slice(0, 3),
          };
        })
      );

      res.json(enrichedRows);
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
      const approvalWarnings: string[] = [];

      if (parsed.status === "APPROVED" && parsed.grantAccess) {
        let resolvedPatientId = parsed.patientId ? String(parsed.patientId).trim() : (row.patient_id ? String(row.patient_id) : null);
        try {
          if (resolvedPatientId) {
            await prisma.$executeRawUnsafe(
              `UPDATE ${DISCREPANCY_TABLE} SET patient_id = $2, updated_at = NOW() WHERE id = $1`,
              requestId,
              resolvedPatientId
            ).catch(() => undefined);
          }

          if (!resolvedPatientId) {
            resolvedPatientId = await resolvePatientIdForApprovedAccess({
              providedNic: row.provided_nic ? String(row.provided_nic) : null,
              email: row.email ? String(row.email) : null,
              requestedByEmail: row.requested_by_email ? String(row.requested_by_email) : null,
            });

            if (resolvedPatientId) {
              await prisma.$executeRawUnsafe(
                `UPDATE ${DISCREPANCY_TABLE} SET patient_id = $2, updated_at = NOW() WHERE id = $1`,
                requestId,
                resolvedPatientId
              ).catch(() => undefined);
            }
          }

          const targetUserIds = new Set<string>();
          if (row.requested_by_user_id) {
            targetUserIds.add(String(row.requested_by_user_id));
          }

          const emailsToMatch = [row.email, row.requested_by_email]
            .map((value) => normalizeIdentifier(String(value || "")))
            .filter((value): value is string => value.length > 0);

          for (const email of emailsToMatch) {
            const matchedUsers = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
              `SELECT id FROM ${USER_ACCOUNT_TABLE} WHERE lower(email) = lower($1) LIMIT 25`,
              email
            );
            for (const user of matchedUsers) {
              if (user?.id) {
                targetUserIds.add(String(user.id));
              }
            }
          }

          const nicToMatch = normalizeNicOrPassport(String(row.provided_nic || ""));
          if (nicToMatch) {
            const matchedUsers = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
              `
                SELECT id FROM ${USER_ACCOUNT_TABLE}
                WHERE lower(COALESCE(nic, '')) = lower($1)
                   OR lower(identifier) = lower($1)
                LIMIT 25
              `,
              nicToMatch
            );
            for (const user of matchedUsers) {
              if (user?.id) {
                targetUserIds.add(String(user.id));
              }
            }
          }

          if (targetUserIds.size === 0) {
            approvalWarnings.push("Approved, but no matching user account was found to activate.");
          }

          for (const userId of targetUserIds) {
            await prisma.$executeRawUnsafe(
              `
                UPDATE ${USER_ACCOUNT_TABLE}
                SET active = true,
                    patient_id = COALESCE($2, patient_id),
                    updated_at = NOW()
                WHERE id = $1
              `,
              userId,
              resolvedPatientId
            );
          }

          if (!resolvedPatientId) {
            approvalWarnings.push("Approved without linked patient record. User can log in but may need profile linking.");
          }
        } catch (approvalError) {
          logger.error("Discrepancy approval post-processing failed", approvalError);
          approvalWarnings.push("Approved, but user activation/profile linking encountered an internal error.");
        }
      }

      res.json({
        id: String(row.id || ""),
        type: String(row.type || "REGISTER"),
        status: String(row.status || "PENDING"),
        reason: String(row.reason || ""),
        email: row.email ? String(row.email) : undefined,
        providedNic: row.provided_nic ? String(row.provided_nic) : undefined,
        patientId: parsed.patientId ? String(parsed.patientId) : (row.patient_id ? String(row.patient_id) : undefined),
        requestedByUserId: row.requested_by_user_id ? String(row.requested_by_user_id) : undefined,
        requestedByEmail: row.requested_by_email ? String(row.requested_by_email) : undefined,
        reviewNote: row.review_note ? String(row.review_note) : undefined,
        reviewedByUserId: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : undefined,
        reviewedByEmail: row.reviewed_by_email ? String(row.reviewed_by_email) : undefined,
        reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
        grantAccess: typeof row.grant_access === "boolean" ? row.grant_access : undefined,
        createdAt: String(row.created_at || new Date().toISOString()),
        updatedAt: String(row.updated_at || new Date().toISOString()),
        warnings: approvalWarnings.length > 0 ? approvalWarnings : undefined,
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
      const hydrated = await hydrateAdminCatalogFallbacks(config as unknown as Record<string, unknown>);
      res.json(hydrated);
    } catch (error) {
      logger.error("Failed to fetch admin config", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/portal/config", authenticateToken, async (_req, res) => {
    try {
      const config = await getSetting("admin_config", DEFAULT_ADMIN_CONFIG);
      const sanitizedConfig = await hydrateAdminCatalogFallbacks(config as unknown as Record<string, unknown>);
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

  const normalizeMedicationKey = (value: string) =>
    normalizeMedicationLookupKey(value, (label) => stripDrugDescriptors(normalizeConceptLabel(label)));

  app.get("/api/fhir/Patient/check-nic/:nic", authenticateToken, requireStaffRole, async (req, res) => {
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

  app.get("/api/fhir/Patient/by-nic/:nic", authenticateToken, requireStaffRole, async (req, res) => {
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

      const hydrated = (await applyPatientProfileOverrides([matched[0]]))[0] || matched[0];
      res.json(hydrated);
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      logger.error("Patient by NIC lookup failed", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/Patient/by-identity", authenticateToken, requireStaffRole, async (req, res) => {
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

  registerAppointmentRoutes(app, {
    authenticateToken,
    requireStaffRole,
    validateUuidParam,
    getRequestAuthUser,
    requirePatientLinkForPatientRole,
    loadStoredAppointments,
    saveStoredAppointments,
    firstStringValue,
    toNumeric,
    toAppStatus,
    appStatusToFhirStatus,
    buildStartAt,
    getSetting,
    defaultAdminConfig: DEFAULT_ADMIN_CONFIG as unknown as Record<string, unknown>,
    toBoundedNumber,
  });

  registerEncounterRoutes(app, {
    authenticateToken,
    requireStaffRole,
    validateUuidParam,
    encounterSchema: EncounterSchema,
    encounterPatchSchema: EncounterPatchSchema,
    validateEncounterPrescriptionDurations,
    getRequestAuthUser,
    requirePatientLinkForPatientRole,
    loadStoredEncounters,
    saveStoredEncounters,
    firstStringValue,
    toNumeric,
    isUuid,
  });

  registerMedicationInventoryRoutes(app, {
    authenticateToken,
    requireStaffRole,
    medicationActivityStoreKey: MEDICATION_ACTIVITY_STORE_KEY,
    getSetting,
    setSetting,
    loadStoredMedicationInventory,
    saveStoredMedicationInventory,
    appendMedicationActivity,
    firstStringValue,
    toNumeric,
    isUuid,
    normalizeMedicationKey,
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist"), { index: false }));
    app.get(/.*/, (req, res) => {
      const requestPath = req.path || "/";
      const pathSegments = requestPath.split("/").filter(Boolean);
      const looksLikeApiRequest = requestPath.startsWith("/api/");
      const looksLikeFileRequest = pathSegments.some((segment) => segment.includes("."));

      if (looksLikeApiRequest || looksLikeFileRequest) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }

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
