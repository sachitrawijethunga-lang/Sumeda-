import test from "node:test";
import assert from "node:assert/strict";
import {
  isUuidLike,
  normalizeAppointmentStatus,
  normalizeDoctorDisplayName,
  toUiAppointment,
} from "../../hooks/useAppointments.ts";
import { AppointmentStatus } from "../../types.ts";

test("normalizeDoctorDisplayName skips UUID-like placeholders and picks the first real name", () => {
  const doctorName = normalizeDoctorDisplayName(
    "8d91a4d4-51db-4b59-8935-17a9d0e1cb0a",
    "Dr. A. Perera",
    "Medical Officer"
  );

  assert.equal(doctorName, "Dr. A. Perera");
});

test("isUuidLike recognizes real UUIDs and rejects display names", () => {
  assert.equal(isUuidLike("8d91a4d4-51db-4b59-8935-17a9d0e1cb0a"), true);
  assert.equal(isUuidLike("Dr. A. Perera"), false);
  assert.equal(isUuidLike(""), false);
});

test("normalizeAppointmentStatus maps FHIR and app statuses into UI status values", () => {
  assert.equal(normalizeAppointmentStatus("CONFIRMED", "booked"), AppointmentStatus.CONFIRMED);
  assert.equal(normalizeAppointmentStatus(undefined, "arrived"), AppointmentStatus.ARRIVED);
  assert.equal(normalizeAppointmentStatus(undefined, "fulfilled"), AppointmentStatus.COMPLETED);
  assert.equal(normalizeAppointmentStatus(undefined, "cancelled"), AppointmentStatus.CANCELLED);
});

test("toUiAppointment prefers human doctor names and preserves valid practitioner UUIDs", () => {
  const appointment = toUiAppointment({
    id: "apt-1",
    patientId: "patient-1",
    doctorName: "3c9063c6-5516-49f5-a825-dd720f7f9b34",
    practitionerRoleId: "d88c8cd9-aa52-4686-9bc7-2952c335e035",
    appStatus: "CONFIRMED",
    startAt: "2026-04-08T09:30:00.000Z",
    reasonText: "Review",
    createdAt: "2026-04-08T08:00:00.000Z",
    resource: {
      appData: {
        patientName: "John Doe",
        doctorName: "Dr. S. Fernando",
        practitionerRoleId: "d88c8cd9-aa52-4686-9bc7-2952c335e035",
        date: "2026-04-08",
        time: "09:30",
      },
    },
  });

  assert.equal(appointment.doctorName, "Dr. S. Fernando");
  assert.equal(appointment.practitionerRoleId, "d88c8cd9-aa52-4686-9bc7-2952c335e035");
  assert.equal(appointment.status, AppointmentStatus.CONFIRMED);
});

test("toUiAppointment drops practitioner IDs that are not valid UUIDs", () => {
  const appointment = toUiAppointment({
    id: "apt-2",
    patientId: "patient-2",
    doctorName: "Dr. Example",
    practitionerRoleId: "doctor-display-name",
    appStatus: "PENDING",
    startAt: "2026-04-08T10:00:00.000Z",
    createdAt: "2026-04-08T08:00:00.000Z",
    resource: {
      appData: {
        patientName: "Jane Doe",
        doctorName: "Dr. Example",
        practitionerRoleId: "doctor-display-name",
      },
    },
  });

  assert.equal(appointment.doctorName, "Dr. Example");
  assert.equal(appointment.practitionerRoleId, undefined);
});
