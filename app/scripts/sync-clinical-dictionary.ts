import https from "https";
import { randomUUID } from "crypto";
import { Client } from "pg";
import { requireDangerConfirmation } from "./script-guards.ts";

type OclName = {
  name?: string;
  locale?: string;
  locale_preferred?: boolean;
};

type OclDescription = {
  description?: string;
  locale?: string;
};

type OclConcept = {
  id?: string;
  external_id?: string;
  concept_class?: string;
  datatype?: string;
  display_name?: string;
  names?: OclName[];
  descriptions?: OclDescription[];
  retired?: boolean;
};

type OclMapping = {
  from_concept_code?: string;
  to_concept_code?: string;
  to_concept_name?: string | null;
  to_concept_name_resolved?: string | null;
  to_source_name?: string | null;
  to_source_url?: string | null;
  map_type?: string | null;
};

type ClinicalConcept = {
  oclCode: string;
  name: string;
  description: string | null;
};

const OCL_BASE = "https://api.openconceptlab.org/orgs/CIEL/sources/CIEL";
const OCL_HOST = "api.openconceptlab.org";
const OCL_IP_FALLBACKS = [
  "18.117.59.96",
  "18.190.203.147",
  "3.18.188.68",
];

const OPENMRS_DEFAULT_DB_URL =
  "postgresql://openmrs:StrongCommercialPassword123!@db:5432/openmrs";

const CREATOR_USER_ID = Number(process.env.OPENMRS_CREATOR_USER_ID || "1");
const DIAGNOSIS_TARGET = 50;
const ALLERGY_TARGET = 30;
const DRUG_TARGET = 200;
const DRUG_VALIDATION_MIN_COUNT = 200;

const CONCEPT_SEQ = "public.concept_concept_id_seq";
const CONCEPT_NAME_SEQ = "public.concept_name_concept_name_id_seq";
const DRUG_SEQ = "public.drug_drug_id_seq";
const CONCEPT_REFERENCE_TERM_SEQ = "public.concept_reference_term_concept_reference_term_id_seq";
const CONCEPT_REFERENCE_MAP_SEQ = "public.concept_reference_map_concept_map_id_seq";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const asArray = <T>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object" && Array.isArray((value as { results?: unknown[] }).results)) {
    return (value as { results: T[] }).results;
  }
  return [];
};

const clip = (value: string | undefined | null, max = 500) => {
  const normalized = (value || "").trim().replace(/\s+/g, " ");
  if (!normalized) return "";
  return normalized.length > max ? normalized.slice(0, max) : normalized;
};

const pickPreferredName = (concept: OclConcept) => {
  const names = Array.isArray(concept.names) ? concept.names : [];
  const preferredEn = names.find((n) => n.locale === "en" && n.locale_preferred && clip(n.name));
  if (preferredEn?.name) return clip(preferredEn.name, 255);

  const firstEn = names.find((n) => n.locale === "en" && clip(n.name));
  if (firstEn?.name) return clip(firstEn.name, 255);

  const firstAny = names.find((n) => clip(n.name));
  if (firstAny?.name) return clip(firstAny.name, 255);

  return clip(concept.display_name, 255);
};

const pickDescription = (concept: OclConcept) => {
  const descriptions = Array.isArray(concept.descriptions) ? concept.descriptions : [];
  const en = descriptions.find((d) => d.locale === "en" && clip(d.description));
  if (en?.description) return clip(en.description, 500);

  const firstAny = descriptions.find((d) => clip(d.description));
  if (firstAny?.description) return clip(firstAny.description, 500);

  return "";
};

