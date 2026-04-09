import 'dotenv/config';
import fs from "fs";
import path from "path";
import { Client } from 'pg';

type MohlkRow = {
  sr_code: string;
  fullConceptName: string;
  form?: string | null;
  source?: string | null;
  has_price_match?: boolean;
  price?: string | null;
};

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required.');
}

const client = new Client({ connectionString: databaseUrl });

const DATA_FILE = path.join(process.cwd(), "scripts", "combined_drugs_import.json");

const DRUG_SPLIT_REGEX = /(?:Tablet|Tab\.?|Capsule|Cap\.?|Injection|Inj\.?|Suspension|Syrup|Cream|Ointment|Drop|Gel|Solution|Suppository|Pessary|Inhaler|Lotion)/i;

const extractStrength = (name: string): string | null => {
  const compact = name.replace(/\s+/g, ' ').trim();
  const direct = compact.match(/\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|units?|%)(?:\s*\/\s*\d*(?:mg|ml|g))?)\b/i);
  if (direct?.[1]) return direct[1].replace(/\s+/g, '');

  const fallback = compact.match(/\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|units?|%))\b/i);
  return fallback?.[1]?.replace(/\s+/g, '') ?? null;
};

const inferGeneric = (fullConceptName: string): string => {
  const parsed = fullConceptName.split(DRUG_SPLIT_REGEX)[0]?.trim();
  return parsed || fullConceptName.trim();
};

const resolveCielUuid = async (
  fullConceptName: string,
  parsedGeneric: string,
  cache: Map<string, string | null>
): Promise<string | null> => {
  const key = `${fullConceptName}||${parsedGeneric}`.toLowerCase();
  if (cache.has(key)) return cache.get(key) ?? null;

  const queries = [
    fullConceptName,
    parsedGeneric,
  ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

  for (const candidate of queries) {
    const exact = await client.query<{ uuid: string }>(`
      SELECT c.uuid
      FROM public.concept_name cn
      JOIN public.concept c ON cn.concept_id = c.concept_id
      JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
      WHERE c.retired = false
        AND cn.voided = false
        AND cn.locale = 'en'
        AND LOWER(cc.name) = 'drug'
        AND LOWER(cn.name) = LOWER($1)
      ORDER BY cn.locale_preferred DESC, cn.concept_name_id ASC
      LIMIT 1
    `, [candidate]);

    if (exact.rows[0]?.uuid) {
      cache.set(key, exact.rows[0].uuid);
      return exact.rows[0].uuid;
    }
  }

  cache.set(key, null);
  return null;
};

async function main() {
  console.log("Starting MOHLK drug import...");

  await client.connect();

  if (!fs.existsSync(DATA_FILE)) {
    console.error(`Error: Data file not found at ${DATA_FILE}`);
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8")) as MohlkRow[];
  console.log(`Loaded ${data.length} drugs from JSON.`);

  let newRecords = 0;
  let updatedRecords = 0;
  let matchedConcepts = 0;
  const conceptCache = new Map<string, string | null>();

  for (const item of data) {
    const { sr_code, fullConceptName, form, source, has_price_match, price } = item;
    const parsedGeneric = inferGeneric(fullConceptName);
    const strength = extractStrength(fullConceptName);

    let ciel_uuid: string | null = null;
    try {
      ciel_uuid = await resolveCielUuid(fullConceptName, parsedGeneric, conceptCache);
      if (ciel_uuid) {
        matchedConcepts++;
      }
    } catch (e) {
      console.warn("DB lookup error for", fullConceptName, ":", String(e));
    }

    // Upsert into emrflex_inventory.mohlk_drug
    try {
      const existingResult = await client.query(
        `SELECT id FROM emrflex_inventory.mohlk_drug WHERE id = $1`,
        [sr_code]
      );
      const existing = existingResult.rows;

      if (existing && existing.length > 0) {
        await client.query(`
          UPDATE emrflex_inventory.mohlk_drug 
          SET 
            display_name = $2,
            generic_name = $3,
            strength = $4,
            form = $5,
            ciel_uuid = $6,
            has_price_match = $7,
            price = $8,
            source = $9,
            updated_at = NOW()
          WHERE id = $1
        `, [sr_code, fullConceptName, parsedGeneric, strength, form ?? null, ciel_uuid, Boolean(has_price_match), price ?? null, source ?? null]);
        updatedRecords++;
      } else {
        await client.query(`
          INSERT INTO emrflex_inventory.mohlk_drug (
            id, display_name, generic_name, strength, form, ciel_uuid, has_price_match, price, source
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `, [sr_code, fullConceptName, parsedGeneric, strength, form ?? null, ciel_uuid, Boolean(has_price_match), price ?? null, source ?? null]);
        newRecords++;
      }
    } catch(e) {
      console.error(`Failed to upsert ${sr_code}`, e);
    }
  }

  console.log("-----------------------------------------");
  console.log("Import Complete!");
  console.log(`Total processed: ${data.length}`);
  console.log(`New records created: ${newRecords}`);
  console.log(`Records updated: ${updatedRecords}`);
  console.log(`CIEL Concept Matches: ${matchedConcepts} (~${Math.round((matchedConcepts/data.length)*100)}%)`);
  console.log(`MOHLK staging rows available for search/approval: ${data.length}`);
  console.log("-----------------------------------------");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await client.end();
  });
