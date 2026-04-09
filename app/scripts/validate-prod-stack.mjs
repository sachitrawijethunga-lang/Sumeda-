import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(process.cwd(), "..");
const requiredFiles = [
  path.join(process.cwd(), "Dockerfile.prod"),
  path.join(rootDir, "docker-compose.prod.yml"),
  path.join(process.cwd(), "docs", "SAFE_ROLLOUT.md"),
];

const missing = requiredFiles.filter((file) => !fs.existsSync(file));

if (missing.length > 0) {
  console.error("Missing production rollout files:");
  for (const file of missing) {
    console.error(`- ${file}`);
  }
  process.exit(1);
}

const requiredEnvKeys = [
  "DATABASE_URL",
  "JWT_SECRET",
  "OPENMRS_API_USERNAME",
  "OPENMRS_API_PASSWORD",
  "POSTGRES_PASSWORD",
  "CORS_ORIGIN",
];

const envFileCandidates = [
  path.join(rootDir, ".env"),
  path.join(process.cwd(), ".env"),
];

const resolvedValues = new Map();
for (const envFile of envFileCandidates) {
  if (!fs.existsSync(envFile)) {
    continue;
  }
  const content = fs.readFileSync(envFile, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const [rawKey, ...rawValue] = trimmed.split("=");
    const key = rawKey.trim();
    const value = rawValue.join("=").trim();
    if (key && !resolvedValues.has(key)) {
      resolvedValues.set(key, value);
    }
  }
}

const missingEnv = requiredEnvKeys.filter((key) => !(process.env[key] || resolvedValues.get(key)));

if (missingEnv.length > 0) {
  console.error("Missing required rollout environment keys:");
  for (const key of missingEnv) {
    console.error(`- ${key}`);
  }
  process.exit(1);
}

console.log("Production rollout files and environment keys look present.");
