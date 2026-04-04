import 'dotenv/config';
import { randomUUID } from 'crypto';
import { Client } from 'pg';
import { requireDangerConfirmation } from './script-guards.ts';

type InsertCounters = {
  nextConceptId: number;
  nextConceptNameId: number;
  nextConceptSetId: number;
};

type SetConfig = {
  name: string;
  description: string;
};

const OPENMRS_DEFAULT_DB_URL = 'postgresql://openmrs:StrongCommercialPassword123!@db:5432/openmrs';
const CREATOR_USER_ID = Number(process.env.OPENMRS_CREATOR_USER_ID || '1');

// Added the SYMPTOMS set to keep the Allergy set clean
const SETS: SetConfig[] = [
  { name: 'GP_DIAGNOSES_SET', description: 'Curated GP diagnosis concepts.' },
  { name: 'GP_DRUGS_SET', description: 'Curated GP drug concepts.' },
  { name: 'GP_INVESTIGATIONS_SET', description: 'Curated GP investigation/test concepts.' },
  { name: 'GP_ALLERGIES_SET', description: 'Curated GP true allergy concepts.' },
  { name: 'GP_SYMPTOMS_SET', description: 'Curated GP symptoms and findings.' },
];

const getInsertCounters = async (client: Client): Promise<InsertCounters> => {
  const conceptMaxResult = await client.query('SELECT MAX(concept_id) AS max_id FROM concept');
  const conceptNameMaxResult = await client.query('SELECT MAX(concept_name_id) AS max_id FROM concept_name');
  const conceptSetMaxResult = await client.query('SELECT MAX(concept_set_id) AS max_id FROM concept_set');

  return {
    nextConceptId: Number(conceptMaxResult.rows[0]?.max_id || 0) + 1,
    nextConceptNameId: Number(conceptNameMaxResult.rows[0]?.max_id || 0) + 1,
    nextConceptSetId: Number(conceptSetMaxResult.rows[0]?.max_id || 0) + 1,
  };
};

const resolveClassId = async (client: Client, classNames: string[]) => {
  for (const className of classNames) {
    const result = await client.query(
      'SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1',
      [className]
    );
    if (result.rows[0]?.concept_class_id) return result.rows[0].concept_class_id;
  }
  return null;
};

const resolveDatatypeId = async (client: Client) => {
  const na = await client.query('SELECT concept_datatype_id FROM concept_datatype WHERE lower(name) = lower($1) LIMIT 1', ['N/A']);
  if (na.rows[0]?.concept_datatype_id) return na.rows[0].concept_datatype_id;
  
  const coded = await client.query('SELECT concept_datatype_id FROM concept_datatype WHERE lower(name) = lower($1) LIMIT 1', ['Coded']);
  return coded.rows[0]?.concept_datatype_id || null;
};

const findSetConcept = async (client: Client, setName: string) => {
  const existing = await client.query(
    `SELECT c.concept_id FROM concept c
     JOIN concept_name cn ON cn.concept_id = c.concept_id
     WHERE c.retired = false AND c.is_set = true AND cn.voided = false AND lower(cn.name) = lower($1)
     LIMIT 1`,
    [setName]
  );
  return existing.rows[0]?.concept_id || null;
};

const ensureSetConcept = async (client: Client, counters: InsertCounters, params: { name: string; description: string; convSetClassId: number; datatypeId: number; }) => {
  const existingId = await findSetConcept(client, params.name);
  if (existingId) return existingId;

  const conceptId = counters.nextConceptId++;
  await client.query(
    `INSERT INTO concept (concept_id, retired, description, datatype_id, class_id, is_set, creator, date_created, uuid)
     VALUES ($1, false, $2, $3, $4, true, $5, NOW(), $6)`,
    [conceptId, params.description, params.datatypeId, params.convSetClassId, CREATOR_USER_ID, randomUUID()]
  );

  const conceptNameId = counters.nextConceptNameId++;
  await client.query(
    `INSERT INTO concept_name (concept_name_id, concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
     VALUES ($1, $2, $3, 'en', true, $4, NOW(), 'FULLY_SPECIFIED', false, $5)`,
    [conceptNameId, conceptId, params.name, CREATOR_USER_ID, randomUUID()]
  );

  return conceptId;
};

const loadMemberConceptIds = async (client: Client, params: { diagnosisClassId: number; drugClassId: number; testClassIds: number[]; allergyClassId: number; symptomClassIds: number[]; }) => {
  const fetchIds = async (query: string, values: any[] = []) => {
    const res = await client.query(query, values);
    return res.rows.map(r => r.concept_id);
  };

  const diagnoses = await fetchIds(`SELECT concept_id FROM concept WHERE class_id = $1 AND retired = false AND is_set = false`, [params.diagnosisClassId]);
  const drugs = await fetchIds(`SELECT concept_id FROM concept WHERE class_id = $1 AND retired = false AND is_set = false`, [params.drugClassId]);
  
  const testClassClause = params.testClassIds.length ? `class_id = ANY($1::int[])` : 'false';
  const investigations = await fetchIds(`SELECT concept_id FROM concept WHERE ${testClassClause} AND retired = false AND is_set = false`, [params.testClassIds]);
  
  // STRICT ALLERGY ISOLATION
  const allergies = await fetchIds(`SELECT concept_id FROM concept WHERE class_id = $1 AND retired = false AND is_set = false`, [params.allergyClassId]);

  const symptomClassClause = params.symptomClassIds.length ? `class_id = ANY($1::int[])` : 'false';
  const symptoms = await fetchIds(`SELECT concept_id FROM concept WHERE ${symptomClassClause} AND retired = false AND is_set = false`, [params.symptomClassIds]);

  return { diagnoses, drugs, investigations, allergies, symptoms };
};

