import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

type CsvRow = {
  srCode: string;
  drugName: string;
};

type StageRow = {
  id: string;
  display_name: string;
  generic_name: string;
  ciel_uuid: string | null;
};

type MatchRow = {
  uuid: string;
  name: string;
};

type ReportRow = {
  srCode: string;
  sourceName: string;
  stageDisplayName: string;
  stageGenericName: string;
  previousCielUuid: string;
  matchedUuid: string;
  matchedOclName: string;
  matchType: 'EXISTING_UUID' | 'EXACT' | 'NORMALIZED' | 'BEST_EFFORT' | 'NO_MATCH';
  willUpdate: 'yes' | 'no';
};

const ROOT = process.cwd();
const MULTISOURCE_CSV = path.join(ROOT, 'docs', 'multisource_only_drugs.csv');
const REPORT_CSV = path.join(ROOT, 'docs', 'multisource_30_ocl_reconciliation_report.csv');
const FIX_SQL = path.join(ROOT, 'docs', 'multisource_30_ocl_autofix.sql');

const APPLY = process.argv.includes('--apply');

const parseCsvLine = (line: string): string[] => {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      const next = line[i + 1];
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }

    if (ch === ',' && !inQuotes) {
      out.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  out.push(current.trim());
  return out;
};

const normalizeName = (value: string) =>
  value
    .toLowerCase()
    .replace(/\b(inj|infu|infu\.|injection)\b/g, ' injection ')
    .replace(/\b(tab|tab\.|tablet|tablets)\b/g, ' tablet ')
    .replace(/\b(cap|cap\.|capsule|capsules)\b/g, ' capsule ')
    .replace(/\b(sol|sol\.|solution|susp|susp\.|suspension)\b/g, ' solution ')
    .replace(/\b(bp|usp|ip|eur\s*ph|ph)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const sqlEscape = (value: string) => value.replace(/'/g, "''");

const buildReportCsv = (rows: ReportRow[]) => {
  const header = [
    'sr_code',
    'source_name',
    'stage_display_name',
    'stage_generic_name',
    'previous_ciel_uuid',
    'matched_uuid',
    'matched_ocl_name',
    'match_type',
    'will_update',
  ];

  const escaped = (value: string) => {
    if (/[",\n]/.test(value)) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  };

  const lines = [header.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.srCode,
        row.sourceName,
        row.stageDisplayName,
        row.stageGenericName,
        row.previousCielUuid,
        row.matchedUuid,
        row.matchedOclName,
        row.matchType,
        row.willUpdate,
      ]
        .map((v) => escaped(v || ''))
        .join(',')
    );
  }

  return `${lines.join('\n')}\n`;
};

const readMultisourceRows = (): CsvRow[] => {
  const raw = fs.readFileSync(MULTISOURCE_CSV, 'utf8').trim();
  const lines = raw.split(/\r?\n/);
  if (lines.length < 2) {
    return [];
  }

  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    return {
      srCode: String(cols[0] || '').trim(),
      drugName: String(cols[1] || '').trim(),
    };
  }).filter((row) => row.srCode.length > 0);
};

const findExact = async (client: Client, candidate: string): Promise<MatchRow | null> => {
  const result = await client.query<MatchRow>(
    `
      SELECT c.uuid, cn.name
      FROM public.concept c
      JOIN public.concept_class cc ON cc.concept_class_id = c.class_id
      JOIN public.concept_name cn ON cn.concept_id = c.concept_id
      WHERE c.retired = false
        AND cn.voided = false
        AND LOWER(cc.name) = 'drug'
        AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
        AND LOWER(cn.name) = LOWER($1)
      ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
      LIMIT 1
    `,
    [candidate]
  );

  return result.rows[0] || null;
};

const findNormalized = async (client: Client, normalized: string): Promise<MatchRow | null> => {
  const result = await client.query<MatchRow>(
    `
      SELECT c.uuid, cn.name
      FROM public.concept c
      JOIN public.concept_class cc ON cc.concept_class_id = c.class_id
      JOIN public.concept_name cn ON cn.concept_id = c.concept_id
      WHERE c.retired = false
        AND cn.voided = false
        AND LOWER(cc.name) = 'drug'
        AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
        AND REGEXP_REPLACE(LOWER(cn.name), '[^a-z0-9]+', ' ', 'g') = $1
      ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
      LIMIT 1
    `,
    [normalized]
  );

  return result.rows[0] || null;
};

const findBestEffort = async (client: Client, candidate: string): Promise<MatchRow | null> => {
  const tokenized = normalizeName(candidate).split(' ').filter(Boolean);
  const majorToken = tokenized.find((token) => token.length >= 5);
  const strengthToken = tokenized.find((token) => /\d/.test(token));

  if (!majorToken) {
    return null;
  }

  const like = `%${majorToken}%`;
  const result = await client.query<MatchRow>(
    `
      SELECT c.uuid, cn.name
      FROM public.concept c
      JOIN public.concept_class cc ON cc.concept_class_id = c.class_id
      JOIN public.concept_name cn ON cn.concept_id = c.concept_id
      WHERE c.retired = false
        AND cn.voided = false
        AND LOWER(cc.name) = 'drug'
        AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
        AND LOWER(cn.name) ILIKE LOWER($1)
        AND ($2::text = '' OR LOWER(cn.name) ILIKE LOWER($2))
      ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
      LIMIT 1
    `,
    [like, strengthToken ? `%${strengthToken}%` : '']
  );

  return result.rows[0] || null;
};

const main = async () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required.');
  }

  const multisourceRows = readMultisourceRows();
  if (multisourceRows.length === 0) {
    throw new Error(`No rows found in ${MULTISOURCE_CSV}`);
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    const srCodes = multisourceRows.map((row) => row.srCode);
    const stageResult = await client.query<StageRow>(
      `
        SELECT id, display_name, generic_name, ciel_uuid
        FROM emrflex_inventory.mohlk_drug
        WHERE id = ANY($1::text[])
        ORDER BY id ASC
      `,
      [srCodes]
    );

    const stageByCode = new Map(stageResult.rows.map((row) => [row.id, row]));
    const reports: ReportRow[] = [];
    const sqlStatements: string[] = [];

    for (const row of multisourceRows) {
      const stage = stageByCode.get(row.srCode);
      if (!stage) {
        reports.push({
          srCode: row.srCode,
          sourceName: row.drugName,
          stageDisplayName: '',
          stageGenericName: '',
          previousCielUuid: '',
          matchedUuid: '',
          matchedOclName: '',
          matchType: 'NO_MATCH',
          willUpdate: 'no',
        });
        continue;
      }

      const candidates = [
        stage.display_name,
        stage.generic_name,
        row.drugName,
      ]
        .map((item) => String(item || '').trim())
        .filter(Boolean);

      let matched: MatchRow | null = null;
      let matchType: ReportRow['matchType'] = 'NO_MATCH';

      if (stage.ciel_uuid) {
        const existing = await client.query<MatchRow>(
          `
            SELECT c.uuid, cn.name
            FROM public.concept c
            JOIN public.concept_class cc ON cc.concept_class_id = c.class_id
            JOIN public.concept_name cn ON cn.concept_id = c.concept_id
            WHERE c.uuid::text = $1
              AND c.retired = false
              AND cn.voided = false
              AND LOWER(cc.name) = 'drug'
              AND (LOWER(cn.locale) = 'en' OR LOWER(cn.locale) LIKE 'en_%' OR LOWER(cn.locale) LIKE 'en-%')
            ORDER BY cn.locale_preferred DESC NULLS LAST, cn.concept_name_id ASC
            LIMIT 1
          `,
          [stage.ciel_uuid]
        );

        if (existing.rows[0]) {
          matched = existing.rows[0];
          matchType = 'EXISTING_UUID';
        }
      }

      if (!matched) {
        for (const candidate of candidates) {
          matched = await findExact(client, candidate);
          if (matched) {
            matchType = 'EXACT';
            break;
          }
        }
      }

      if (!matched) {
        for (const candidate of candidates) {
          const normalized = normalizeName(candidate);
          if (!normalized) continue;
          matched = await findNormalized(client, normalized);
          if (matched) {
            matchType = 'NORMALIZED';
            break;
          }
        }
      }

      if (!matched) {
        for (const candidate of candidates) {
          matched = await findBestEffort(client, candidate);
          if (matched) {
            matchType = 'BEST_EFFORT';
            break;
          }
        }
      }

      const shouldUpdate = Boolean(matched && matchType !== 'NO_MATCH');
      reports.push({
        srCode: row.srCode,
        sourceName: row.drugName,
        stageDisplayName: stage.display_name,
        stageGenericName: stage.generic_name,
        previousCielUuid: stage.ciel_uuid || '',
        matchedUuid: matched?.uuid || '',
        matchedOclName: matched?.name || '',
        matchType,
        willUpdate: shouldUpdate ? 'yes' : 'no',
      });

      if (shouldUpdate && matched) {
        sqlStatements.push(
          `UPDATE emrflex_inventory.mohlk_drug SET ciel_uuid = '${sqlEscape(matched.uuid)}', display_name = '${sqlEscape(matched.name)}', generic_name = '${sqlEscape(matched.name)}', updated_at = NOW() WHERE id = '${sqlEscape(row.srCode)}';`
        );
      }
    }

    fs.writeFileSync(REPORT_CSV, buildReportCsv(reports), 'utf8');
    fs.writeFileSync(
      FIX_SQL,
      `${sqlStatements.join('\n')}\n`,
      'utf8'
    );

    const summary = reports.reduce(
      (acc, row) => {
        acc.total += 1;
        if (row.willUpdate === 'yes') acc.updates += 1;
        if (row.matchType === 'NO_MATCH') acc.noMatch += 1;
        if (row.matchType === 'EXISTING_UUID') acc.existing += 1;
        if (row.matchType === 'EXACT') acc.exact += 1;
        if (row.matchType === 'NORMALIZED') acc.normalized += 1;
        if (row.matchType === 'BEST_EFFORT') acc.bestEffort += 1;
        return acc;
      },
      { total: 0, updates: 0, noMatch: 0, existing: 0, exact: 0, normalized: 0, bestEffort: 0 }
    );

    if (APPLY && sqlStatements.length > 0) {
      await client.query('BEGIN');
      try {
        for (const stmt of sqlStatements) {
          await client.query(stmt);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    }

    console.log('[reconcile-multisource-ocl] Completed.');
    console.log(`[reconcile-multisource-ocl] Total rows: ${summary.total}`);
    console.log(`[reconcile-multisource-ocl] Updates prepared: ${summary.updates}`);
    console.log(`[reconcile-multisource-ocl] Existing UUID valid: ${summary.existing}`);
    console.log(`[reconcile-multisource-ocl] Exact matches: ${summary.exact}`);
    console.log(`[reconcile-multisource-ocl] Normalized matches: ${summary.normalized}`);
    console.log(`[reconcile-multisource-ocl] Best-effort matches: ${summary.bestEffort}`);
    console.log(`[reconcile-multisource-ocl] No match: ${summary.noMatch}`);
    console.log(`[reconcile-multisource-ocl] Report: ${REPORT_CSV}`);
    console.log(`[reconcile-multisource-ocl] SQL: ${FIX_SQL}`);
    if (APPLY) {
      console.log('[reconcile-multisource-ocl] Applied updates to emrflex_inventory.mohlk_drug.');
    } else {
      console.log('[reconcile-multisource-ocl] Dry run only. Re-run with --apply to update DB.');
    }
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error('[reconcile-multisource-ocl] Failed:', error);
  process.exit(1);
});
