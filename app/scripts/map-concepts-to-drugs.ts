import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

type ConceptCandidate = {
  concept_id: number;
  drug_name: string;
  class_name: string;
};

const CREATOR_USER_ID = Number(process.env.OPENMRS_CREATOR_USER_ID || '1');

// --- HELPER: Regex to extract strength from name ---
const extractStrength = (fullName: string) => {
  // Matches patterns like 500mg, 10ml, 5mcg, 1.5mg, etc.
  const strengthRegex = /(\d+(\.\d+)?\s*(mg|ml|mcg|g|ug|units|iu|%))/i;
  const match = fullName.match(strengthRegex);
  
  if (match) {
    const strength = match[0];
    // Remove the strength from the name to keep it clean
    const cleanName = fullName.replace(strength, '').replace(/\s+/g, ' ').trim();
    return { cleanName, strength };
  }
  
  return { cleanName: fullName, strength: 'N/A' };
};

const loadEnvIfPresent = () => {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env'),
  ];

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const content = fs.readFileSync(envPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      let value = trimmed.slice(idx + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  }
};

const resolveSchema = async (client: Client): Promise<string> => {
  const schemaResult = await client.query<{ table_schema: string }>(`
    SELECT t.table_schema
    FROM information_schema.tables t
    WHERE t.table_name IN ('concept', 'concept_class', 'concept_name', 'drug')
    GROUP BY t.table_schema
    HAVING COUNT(DISTINCT t.table_name) = 4
    ORDER BY
      CASE
        WHEN t.table_schema = 'emrflex_inventory' THEN 0
        WHEN t.table_schema = 'public' THEN 1
        ELSE 2
      END,
      t.table_schema
    LIMIT 1
  `);
  if (schemaResult.rowCount && schemaResult.rows[0]?.table_schema) return schemaResult.rows[0].table_schema;
  throw new Error('Could not find a schema containing concept/concept_name/concept_class/drug tables.');
};

const fetchCandidates = async (client: Client, schema: string): Promise<ConceptCandidate[]> => {
  const result = await client.query<ConceptCandidate>(`
    SELECT
      c.concept_id,
      COALESCE(preferred_name.name, any_name.name, 'Drug Concept ' || c.concept_id::text) AS drug_name,
      cc.name AS class_name
    FROM ${schema}.concept c
    INNER JOIN ${schema}.concept_class cc ON cc.concept_class_id = c.class_id
    LEFT JOIN LATERAL (
      SELECT cn.name FROM ${schema}.concept_name cn
      WHERE cn.concept_id = c.concept_id AND cn.voided = FALSE AND cn.locale = 'en' AND cn.locale_preferred = TRUE
      LIMIT 1
    ) preferred_name ON TRUE
    LEFT JOIN LATERAL (
      SELECT cn.name FROM ${schema}.concept_name cn
      WHERE cn.concept_id = c.concept_id AND cn.voided = FALSE AND cn.locale = 'en'
      LIMIT 1
    ) any_name ON TRUE
    WHERE c.retired = FALSE
      AND (
        LOWER(cc.name) IN ('drug', 'medset', 'pharmacologic drug class', 'drug form')
        OR EXISTS (
          SELECT 1 FROM ${schema}.concept_name cn2
          WHERE cn2.concept_id = c.concept_id AND cn2.voided = FALSE
          AND cn2.name ~* '(\\bmg\\b|\\bml\\b|tablet|capsule|syrup|injection|ointment|cream|drops)'
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM ${schema}.drug d WHERE d.concept_id = c.concept_id
      )
    ORDER BY c.concept_id ASC
  `);
  return result.rows;
};

const main = async () => {
  loadEnvIfPresent();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const schema = await resolveSchema(client);
    
    // Sync Serial Sequence to avoid PK collisions
    const serialResult = await client.query<{ seq_name: string | null }>(
      `SELECT pg_get_serial_sequence($1, 'drug_id') AS seq_name`,
      [`${schema}.drug`]
    );
    const serialSequence = serialResult.rows[0]?.seq_name;
    if (serialSequence) {
      const maxIdResult = await client.query(`SELECT COALESCE(MAX(drug_id), 0) as max FROM ${schema}.drug`);
      const safeMaxId = Math.max(Number(maxIdResult.rows[0].max), 1);
      await client.query(`SELECT setval($1, $2, true)`, [serialSequence, safeMaxId]);
    }

    const candidates = await fetchCandidates(client, schema);
    if (candidates.length === 0) {
      console.log(`[map-concepts-to-drugs] No missing drugs found.`);
      return;
    }

    await client.query('BEGIN');
    let inserted = 0;

    for (const row of candidates) {
      // SMART PART: Extract strength from the raw OCL name
      const { cleanName, strength } = extractStrength(row.drug_name);
      const finalName = cleanName.slice(0, 255) || `Drug ${row.concept_id}`;

      const insertResult = await client.query(
        `INSERT INTO ${schema}.drug (
          drug_id, concept_id, name, combination, creator, date_created, retired, uuid, strength
        )
        SELECT nextval($1::regclass), $2, $3, FALSE, $4, NOW(), FALSE, $5, $6
        WHERE NOT EXISTS (SELECT 1 FROM ${schema}.drug d WHERE d.concept_id = $2)`,
        [serialSequence, row.concept_id, finalName, CREATOR_USER_ID, randomUUID(), strength]
      );
      inserted += (insertResult.rowCount || 0);
    }

    await client.query('COMMIT');
    console.log(`[map-concepts-to-drugs] Successfully mapped ${inserted} drugs.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
};

main().catch(console.error);