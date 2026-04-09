import { randomUUID } from "crypto";
import express from "express";
import { ZodError, z } from "zod";
import { logger } from "../logger.ts";

type RequestWithAuth = express.Request & {
  authUser?: {
    role?: string | null;
    patientId?: string | null;
  };
};

type RouteDeps = {
  authenticateToken: express.RequestHandler;
  requireStaffRole: express.RequestHandler;
  validateUuidParam: (name: string) => express.RequestHandler;
  encounterSchema: z.ZodTypeAny;
  encounterPatchSchema: z.ZodTypeAny;
  validateEncounterPrescriptionDurations: (prescriptions: unknown) => string | null;
  getRequestAuthUser: (req: express.Request) => { role?: string | null } | undefined;
  requirePatientLinkForPatientRole: (req: express.Request, res: express.Response) => string | null;
  loadStoredEncounters: () => Promise<Record<string, unknown>[]>;
  saveStoredEncounters: (rows: Record<string, unknown>[]) => Promise<void>;
  firstStringValue: (value: unknown) => string;
  toNumeric: (value: unknown) => number;
  isUuid: (value: string) => boolean;
};

export const registerEncounterRoutes = (app: express.Express, deps: RouteDeps) => {
  const {
    authenticateToken,
    requireStaffRole,
    validateUuidParam,
    encounterSchema,
    encounterPatchSchema,
    validateEncounterPrescriptionDurations,
    getRequestAuthUser,
    requirePatientLinkForPatientRole,
    loadStoredEncounters,
    saveStoredEncounters,
    firstStringValue,
    toNumeric,
    isUuid,
  } = deps;

  app.get("/api/fhir/Encounter", authenticateToken, async (req, res) => {
    try {
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const rows = await loadStoredEncounters();
      const scopedRows =
        authUser?.role === "PATIENT" && patientScopedId
          ? rows.filter((row) => firstStringValue(row.patientId) === patientScopedId)
          : rows;
      const sorted = rows.sort((a, b) => {
        const left = new Date(firstStringValue(a.date)).getTime();
        const right = new Date(firstStringValue(b.date)).getTime();
        return right - left;
      });
      if (scopedRows !== rows) {
        scopedRows.sort((a, b) => {
          const left = new Date(firstStringValue(a.date)).getTime();
          const right = new Date(firstStringValue(b.date)).getTime();
          return right - left;
        });
        res.json(scopedRows);
        return;
      }
      res.json(sorted);
    } catch (error) {
      logger.error("Failed to list encounters", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/fhir/Encounter", authenticateToken, requireStaffRole, async (req, res) => {
    try {
      const prescriptionValidationError = validateEncounterPrescriptionDurations((req.body || {}).prescriptions);
      if (prescriptionValidationError) {
        res.status(400).json({ error: prescriptionValidationError });
        return;
      }

      const parsed = encounterSchema.parse(req.body || {}) as Record<string, unknown>;
      const parsedId = firstStringValue(parsed.id);
      const encounterId = isUuid(parsedId) ? parsedId : randomUUID();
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

  app.patch("/api/fhir/Encounter/:id", authenticateToken, validateUuidParam("id"), async (req: RequestWithAuth, res) => {
    try {
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const encounterId = req.params.id as string;
      const prescriptionValidationError = validateEncounterPrescriptionDurations((req.body || {}).prescriptions);
      if (prescriptionValidationError) {
        res.status(400).json({ error: prescriptionValidationError });
        return;
      }

      const parsed = encounterPatchSchema.parse(req.body || {}) as Record<string, unknown>;
      const rows = await loadStoredEncounters();
      const idx = rows.findIndex((row) => firstStringValue(row.id) === encounterId);
      if (idx < 0) {
        res.status(404).json({ error: "Encounter not found." });
        return;
      }

      const current = rows[idx];
      if (authUser?.role === "PATIENT" && patientScopedId && firstStringValue(current.patientId) !== patientScopedId) {
        res.status(403).json({ error: "Access denied for requested encounter." });
        return;
      }
      const currentVersion = toNumeric(current.version);
      const parsedVersion = parsed.version === undefined ? undefined : toNumeric(parsed.version);
      if (parsedVersion !== undefined && currentVersion > 0 && parsedVersion !== currentVersion) {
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
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const encounterId = req.params.id as string;
      const rows = await loadStoredEncounters();
      const encounter = rows.find((row) => firstStringValue(row.id) === encounterId);
      if (!encounter) {
        res.status(404).json({ error: "Encounter not found." });
        return;
      }

      if (authUser?.role === "PATIENT" && patientScopedId && firstStringValue(encounter.patientId) !== patientScopedId) {
        res.status(403).json({ error: "Access denied for requested encounter." });
        return;
      }

      res.json(encounter);
    } catch (error) {
      logger.error("Failed to read encounter", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });
};
