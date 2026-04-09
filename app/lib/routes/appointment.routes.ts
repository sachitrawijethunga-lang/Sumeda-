import { randomUUID } from "crypto";
import express from "express";
import { logger } from "../logger.ts";

type QueueSettings = {
  consultationMinutes?: number;
  lateGraceMinutes?: number;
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

type RouteDeps = {
  authenticateToken: express.RequestHandler;
  requireStaffRole: express.RequestHandler;
  validateUuidParam: (name: string) => express.RequestHandler;
  getRequestAuthUser: (req: express.Request) => { role?: string | null } | undefined;
  requirePatientLinkForPatientRole: (req: express.Request, res: express.Response) => string | null;
  loadStoredAppointments: () => Promise<Record<string, unknown>[]>;
  saveStoredAppointments: (rows: Record<string, unknown>[]) => Promise<void>;
  firstStringValue: (value: unknown) => string;
  toNumeric: (value: unknown) => number;
  toAppStatus: (value: unknown) => string;
  appStatusToFhirStatus: (status: string) => string;
  buildStartAt: (payload: AppointmentApiPayload) => string;
  getSetting: <T>(key: string, fallback: T) => Promise<T>;
  defaultAdminConfig: Record<string, unknown>;
  toBoundedNumber: (value: unknown, fallback: number, options?: { min?: number; max?: number }) => number;
};

export const registerAppointmentRoutes = (app: express.Express, deps: RouteDeps) => {
  const {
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
    defaultAdminConfig,
    toBoundedNumber,
  } = deps;

  app.get("/api/fhir/Appointment", authenticateToken, async (req, res) => {
    try {
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const rows = await loadStoredAppointments();
      const scopedRows =
        authUser?.role === "PATIENT" && patientScopedId
          ? rows.filter((row) => firstStringValue(row.patientId) === patientScopedId)
          : rows;
      const queueSettingsConfig = await getSetting("admin_config", defaultAdminConfig);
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

      const waiting = scopedRows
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
      let maxQueueNumber = Math.max(0, ...scopedRows.map((row) => toNumeric(row.queueNumber)));
      let shouldPersist = false;

      if (typeof nowServing === "number") {
        for (const row of scopedRows) {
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

      const waitingAfterRequeue = scopedRows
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

      const enriched = scopedRows.map((row) => {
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
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const payload = (req.body || {}) as AppointmentApiPayload;
      const patientId = firstStringValue(payload.patientId);
      if (!patientId) {
        res.status(400).json({ error: "patientId is required." });
        return;
      }
      if (authUser?.role === "PATIENT" && patientScopedId && patientId !== patientScopedId) {
        res.status(403).json({ error: "Patients can only create appointments for their own profile." });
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
      const authUser = getRequestAuthUser(req);
      const patientScopedId = requirePatientLinkForPatientRole(req, res);
      if (patientScopedId === "__FORBIDDEN__") {
        return;
      }

      const aptId = req.params.id as string;
      const rows = await loadStoredAppointments();
      const idx = rows.findIndex((row) => firstStringValue(row.id) === aptId);
      if (idx < 0) {
        res.status(404).json({ error: "Appointment not found." });
        return;
      }

      const payload = (req.body || {}) as AppointmentApiPayload;
      const current = rows[idx];
      if (authUser?.role === "PATIENT" && patientScopedId && firstStringValue(current.patientId) !== patientScopedId) {
        res.status(403).json({ error: "Access denied for requested appointment." });
        return;
      }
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

  app.patch("/api/fhir/Appointment/:id/queue-event", authenticateToken, requireStaffRole, validateUuidParam("id"), async (req, res) => {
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
};
