import express from "express";
import { randomUUID } from "crypto";
import { getPrismaClient } from "../prisma.ts";
import { logger, serializeError } from "../logger.ts";
import {
  applyMedicationDispenseToRows,
  normalizeMedicationInventoryItem,
  syncMedicationInventoryRows,
} from "../medication-inventory.ts";

type RequestWithAuth = express.Request & {
  authUser?: {
    sub?: string | null;
    email?: string | null;
  };
};

type MedicationDispenseRequest = {
  encounterId: string;
  patientId: string;
  medicationCode: string;
  quantityValue: number;
  quantityUnit: string;
  inventoryId?: string;
  batchNumber?: string;
  note?: string;
};

type RouteDeps = {
  authenticateToken: express.RequestHandler;
  requireStaffRole: express.RequestHandler;
  medicationActivityStoreKey: string;
  getSetting: <T>(key: string, fallback: T) => Promise<T>;
  setSetting: (key: string, value: unknown) => Promise<void>;
  loadStoredMedicationInventory: () => Promise<Record<string, unknown>[]>;
  saveStoredMedicationInventory: (rows: Record<string, unknown>[]) => Promise<void>;
  appendMedicationActivity: (entry: Record<string, unknown>) => Promise<void>;
  firstStringValue: (value: unknown) => string;
  toNumeric: (value: unknown) => number;
  isUuid: (value: string) => boolean;
  normalizeMedicationKey: (value: string) => string;
};

