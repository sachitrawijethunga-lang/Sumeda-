#!/usr/bin/env node

import { config as loadDotenv } from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '..');

const envArg = process.argv[2] || 'tests/.env.test';
const envPath = path.resolve(appRoot, envArg);

if (!fs.existsSync(envPath)) {
  console.error(`Missing env file: ${envPath}`);
  process.exit(1);
}

loadDotenv({ path: envPath, override: false });

if (!process.env.PORT) {
  process.env.PORT = process.env.EMR_BASELINE_PORT || '3301';
}

if (!process.env.BASE_URL) {
  process.env.BASE_URL = `http://127.0.0.1:${process.env.PORT}`;
}

await import(pathToFileURL(path.resolve(appRoot, 'server.ts')).href);
