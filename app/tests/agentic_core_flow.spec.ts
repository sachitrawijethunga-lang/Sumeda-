import { expect, Page, test } from '@playwright/test';
import { buildUniquePatientSeed, loginAsStaff } from './helpers';

const ADMIN_IDENTIFIER = process.env.EMR_E2E_ADMIN_IDENTIFIER || process.env.EMR_E2E_ADMIN_EMAIL || 'admin@emrflex.local';
const ADMIN_PASSWORD = process.env.EMR_E2E_ADMIN_PASSWORD || '';
const NURSE_IDENTIFIER =
  process.env.EMR_E2E_NURSE_IDENTIFIER ||
  process.env.EMR_E2E_NURSE_EMAIL ||
  'kumarifernando@emrflex.com';
const NURSE_PASSWORD = process.env.EMR_E2E_NURSE_PASSWORD || '';
const DOCTOR_IDENTIFIER =
  process.env.EMR_E2E_DOCTOR_IDENTIFIER ||
  process.env.EMR_E2E_DOCTOR_EMAIL ||
  'chamila.fernando@emrflex.com';
const DOCTOR_PASSWORD = process.env.EMR_E2E_DOCTOR_PASSWORD || '';
const DOCTOR_NAME = process.env.EMR_E2E_DOCTOR_NAME || 'Chamila Fernando';
const DOCTOR_IDENTIFIER_BY_NAME: Record<string, string> = {
  'chamila fernando': 'chamila.fernando@emrflex.com',
  'malini jayawardena': 'malini.jayawardena@emrflex.com',
  'sunil abeysekera': 'sunil.abeysekera@emrflex.com',
  'tharanga wijesinghe': 'tharanga.wijesinghe@emrflex.com',
};

const hasWorkflowCredentials = () =>
  [ADMIN_PASSWORD, NURSE_PASSWORD, DOCTOR_PASSWORD].every(
    (value) => value && !value.includes('ChangeMeInEnv')
  );

const toAlphabeticSuffix = (seed: string) =>
  seed
    .split('')
    .map((digit) => String.fromCharCode(65 + Number(digit)))
    .join('');

const normalizeDoctorName = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/\b(dr|doctor|prof)\.?\s+/g, '')
    .replace(/\s+/g, ' ');

function fieldInput(page: Page, label: string, tag: 'input' | 'select' | 'textarea' = 'input') {
  return page.locator(`label:has-text("${label}") + ${tag}`).first();
}

async function expectDashboardLoaded(page: Page) {
  await expect(page.getByRole('button', { name: /sign out/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /practice overview/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /live feed/i })).toBeVisible();
}

async function logout(page: Page) {
  const logoutResponsePromise = page.waitForResponse((response) => {
    return response.url().includes('/api/auth/logout') && response.request().method() === 'POST';
  });
  await page.getByRole('button', { name: /sign out/i }).click();
  const logoutResponse = await logoutResponsePromise;
  expect(logoutResponse.ok()).toBeTruthy();
  await expect(page.locator('#login-identifier')).toBeVisible({ timeout: 10_000 });
}

async function openPatientRegistration(page: Page) {
  await page.getByRole('button', { name: /patient registry/i }).click();
  await expect(page.getByRole('button', { name: /register patient/i })).toBeVisible();
  await page.getByRole('button', { name: /register patient/i }).click();
  await expect(page.getByRole('heading', { name: /patient registration/i })).toBeVisible();
}

async function searchPatient(page: Page, patientName: string) {
  await page.getByRole('button', { name: /patient registry/i }).click();
  const searchBox = page.getByPlaceholder(/search by name, id, nic/i);
  await expect(searchBox).toBeVisible();
  await searchBox.fill(patientName);
  await expect(page.locator('tr', { hasText: patientName }).first()).toBeVisible({ timeout: 15_000 });
}

async function openPatientAction(page: Page, patientName: string, actionTitle: string) {
  const row = page.locator('tr', { hasText: patientName }).first();
  await expect(row).toBeVisible();
  await row.locator(`button[title="${actionTitle}"]`).click();
}