const httpsGetViaIp = (ip: string, pathAndQuery: string): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: ip,
        port: 443,
        path: pathAndQuery,
        method: "GET",
        servername: OCL_HOST,
        headers: {
          Host: OCL_HOST,
          Accept: "application/json",
        },
      },
      (response) => {
        let data = "";
        response.on("data", (chunk) => {
          data += chunk;
        });
        response.on("end", () => {
          if ((response.statusCode || 500) >= 400) {
            reject(new Error(`OCL IP fallback ${ip} returned HTTP ${response.statusCode}`));
            return;
          }

          try {
            resolve(JSON.parse(data));
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    request.on("error", reject);
    request.end();
  });

const oclGetJson = async (pathAndQuery: string): Promise<unknown> => {
  const fullUrl = `${OCL_BASE}${pathAndQuery}`;

  try {
    const response = await fetch(fullUrl, {
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new Error(`OCL returned HTTP ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    for (const ip of OCL_IP_FALLBACKS) {
      try {
        return await httpsGetViaIp(ip, pathAndQuery);
      } catch {
        await sleep(150);
      }
    }

    throw new Error(`Unable to fetch OCL data for ${pathAndQuery}: ${(error as Error).message}`);
  }
};

const parseDbUrl = (rawUrl: string) => {
  const parsed = new URL(rawUrl);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || "5432"),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, "") || "openmrs",
  };
};

const nextId = async (client: Client, sequenceName: string): Promise<number> => {
  const result = await client.query<{ id: string }>("SELECT nextval($1) AS id", [sequenceName]);
  return Number(result.rows[0].id);
};

const alignSequenceToTableMax = async (
  client: Client,
  sequenceName: string,
  tableName: string,
  idColumn: string
) => {
  await client.query(
    `SELECT setval($1, COALESCE((SELECT MAX(${idColumn}) FROM ${tableName}), 0) + 1, false)`,
    [sequenceName]
  );
};

const resolveReferenceIds = async (client: Client) => {
  const resolveClassByName = async (name: string) =>
    client.query<{ concept_class_id: number }>(
      "SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1",
      [name]
    );

  const diagnosisClass = await client.query<{ concept_class_id: number }>(
    "SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1",
    ["Diagnosis"]
  );
  const drugClass = await client.query<{ concept_class_id: number }>(
    "SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1",
    ["Drug"]
  );
  const allergyClassCandidates = ["Allergy", "Finding", "Symptom"];
  let allergyClassId: number | null = null;
  for (const candidate of allergyClassCandidates) {
    const result = await resolveClassByName(candidate);
    if (result.rows[0]?.concept_class_id) {
      allergyClassId = result.rows[0].concept_class_id;
      break;
    }
  }
  const naDatatype = await client.query<{ concept_datatype_id: number }>(
    "SELECT concept_datatype_id FROM concept_datatype WHERE lower(name) = lower($1) LIMIT 1",
    ["N/A"]
  );
  const codedDatatype = await client.query<{ concept_datatype_id: number }>(
    "SELECT concept_datatype_id FROM concept_datatype WHERE lower(name) = lower($1) LIMIT 1",
    ["Coded"]
  );
  const sameAsMapType = await client.query<{ concept_map_type_id: number }>(
    "SELECT concept_map_type_id FROM concept_map_type WHERE upper(name) = 'SAME-AS' LIMIT 1"
  );
  const icd10Source = await client.query<{ concept_source_id: number }>(
    "SELECT concept_source_id FROM concept_reference_source WHERE name = $1 LIMIT 1",
    ["ICD-10-WHO"]
  );

  if (!diagnosisClass.rows[0] || !drugClass.rows[0]) {
    throw new Error("Required concept classes Diagnosis/Drug were not found.");
  }
  if (!allergyClassId) {
    throw new Error("Required concept class for allergies was not found (Allergy/Finding/Symptom).");
  }
  if (!naDatatype.rows[0] && !codedDatatype.rows[0]) {
    throw new Error("No usable concept datatype found (N/A or Coded).");
  }
  if (!sameAsMapType.rows[0]) {
    throw new Error("Required concept_map_type SAME-AS was not found.");
  }
  if (!icd10Source.rows[0]) {
    throw new Error("Required concept_reference_source ICD-10-WHO was not found.");
  }

  return {
    diagnosisClassId: diagnosisClass.rows[0].concept_class_id,
    allergyClassId,
    drugClassId: drugClass.rows[0].concept_class_id,
    naDatatypeId: naDatatype.rows[0]?.concept_datatype_id || codedDatatype.rows[0].concept_datatype_id,
    sameAsMapTypeId: sameAsMapType.rows[0].concept_map_type_id,
    icd10SourceId: icd10Source.rows[0].concept_source_id,
  };
};

const fetchClinicalConcepts = async (conceptClass: "Diagnosis" | "Drug" | "Allergy", targetCount: number, initialOffset = 0) => {
  const selected: ClinicalConcept[] = [];
  const seenCodes = new Set<string>();
  let offset = initialOffset;
  const limit = 100;

  while (selected.length < targetCount) {
    const payload = await oclGetJson(
      `/concepts/?concept_class=${encodeURIComponent(conceptClass)}&limit=${limit}&offset=${offset}&verbose=true`
    );
    const rows = asArray<OclConcept>(payload);

    if (rows.length === 0) {
      break;
    }

    for (const concept of rows) {
      if (concept.retired) continue;
      const oclCode = clip(concept.id || concept.external_id, 64);
      const name = pickPreferredName(concept);
      if (!oclCode || !name || seenCodes.has(oclCode)) continue;

      seenCodes.add(oclCode);
      selected.push({
        oclCode,
        name,
        description: clip(pickDescription(concept), 500) || null,
      });

      if (selected.length >= targetCount) {
        break;
      }
    }

    offset += rows.length;
    await sleep(100);
  }

  return selected;
};

const fetchIcd10Mappings = async (fromConceptCode: string) => {
  const payload = await oclGetJson(`/mappings/?from_concept_code=${encodeURIComponent(fromConceptCode)}&limit=250`);
  const rows = asArray<OclMapping>(payload);

  const mapped = rows
    .filter((m) => {
      const sourceName = (m.to_source_name || "").trim();
      const sourceUrl = (m.to_source_url || "").trim();
      return sourceName === "ICD-10-WHO" || sourceUrl.includes("/sources/ICD-10-WHO/");
    })
    .map((m) => ({
      code: clip(m.to_concept_code, 255),
      name: clip(m.to_concept_name_resolved || m.to_concept_name || "", 255) || null,
      mapType: clip(m.map_type || "SAME-AS", 64) || "SAME-AS",
    }))
    .filter((m) => !!m.code);

  const uniqueByCode = new Map<string, { code: string; name: string | null; mapType: string }>();
  for (const entry of mapped) {
    if (!uniqueByCode.has(entry.code)) {
      uniqueByCode.set(entry.code, entry);
    }
  }

  return [...uniqueByCode.values()];
};

const findConceptByNameAndClass = async (client: Client, name: string, classId: number) => {
  const existing = await client.query<{ concept_id: number }>(
    `SELECT c.concept_id
     FROM concept c
     JOIN concept_name cn ON cn.concept_id = c.concept_id
     WHERE c.class_id = $2
       AND cn.voided = false
       AND lower(cn.name) = lower($1)
     ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
     LIMIT 1`,
    [name, classId]
  );

  return existing.rows[0]?.concept_id || null;
};

const ensureConcept = async (
  client: Client,
  params: {
    classId: number;
    datatypeId: number;
    name: string;
    description: string | null;
  }
) => {
  const foundConceptId = await findConceptByNameAndClass(client, params.name, params.classId);
  if (foundConceptId) {
    return { conceptId: foundConceptId, created: false };
  }

  const conceptId = await nextId(client, CONCEPT_SEQ);
  await client.query(
    `INSERT INTO concept
      (concept_id, retired, short_name, description, form_text, datatype_id, class_id, is_set, creator, date_created, version, uuid)
     VALUES
      ($1, false, NULL, $2, NULL, $3, $4, false, $5, NOW(), NULL, $6)`,
    [conceptId, params.description, params.datatypeId, params.classId, CREATOR_USER_ID, randomUUID()]
  );

  const conceptNameId = await nextId(client, CONCEPT_NAME_SEQ);
  await client.query(
    `INSERT INTO concept_name
      (concept_name_id, concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
     VALUES
      ($1, $2, $3, 'en', true, $4, NOW(), 'FULLY_SPECIFIED', false, $5)`,
    [conceptNameId, conceptId, params.name, CREATOR_USER_ID, randomUUID()]
  );

  return { conceptId, created: true };
};

const ensureIcd10Term = async (
  client: Client,
  params: {
    icd10SourceId: number;
    code: string;
    name: string | null;
  }
) => {
  const existing = await client.query<{ concept_reference_term_id: number }>(
    `SELECT concept_reference_term_id
     FROM concept_reference_term
     WHERE concept_source_id = $1
       AND code = $2
       AND retired = false
     LIMIT 1`,
    [params.icd10SourceId, params.code]
  );

  if (existing.rows[0]) {
    return existing.rows[0].concept_reference_term_id;
  }

  const termId = await nextId(client, CONCEPT_REFERENCE_TERM_SEQ);
  await client.query(
    `INSERT INTO concept_reference_term
      (concept_reference_term_id, concept_source_id, name, code, version, description, creator, date_created, retired, uuid)
     VALUES
      ($1, $2, $3, $4, NULL, NULL, $5, NOW(), false, $6)`,
    [termId, params.icd10SourceId, params.name, params.code, CREATOR_USER_ID, randomUUID()]
  );

  return termId;
};

const ensureConceptReferenceMap = async (
  client: Client,
  params: {
    conceptId: number;
    conceptReferenceTermId: number;
    conceptMapTypeId: number;
  }
) => {
  const existing = await client.query<{ concept_map_id: number }>(
    `SELECT concept_map_id
     FROM concept_reference_map
     WHERE concept_id = $1
       AND concept_reference_term_id = $2
       AND concept_map_type_id = $3
     LIMIT 1`,
    [params.conceptId, params.conceptReferenceTermId, params.conceptMapTypeId]
  );

  if (existing.rows[0]) {
    return false;
  }

  const mapId = await nextId(client, CONCEPT_REFERENCE_MAP_SEQ);
  await client.query(
    `INSERT INTO concept_reference_map
      (concept_map_id, concept_reference_term_id, concept_map_type_id, creator, date_created, concept_id, uuid)
     VALUES
      ($1, $2, $3, $4, NOW(), $5, $6)`,
    [mapId, params.conceptReferenceTermId, params.conceptMapTypeId, CREATOR_USER_ID, params.conceptId, randomUUID()]
  );

  return true;
};

const buildDrugName = (genericName: string) => {
  const hasDose = /\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|ml|iu|units?)\b/i.test(genericName);
  if (hasDose) return genericName;
  return `${genericName} 500mg`;
};

const ensureDrugRow = async (client: Client, conceptId: number, dosageName: string) => {
  const existing = await client.query<{ drug_id: number }>(
    "SELECT drug_id FROM drug WHERE concept_id = $1 AND retired = false LIMIT 1",
    [conceptId]
  );

  if (existing.rows[0]) {
    return { created: false, drugId: existing.rows[0].drug_id };
  }

  const drugId = await nextId(client, DRUG_SEQ);
  await client.query(
    `INSERT INTO drug
      (drug_id, concept_id, name, combination, dosage_form, maximum_daily_dose, minimum_daily_dose, route, creator, date_created, retired, uuid)
     VALUES
      ($1, $2, $3, false, NULL, NULL, NULL, NULL, $4, NOW(), false, $5)`,
    [drugId, conceptId, dosageName, CREATOR_USER_ID, randomUUID()]
  );

  return { created: true, drugId };
};

const getDiagnosisCount = async (client: Client) => {
  const result = await client.query<{ count: string }>(
    `SELECT count(*)
     FROM concept c
     JOIN concept_class cc ON c.class_id = cc.concept_class_id
     WHERE cc.name = 'Diagnosis'`
  );
  return Number(result.rows[0].count);
};

const getDrugCount = async (client: Client) => {
  const result = await client.query<{ count: string }>("SELECT count(*) FROM drug");
  return Number(result.rows[0].count);
};

const getAllergyCount = async (client: Client, allergyClassId: number) => {
  const result = await client.query<{ count: string }>(
    "SELECT count(*) FROM concept WHERE class_id = $1 AND retired = false",
    [allergyClassId]
  );
  return Number(result.rows[0].count);
};

// Helper function to resolve Test concept class ID
const resolveTestClassId = async (client: Client) => {
  // Try to find Test class, fall back to Finding or other appropriate class
  const testClass = await client.query<{ concept_class_id: number }>(
    "SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1",
    ["Test"]
  );
  
  if (testClass.rows[0]) {
    return testClass.rows[0].concept_class_id;
  }
  
  // Fallback to Finding if Test doesn't exist
  const findingClass = await client.query<{ concept_class_id: number }>(
    "SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1",
    ["Finding"]
  );
  
  if (findingClass.rows[0]) {
    return findingClass.rows[0].concept_class_id;
  }
  
  throw new Error("Could not find Test or Finding concept class");
};

const resolveProcedureClassId = async (client: Client, fallbackTestClassId: number) => {
  const procedureClass = await client.query<{ concept_class_id: number }>(
    "SELECT concept_class_id FROM concept_class WHERE lower(name) = lower($1) LIMIT 1",
    ["Procedure"]
  );

  if (procedureClass.rows[0]) {
    return procedureClass.rows[0].concept_class_id;
  }

  return fallbackTestClassId;
};

// Inject Sl Lankan GP concepts directly
const injectSriLankanGPConcepts = async (client: Client, ids: any) => {
  console.log("Injecting Sri Lankan GP concepts...");

  // Diagnoses to inject
  const diagnoses = [
    { name: "Dengue Fever", description: "Acute illness caused by dengue virus" },
    { name: "Viral Upper Respiratory Tract Infection (URTI)", description: "Common viral infection of upper respiratory tract" },
    { name: "Essential Hypertension", description: "High blood pressure without secondary cause" },
    { name: "Type 2 Diabetes Mellitus", description: "Metabolic disorder characterized by high blood glucose" },
    { name: "Bronchial Asthma", description: "Chronic inflammatory disease of airways" },
    { name: "Acute Gastroenteritis", description: "Acute inflammation of stomach and intestines" },
    { name: "Urinary Tract Infection", description: "Infection of urinary system" },
    { name: "Dyslipidemia", description: "Abnormal levels of lipids in blood" },
    { name: "Ischemic Heart Disease", description: "Heart disease due to reduced blood supply" },
    { name: "Tension Headache", description: "Headache caused by muscle tension" },
    { name: "Migraine", description: "Severe type of headache" },
  ];

  // Drugs to inject with specific dosages
  const drugs = [
    "Metformin 500mg",
    "Metformin 850mg",
    "Gliclazide 80mg",
    "Paracetamol 500mg",
    "Amoxicillin 500mg",
    "Co-amoxiclav 625mg",
    "Azithromycin 500mg",
    "Ciprofloxacin 500mg",
    "Omeprazole 20mg",
    "Pantoprazole 40mg",
    "Domperidone 10mg",
    "Losartan 50mg",
    "Amlodipine 5mg",
    "Atorvastatin 20mg",
    "Rosuvastatin 10mg",
    "Cetirizine 10mg",
    "Loratadine 10mg",
    "Salbutamol 100mcg Inhaler",
  ];

  const investigations: Array<{
    name: string;
    description: string;
    conceptClass: "TEST" | "PROCEDURE";
  }> = [
    // Existing GP starter set
    { name: "Full Blood Count (FBC)", description: "Complete blood count test", conceptClass: "TEST" },
    { name: "Erythrocyte Sedimentation Rate (ESR)", description: "Rate of RBC sedimentation", conceptClass: "TEST" },
    { name: "Fasting Blood Sugar (FBS)", description: "Blood glucose level after fasting", conceptClass: "TEST" },
    { name: "Lipid Profile", description: "Measurement of cholesterol and triglycerides", conceptClass: "TEST" },
    { name: "Serum Creatinine", description: "Kidney function test", conceptClass: "TEST" },
    { name: "Urine Full Report (UFR)", description: "Complete urinalysis", conceptClass: "TEST" },
    { name: "Dengue NS1 Antigen", description: "Dengue virus antigen detection", conceptClass: "TEST" },
    { name: "Dengue Antibodies (IgG/IgM)", description: "Dengue antibody detection", conceptClass: "TEST" },
    { name: "Electrocardiogram (ECG)", description: "Heart electrical activity recording", conceptClass: "PROCEDURE" },
    { name: "Ultrasound Scan (USS) Abdomen", description: "Abdominal ultrasound imaging", conceptClass: "PROCEDURE" },

    // Extended Laboratory Tests
    { name: "HbA1c (Glycated Hemoglobin)", description: "Average blood glucose over the prior 2-3 months", conceptClass: "TEST" },
    { name: "Liver Function Test (LFT)", description: "Panel assessing hepatic enzymes and synthetic function", conceptClass: "TEST" },
    { name: "Renal Function Test (RFT) / Blood Urea", description: "Panel assessing renal function including blood urea", conceptClass: "TEST" },
    { name: "Thyroid Profile (TSH, Free T3, Free T4)", description: "Thyroid hormone and TSH profile", conceptClass: "TEST" },
    { name: "C-Reactive Protein (CRP)", description: "Inflammatory marker", conceptClass: "TEST" },
    { name: "Urine Culture and Sensitivity", description: "Urine microbiology with antibiotic sensitivity", conceptClass: "TEST" },
    { name: "Serum Electrolytes (Na, K, Cl)", description: "Electrolyte panel for sodium, potassium and chloride", conceptClass: "TEST" },
    { name: "Vitamin D level", description: "25-hydroxy vitamin D assay", conceptClass: "TEST" },
    { name: "Vitamin B12 level", description: "Serum vitamin B12 assay", conceptClass: "TEST" },
    { name: "Hepatitis B Surface Antigen (HBsAg)", description: "Screening assay for hepatitis B surface antigen", conceptClass: "TEST" },
    { name: "Troponin I / Troponin T", description: "Cardiac biomarker assay for myocardial injury", conceptClass: "TEST" },
    { name: "VDRL / Syphilis Screening", description: "Serologic screening for syphilis", conceptClass: "TEST" },
    { name: "Blood Culture", description: "Microbiological blood culture", conceptClass: "TEST" },
    { name: "Sputum AFB", description: "Acid-fast bacilli smear/culture from sputum", conceptClass: "TEST" },

    // Radiology & Imaging
    { name: "Chest X-Ray (PA View)", description: "Posteroanterior chest radiograph", conceptClass: "PROCEDURE" },
    { name: "X-Ray KUB (Kidney, Ureter, Bladder)", description: "Plain radiograph of KUB region", conceptClass: "PROCEDURE" },
    { name: "X-Ray Cervical Spine", description: "Cervical spine radiograph", conceptClass: "PROCEDURE" },
    { name: "X-Ray Lumbar Spine", description: "Lumbar spine radiograph", conceptClass: "PROCEDURE" },
    { name: "Ultrasound (USS) KUB", description: "Ultrasound imaging of kidneys, ureters, and bladder", conceptClass: "PROCEDURE" },
    { name: "Ultrasound (USS) Pelvis", description: "Pelvic ultrasound examination", conceptClass: "PROCEDURE" },
    { name: "Ultrasound (USS) Thyroid", description: "Thyroid ultrasound examination", conceptClass: "PROCEDURE" },
    { name: "CT Brain (Non-Contrast)", description: "Non-contrast computed tomography of the brain", conceptClass: "PROCEDURE" },
    { name: "CT Abdomen and Pelvis", description: "Computed tomography of abdomen and pelvis", conceptClass: "PROCEDURE" },
    { name: "MRI Brain", description: "Magnetic resonance imaging of the brain", conceptClass: "PROCEDURE" },
    { name: "MRI Lumbar Spine", description: "Magnetic resonance imaging of lumbar spine", conceptClass: "PROCEDURE" },
    { name: "Echocardiogram (2D Echo)", description: "Two-dimensional transthoracic echocardiography", conceptClass: "PROCEDURE" },
    { name: "Mammogram", description: "Breast mammography imaging", conceptClass: "PROCEDURE" },
  ];

  const allergies = [
    "Penicillin Allergy",
    "Amoxicillin Allergy",
    "Cephalosporin Allergy",
    "Sulfonamide Allergy",
    "Macrolide Allergy",
    "Aspirin Allergy",
    "Ibuprofen Allergy",
    "Diclofenac Allergy",
    "Paracetamol Allergy",
    "Metformin Allergy",
    "Insulin Allergy",
    "Losartan Allergy",
    "Amlodipine Allergy",
    "Atorvastatin Allergy",
    "Omeprazole Allergy",
    "Pantoprazole Allergy",
    "Cetirizine Allergy",
    "Loratadine Allergy",
    "Salbutamol Allergy",
    "Latex Allergy",
    "Seafood Allergy",
    "Shellfish Allergy",
    "Peanut Allergy",
    "Tree Nut Allergy",
    "Egg Allergy",
    "Milk Allergy",
    "Soy Allergy",
    "Wheat Allergy",
    "Dust Mite Allergy",
    "Pollen Allergy",
    "Mold Allergy",
    "Insect Sting Allergy",
    "Contrast Media Allergy",
    "Vaccine Allergy",
    "Anesthesia Allergy",
  ];

  let diagnosisCount = 0;
  let allergyCount = 0;
  let drugCount = 0;
  let testCount = 0;

  // Resolve concept class IDs for investigations
  const testClassId = await resolveTestClassId(client);
  const procedureClassId = await resolveProcedureClassId(client, testClassId);

  // Inject diagnoses
  for (const diagnosis of diagnoses) {
    const ensured = await ensureConcept(client, {
      classId: ids.diagnosisClassId,
      datatypeId: ids.naDatatypeId,
      name: diagnosis.name,
      description: diagnosis.description,
    });

    if (ensured.created) {
      diagnosisCount++;
      console.log(`  Created diagnosis: ${diagnosis.name}`);
    }
  }

  // Inject drugs
  for (const drugName of drugs) {
    const ensured = await ensureConcept(client, {
      classId: ids.drugClassId,
      datatypeId: ids.naDatatypeId,
      name: drugName,
      description: null,
    });

    if (ensured.created) {
      drugCount++;
      console.log(`  Created drug concept: ${drugName}`);
    }

    // Create drug row
    const drugRow = await ensureDrugRow(client, ensured.conceptId, drugName);
    if (drugRow.created) {
      console.log(`  Created drug row: ${drugName}`);
    }
  }

  // Inject allergies
  for (const allergyName of allergies) {
    const ensured = await ensureConcept(client, {
      classId: ids.allergyClassId,
      datatypeId: ids.naDatatypeId,
      name: allergyName,
      description: `Documented allergy: ${allergyName}`,
    });

    if (ensured.created) {
      allergyCount++;
      console.log(`  Created allergy: ${allergyName}`);
    }
  }

  // Inject investigations (lab + radiology)
  for (const test of investigations) {
    const classId = test.conceptClass === "PROCEDURE" ? procedureClassId : testClassId;
    const ensured = await ensureConcept(client, {
      classId,
      datatypeId: ids.naDatatypeId,
      name: test.name,
      description: test.description,
    });

    if (ensured.created) {
      testCount++;
      console.log(`  Created test: ${test.name}`);
    }
  }

  console.log(`GP Concepts injection complete: Diagnoses=${diagnosisCount}, Allergies=${allergyCount}, Drugs=${drugCount}, Tests=${testCount}`);
  return { diagnosisCount, allergyCount, drugCount, testCount };
};

async function main() {
  requireDangerConfirmation("sync-clinical-dictionary");

  const dbUrl = process.env.OPENMRS_DB_URL || process.env.DATABASE_URL || OPENMRS_DEFAULT_DB_URL;
  const dbConfig = parseDbUrl(dbUrl);

  const client = new Client(dbConfig);
  await client.connect();

  try {
    console.log("Starting clinical dictionary sync...");

    await alignSequenceToTableMax(client, CONCEPT_SEQ, "concept", "concept_id");
    await alignSequenceToTableMax(client, CONCEPT_NAME_SEQ, "concept_name", "concept_name_id");
    await alignSequenceToTableMax(client, DRUG_SEQ, "drug", "drug_id");
    await alignSequenceToTableMax(
      client,
      CONCEPT_REFERENCE_TERM_SEQ,
      "concept_reference_term",
      "concept_reference_term_id"
    );
    await alignSequenceToTableMax(
      client,
      CONCEPT_REFERENCE_MAP_SEQ,
      "concept_reference_map",
      "concept_map_id"
    );

    const ids = await resolveReferenceIds(client);

    const diagnosisBefore = await getDiagnosisCount(client);
    const allergyBefore = await getAllergyCount(client, ids.allergyClassId);
    const drugBefore = await getDrugCount(client);

    console.log(`Before sync: Diagnosis concepts=${diagnosisBefore}, Allergy concepts=${allergyBefore}, drug rows=${drugBefore}`);

    // Inject Sri Lankan GP concepts
    const gpInjection = await injectSriLankanGPConcepts(client, ids);

    // Optional: Also sync from OCL (can be skipped if only GP concepts are needed)
    const useOcl = process.env.SYNC_FROM_OCL !== "false";
    
    if (useOcl) {
      console.log("Also fetching from OCL...");
      const diagnosisConcepts = await fetchClinicalConcepts("Diagnosis", DIAGNOSIS_TARGET);
      const allergyConcepts = await fetchClinicalConcepts("Allergy", ALLERGY_TARGET);
      const drugConcepts = await fetchClinicalConcepts("Drug", DRUG_TARGET);

      console.log(
        `Fetched from OCL: Diagnosis=${diagnosisConcepts.length}, Allergy=${allergyConcepts.length}, Drug=${drugConcepts.length}`
      );

      let diagnosisInserted = 0;
      let diagnosisMapped = 0;
      let allergyInserted = 0;

      for (const concept of diagnosisConcepts) {
        const ensured = await ensureConcept(client, {
          classId: ids.diagnosisClassId,
          datatypeId: ids.naDatatypeId,
          name: concept.name,
          description: concept.description,
        });

        if (ensured.created) {
          diagnosisInserted++;
        }

        const icdMappings = await fetchIcd10Mappings(concept.oclCode);
        for (const mapping of icdMappings) {
          const termId = await ensureIcd10Term(client, {
            icd10SourceId: ids.icd10SourceId,
            code: mapping.code,
            name: mapping.name,
          });

          const created = await ensureConceptReferenceMap(client, {
            conceptId: ensured.conceptId,
            conceptReferenceTermId: termId,
            conceptMapTypeId: ids.sameAsMapTypeId,
          });

          if (created) {
            diagnosisMapped++;
          }
        }

        await sleep(60);
      }

      for (const concept of allergyConcepts) {
        const ensured = await ensureConcept(client, {
          classId: ids.allergyClassId,
          datatypeId: ids.naDatatypeId,
          name: concept.name,
          description: concept.description,
        });

        if (ensured.created) {
          allergyInserted++;
        }

        await sleep(50);
      }

      let drugInsertedConcepts = 0;
      let drugInsertedRows = 0;

      for (const concept of drugConcepts) {
        const ensured = await ensureConcept(client, {
          classId: ids.drugClassId,
          datatypeId: ids.naDatatypeId,
          name: concept.name,
          description: concept.description,
        });

        if (ensured.created) {
          drugInsertedConcepts++;
        }

        const dosageName = buildDrugName(concept.name);
        const drugRow = await ensureDrugRow(client, ensured.conceptId, dosageName);
        if (drugRow.created) {
          drugInsertedRows++;
        }

        await sleep(60);
      }

      let drugCountAfter = await getDrugCount(client);

      if (drugCountAfter < DRUG_VALIDATION_MIN_COUNT) {
        const needed = DRUG_VALIDATION_MIN_COUNT - drugCountAfter;
        const extraDrugConcepts = await fetchClinicalConcepts("Drug", needed + 10, DRUG_TARGET);

        for (const concept of extraDrugConcepts) {
          if (drugCountAfter >= DRUG_VALIDATION_MIN_COUNT) break;

          const ensured = await ensureConcept(client, {
            classId: ids.drugClassId,
            datatypeId: ids.naDatatypeId,
            name: concept.name,
            description: concept.description,
          });

          if (ensured.created) {
            drugInsertedConcepts++;
          }

          const dosageName = buildDrugName(concept.name);
          const drugRow = await ensureDrugRow(client, ensured.conceptId, dosageName);
          if (drugRow.created) {
            drugInsertedRows++;
            drugCountAfter++;
          }
        }
      }

      console.log("\nOCL Sync Results:");
      console.log(`Inserted Diagnosis concepts: ${diagnosisInserted}`);
      console.log(`Inserted ICD-10 mappings: ${diagnosisMapped}`);
      console.log(`Inserted Allergy concepts: ${allergyInserted}`);
      console.log(`Inserted Drug concepts: ${drugInsertedConcepts}`);
      console.log(`Inserted Drug rows: ${drugInsertedRows}`);
    }

    const diagnosisAfter = await getDiagnosisCount(client);
    const allergyAfter = await getAllergyCount(client, ids.allergyClassId);
    const drugCountAfter = await getDrugCount(client);

    console.log("\n=== SYNC COMPLETE ===");
    console.log(`Final counts: Diagnosis concepts=${diagnosisAfter}, Allergy concepts=${allergyAfter}, drug rows=${drugCountAfter}`);
    console.log(`GP Data injected: Diagnoses=${gpInjection.diagnosisCount}, Allergies=${gpInjection.allergyCount}, Drugs=${gpInjection.drugCount}, Tests=${gpInjection.testCount}`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Clinical dictionary sync failed:", error);
  process.exit(1);
});
