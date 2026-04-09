#!/usr/bin/env node

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.EMR_QA_ADMIN_EMAIL || 'admin@emrflex.local';
const ADMIN_PASSWORD = process.env.EMR_QA_ADMIN_PASSWORD;
const NURSE_EMAIL = process.env.EMR_QA_NURSE_EMAIL || 'nurse@emrflex.local';
const NURSE_PASSWORD = process.env.EMR_QA_NURSE_PASSWORD;

const users = {
  admin: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD || '' },
  nurse: { email: NURSE_EMAIL, password: NURSE_PASSWORD || '' },
};

const state = { passed: 0, failed: 0 };

function log(msg) {
  console.log(msg);
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function runTest(name, fn) {
  try {
    await fn();
    state.passed += 1;
    log(`PASS ${name}`);
  } catch (error) {
    state.failed += 1;
    log(`FAIL ${name}`);
    log(`  ${error instanceof Error ? error.message : String(error)}`);
  }
}

function createClient() {
  let cookieJar = '';

  async function request(path, init = {}) {
    const headers = new Headers(init.headers || {});
    if (cookieJar) headers.set('Cookie', cookieJar);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${BASE}${path}`, { ...init, headers });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      cookieJar = setCookie.split(';')[0];
    }

    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }

    return { res, body };
  }

  async function login(email, password) {
    const { res, body } = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    expect(res.status === 200, `Login failed for ${email} (${res.status})`);
    expect(body?.user?.email === email, `Unexpected user payload for ${email}`);
  }

  return { request, login };
}

async function main() {
  if (!ADMIN_PASSWORD || !NURSE_PASSWORD) {
    throw new Error('EMR_QA_ADMIN_PASSWORD and EMR_QA_NURSE_PASSWORD are required.');
  }

  const admin = createClient();
  const nurse = createClient();

  await runTest('Admin login works', async () => {
    await admin.login(users.admin.email, users.admin.password);
  });

  await runTest('Nurse login works', async () => {
    await nurse.login(users.nurse.email, users.nurse.password);
  });

  await runTest('Staff registration rejects invalid secret code', async () => {
    const unique = Date.now();
    const { res } = await admin.request('/api/auth/register-staff', {
      method: 'POST',
      body: JSON.stringify({
        fullName: `QA Staff ${unique}`,
        email: `qa-staff-${unique}@example.com`,
        password: 'password123',
        role: 'DOCTOR',
        secretCode: 'INVALID-CODE',
        slmcNumber: '12345',
        agreedToTerms: true,
      }),
    });

    expect(res.status === 403, `Expected 403, got ${res.status}`);
  });

  await runTest('Dev seed route is disabled', async () => {
    const { res } = await admin.request('/api/dev/seed', { method: 'POST' });
    expect(res.status === 404, `Expected 404, got ${res.status}`);
  });

  await runTest('Dev clear route is disabled', async () => {
    const { res } = await admin.request('/api/dev/clear', { method: 'POST' });
    expect(res.status === 404, `Expected 404, got ${res.status}`);
  });

  await runTest('Nurse cannot read admin staff-users', async () => {
    const { res } = await nurse.request('/api/admin/staff-users');
    expect(res.status === 403, `Expected 403, got ${res.status}`);
  });

  let firstStaffUserId = null;

  await runTest('Admin can read staff-users', async () => {
    const { res, body } = await admin.request('/api/admin/staff-users');
    expect(res.status === 200, `Expected 200, got ${res.status}`);
    expect(Array.isArray(body), 'Expected staff users array');
    if (body.length > 0) {
      firstStaffUserId = body[0].id;
    }
  });

  await runTest('Admin cannot disable own account', async () => {
    const { res } = await admin.request('/api/auth/me');
    expect(res.status === 200, `Expected 200, got ${res.status}`);
    const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: '' } })).json().catch(() => null);
    // Fallback to direct call with current session
    const meCall = await admin.request('/api/auth/me');
    const meId = meCall.body?.user?.id;
    expect(typeof meId === 'string' && meId.length > 0, 'Missing authenticated user id');

    const patch = await admin.request(`/api/admin/staff-users/${meId}/access`, {
      method: 'PATCH',
      body: JSON.stringify({ active: false }),
    });

    expect(patch.res.status === 400, `Expected 400, got ${patch.res.status}`);
  });

  await runTest('Admin can toggle staff access', async () => {
    if (!firstStaffUserId) {
      log('  No staff users returned; skipping toggle assertion.');
      return;
    }

    const current = await admin.request('/api/admin/staff-users');
    const target = (current.body || []).find((u) => u.id === firstStaffUserId);
    expect(!!target, 'Target staff user not found');

    const nextActive = !target.active;
    const patch = await admin.request(`/api/admin/staff-users/${firstStaffUserId}/access`, {
      method: 'PATCH',
      body: JSON.stringify({ active: nextActive }),
    });
    expect(patch.res.status === 200, `Expected 200, got ${patch.res.status}`);
    expect(patch.body?.active === nextActive, 'Staff active toggle did not apply');

    // Revert to original state
    const revert = await admin.request(`/api/admin/staff-users/${firstStaffUserId}/access`, {
      method: 'PATCH',
      body: JSON.stringify({ active: target.active }),
    });
    expect(revert.res.status === 200, `Revert failed (${revert.res.status})`);
  });

  await runTest('Inactive staff cannot log in (and can after reactivation)', async () => {
    const staffUsers = await admin.request('/api/admin/staff-users');
    expect(staffUsers.res.status === 200, `Expected 200, got ${staffUsers.res.status}`);

    const nurseUser = (staffUsers.body || []).find((u) => u.role === 'NURSE' && u.email === users.nurse.email);
    expect(!!nurseUser, 'Could not find nurse user for access test');

    const disable = await admin.request(`/api/admin/staff-users/${nurseUser.id}/access`, {
      method: 'PATCH',
      body: JSON.stringify({ active: false }),
    });
    expect(disable.res.status === 200, `Disable failed (${disable.res.status})`);

    const nurseFresh = createClient();
    const deniedLogin = await nurseFresh.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: users.nurse.email, password: users.nurse.password }),
    });
    expect(deniedLogin.res.status === 401, `Expected 401 for inactive login, got ${deniedLogin.res.status}`);

    const enable = await admin.request(`/api/admin/staff-users/${nurseUser.id}/access`, {
      method: 'PATCH',
      body: JSON.stringify({ active: true }),
    });
    expect(enable.res.status === 200, `Re-enable failed (${enable.res.status})`);

    const restoredLogin = await nurseFresh.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: users.nurse.email, password: users.nurse.password }),
    });
    expect(restoredLogin.res.status === 200, `Expected 200 after reactivation, got ${restoredLogin.res.status}`);
  });

  const uniqueEmail = `qa-patient-${Date.now()}@example.com`;

  await runTest('Patient registration validates required fields', async () => {
    const { res } = await admin.request('/api/auth/register-patient', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(res.status === 400, `Expected 400, got ${res.status}`);
  });

  await runTest('Patient registration works with valid payload', async () => {
    const { res, body } = await admin.request('/api/auth/register-patient', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'QA Patient',
        nic: `1999${String(Date.now()).slice(-8)}`,
        email: uniqueEmail,
        password: 'password123',
        agreedToTerms: true,
      }),
    });

    expect(res.status === 201, `Expected 201, got ${res.status}`);
    expect(body?.email === uniqueEmail, 'Registered email mismatch');
    expect(body?.role === 'PATIENT', 'Expected PATIENT role');
  });

  await runTest('Patient registration blocks duplicate email', async () => {
    const { res } = await admin.request('/api/auth/register-patient', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'QA Patient Duplicate',
        nic: `2000${String(Date.now()).slice(-8)}`,
        email: uniqueEmail,
        password: 'password123',
        agreedToTerms: true,
      }),
    });

    expect(res.status === 409, `Expected 409, got ${res.status}`);
  });

  await runTest('NIC lookup handles malicious input safely', async () => {
    const attackPayload = encodeURIComponent("' OR 1=1 --");
    const { res, body } = await admin.request(`/api/fhir/Patient/by-nic/${attackPayload}`);
    expect(res.status === 200, `Expected 200, got ${res.status}`);
    expect(body?.patientId === null, 'Malicious NIC lookup should not match any patient');
  });

  await runTest('Appointment conflict detection blocks duplicate slot', async () => {
    const patientsRes = await admin.request('/api/fhir/Patient?limit=2&offset=0');
    expect(patientsRes.res.status === 200, `Expected 200, got ${patientsRes.res.status}`);

    const patients = Array.isArray(patientsRes.body?.data) ? patientsRes.body.data : [];
    expect(patients.length >= 1, 'Expected at least one patient for appointment test');

    const patientId = patients[0].id;

    let slotStart = null;
    let slotEnd = null;
    let baselineCreated = false;

    for (let i = 0; i < 12; i += 1) {
      const candidateStart = new Date(Date.now() + (3 * 24 * 60 * 60 * 1000) + (i * 45 * 60 * 1000));
      candidateStart.setSeconds(0, 0);
      const candidateEnd = new Date(candidateStart.getTime() + 30 * 60 * 1000);

      const first = await admin.request('/api/fhir/Appointment', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          doctorName: 'Dr. Nimal Perera',
          reasonText: 'QA conflict baseline',
          startAt: candidateStart.toISOString(),
          endAt: candidateEnd.toISOString(),
        }),
      });

      if (first.res.status === 201) {
        slotStart = candidateStart;
        slotEnd = candidateEnd;
        baselineCreated = true;
        break;
      }

      if (first.res.status !== 409) {
        throw new Error(`Expected 201 or 409 while finding slot, got ${first.res.status}`);
      }
    }

    expect(baselineCreated && slotStart && slotEnd, 'Could not find a free slot for conflict test');

    const second = await admin.request('/api/fhir/Appointment', {
      method: 'POST',
      body: JSON.stringify({
        patientId,
        doctorName: 'Dr. Nimal Perera',
        reasonText: 'QA conflict duplicate',
        startAt: slotStart.toISOString(),
        endAt: slotEnd.toISOString(),
      }),
    });
    expect(second.res.status === 409, `Expected 409 conflict, got ${second.res.status}`);
  });

  console.log(`\nQA summary: ${state.passed} passed, ${state.failed} failed`);
  if (state.failed > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('QA runner crashed:', error);
  process.exit(1);
});
