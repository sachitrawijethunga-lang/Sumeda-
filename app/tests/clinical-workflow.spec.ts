import { expect, Page, test } from '@playwright/test';
import {
  ADMIN_IDENTIFIER,
  ADMIN_PASSWORD,
  buildUniquePatientSeed,
  expectDashboardLoaded,
  loginAsStaff,
  requireCredentialEnv,
} from './helpers';

function fieldInput(page: Page, label: string, tag: 'input' | 'select' | 'textarea' = 'input') {
  return page.locator(`label:has-text("${label}") + ${tag}`).first();
}

async function openPatientRegistration(page: Page) {
  await page.getByRole('button', { name: /patient registry/i }).click();
  await expect(page.getByRole('button', { name: /register patient/i })).toBeVisible();
  await page.getByRole('button', { name: /register patient/i }).click();
  await expect(page.getByRole('heading', { name: /patient registration/i })).toBeVisible();
}

test.describe('Clinical Workflow', () => {
  test('admin sees field-level validation before registering a patient', async ({ page }) => {
    test.skip(
      !requireCredentialEnv(ADMIN_IDENTIFIER, ADMIN_PASSWORD),
      'Set EMR_E2E_ADMIN_EMAIL/IDENTIFIER and EMR_E2E_ADMIN_PASSWORD with non-placeholder credentials.'
    );

    await loginAsStaff(page, ADMIN_IDENTIFIER, ADMIN_PASSWORD);
    await expectDashboardLoaded(page);
    await openPatientRegistration(page);

    await page.getByRole('button', { name: /register patient/i }).click();

    await expect(page.getByText('Full name is required')).toBeVisible();
    await expect(page.getByText('Either Email or NIC/Passport is required')).toBeVisible();
    await expect(page.getByText('Either NIC/Passport or Email is required')).toBeVisible();
    await expect(page.getByText(/Contact number is required/i)).toBeVisible();
    await expect(page.getByText(/Date of Birth is required/i)).toBeVisible();

    await fieldInput(page, 'Full Name', 'input').fill('Patient123');
    await fieldInput(page, 'NIC / Passport', 'input').fill('BAD');
    await fieldInput(page, 'Date of Birth', 'input').fill('2099-01-01');
    await fieldInput(page, 'Contact Number', 'input').fill('123');
    await fieldInput(page, 'Email Address', 'input').fill('not-an-email');
    await page.getByRole('button', { name: /register patient/i }).click();

    await expect(page.getByText('Names cannot contain numbers')).toBeVisible();
    await expect(page.getByText(/Enter a valid NIC or passport/i)).toBeVisible();
    await expect(page.getByText(/Enter a valid email address/i)).toBeVisible();
    await expect(page.getByText(/valid Sri Lankan number/i)).toBeVisible();
    await expect(page.getByText(/Date of Birth cannot be in the future/i)).toBeVisible();
  });

  test('admin can register a unique patient and find them in the registry', async ({ page }) => {
    test.skip(
      !requireCredentialEnv(ADMIN_IDENTIFIER, ADMIN_PASSWORD),
      'Set EMR_E2E_ADMIN_EMAIL/IDENTIFIER and EMR_E2E_ADMIN_PASSWORD with non-placeholder credentials.'
    );

    const patient = buildUniquePatientSeed();

    await loginAsStaff(page, ADMIN_IDENTIFIER, ADMIN_PASSWORD);
    await expectDashboardLoaded(page);
    await openPatientRegistration(page);

    await fieldInput(page, 'Full Name', 'input').fill(patient.fullName);
    await fieldInput(page, 'Email Address', 'input').fill(patient.email);
    await fieldInput(page, 'NIC / Passport', 'input').fill(patient.passport);
    await fieldInput(page, 'Date of Birth', 'input').fill('1990-01-01');
    await fieldInput(page, 'Biological Sex', 'select').selectOption('Male');
    await fieldInput(page, 'Contact Number', 'input').fill(patient.phone);
    await page.getByRole('button', { name: /register patient/i }).click();

    await expect(page.getByRole('heading', { name: /patient registry|patients/i })).toBeVisible();
    await expect(page.getByText(patient.passport)).toBeVisible();
    await expect(page.getByText(patient.fullName)).toBeVisible();
  });
});
