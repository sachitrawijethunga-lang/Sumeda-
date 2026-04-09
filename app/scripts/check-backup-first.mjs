import fs from "node:fs";
import path from "node:path";

const backupArg = process.argv[2] || process.env.EMR_DB_BACKUP_FILE || "";

if (!backupArg) {
  console.error("Backup file path is required. Pass it as the first argument or set EMR_DB_BACKUP_FILE.");
  process.exit(1);
}

const resolved = path.resolve(backupArg);
if (!fs.existsSync(resolved)) {
  console.error(`Backup file not found: ${resolved}`);
  process.exit(1);
}

const stats = fs.statSync(resolved);
if (!stats.isFile() || stats.size <= 0) {
  console.error(`Backup file is empty or invalid: ${resolved}`);
  process.exit(1);
}

console.log(`Backup file verified: ${resolved} (${stats.size} bytes)`);
