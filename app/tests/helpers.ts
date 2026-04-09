import { expect, Page } from '@playwright/test';

export const BASELINE_PATIENT_MARKER =
  process.env.EMR_BASELINE_PATIENT_MARKER || 'Playwright Baseline Patient';

export const ADMIN_IDENTIFIER =
  process.env.EMR_E2E_ADMIN_EMAIL ||
  process.env.EMR_E2E_ADMIN_IDENTIFIER ||
  'admin@emrflex.local';
export const ADMIN_PASSWORD =
  process.env.EMR_E2E_ADMIN_PASSWORD || 'ChangeMeInEnv123!';

export const DOCTOR_IDENTIFIER =
  process.env.EMR_E2E_DOCTOR_EMAIL ||
  process.env.EMR_E2E_DOCTOR_IDENTIFIER ||
  'doctor@emrflex.local';
export const DOCTOR_PASSWORD =
  process.env.EMR_E2E_DOCTOR_PASSWORD || 'ChangeMeInEnv123!';

export async function loginAsStaff(page: Page, identifier: string, password: string) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Staff Access' }).click();
  await page.locator('#login-identifier').fill(identifier);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
}

export async function expectDashboardLoaded(page: Page) {
  await expect(page.getByRole('button', { name: /sign out|logout/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /dashboard/i })).toBeVisible();
}

export function requireCredentialEnv(identifier: string, password: string) {
  return Boolean(identifier && password && !password.includes('ChangeMeInEnv'));
}

export function buildUniquePatientSeed() {
  const seed = Date.now().toString();
  const digits = seed.slice(-7).padStart(7, '0');
  const phoneDigits = seed.slice(-8).padStart(8, '0');

  return {
    passport: `N${digits}`,
    email: `playwright.patient.${seed}@example.com`,
    fullName: `${BASELINE_PATIENT_MARKER} ${seed.slice(-6)}`,
    phone: `07${phoneDigits}`,
  };
}
