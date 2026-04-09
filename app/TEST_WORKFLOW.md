# EMRFlex End-to-End Test Workflow

This checklist validates existing functionality for all roles without introducing new features.

## 1. Preconditions

- Server is running.
- Database is reachable.
- At least one staff account exists for each role:
  - Admin
  - Nurse
  - Doctor
- Browser cache/cookies are clean before first run.

## 1.1 Baseline Harness

For a repeatable local regression capture, use:

```bash
cp tests/.env.test.example tests/.env.test
npm run test:baseline
```

This harness starts a dedicated app instance, runs the focused Playwright suite, writes `test-results/baseline-report.json`, and cleans up records created with the `Playwright Baseline Patient` marker.

## 2. System Health and Database Connectivity

1. Open GET `/api/health`.
2. Expected:
   - HTTP 200
   - JSON includes `status: "ok"`
   - JSON includes `backend: "openmrs"`
3. Failure behavior:
   - If service is unavailable, endpoint should return non-200 and include an error payload.

## 3. Authentication and Session Tests

### 3.1 Login Success

1. Login with valid Admin credentials.
2. Expected:
   - Redirects to dashboard.
   - Session is preserved via HTTP-only cookie.

### 3.2 Login Failure (Invalid Password)

1. Submit wrong password.
2. Expected:
   - Error shown to user.
   - No blank screen.

### 3.3 Rate Limit

1. Submit invalid login repeatedly.
2. Expected:
   - Controlled message for too many attempts.

### 3.4 Logout

1. Click logout.
2. Expected:
   - Cookie session cleared.
   - Redirect to login.

## 4. Admin Workflow

### 4.1 Dashboard and Config Loading

1. Login as Admin.
2. Open dashboard, config, schedules, stock, reports.
3. Expected:
   - No console/runtime errors.
   - Data loads without silent fallback unless server fails.

### 4.2 Patient Registration (Admin)

1. Register a patient with valid fields.
2. Expected:
   - Registration succeeds.
   - No empty page after submit.
   - Patient appears in patient list.

### 4.3 Patient Registration Validation

Run these one by one and verify field-level messages (not generic failures):

1. Empty full name.
2. Invalid NIC/passport format.
3. Invalid phone format.
4. Future DOB.
5. Duplicate NIC/passport.

Expected:
- Field-level error shown near the relevant input.
- No silent failure.

### 4.4 Admin Config Save

1. Change one setting (for example, doctor charge).
2. Save.
3. Expected:
   - Save succeeds and persists on refresh.
   - If save fails, user gets visible error.

## 5. Nurse Workflow

### 5.1 Queue Access

1. Login as Nurse.
2. Open patient queue/list.
3. Expected:
   - Existing queued patients are visible.
   - Doctor assignment list loads.

### 5.2 Triage Save

1. Open a patient in triage.
2. Enter vitals and assign doctor.
3. Submit.
4. Expected:
   - Save succeeds.
   - Status becomes `NURSE_COMPLETED`.
   - No silent failure.

### 5.3 Triage Validation

1. Submit without assigned doctor.
2. Submit with no vitals.
3. Expected:
   - User-friendly issue shown.
   - Screen does not navigate away.

## 6. Doctor Workflow

### 6.1 Consultation Open

1. Login as Doctor.
2. Open patient from queue.
3. Expected:
   - History and current visit load.

### 6.2 Consultation Finalize

1. Add required clinical content and finalize.
2. Expected:
   - Save succeeds.
   - Status transitions to `DOCTOR_COMPLETED`.

### 6.3 Consultation Validation

1. Try finalizing with no meaningful clinical data.
2. Expected:
   - Specific issue message shown.
   - No silent failure.

## 7. Appointment and Queue Workflow

### 7.1 Scheduled Appointment

1. Create confirmed appointment.
2. Mark as arrived.
3. Expected:
   - Encounter is created.
   - Patient appears in queue.

### 7.2 Walk-in

1. Add walk-in patient.
2. Expected:
   - Queue number assigned where applicable.
   - No duplicate encounter creation.

### 7.3 Conflict Checks

1. Attempt overlapping doctor appointments.
2. Expected:
   - Conflict error returned and shown.

## 8. Pharmacy and Inventory Workflow

### 8.1 Inventory Sync/Add

1. Add/edit medication with valid values.
2. Expected:
   - Save succeeds.
   - Values are reflected in stock table.

### 8.2 Inventory Validation

Try invalid values:

1. Negative stock.
2. Negative prices.
3. Price above max threshold.
4. Expired date in past.
5. Invalid strength format.

Expected:
- Specific issue messages returned.
- No silent failure.

### 8.3 Dispensing

1. Dispense prescribed medication.
2. Expected:
   - Stock decremented atomically.
   - Encounter updates to dispensed status.
   - Conflict/insufficient stock shows clear error.

## 9. Patient Portal Workflow

### 9.1 Patient Login and Profile

1. Login as patient.
2. Expected:
   - Portal opens.
   - Profile data loads.

### 9.2 Patient Without Linked Record

1. Login as patient with no linked patient ID.
2. Expected:
   - Link/register flow displayed.
   - Registration errors shown clearly.

## 10. Silent Failure Audit Checklist

For each major action (register/save/update/finalize):

1. Trigger backend failure intentionally (invalid payload).
2. Confirm user sees a message.
3. Confirm app does not navigate to blank screen.
4. Confirm no infinite loading state.

## 11. Regression Smoke Commands

- Run smoke script:
  - `npm run smoke`
- Optional authenticated smoke:
  - `EMR_SMOKE_EMAIL=<email> EMR_SMOKE_PASSWORD=<password> npm run smoke`

## 12. Pass Criteria

- No blank pages after submit actions.
- No silent failures for create/update/finalize flows.
- Field-level validation shown for invalid inputs.
- Health endpoint confirms DB connectivity.
- All four role workflows complete end-to-end.
