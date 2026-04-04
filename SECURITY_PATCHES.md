/**
 * SECURITY PATCHES FOR EMR SYSTEM
 * Apply these changes to fix critical vulnerabilities
 */

// ============================================
// PATCH #1: Fix OPENMRS Credential Defaults
// ============================================
// File: server.ts (lines 75-76)
// BEFORE:
// const OPENMRS_API_USERNAME = process.env.OPENMRS_API_USERNAME || "admin";
// const OPENMRS_API_PASSWORD = process.env.OPENMRS_API_PASSWORD || "";

// AFTER (Update to use env-config):
// At top of server.ts, add:
import { getEnvConfig } from "./lib/env-config";
const envConfig = getEnvConfig(); // Throws error if missing

// Then replace credential lines with:
const OPENMRS_API_USERNAME = envConfig.OPENMRS_API_USERNAME;
const OPENMRS_API_PASSWORD = envConfig.OPENMRS_API_PASSWORD;

// ============================================
// PATCH #2: Add CSRF Protection
// ============================================
// File: server.ts (after express setup)
import csurf from 'csurf';
import cookieParser from 'cookie-parser';

// Must be after cookie-parser
app.use(cookieParser());
app.use(csurf({ cookie: true }));

// Add endpoint to get CSRF token:
app.get("/api/csrf-token", (req: express.Request, res: express.Response) => {
  res.json({ token: req.csrfToken() });
});

// Add to validation middleware:
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof Error && err.code === 'EBADCSRFTOKEN') {
    res.status(403).json({ error: "CSRF token invalid or missing" });
  } else {
    next(err);
  }
});

// Apply to all POST/PATCH/DELETE endpoints:
app.post("/api/inventory/receipt", 
  authenticateToken, 
  csurf({ cookie: true }),  // ← Add CSRF validation
  postInventoryReceiptHandler
);

// ============================================
// PATCH #3: Fix SQL Injection in Regex Queries
// ============================================
// File: server.ts, queryConceptsFromPostgres function
// BEFORE:
// OR REGEXP_REPLACE(LOWER(cn.name), '[^a-z0-9]+', '', 'g') ILIKE $5

// AFTER: Escape the regex pattern
const searchTermCondensed = searchTerm
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "");

// Use parameterized query (already using $5, just escape the pattern):
const escapedPattern = searchTermCondensed
  .replace(/\\/g, "\\\\")  // Escape backslash first
  .replace(/'/g, "''")      // Escape single quotes
  .replace(/"/g, '""');     // Escape double quotes

// OR better: Whitelist acceptable characters
if (!/^[a-z0-9]+$/.test(searchTermCondensed)) {
  return res.status(400).json({ error: "Search term contains invalid characters" });
}

// ============================================
// PATCH #4: Add HTTPS Enforcement
// ============================================
// File: server.ts (after middleware setup)

const router = express.Router();

if (process.env.NODE_ENV === "production") {
  // Redirect HTTP to HTTPS
  router.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const proto = req.header("x-forwarded-proto"); // Set by reverse proxy
    if (proto && proto !== "https") {
      const host = req.header("host");
      return res.redirect(301, `https://${host}${req.originalUrl}`);
    }
    next();
  });
  
  // Add HSTS header (strict transport security)
  router.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    next();
  });
}

app.use(router);

// ============================================
// PATCH #5: Fix Audit Log Failure Handling
// ============================================
// File: server.ts, auditLogger middleware (around line 1890)

// BEFORE:
// void auditLog.create({...}).catch((error) => {
//   logger.warn("Audit log write failed", {...});
// });

