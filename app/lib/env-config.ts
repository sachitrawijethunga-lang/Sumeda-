import { z } from "zod";

/**
 * Environment variable schema with strict validation
 * Throws error on startup if required variables missing
 */
const EnvSchema = z.object({
  // Database
  DATABASE_URL: z.string().url().describe("PostgreSQL connection string"),
  
  // JWT & Authentication
  JWT_SECRET: z.string().min(32).describe("JWT signing secret (min 32 chars)"),
  AUTH_STRATEGY: z.enum(["openmrs-standard", "legacy-local", "hybrid"]).default("hybrid"),
  ENABLE_LEGACY_AUTH: z
    .string()
    .transform((v) => v === "true")
    .default(() => false),
  
  // OpenMRS Integration (REQUIRED - no defaults to avoid fallback to "admin")
  OPENMRS_URL: z.string().url().default("http://openmrs:8080/openmrs"),
  OPENMRS_API_USERNAME: z.string().min(1).describe("OpenMRS API username (required)"),
  OPENMRS_API_PASSWORD: z.string().min(1).describe("OpenMRS API password (required)"),
  
  // CORS
  CORS_ORIGIN: z
    .string()
    .transform((s) => s.split(",").map((a) => a.trim()).filter(Boolean))
    .default(() => ["http://localhost:5173", "http://localhost:3000"]),
  
  // Node Environment
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  
  // Patient Discovery
  OPENMRS_PATIENT_DISCOVERY_TOKENS: z.string().optional(),
  OPENMRS_PATIENT_DISCOVERY_LIMIT: z.string().transform(Number).default(() => 100),
  OPENMRS_PATIENT_DISCOVERY_CONCURRENCY: z.string().transform(Number).default(() => 10),
  OPENMRS_PATIENT_DISCOVERY_CACHE_MS: z.string().transform(Number).default(() => 60000),
  
  // Formulary
  OPENMRS_FORMULARY_FALLBACK_MAX_PAGES: z.string().transform(Number).default(() => 30),
  
  // Creator user ID for seeding
  OPENMRS_CREATOR_USER_ID: z.string().transform(Number).default(() => 1),
});

export type EnvConfig = z.infer<typeof EnvSchema>;

/**
 * Validate and return environment configuration
 * Throws descriptive error if validation fails
 */
export function loadEnvConfig(): EnvConfig {
  const result = EnvSchema.safeParse(process.env);
  
  if (!result.success) {
    const errors = result.error.issues
      .map(err => `  ${err.path.join(".")}: ${err.message}`)
      .join("\n");
    
    throw new Error(
      `\n❌ Invalid or missing environment variables:\n${errors}\n\n` +
      `See .env.example for required configuration.`
    );
  }
  
  // Additional validation for production
  if (result.data.NODE_ENV === "production") {
    if (!process.env.CORS_ORIGIN) {
      throw new Error("CORS_ORIGIN is required in production");
    }
    if (result.data.JWT_SECRET === process.env.JWT_SECRET && 
        process.env.JWT_SECRET?.includes("replace-with-strong")) {
      throw new Error("JWT_SECRET is still placeholder in production!");
    }
  }
  
  return result.data;
}

// Singleton instance
let cachedConfig: EnvConfig | null = null;

export function getEnvConfig(): EnvConfig {
  if (!cachedConfig) {
    cachedConfig = loadEnvConfig();
  }
  return cachedConfig;
}
