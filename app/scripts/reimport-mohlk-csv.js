const fs = require("fs");
const { Client } = require("pg");

const csvPathCandidates = [
  "/var/www/emrflex/docs/OCL MOHLK download.csv",
  "/app/docs/OCL MOHLK download.csv",
  "/root/emr-production/app/docs/OCL MOHLK download.csv",
];

const parseCsvLine = (line) => {
  const out = [];
  let cur = "";
  let quoted = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (ch === "," && !quoted) {
      out.push(cur);
      cur = "";
      continue;
    }

    cur += ch;
  }

  out.push(cur);
  return out;
};

const normalize = (value) => String(value || "").trim();

const findCsvPath = () => {
  for (const candidate of csvPathCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return "";
};

const main = async () => {
  const csvPath = findCsvPath();
  if (!csvPath) {
    throw new Error("OCL MOHLK CSV file not found in expected paths.");
  }

  const raw = fs.readFileSync(csvPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("CSV has no data rows.");
  }

  const header = parseCsvLine(lines[0]);
  const idx = {
    uuid: header.indexOf("uuid"),
    srCode: header.indexOf("checksums"),
    displayName: header.indexOf("display_name"),
    retired: header.indexOf("retired"),
    source: header.indexOf("source"),
  };

  if (Object.values(idx).some((v) => v < 0)) {
    throw new Error(`Missing required columns in CSV header: ${JSON.stringify(idx)}`);
  }

  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const id = normalize(cols[idx.srCode]);
    const uuid = normalize(cols[idx.uuid]);
    const displayName = String(cols[idx.displayName] || "").trim();
    const retired = normalize(cols[idx.retired]).toLowerCase() === "true";

    if (!id || retired) continue;

    rows.push({
      id,
      uuid: uuid || null,
      displayName,
      // Force explicit MOHLK source label for clarity.
      source: "mohlk_csv",
    });
  }

  if (rows.length === 0) {
    throw new Error("No active rows parsed from CSV.");
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required in app container.");
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE TABLE emrflex_inventory.mohlk_drug");

    for (const row of rows) {
      await client.query(
        `INSERT INTO emrflex_inventory.mohlk_drug (
          id,
          display_name,
          generic_name,
          strength,
          form,
          ciel_uuid,
          has_price_match,
          price,
          source,
          created_at,
          updated_at
        ) VALUES ($1, $2, $3, NULL, NULL, $4, false, NULL, $5, NOW(), NOW())`,
        [row.id, row.displayName, row.displayName, row.uuid, row.source]
      );
    }

    await client.query("COMMIT");

    const verify = await client.query(
      `SELECT
        COUNT(*)::int AS total_rows,
        COUNT(ciel_uuid)::int AS with_uuid,
        (COUNT(*) - COUNT(ciel_uuid))::int AS missing_uuid,
        COUNT(DISTINCT id)::int AS distinct_ids,
        MIN(source) AS min_source,
        MAX(source) AS max_source
       FROM emrflex_inventory.mohlk_drug`
    );

    console.log("IMPORTED_ROWS", rows.length);
    console.log("VERIFY", JSON.stringify(verify.rows[0]));
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});
