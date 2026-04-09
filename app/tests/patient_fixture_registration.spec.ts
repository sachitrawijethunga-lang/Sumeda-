import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

type RawPatientFixture = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  nic: string;
  dob: string;
  gender: string;
  phone: string;
  address: string;
};

type PreparedPatientFixture = RawPatientFixture & {
  fullName: string;
  email: string;
  nic: string;
  genderLabel: 'Male' | 'Female';
};

const rawFixtures = JSON.parse(
  readFileSync(new URL('./test_patients.json', import.meta.url), 'utf8')
) as RawPatientFixture[];

const runSuffix = `${Date.now()}`;

const getDayOfYear = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  const utcDate = Date.UTC(year, month - 1, day);
  const startOfYear = Date.UTC(year, 0, 0);
  return Math.floor((utcDate - startOfYear) / 86400000);
};

const buildValidNic = (dob: string, gender: 'Male' | 'Female', index: number) => {
  const year = dob.slice(0, 4);
  const baseDayOfYear = getDayOfYear(dob);
  const dayCode = gender === 'Female' ? baseDayOfYear + 500 : baseDayOfYear;
  const suffix = String(10000 + index).padStart(5, '0');
  return `${year}${String(dayCode).padStart(3, '0')}${suffix}`;
};

const keepEmailEnding = (email: string, suffix: string) => {
  const atIndex = email.lastIndexOf('@');
  if (atIndex < 0) {
    return `${email}${suffix}`;
  }
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  return `${local}+${suffix}${domain}`;
};

const preparedFixtures: PreparedPatientFixture[] = rawFixtures.map((patient, index) => {
  const genderLabel = patient.gender.toLowerCase() === 'female' ? 'Female' : 'Male';

  return {
    ...patient,
    fullName: `${patient.firstName} ${patient.lastName}`.trim(),
    email: keepEmailEnding(patient.email, `pw-${runSuffix}-${index + 1}`),
    nic: buildValidNic(patient.dob, genderLabel, index + 1),
    genderLabel,
  };
});

const openNewPatientRegistration = async (page: Page) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Patient Portal' }).click();
  await page.getByRole('button', { name: /create patient portal account/i }).click();
  await page.getByRole('button', { name: 'New Patient' }).click();
};

const waitForRegistrationSuccess = async (page: Page) => {
  await expect
    .poll(
      async () => {
        const successAlert = page
          .getByRole('alert')
          .filter({ hasText: /registration succeeded|please sign in manually/i });
        if (await successAlert.count()) {
          return 'alert';
        }

        if (await page.getByRole('button', { name: /sign out/i }).count()) {
          return 'signed-in';
        }

        return 'pending';
      },
      { timeout: 15000 }
    )
    .toMatch(/alert|signed-in/);
};

test.describe.serial('Patient registration from fixture data', () => {
  for (const patient of preparedFixtures) {
    test(`registers ${patient.fullName}`, async ({ page }) => {
      await openNewPatientRegistration(page);

      await page.locator('input[name="fullName"]').fill(patient.fullName);
      await page.locator('input[name="nic"]').fill(patient.nic);
      await page.locator('input[name="email"]').fill(patient.email);
      await page.locator('input[name="dob"]').fill(patient.dob);
      await page.locator('select[name="sex"]').selectOption(patient.genderLabel);
      await page.locator('input[name="password"]').fill(patient.password);
      await page.locator('input[name="confirmPassword"]').fill(patient.password);
      await page.locator('input[name="agreedToTerms"]').check();

      await page.getByRole('button', { name: 'Continue' }).click();

      await page.locator('input[type="tel"]').fill(patient.phone);
      await page.locator('form input[type="text"]').fill(`Fixture ${patient.lastName}`);
      await page.locator('textarea').fill(patient.address);

      await page.getByRole('button', { name: 'Complete Registration' }).click();

      await waitForRegistrationSuccess(page);

      const successAlert = page
        .getByRole('alert')
        .filter({ hasText: /registration succeeded|please sign in manually/i });

      if (await successAlert.count()) {
        await expect(successAlert).toBeVisible();
      } else {
        await expect(page.getByRole('button', { name: /sign out/i })).toBeVisible();
      }
    });
  }
});