export const registerMedicationInventoryRoutes = (app: express.Express, deps: RouteDeps) => {
  const {
    authenticateToken,
    requireStaffRole,
    medicationActivityStoreKey,
    getSetting,
    setSetting,
    loadStoredMedicationInventory,
    saveStoredMedicationInventory,
    appendMedicationActivity,
    firstStringValue,
    toNumeric,
    isUuid,
    normalizeMedicationKey,
  } = deps;

  app.get("/api/fhir/MedicationInventory", authenticateToken, requireStaffRole, async (_req, res) => {
    try {
      const rows = await loadStoredMedicationInventory();
      res.json(rows);
    } catch (error) {
      logger.error("Failed to list medication inventory", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/fhir/MedicationInventory/activity", authenticateToken, requireStaffRole, async (_req, res) => {
    try {
      const rows = await getSetting<Record<string, unknown>[]>(medicationActivityStoreKey, []);
      res.json(Array.isArray(rows) ? rows : []);
    } catch (error) {
      logger.error("Failed to list medication activity", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.delete("/api/fhir/MedicationInventory", authenticateToken, requireStaffRole, async (_req, res) => {
    try {
      await saveStoredMedicationInventory([]);
      await setSetting(medicationActivityStoreKey, []);
      res.status(204).send();
    } catch (error) {
      logger.error("Failed to clear medication inventory", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.put("/api/fhir/MedicationInventory/sync", authenticateToken, requireStaffRole, async (req: RequestWithAuth, res) => {
    try {
      const incoming = Array.isArray(req.body) ? (req.body as Record<string, unknown>[]) : [];
      const existing = await loadStoredMedicationInventory();
      const { normalized, changes } = syncMedicationInventoryRows(incoming, existing, {
        createId: randomUUID,
      });

      for (const change of changes) {
        const delta = change.delta;
        if (delta !== 0) {
          await appendMedicationActivity({
            id: randomUUID(),
            medicationId: String(change.item.id || ""),
            medicationCode: String(change.item.medicationCode || ""),
            transactionType: delta > 0 ? "RECEIPT" : "ADJUSTMENT",
            quantityDelta: delta,
            previousQty: change.previousQty,
            nextQty: change.nextQty,
            actorUserId: req.authUser?.sub || null,
            actorEmail: req.authUser?.email || null,
            note: firstStringValue(
              (incoming.find((entry) => firstStringValue(entry.id) === String(change.item.id || "")) || {}).reason
            ),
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

  app.post("/api/fhir/MedicationDispense", authenticateToken, requireStaffRole, async (req: RequestWithAuth, res) => {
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

      let inventoryRows = await loadStoredMedicationInventory();
      if (!Array.isArray(inventoryRows) || inventoryRows.length === 0) {
        const prisma = getPrismaClient();
        const rebuiltRows = await prisma.$queryRawUnsafe<Array<{
          id: string;
          medication_code: string;
          form: string | null;
          strength: string | null;
          quantity_on_hand: unknown;
        }>>(
          `
            SELECT
              i.id,
              i."genericName" AS medication_code,
              i."form" AS form,
              i."strength" AS strength,
              COALESCE(SUM(sl.quantity), 0) AS quantity_on_hand
            FROM emrflex_inventory."InventoryItem" i
            LEFT JOIN emrflex_inventory."StockLedger" sl ON sl."itemId" = i.id
            WHERE i."isActive" = true
            GROUP BY i.id, i."genericName", i."form", i."strength"
          `
        );

        inventoryRows = rebuiltRows
          .map((row) =>
            normalizeMedicationInventoryItem(
              {
                id: row.id,
                medicationCode: row.medication_code,
                name: row.medication_code,
                unit: row.form || "Unit",
                form: row.form || "Unit",
                strength: row.strength || "",
                quantityOnHand: toNumeric(row.quantity_on_hand),
                active: true,
              },
              undefined,
              randomUUID
            )
          )
          .filter((row) => firstStringValue(row.medicationCode));

        if (inventoryRows.length > 0) {
          await saveStoredMedicationInventory(inventoryRows);
        }
      }

      const appliedDispense = applyMedicationDispenseToRows(
        inventoryRows,
        {
          inventoryId: payload?.inventoryId,
          medicationCode,
          quantityValue,
        },
        normalizeMedicationKey
      );

      if ("error" in appliedDispense) {
        const statusCode = appliedDispense.error.includes("Insufficient stock") ? 409 : 404;
        res.status(statusCode).json({ error: appliedDispense.error });
        return;
      }

      const { updatedRows: nextInventoryRows, updatedRow, currentQty, nextQty } = appliedDispense;
      await saveStoredMedicationInventory(nextInventoryRows);
      const inventoryId = firstStringValue(payload?.inventoryId);
      const inventoryBatchNumber =
        firstStringValue(payload?.batchNumber) ||
        firstStringValue(updatedRow.batchId) ||
        (inventoryId.includes(":") ? inventoryId.split(":")[1] : "");

      try {
        const prisma = getPrismaClient();
        const rawRowId = firstStringValue(updatedRow.id);
        let inferredItemId =
          (rawRowId && isUuid(rawRowId) ? rawRowId : null) ||
          (rawRowId && rawRowId.includes(":") ? rawRowId.split(":")[0] : null) ||
          (inventoryId && inventoryId.includes(":") ? inventoryId.split(":")[0] : null) ||
          null;

        if (!inferredItemId || !isUuid(inferredItemId)) {
          const matchedInventoryItem = await prisma.inventoryItem.findFirst({
            where: {
              OR: [
                {
                  genericName: {
                    equals: firstStringValue(updatedRow.name) || medicationCode,
                    mode: "insensitive",
                  },
                },
                {
                  openmrsConceptUuid: firstStringValue(updatedRow.medicationCode),
                },
              ],
              isActive: true,
            },
            select: { id: true },
          });
          inferredItemId = matchedInventoryItem?.id || inferredItemId;
        }

        if (inferredItemId && isUuid(inferredItemId)) {
          await prisma.stockLedger.create({
            data: {
              itemId: inferredItemId,
              transactionType: "DISPENSE",
              quantity: -quantityValue,
              batchNumber: inventoryBatchNumber || null,
              expiryDate: firstStringValue(updatedRow.expiryDate)
                ? new Date(firstStringValue(updatedRow.expiryDate) as string)
                : null,
              note: firstStringValue(payload.note) || `Dispensed via encounter ${encounterId}`,
            },
          });
        }
      } catch (ledgerError) {
        logger.warn("Dispense persisted without stock ledger write", {
          encounterId,
          inventoryId,
          error: serializeError(ledgerError),
        });
      }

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
};
