import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { Client } from 'pg';
import { requireDangerConfirmation } from './script-guards.ts';

async function setAdminPassword() {
  requireDangerConfirmation('set-admin-password');

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required.');
  }

  const password = process.env.OPENMRS_ADMIN_PASSWORD;
  if (!password || password.trim().length < 12) {
    throw new Error('OPENMRS_ADMIN_PASSWORD is required and must be at least 12 characters long.');
  }

  const client = new Client({ connectionString: databaseUrl });

  try {
    await client.connect();

    const hashedPassword = await bcrypt.hash(password, 12);
    const updateResult = await client.query(
      `UPDATE users SET password = $1 WHERE user_id = 1`,
      [hashedPassword]
    );

    if ((updateResult.rowCount || 0) === 0) {
      throw new Error('No admin user row found with user_id = 1.');
    }

    const verify = await client.query<{ user_id: number; username: string }>(
      `SELECT user_id, username FROM users WHERE user_id = 1 LIMIT 1`
    );

    console.log('[set-admin-password] Admin password updated successfully.');
    console.log('[set-admin-password] Verification:', verify.rows[0]);
  } catch (error: unknown) {
    console.error('[set-admin-password] Failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {
      // Ignore close failures.
    });
  }
}

setAdminPassword();
