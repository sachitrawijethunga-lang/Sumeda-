#!/usr/bin/env node

import { config as loadDotenv } from 'dotenv';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '..');

const envArg = process.argv[2] || 'tests/.env.test';
const envPath = path.resolve(appRoot, envArg);

if (!fs.existsSync(envPath)) {
  console.error(`Missing baseline env file: ${envPath}`);
  console.error('Copy tests/.env.test.example to tests/.env.test and fill in the required values.');
  process.exit(1);
}

loadDotenv({ path: envPath, override: false });

const port = process.env.PORT || process.env.EMR_BASELINE_PORT || '3301';
const baseUrl = process.env.BASE_URL || `http://127.0.0.1:${port}`;
const reportDir = path.resolve(appRoot, 'test-results');
const reportPath = path.join(reportDir, 'baseline-report.json');
const projectArgs = (process.env.EMR_BASELINE_PROJECTS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .flatMap((project) => ['--project', project]);
const env = {
  ...process.env,
  PORT: port,
  BASE_URL: baseUrl,
  NODE_ENV: process.env.NODE_ENV || 'test',
  CI: '1',
};

fs.mkdirSync(reportDir, { recursive: true });

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: appRoot,
      env,
      stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });

    let stdout = '';
    let stderr = '';

    if (options.capture) {
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
        process.stderr.write(chunk);
      });
    }

    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function waitForHealthyServer(timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // Keep waiting until the deadline.
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  child.kill('SIGTERM');

  await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
    }, 5000);

    child.once('exit', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

async function main() {
  console.log(`Starting baseline app instance on ${baseUrl}`);

  const serverProcess = spawn(
    process.execPath,
    ['--import', 'tsx', 'scripts/start-with-env.mjs', envArg],
    {
      cwd: appRoot,
      env,
      stdio: 'inherit',
    }
  );

  let exitCode = 1;

  try {
    await waitForHealthyServer();

    console.log('Pre-cleaning previously created baseline patient records...');
    const preCleanup = await runCommand(process.execPath, ['scripts/cleanup-baseline-patients.mjs', envArg]);
    if (preCleanup.code !== 0) {
      throw new Error(`Baseline pre-clean failed with exit code ${preCleanup.code}`);
    }

    console.log('Running Playwright baseline suite...');
    const playwrightArgs = [
      'playwright',
      'test',
      'tests/auth.spec.ts',
      'tests/clinical-workflow.spec.ts',
      '--reporter=json',
      ...projectArgs,
    ];
    const result = await runCommand('npx', playwrightArgs, { capture: true });
    fs.writeFileSync(reportPath, result.stdout || '{}');

    console.log(`Baseline JSON report written to ${reportPath}`);

    console.log('Post-cleaning baseline patient records...');
    const postCleanup = await runCommand(process.execPath, ['scripts/cleanup-baseline-patients.mjs', envArg]);
    if (postCleanup.code !== 0) {
      throw new Error(`Baseline post-clean failed with exit code ${postCleanup.code}`);
    }

    exitCode = result.code;
  } finally {
    await stopProcess(serverProcess);
  }

  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
