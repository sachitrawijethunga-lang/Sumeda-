#!/usr/bin/env node

import { config as loadDotenv } from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '..');

const envArg = process.argv[2] || 'tests/.env.test';
const envPath = path.resolve(appRoot, envArg);

if (fs.existsSync(envPath)) {
  loadDotenv({ path: envPath, override: false });
}

const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${process.env.PORT || process.env.EMR_BASELINE_PORT || '3301'}`;
const ADMIN_IDENTIFIER =
  process.env.EMR_E2E_ADMIN_IDENTIFIER ||
  process.env.EMR_E2E_ADMIN_EMAIL ||
  'admin@emrflex.local';
const ADMIN_PASSWORD = process.env.EMR_E2E_ADMIN_PASSWORD || '';
const MARKER = process.env.EMR_BASELINE_PATIENT_MARKER || 'Playwright Baseline Patient';
const DELETE_REASON = process.env.EMR_BASELINE_DELETE_REASON || 'Automated baseline cleanup';

if (!ADMIN_PASSWORD) {
  console.error('EMR_E2E_ADMIN_PASSWORD is required for baseline cleanup.');
  process.exit(1);
}

let cookieJar = '';

function updateCookieJar(headers) {
  const values =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [headers.get('set-cookie')].filter(Boolean);

  const nextCookies = new Map();

  if (cookieJar) {
    for (const part of cookieJar.split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const [key, ...rest] = trimmed.split('=');
      nextCookies.set(key, rest.join('='));
    }
  }

  for (const raw of values) {
    const cookiePair = raw?.split(';')[0]?.trim();
    if (!cookiePair || !cookiePair.includes('=')) continue;
    const [key, ...rest] = cookiePair.split('=');
    nextCookies.set(key, rest.join('='));
  }

  cookieJar = Array.from(nextCookies.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

async function request(pathname, init = {}) {
  const headers = new Headers(init.headers || {});
  if (cookieJar) {
    headers.set('Cookie', cookieJar);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${BASE_URL}${pathname}`, {
    ...init,
    headers,
  });
  updateCookieJar(response.headers);
  return response;
}

async function login() {
  const response = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: ADMIN_IDENTIFIER,
      password: ADMIN_PASSWORD,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Admin login failed (${response.status}): ${body}`);
  }
}

async function cleanup() {
  await login();

  const response = await request(`/api/fhir/Patient?search=${encodeURIComponent(MARKER)}&limit=200`);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Patient search failed (${response.status}): ${body}`);
  }

  const payload = await response.json().catch(() => ({}));
  const matches = Array.isArray(payload?.data)
    ? payload.data.filter(
        (patient) => typeof patient?.fullName === 'string' && patient.fullName.includes(MARKER)
      )
    : [];

  if (matches.length === 0) {
    console.log(`No baseline patients found for marker "${MARKER}".`);
    return;
  }

  let deleted = 0;
  for (const patient of matches) {
    const patientId = patient?.id;
    if (!patientId) continue;

    const deleteResponse = await request(
      `/api/fhir/Patient/${encodeURIComponent(patientId)}?reason=${encodeURIComponent(DELETE_REASON)}`,
      { method: 'DELETE' }
    );

    if (!deleteResponse.ok) {
      const body = await deleteResponse.text();
      throw new Error(`Failed to delete patient ${patientId} (${deleteResponse.status}): ${body}`);
    }

    deleted += 1;
  }

  console.log(`Deleted ${deleted} baseline patient record(s) for marker "${MARKER}".`);
}

cleanup().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
