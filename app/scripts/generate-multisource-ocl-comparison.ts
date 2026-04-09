import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

type MultiRow = {
  code: string;
  name: string;
};

type OclRow = {
  code: string;
  name: string;
};

const ROOT = process.cwd();
const MULTISOURCE_CSV = path.join(ROOT, 'docs', 'multisource_only_drugs.csv');
const OUTPUT_CSV = path.join(ROOT, 'docs', 'multisource_30_vs_ocl_comparison.csv');

const STOP_WORDS = new Set([
  'tab', 'tablet', 'tablets', 'cap', 'caps', 'capsule', 'capsules',
  'inj', 'injection', 'infu', 'infusion', 'oral', 'sol', 'solution',
  'susp', 'suspension', 'cream', 'ointment', 'drop', 'drops', 'ophthalmic',
  'bp', 'usp', 'ip', 'bot', 'bott', 'vial', 'amp', 'ampoule', 'ml', 'mg',
  'mcg', 'iu', 'for', 'and', 'with', 'hcl',
]);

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

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokenize = (value: string) =>
  normalize(value)
    .split(' ')
    .filter((token) => /^[a-z]+$/.test(token))
    .filter((token) => token.length >= 4)
    .filter((token) => !STOP_WORDS.has(token));

const readMultisourceRows = (): MultiRow[] => {
  const content = fs.readFileSync(MULTISOURCE_CSV, 'utf8').trim();
  const lines = content.split(/\r?\n/);
  return lines
    .slice(1)
    .map((line) => parseCsvLine(line))
    .map((cols) => ({ code: String(cols[0] || '').trim(), name: String(cols[1] || '').trim() }))
    .filter((row) => row.code.length > 0 && row.name.length > 0);
};

const csvEscape = (value: string): string => {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
};

const scorePair = (multiName: string, oclName: string): number => {
  const a = tokenize(multiName);
  const b = tokenize(oclName);
  if (a.length === 0 || b.length === 0) return 0;

  const primaryToken = [...a].sort((x, y) => y.length - x.length)[0];
  if (!primaryToken || !b.includes(primaryToken)) {
    return 0;
  }

  const bSet = new Set(b);
  let overlap = 0;
  for (const token of a) {
    if (bSet.has(token)) overlap += 1;
  }

  if (overlap === 0) {
    return 0;
  }

  const normalizedA = normalize(multiName);
  const normalizedB = normalize(oclName);
  const exactBonus = normalizedA === normalizedB ? 100 : 0;
  const startsBonus = normalizedB.startsWith(a[0] || '') ? 3 : 0;

  return exactBonus + overlap * 10 + startsBonus;
};

const main = async () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required.');
  }

  const multiRows = readMultisourceRows();
  if (multiRows.length === 0) {
    throw new Error('No multisource rows found.');
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    const oclResult = await client.query<{ id: string; display_name: string }>(
      `
        SELECT id, display_name
        FROM emrflex_inventory.mohlk_drug
        WHERE source ILIKE '%ocl%'
        ORDER BY id ASC
      `
    );

    const oclRows: OclRow[] = oclResult.rows.map((row) => ({ code: row.id, name: row.display_name }));

    const outputLines: string[] = [];
    outputLines.push('multisource_code,multisource_name,ocl_code,ocl_name');

    for (const m of multiRows) {
      const ranked = oclRows
        .map((o) => ({ ...o, score: scorePair(m.name, o.name) }))
        .filter((row) => row.score > 0)
        .sort((a, b) => b.score - a.score || a.code.localeCompare(b.code))
        .slice(0, 5);

      if (ranked.length === 0) {
        outputLines.push(
          [m.code, m.name, '', ''].map((v) => csvEscape(v)).join(',')
        );
        continue;
      }

      for (const candidate of ranked) {
        outputLines.push(
          [m.code, m.name, candidate.code, candidate.name]
            .map((v) => csvEscape(v))
            .join(',')
        );
      }
    }

    fs.writeFileSync(OUTPUT_CSV, `${outputLines.join('\n')}\n`, 'utf8');
    console.log(`Generated comparison: ${OUTPUT_CSV}`);
    console.log(`Multisource rows: ${multiRows.length}`);
    console.log(`OCL rows considered: ${oclRows.length}`);
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error('Failed to generate comparison:', error);
  process.exit(1);
});