async function openDoctorConsultationFromDashboard(page: Page, patientName: string) {
  const patientQueueButton = page.getByRole('button', { name: new RegExp(patientName, 'i') }).first();
  await expect(patientQueueButton).toBeVisible();
  await patientQueueButton.click();
  await expect(page.getByRole('button', { name: /finalize/i })).toBeVisible();
  await page.getByRole('button', { name: /encounter & plan/i }).click();
}

async function chooseDoctorFromTriage(page: Page) {
  const doctorPicker = page
    .locator('label:has-text("Assign to Physician")')
    .locator('..')
    .getByRole('combobox')
    .first();
  await doctorPicker.click();
  const listbox = page.locator('[role="listbox"]').filter({ has: page.locator('button[role="option"]') }).first();
  const unfilteredFirstOption = listbox.getByRole('option').first();
  if ((await unfilteredFirstOption.count()) > 0) {
    const optionLabel = ((await unfilteredFirstOption.textContent()) || '').trim();
    await unfilteredFirstOption.click();
    return optionLabel;
  }

  const searchInput = page.locator('input[placeholder="Search options"]').first();
  await searchInput.fill(DOCTOR_NAME);

  const exactOption = listbox.getByRole('option', { name: new RegExp(DOCTOR_NAME, 'i') }).first();
  await expect(exactOption).toBeVisible();
  const optionLabel = ((await exactOption.textContent()) || '').trim();
  await exactOption.click();
  return optionLabel;
}

async function addDiagnosis(page: Page) {
  const diagnosisSection = page
    .getByRole('heading', { name: /diagnoses \/ impressions/i })
    .locator('xpath=ancestor::div[contains(@class,"rounded-3xl")]')
    .first();
  const diagnosisCombobox = diagnosisSection.locator('button[role="combobox"]').first();
  await diagnosisCombobox.click();
  await diagnosisSection.locator('input[placeholder="Search options"]').fill('Fever');
  const option = diagnosisSection.locator('[role="listbox"] button[role="option"]').first();
  await expect(option).toBeVisible();
  await option.click();
  await diagnosisSection.getByRole('button').filter({ has: page.locator('svg') }).first().click();
  await expect(diagnosisSection.getByText(/fever/i)).toBeVisible();
}

async function addPrescription(page: Page) {
  const medicationName = 'Amoxicillin Capsule';
  const prescriptionSection = page
    .getByRole('heading', { name: /medical prescription/i })
    .locator('xpath=ancestor::div[contains(@class,"rounded-3xl")]')
    .first();
  const drugCombobox = prescriptionSection.locator('button[role="combobox"]').first();
  await drugCombobox.click();
  const searchInput = prescriptionSection.locator('input[placeholder="Search options"]');
  await searchInput.fill(medicationName);
  const option = prescriptionSection
    .locator('[role="listbox"] button[role="option"]')
    .filter({ hasText: /amoxicillin/i })
    .filter({ hasText: /mg/i })
    .first();
  await expect(option).toBeVisible({ timeout: 15_000 });
  await option.click();

  await expect(drugCombobox.getByText(new RegExp(medicationName, 'i'))).toBeVisible();

  await prescriptionSection.locator('label:has-text("Dosage per administration") + input').fill('1');
  await prescriptionSection.locator('label:has-text("Frequency") + select').selectOption({ index: 2 });
  await prescriptionSection.locator('label:has-text("Duration value") + input').fill('5');
  await prescriptionSection.locator('label:has-text("Duration unit") + select').selectOption('Days');
  await prescriptionSection.locator('label:has-text("Special instructions") + input').fill('After meals');
  await prescriptionSection.getByRole('button', { name: /issue to prescription/i }).click();

  await expect(prescriptionSection.getByText(/active prescription list/i)).toBeVisible();
  await expect(prescriptionSection.getByText(new RegExp(medicationName, 'i'))).toBeVisible();
}

