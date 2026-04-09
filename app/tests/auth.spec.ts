import { expect, test } from '@playwright/test';
import {
  DOCTOR_IDENTIFIER,
  DOCTOR_PASSWORD,
  expectDashboardLoaded,
  loginAsStaff,
  requireCredentialEnv,
} from './helpers';

test.describe('Authentication', () => {
  test('health endpoint reports backend readiness', async ({ request }) => {
    const response = await request.get('/api/health');
    expect(response.status()).toBe(200);
    expect(response.headers()['x-request-id']).toBeTruthy();
    const payload = await response.json();
    expect(payload).toEqual(expect.objectContaining({ status: 'ok', backend: 'openmrs' }));
  });

  test('auth/me is protected without a session', async ({ request }) => {
    const response = await request.get('/api/auth/me');
    expect(response.status()).toBe(401);
    expect(response.headers()['x-request-id']).toBeTruthy();
  });

  test('missing login fields return validation details', async ({ request }) => {
    const response = await request.post('/api/auth/login', {
      data: {},
    });

    expect(response.status()).toBe(400);
    const payload = await response.json();
    expect(payload?.error).toBe('Validation failed');
    expect(Array.isArray(payload?.details)).toBeTruthy();
    expect(
      payload.details.some(
        (detail: { field?: string }) => detail.field === 'identifier' || detail.field === 'email'
      )
    ).toBeTruthy();
  });

  test('doctor can sign in, resolve session, and sign out cleanly', async ({ page }) => {
    test.skip(
      !requireCredentialEnv(DOCTOR_IDENTIFIER, DOCTOR_PASSWORD),
      'Set EMR_E2E_DOCTOR_EMAIL/IDENTIFIER and EMR_E2E_DOCTOR_PASSWORD with non-placeholder credentials.'
    );

    await loginAsStaff(page, DOCTOR_IDENTIFIER, DOCTOR_PASSWORD);
    await expectDashboardLoaded(page);
    await expect(page.locator('nav[aria-label="Top Navigation"]')).toHaveCount(0);

    const mePayload = await page.evaluate(async () => {
      const response = await fetch('/api/auth/me', { credentials: 'include' });
      const body = await response.json().catch(() => null);
      return { status: response.status, body };
    });

    expect(mePayload.status).toBe(200);
    expect(mePayload.body?.user?.role).toBe('DOCTOR');

    await page.getByRole('button', { name: /sign out|logout/i }).click();
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();

    const postLogoutPayload = await page.evaluate(async () => {
      const response = await fetch('/api/auth/me', { credentials: 'include' });
      return { status: response.status };
    });

    expect(postLogoutPayload.status).toBe(401);
  });

  test('invalid credentials show a visible error message', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Staff Access' }).click();
    await page.locator('#login-identifier').fill(DOCTOR_IDENTIFIER);
    await page.getByLabel('Password').fill('WrongPassword999!');
    await page.getByRole('button', { name: /sign in/i }).click();

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/invalid|incorrect|failed|password/i);
  });
});
