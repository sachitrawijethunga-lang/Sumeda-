import { test, expect } from '@playwright/test';

// Doctor login with valid credentials
// Assumes a seeded doctor user: email: doctor@example.com, password: password123

test.describe('Authentication', () => {
  test('Doctor can log in and dashboard loads with nav bar removed', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('doctor@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /log in/i }).click();
    // Wait for dashboard to load
    await expect(page.getByRole('heading', { name: /dashboard/i })).toBeVisible();
    // Top nav bar should be removed after login
    await expect(page.locator('nav[aria-label="Top Navigation"]')).toHaveCount(0);
  });

  test('Invalid credentials show error message', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('doctor@example.com');
    await page.getByLabel('Password').fill('wrongpassword');
    await page.getByRole('button', { name: /log in/i }).click();
    // Error message should be visible
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/invalid|incorrect|failed/i);
  });
});