test.describe('Agentic Core Clinical Flow', () => {
  test('nurse registers and triages, doctor finalizes, nurse dispenses', async ({ page, request }) => {
    test.setTimeout(180_000);

    test.skip(
      !hasWorkflowCredentials(),
      'Set EMR_E2E_ADMIN_PASSWORD, EMR_E2E_NURSE_PASSWORD, and EMR_E2E_DOCTOR_PASSWORD.'
    );

    const seedPatient = buildUniquePatientSeed();
    const patient = {
      ...seedPatient,
      fullName: `Playwright Baseline Patient ${toAlphabeticSuffix(Date.now().toString().slice(-6))}`,
    };
    let assignedDoctorIdentifier = DOCTOR_IDENTIFIER;

    await test.step('Admin verifies the app is healthy', async () => {
      await expect
        .poll(async () => {
          const response = await request.get('/api/health');
          return response.status();
        }, { timeout: 30_000, intervals: [1000, 2000, 3000] })
        .toBe(200);
    });

    await test.step('Nurse registers a new patient and saves triage', async () => {
      await loginAsStaff(page, NURSE_IDENTIFIER, NURSE_PASSWORD);
      await expectDashboardLoaded(page);
      await openPatientRegistration(page);

      await fieldInput(page, 'Full Name').fill(patient.fullName);
      await fieldInput(page, 'Email Address').fill(patient.email);
      await fieldInput(page, 'NIC / Passport').fill(patient.passport);
      await fieldInput(page, 'Date of Birth').fill('1990-01-01');
      await fieldInput(page, 'Biological Sex', 'select').selectOption('Male');
      await fieldInput(page, 'Contact Number').fill(patient.phone);
      await page.getByRole('button', { name: /register & open triage/i }).click();

      await expect(page.getByRole('heading', { name: /clinical triage/i })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(patient.fullName)).toBeVisible();
      const assignedDoctorName = await chooseDoctorFromTriage(page);
      const resolvedDoctorIdentifier =
        DOCTOR_IDENTIFIER_BY_NAME[normalizeDoctorName(assignedDoctorName)] || DOCTOR_IDENTIFIER;
      assignedDoctorIdentifier = resolvedDoctorIdentifier;
      await page.getByRole('button', { name: /save triage/i }).click();
      await expectDashboardLoaded(page);
      await logout(page);
    });

    await test.step('Doctor opens the encounter, adds diagnosis and prescription, and finalizes', async () => {
      await loginAsStaff(page, assignedDoctorIdentifier, DOCTOR_PASSWORD);
      await expectDashboardLoaded(page);
      await openDoctorConsultationFromDashboard(page, patient.fullName);

      await addDiagnosis(page);
      await addPrescription(page);
      await page.getByRole('button', { name: /finalize/i }).click();
      await expect(page.getByRole('button', { name: /^finalize$/i })).toHaveCount(0, { timeout: 15_000 });
      await logout(page);
    });

    await test.step('Nurse opens fulfilled prescription and dispenses', async () => {
      await loginAsStaff(page, NURSE_IDENTIFIER, NURSE_PASSWORD);
      await expectDashboardLoaded(page);
      await page.getByRole('button', { name: 'Pharmacy', exact: true }).click();
      await expect(page.getByText(/clinical pharmacy unit/i)).toBeVisible();
      const patientDispenseCard = page
        .getByRole('heading', { name: patient.fullName })
        .locator('xpath=ancestor::div[contains(@class,"border-l-teal-600")]')
        .first();
      await expect(patientDispenseCard).toBeVisible({ timeout: 15_000 });
      await expect(patientDispenseCard.getByText(/amoxicillin/i).first()).toBeVisible();
      const dispenseButton = patientDispenseCard.getByRole('button', { name: /dispense & collect/i });
      await dispenseButton.scrollIntoViewIfNeeded();
      await dispenseButton.click({ force: true });
      await expect(page.getByText(/medication dispensed successfully/i)).toBeVisible({ timeout: 10_000 });
    });
  });
});
