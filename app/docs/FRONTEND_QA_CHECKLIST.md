# Frontend QA Checklist

Use this checklist after each UI release or frontend-heavy bugfix.

## Cross-role smoke pass

1. Admin
   - Open dashboard, patient registry, appointments, inventory, formulary, system config.
   - Confirm no clipped text, overlapping cards, or hidden actions.
   - Confirm dialogs open, trap focus, close with `Escape`, and restore interaction cleanly.

2. Doctor
   - Open consultation, clerking, diagnoses, systemic exam, prescriptions, investigations, print preview.
   - Confirm saved data is visible in read-only review modes.
   - Confirm buttons are reachable and labels remain readable at normal zoom.

3. Nurse / dispenser
   - Open waiting queue, dispensing, stock/inventory logs, financial notes.
   - Confirm action buttons remain visible on smaller laptop widths.

4. Patient portal
   - Open dashboard, records, prescriptions, documents, profile, appointments.
   - Confirm mobile nav opens/closes correctly and no content is hidden behind sidebars.

## Responsive checks

Test at these widths:

1. `390px`
2. `768px`
3. `1024px`
4. `1440px`

Watch for:

1. Horizontal scroll on cards/modals that should stack.
2. Wrapped buttons becoming unusable.
3. Table headers or badges collapsing into unreadable text.

## Accessibility checks

1. Navigate all dialogs and action rows with keyboard only.
2. Confirm `Tab` order stays inside open dialogs.
3. Confirm `Escape` closes dialogs.
4. Confirm icon-only buttons have accessible labels.
5. Confirm status is never conveyed by color alone.

## Print checks

1. Print one normal invoice.
2. Print one thermal receipt.
3. Print one encounter summary.
4. Print one certificate.
5. Print one referral.

Verify:

1. Text remains legible on paper.
2. No clipped columns or broken page widths.
3. Signature/footer sections remain visible.

## Performance checks

1. Open the app on a cold load and confirm the first screen renders promptly.
2. Open dashboard, stock, appointment, and consultation screens and confirm there is no long blank state after navigation.
3. Re-run `npm run build` and check chunk sizes for unexpected regressions.