const replaceSetMembers = async (client: Client, counters: InsertCounters, setConceptId: number, memberConceptIds: number[]) => {
  await client.query('DELETE FROM concept_set WHERE concept_set = $1', [setConceptId]);

  if (memberConceptIds.length === 0) return;

  const BATCH_SIZE = 5000;
  for (let i = 0; i < memberConceptIds.length; i += BATCH_SIZE) {
    const batch = memberConceptIds.slice(i, i + BATCH_SIZE);
    
    let queryArgs: any[] = [];
    let queryValues = [];
    let argIndex = 1;

    for (let j = 0; j < batch.length; j++) {
      const conceptSetId = counters.nextConceptSetId++;
      queryValues.push(`($${argIndex++}, $${argIndex++}, $${argIndex++}, $${argIndex++}, $${argIndex++}, NOW(), $${argIndex++})`);
      queryArgs.push(conceptSetId, batch[j], setConceptId, i + j + 1, CREATOR_USER_ID, randomUUID());
    }

    await client.query(
      `INSERT INTO concept_set (concept_set_id, concept_id, concept_set, sort_weight, creator, date_created, uuid) VALUES ${queryValues.join(',')}`,
      queryArgs
    );
  }
};

const main = async () => {
  requireDangerConfirmation('categorize-gp-concept-sets');

  const connectionString = process.env.OPENMRS_DB_URL || process.env.DATABASE_URL || OPENMRS_DEFAULT_DB_URL;
  const client = new Client({ connectionString });

  await client.connect();

  try {
    const convSetClassId = await resolveClassId(client, ['ConvSet']);
    const diagnosisClassId = await resolveClassId(client, ['Diagnosis']);
    const drugClassId = await resolveClassId(client, ['Drug']);
    const testClassId = await resolveClassId(client, ['Test']);
    const procedureClassId = await resolveClassId(client, ['Procedure']);
    const allergyClassId = await resolveClassId(client, ['Allergy']);
    
    const symptomClassIds = [
      await resolveClassId(client, ['Finding']),
      await resolveClassId(client, ['Symptom']),
      await resolveClassId(client, ['Symptom/Finding'])
    ].filter(Number.isInteger) as number[];

    const datatypeId = await resolveDatatypeId(client);

    if (!convSetClassId || !diagnosisClassId || !drugClassId || !datatypeId || !allergyClassId) throw new Error('Missing required concept classes.');
    
    const testClassIds = [testClassId, procedureClassId].filter(Number.isInteger) as number[];

    await client.query('BEGIN');

    const counters = await getInsertCounters(client);
    const setIds = new Map<string, number>();

    for (const set of SETS) {
      const setId = await ensureSetConcept(client, counters, { name: set.name, description: set.description, convSetClassId, datatypeId });
      setIds.set(set.name, setId);
    }

    const members = await loadMemberConceptIds(client, { diagnosisClassId, drugClassId, testClassIds, allergyClassId, symptomClassIds });

    console.log('[categorize-gp] Mapping sets. This may take a moment for large datasets...');
    await replaceSetMembers(client, counters, setIds.get('GP_DIAGNOSES_SET')!, members.diagnoses);
    await replaceSetMembers(client, counters, setIds.get('GP_DRUGS_SET')!, members.drugs);
    await replaceSetMembers(client, counters, setIds.get('GP_INVESTIGATIONS_SET')!, members.investigations);
    await replaceSetMembers(client, counters, setIds.get('GP_ALLERGIES_SET')!, members.allergies);
    await replaceSetMembers(client, counters, setIds.get('GP_SYMPTOMS_SET')!, members.symptoms);

    // CRITICAL: Sequence Protection
    const seqCheck = await client.query(`SELECT pg_get_serial_sequence('concept_set', 'concept_set_id') AS seq_name`);
    const seqName = seqCheck.rows[0]?.seq_name;
    if (seqName) {
        const maxIdResult = await client.query(`SELECT COALESCE(MAX(concept_set_id), 0) as max FROM concept_set`);
        const safeMaxId = Math.max(Number(maxIdResult.rows[0].max), 1);
        await client.query(`SELECT setval($1, $2, true)`, [seqName, safeMaxId]);
    }

    await client.query('COMMIT');

    console.log('=== GP Concept Set Categorization Complete ===');
    console.log(`GP_DIAGNOSES_SET members: ${members.diagnoses.length}`);
    console.log(`GP_DRUGS_SET members: ${members.drugs.length}`);
    console.log(`GP_INVESTIGATIONS_SET members: ${members.investigations.length}`);
    console.log(`GP_ALLERGIES_SET members: ${members.allergies.length}`);
    console.log(`GP_SYMPTOMS_SET members: ${members.symptoms.length}`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
};

main().catch(console.error);