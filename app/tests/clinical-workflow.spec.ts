import { test, expect } from '@playwright/test';

// Admin login and patient registration workflow
// Assumes a seeded admin user: email: admin@example.com, password: adminpass123

test.describe('Clinical Workflow', () => {
  test('Admin can register a new patient and see them in the registry', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('adminpass123');
    await page.getByRole('button', { name: /log in/i }).click();
    // Wait for dashboard
    await expect(page.getByRole('heading', { name: /dashboard/i })).toBeVisible();
    // Navigate to Patient Registry
    await page.getByRole('link', { name: /patient registry|patients|registry/i }).click();
    await expect(page.getByRole('heading', { name: /patient registry|patients/i })).toBeVisible();
    // Click Register Patient
    await page.getByRole('button', { name: /register patient/i }).click();
    // Fill out the registration form
    await page.getByLabel(/NIC|National ID/i).fill('123456789V');
    await page.getByLabel(/First Name|Given Name/i).fill('Test');
    await page.getByLabel(/Last Name|Family Name/i).fill('Patient');
    await page.getByLabel(/Date of Birth|DOB/i).fill('1990-01-01');
    await page.getByLabel(/Phone/i).fill('0771234567');
    await page.getByRole('button', { name: /save|register/i }).click();
    // Patient should appear in the registry
    await expect(page.getByText('123456789V')).toBeVisible();
    await expect(page.getByText('Test')).toBeVisible();
    await expect(page.getByText('Patient')).toBeVisible();
  });
});
