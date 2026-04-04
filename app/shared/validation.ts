import { z } from "zod";
import {
  deriveSriLankanDobAndGenderFromNic,
  isValidSriLankanNicOrPassport,
  normalizeNicOrPassport,
} from "./patientIdentity";

const MAX_FINANCIAL_LKR = 100000;

const OPTIONAL_STRING = z.string().trim().optional();
const OPTIONAL_EMAIL = z
  .union([z.string(), z.undefined(), z.null()])
  .transform((value) => (typeof value === "string" ? value.trim().toLowerCase() : undefined))
  .refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "Invalid email format");

const normalizeSriLankanPhone = (raw: string): string | null => {
  const digits = raw.replace(/\D/g, "");

  if (/^07\d{8}$/.test(digits)) {
    return `+94${digits.slice(1)}`;
  }

  if (/^94\d{9}$/.test(digits)) {
    return `+${digits}`;
  }

  return null;
};

const optionalSlNicOrPassportSchema = z
  .union([z.string(), z.undefined(), z.null()])
  .transform((value) => {
    const normalized = typeof value === "string" ? normalizeNicOrPassport(value) : "";
    return normalized || undefined;
  })
  .refine((value) => !value || isValidSriLankanNicOrPassport(value), "Invalid NIC or passport format");

const slPhoneSchema = z
  .string()
  .trim()
  .min(1, "contactNumber is required")
  .transform((value) => normalizeSriLankanPhone(value))
  .refine((value): value is string => typeof value === "string", "Invalid Sri Lankan phone number")
  .transform((value) => value as string);

const notFutureDateString = (fieldName: string) =>
  z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(new Date(value).getTime()), `${fieldName} must be a valid date`)
    .refine((value) => new Date(value) <= new Date(), `${fieldName} cannot be in the future`);

/**
 * Enhanced numeric field preprocessor with:
 * - Regex validation before coercion
 * - Proper handling of NaN and Infinity
 * - Trimming and blank string handling
 */
const optionalNumericField = (fieldName: string, min: number, max: number) =>
  z.preprocess(
    (value) => {
      // Handle undefined/null/empty
      if (value === undefined || value === null || value === "") {
        return undefined;
      }

      // Convert to string and trim
      const str = String(value).trim();
      if (str === "") {
        return undefined;
      }

      // Validate format: integer or decimal, optional leading sign
      // This ensures we catch "NaN", "Infinity", "abc", etc before Number()
      if (!/^-?\d+(\.\d+)?$/.test(str)) {
        return value; // Return as-is to trigger Zod validation error with context
      }

      const parsed = Number(str);

      // Double-check it's a valid finite number (prevents NaN, Infinity edge cases)
      if (!Number.isFinite(parsed)) {
        return value; // Trigger error
      }

      return parsed;
    },
    z
      .number({ message: `${fieldName} must be a number` })
      .min(min, `${fieldName} must be at least ${min}`)
      .max(max, `${fieldName} must be at most ${max}`)
      .optional()
  );

/**
 * Vital Signs Schema
 * Validates all 8 vital parameters with appropriate ranges
 */
export const VitalsSchema = z.object({
  height: optionalNumericField("height", 50, 250), // cm
  weight: optionalNumericField("weight", 1, 500), // kg
  systolicBP: optionalNumericField("systolicBP", 50, 250), // mmHg
  diastolicBP: optionalNumericField("diastolicBP", 30, 150), // mmHg
  heartRate: optionalNumericField("heartRate", 30, 200), // bpm
  temp: optionalNumericField("temp", 35, 42), // Celsius (frontend key)
  temperature: optionalNumericField("temperature", 35, 42), // Celsius
  spo2: optionalNumericField("spo2", 0, 100), // percent
  respiratoryRate: optionalNumericField("respiratoryRate", 5, 60), // breaths/min
}).passthrough();

/**
 * Medication Prescription Schema
 * Validates prescription details with proper dosage and quantity handling
 */
export const PrescriptionSchema = z.object({
  prescriptionId: z.string().optional(),
  medicationCode: z.string().min(1, "Medication code required"),
  dosageValue: optionalNumericField("dosageValue", 0.1, 10000),
  dosageFrequency: z.string().optional(),
  dosageUnit: z.string().optional(),
  duration: z.number().positive().optional(),
  durationUnit: z.string().optional(),
  quantityValue: optionalNumericField("quantityValue", 0.1, 10000)
    .refine(v => v !== undefined, "Quantity is required"),
  inventoryId: z.string().min(1, "Inventory ID required"),
  patientId: z.string().min(1, "Patient ID required"),
  encounterId: z.string().min(1, "Encounter ID required"),
}).passthrough();

/**
 * Patient Registration Schema
 * Validates patient demographics with NIC sanitization
 */
export const PatientSchema = z.object({
  id: OPTIONAL_STRING,
  fullName: z.string()
    .trim()
    .min(1, "fullName is required")
    .min(3, "fullName must be at least 3 characters")
    .max(100, "fullName must be at most 100 characters"),
  title: OPTIONAL_STRING,
  email: OPTIONAL_EMAIL,
  nic: optionalSlNicOrPassportSchema,
  dob: notFutureDateString("dob"),
  sex: z.enum(["Male", "Female"]).optional(),
  contactNumber: slPhoneSchema,
  address: OPTIONAL_STRING,
  patientNumber: OPTIONAL_STRING,
  existingRegNo: OPTIONAL_STRING,
  bloodGroup: OPTIONAL_STRING,
  occupation: OPTIONAL_STRING,
  allergies: z.array(z.string()).optional(),
  familyHistory: z.array(z.string()).optional(),
  chronicConditions: z.array(z.string()).optional(),
  regularMeds: z.array(z.unknown()).optional(),
}).passthrough().superRefine((patient, ctx) => {
  if (!patient.nic) {
    return;
  }

  const derived = deriveSriLankanDobAndGenderFromNic(patient.nic);
  if (!derived) {
    return;
  }

  if (patient.dob && patient.dob !== derived.dateOfBirth) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dob"],
      message: `Date of birth does not match NIC (${derived.dateOfBirth}).`,
    });
  }

  if (patient.sex && patient.sex !== derived.gender) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["sex"],
      message: `Gender does not match NIC (${derived.gender}).`,
    });
  }
});