// AFTER: Escalate to ERROR in production
async function logAuditSafely(
  operation: string, 
  resourceType: string, 
  details: unknown, 
  authUser: AuthTokenPayload | undefined
) {
  const maxRetries = 3;
  let lastError: unknown;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await getPrismaClient().auditLog.create({
        data: {
          operation,
          resourceType,
          details: JSON.stringify(details),
          userId: authUser?.sub,
          userEmail: authUser?.email,
          createdAt: new Date(),
        },
      });
      return; // Success
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        // Exponential backoff
        await new Promise(resolve => 
          setTimeout(resolve, 100 * Math.pow(2, attempt - 1))
        );
      }
    }
  }
  
  // All retries failed
  logger.error("CRITICAL: Audit log write failed after retries", lastError, {
    userId: authUser?.sub,
    operation,
    resourceType,
  });
  
  // Alert operations team
  if (process.env.NODE_ENV === "production") {
    // TODO: Send alert to PagerDuty/Slack/monitoring service
    console.error("🚨 ALERT: Audit logging failure - manual intervention required");
  }
  
  // Fail the operation in production
  if (process.env.NODE_ENV === "production") {
    throw new Error("Audit logging unavailable - operation rejected");
  }
}

// ============================================
// PATCH #6: Add Rate Limiting to Read Operations
// ============================================
// File: server.ts

import rateLimit from "express-rate-limit";

const readLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: (req) => {
    // Higher limits for admins
    const authUser = (req as AuthenticatedRequest).authUser;
    const isAdmin = authUser?.role === "ADMIN";
    return isAdmin ? 1000 : 500; // 500 requests per 15 min for users, 1000 for admins
  },
  message: "Too many requests, please try again later",
  standardHeaders: true, // Return info in `RateLimit-*` headers
  legacyHeaders: false, // Disable X-RateLimit-* headers
  keyGenerator: (req) => {
    return (req as AuthenticatedRequest).authUser?.identifier || req.ip;
  },
  skip: (req) => {
    // Skip rate limiting for health checks
    return req.path === "/health";
  },
});

// Apply to all GET endpoints
app.get("/api/patients", authenticateToken, readLimiter, listPatientsHandler);
app.get("/api/formulary", authenticateToken, readLimiter, getDrugSearchHandler);
app.get("/api/openmrs/concepts/diagnoses/search", readLimiter, getOpenmrsDiagnosesSearchHandler);
app.get("/api/openmrs/concepts/allergies/search", readLimiter, getOpenmrsAllergiesSearchHandler);
app.get("/api/openmrs/concepts/tests/search", readLimiter, getOpenmrsTestsSearchHandler);

// ============================================
// PATCH #7: Validate Date of Birth
// ============================================
// File: shared/validation.ts

// BEFORE:
// dob: z.string().optional(),

// AFTER:
const notFutureDateString = (fieldName: string) =>
  z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(new Date(value).getTime()), 
      `${fieldName} must be a valid date`
    )
    .refine(
      (value) => new Date(value) <= new Date(), 
      `${fieldName} cannot be in the future`
    );

// In PatientSchema:
dob: notFutureDateString("Date of birth").optional(),

// ============================================
// PATCH #8: Add Queue Number Validation
// ============================================
// File: server.ts, appointment handlers

const MAX_QUEUE_SIZE = 999; // Prevent overflow

// In validation:
if (queueNumber > MAX_QUEUE_SIZE) {
  return res.status(400).json({ 
    error: `Queue number cannot exceed ${MAX_QUEUE_SIZE}` 
  });
}

// Prevent queue date in past
if (new Date(queueDate) < new Date()) {
  return res.status(400).json({ 
    error: "Queue date cannot be in the past" 
  });
}

// ============================================
// DEPLOYMENT CHECKLIST
// ============================================
// 1. Test all patches in development environment
// 2. Generate new JWT_SECRET
// 3. Rotate OPENMRS_API_PASSWORD
// 4. Update CORS_ORIGIN with production domains
// 5. Set NODE_ENV="production"
// 6. Run full test suite
// 7. Deploy to staging, test for 24 hours
// 8. Deploy to production
// 9. Monitor audit logs for errors
// 10. Set up alerts for security events
