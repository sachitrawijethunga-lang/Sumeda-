import "dotenv/config";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import { Client } from "pg";
import { requireDangerConfirmation } from '../script-guards.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required.");
}

const client = new Client({ connectionString: databaseUrl });

const DEFAULT_PASSWORD = process.env.EMR_RESET_PASSWORD;
if (!DEFAULT_PASSWORD || DEFAULT_PASSWORD.trim().length < 12) {
  throw new Error("EMR_RESET_PASSWORD is required and must be at least 12 characters.");
}

type StaffRole = "ADMIN" | "DOCTOR" | "NURSE";

const hasColumn = (columns: Set<string>, name: string) => columns.has(name);

async function upsertUser(
  columns: Set<string>,
  email: string,
  role: StaffRole,
  displayName: string
) {
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 12);

  const updateClauses: string[] = [];
  const updateValues: unknown[] = [];
  let updateIndex = 1;

  if (hasColumn(columns, "passwordHash")) {
    updateClauses.push(`"passwordHash" = $${updateIndex++}`);
    updateValues.push(passwordHash);
  }
  if (hasColumn(columns, "role")) {
    updateClauses.push(`"role" = $${updateIndex++}`);
    updateValues.push(role);
  }
  if (hasColumn(columns, "displayName")) {
    updateClauses.push(`"displayName" = $${updateIndex++}`);
    updateValues.push(displayName);
  }
  if (hasColumn(columns, "active")) {
    updateClauses.push(`"active" = $${updateIndex++}`);
    updateValues.push(true);
  }

  if (updateClauses.length === 0) {
    throw new Error("No updatable auth columns found in UserAccount table.");
  }

  updateValues.push(email);

  const updateResult = await client.query(
    `UPDATE "UserAccount" SET ${updateClauses.join(", ")} WHERE "email" = $${updateIndex}`,
    updateValues
  );

  if (updateResult.rowCount && updateResult.rowCount > 0) {
    return;
  }

  const insertColumns: string[] = [];
  const insertPlaceholders: string[] = [];
  const insertValues: unknown[] = [];
  let insertIndex = 1;

  const addInsert = (column: string, value: unknown) => {
    insertColumns.push(`"${column}"`);
    insertPlaceholders.push(`$${insertIndex++}`);
    insertValues.push(value);
  };

  if (hasColumn(columns, "id")) {
    addInsert("id", randomUUID());
  }
  addInsert("email", email);
  if (hasColumn(columns, "passwordHash")) {
    addInsert("passwordHash", passwordHash);
  }
  if (hasColumn(columns, "role")) {
    addInsert("role", role);
  }
  if (hasColumn(columns, "displayName")) {
    addInsert("displayName", displayName);
  }
  if (hasColumn(columns, "active")) {
    addInsert("active", true);
  }

  await client.query(
    `INSERT INTO "UserAccount" (${insertColumns.join(", ")}) VALUES (${insertPlaceholders.join(", ")})`,
    insertValues
  );
}

async function main() {
  requireDangerConfirmation('reset-auth-users');

  console.log("Resetting auth users...");

  await client.connect();

  const tableExists = await client.query(
    `
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'UserAccount'
      LIMIT 1
    `
  );

  if (tableExists.rowCount === 0) {
    throw new Error('Table "UserAccount" does not exist. Run schema sync first (prisma db push).');
  }

  const columnsResult = await client.query<{
    column_name: string;
  }>(
    `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'UserAccount'
    `
  );

  const columns = new Set(columnsResult.rows.map((r) => r.column_name));
  if (!hasColumn(columns, "email")) {
    throw new Error('Column "email" is missing in UserAccount. Cannot reset users.');
  }

  await upsertUser(columns, "admin@emrflex.local", "ADMIN", "System Admin");
  await upsertUser(columns, "doctor@emrflex.local", "DOCTOR", "Dr. Nimal Perera");
  await upsertUser(columns, "nurse@emrflex.local", "NURSE", "Nurse Dilani Fernando");

  console.log("Done.");
  console.log("Users reset:");
  console.log("- admin@emrflex.local");
  console.log("- doctor@emrflex.local");
  console.log("- nurse@emrflex.local");
  console.log(`Password: ${DEFAULT_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error("Reset failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await client.end();
  });