// Manual patch schema: all fields optional, no .partial() on superRefined schema
export const PatientPatchSchema = z.object({
  id: OPTIONAL_STRING,
  fullName: OPTIONAL_STRING,
  title: OPTIONAL_STRING,
  sex: OPTIONAL_STRING,
  dob: notFutureDateString("dob").optional(),
  nic: optionalSlNicOrPassportSchema,
  email: OPTIONAL_STRING,
  contactNumber: slPhoneSchema.optional(),
  address: OPTIONAL_STRING,
  bloodGroup: OPTIONAL_STRING,
  occupation: OPTIONAL_STRING,
  allergies: z.array(z.string()).optional(),
  familyHistory: z.array(z.string()).optional(),
  chronicConditions: z.array(z.string()).optional(),
  regularMeds: z.array(z.unknown()).optional(),
}).passthrough();

export const EncounterSchema = z.object({
  id: OPTIONAL_STRING,
  patientId: z.string().trim().min(1, "patientId is required"),
  version: z.number().int().positive().optional(),
  date: z.string().trim().optional(),
  visitType: OPTIONAL_STRING,
  status: OPTIONAL_STRING,
  assignedDoctorName: OPTIONAL_STRING,
  queueNumber: optionalNumericField("queueNumber", 1, 10000),
  doctorCharge: optionalNumericField("doctorCharge", 0, MAX_FINANCIAL_LKR),
  noteForNurse: OPTIONAL_STRING,
  vitals: VitalsSchema.optional(),
  investigationResults: z.array(
    z.object({
      testName: z.string().trim().min(1, "testName is required"),
      groupName: z.string().trim().optional(),
      value: z.string().trim().min(1, "value is required").max(120, "value is too long").optional(),
      unit: z.string().trim().max(30, "unit is too long").optional(),
      referenceRange: z.string().trim().max(120, "referenceRange is too long").optional(),
      isAbnormal: z.boolean().optional(),
      date: z.string().trim().optional(),
    }).passthrough()
  ).optional(),
  mentalHealth: z
    .object({
      assessments: z.array(z.record(z.string(), z.unknown())).optional(),
    })
    .passthrough()
    .optional(),
}).passthrough();

export const EncounterPatchSchema = EncounterSchema.partial().extend({
  patientId: z.string().trim().min(1).optional(),
});

/**
 * Medication Inventory Schema
 * Validates medication catalog entries with strength format and expiry validation
 */
export const MedicationInventorySchema = z.object({
  id: OPTIONAL_STRING,
  name: OPTIONAL_STRING,
  medicationCode: z.string().min(1, "Medication code required"),
  form: z.string().min(1, "Form required"),
  
  strength: z.string()
    .trim()
    .regex(
      /^(\d+(?:\.\d+)?)\s*(mg|g|mcg|IU|mL|%|units)$/i,
      "Strength must be number + unit (e.g., 500mg, 10mcg, 2.5mL)"
    ),
  
  quantityOnHand: optionalNumericField("quantityOnHand", 1, 1000000),
  
  expiryDate: z.string()
    .refine(
      (date) => {
        try {
          return new Date(date) > new Date();
        } catch {
          return false;
        }
      },
      "Expiry date must be in the future"
    ),
  
  brand: z.string().optional(),
  purchasePrice: optionalNumericField("purchasePrice", 0, MAX_FINANCIAL_LKR),
  sellingPrice: optionalNumericField("sellingPrice", 0, MAX_FINANCIAL_LKR),
}).passthrough();

export const MedicationInventorySyncItemSchema = z
  .object({
    id: OPTIONAL_STRING,
    name: OPTIONAL_STRING,
    medicationCode: OPTIONAL_STRING,
    form: z.string().trim().min(1, "form is required"),
    strength: z.string().trim().min(1, "strength is required"),
    stockQuantity: optionalNumericField("stockQuantity", 0, 1000000),
    quantityOnHand: optionalNumericField("quantityOnHand", 0, 1000000),
    purchasePrice: optionalNumericField("purchasePrice", 0, MAX_FINANCIAL_LKR),
    sellingPrice: optionalNumericField("sellingPrice", 0, MAX_FINANCIAL_LKR),
    expiryDate: z
      .string()
      .trim()
      .refine((value) => !Number.isNaN(new Date(value).getTime()), "expiryDate must be a valid date"),
    brand: OPTIONAL_STRING,
    unit: OPTIONAL_STRING,
  })
  .passthrough()
  .refine(
    (item) => !!(item.name?.trim() || item.medicationCode?.trim()),
    "Either name or medicationCode is required"
  );

export const MedicationInventorySyncSchema = z.array(MedicationInventorySyncItemSchema);

/**
 * Environment Variable Validation
 * Ensures required config is present at startup
 */
export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).optional().default('development'),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(10, "JWT_SECRET must be at least 10 characters"),
  PORT: z.string().optional().default('3000'),
});
