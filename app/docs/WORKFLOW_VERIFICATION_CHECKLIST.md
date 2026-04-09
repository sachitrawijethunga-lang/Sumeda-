# Workflow Verification Checklist

Use this checklist after major workflow or deployment changes.

## Staff Login
- Sign in as admin, nurse, doctor, and patient-portal user.
- Confirm expired-session behavior returns the user to login instead of leaving dead buttons behind.

## Patient Registry
- Search by name, NIC, and patient ID.
- Open a patient from the registry.
- Edit a patient and confirm changes persist.
- Void a patient with a reason and confirm the user-facing state updates cleanly.

## Appointments
- Create a portal appointment request.
- Confirm and decline an appointment from appointment manager.
- Check in a confirmed appointment and confirm the encounter enters the queue.
- Mark a patient `No-show` and confirm queue state updates.
- Verify the doctor name is visible in portal, appointment manager, and downstream encounter views.

## Nurse Workflow
- Start triage for a queued patient.
- Assign a doctor and save triage.
- Confirm the doctor assignment remains visible in patient list, dashboard, and consultation.

## Doctor Workflow
- Open a nurse-completed encounter.
- Save a draft, autosave, and finalize.
- Re-open the encounter read-only and confirm diagnosis, prescriptions, investigations, and plan remain visible.
- Issue a quick certificate/referral and confirm the real doctor name is shown.

## Pharmacy Workflow
- Open a doctor-completed encounter in dispensing.
- Adjust dispensed quantities and dispense.
- Confirm inventory decreases and the encounter moves to dispensed status.
- Reprint receipt for an already dispensed encounter.

## Patient Portal
- Update profile details.
- Reset password.
- Request and cancel an appointment.
- Confirm records, prescriptions, and documents load without dead actions.

## Security / Runtime
- Confirm unknown `/api/*` paths return `404`.
- Confirm suspicious probe-style paths like `phpunit/.../eval-stdin.php` return `404`, not the SPA shell.
- Review logs for unexpected `500` errors after the walkthrough.
