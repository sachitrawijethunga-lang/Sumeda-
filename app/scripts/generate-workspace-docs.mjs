import { promises as fs } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_FILE = path.join(ROOT, 'docs', 'WORKSPACE_FULL_DOCUMENTATION.md');

const EXCLUDE_DIRS = new Set(['node_modules', '.git', 'dist', '.next']);
const INCLUDE_CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.json', '.md', '.css', '.html', '.prisma', '.yml', '.yaml']);
const INCLUDE_ANALYZE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.env') && entry.name !== '.env.example' && entry.name !== '.env') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      out.push(...(await walk(full)));
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (INCLUDE_CODE_EXT.has(ext) || entry.name === 'Dockerfile' || entry.name === 'package-lock.json') {
        out.push(full);
      }
    }
  }
  return out;
}

function rel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function uniq(arr) {
  return [...new Set(arr)].sort((a, b) => a.localeCompare(b));
}

function extractExports(content) {
  const results = [];
  const re = /^export\s+(const|function|type|interface|enum)\s+([A-Za-z0-9_]+)/gm;
  let m;
  while ((m = re.exec(content)) !== null) {
    results.push({ kind: m[1], name: m[2] });
  }
  return results;
}

function extractServerRoutes(content) {
  const routes = [];
  const re = /app\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    routes.push({ method: m[1].toUpperCase(), path: m[2] });
  }
  return routes;
}

function extractFetchCalls(content) {
  const fetches = [];
  const re = /fetch\(\s*["'`]([^"'`]+)["'`]/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    fetches.push(m[1]);
  }
  return fetches;
}

function stripTags(s) {
  return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractButtons(content) {
  const buttons = [];
  const blockRe = /<button[\s\S]*?<\/button>/g;
  let block;
  while ((block = blockRe.exec(content)) !== null) {
    const snippet = block[0];
    const className = (snippet.match(/className=\{?`([^`]+)`\}?/) || snippet.match(/className=\"([^\"]+)\"/))?.[1] || '';
    const onClick = (snippet.match(/onClick=\{\(\) => ([^}]+)\}/) || snippet.match(/onClick=\{([^}]+)\}/))?.[1] || '';
    const inner = stripTags(snippet.replace(/^<button[^>]*>/, '').replace(/<\/button>$/, ''));
    const label = inner.replace(/\s+/g, ' ').trim();
    if (!label) continue;
    buttons.push({ label, className, onClick });
  }
  return buttons;
}

function extractColorTokens(content) {
  const out = [];
  const re = /\b(?:bg|text|border|ring|from|to)-[a-z]+(?:-[0-9]{2,3})?(?:\/[0-9]{2})?\b/g;
  let m;
  while ((m = re.exec(content)) !== null) out.push(m[0]);
  return uniq(out);
}

function extractRoleEnum(content) {
  const m = content.match(/export\s+enum\s+Role\s*\{([\s\S]*?)\}/m);
  if (!m) return [];
  const body = m[1];
  const roleRe = /([A-Z_]+)\s*=\s*'([A-Z_]+)'/g;
  const roles = [];
  let r;
  while ((r = roleRe.exec(body)) !== null) roles.push(r[2]);
  return roles;
}

function extractViewState(content) {
  const m = content.match(/export\s+type\s+ViewState\s*=\s*([\s\S]*?);/m);
  if (!m) return [];
  const raw = m[1];
  return uniq((raw.match(/'[^']+'/g) || []).map((s) => s.slice(1, -1)));
}

function section(title) {
  return `\n## ${title}\n`;
}

async function main() {
  const files = await walk(ROOT);
  const allFiles = uniq(files.map(rel));

  let exportsByFile = [];
  let routes = [];
  let fetchByFile = [];
  let buttonByFile = [];
  let colorByFile = [];
  let roles = [];
  let viewStates = [];

  for (const abs of files) {
    const r = rel(abs);
    const ext = path.extname(abs).toLowerCase();
    if (!INCLUDE_ANALYZE_EXT.has(ext) && path.basename(abs) !== 'types.ts') continue;

    let content = '';
    try {
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const ex = extractExports(content);
    if (ex.length) exportsByFile.push({ file: r, exports: ex });

    if (r === 'server.ts') {
      routes = extractServerRoutes(content);
    }

    const fetches = extractFetchCalls(content);
    if (fetches.length) fetchByFile.push({ file: r, fetches: uniq(fetches) });

    if (r.startsWith('components/')) {
      const buttons = extractButtons(content);
      if (buttons.length) buttonByFile.push({ file: r, buttons });
      const colors = extractColorTokens(content);
      if (colors.length) colorByFile.push({ file: r, colors });
    }

    if (r === 'types.ts') {
      roles = extractRoleEnum(content);
      viewStates = extractViewState(content);
    }
  }

  const packageJson = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const scripts = packageJson.scripts || {};

  const lines = [];
  lines.push('# WORKSPACE FULL DOCUMENTATION');
  lines.push('');
  lines.push(`Generated at: ${new Date().toISOString()}`);
  lines.push('');
  lines.push('This file is the single comprehensive machine-readable handover for this workspace.');
  lines.push('');
  lines.push(section('Documentation Policy'));
  lines.push('1. Treat this file as the canonical high-level system map.');
  lines.push('2. After source changes, regenerate this file using:');
  lines.push('');
  lines.push('```bash');
  lines.push('npm run docs:generate');
  lines.push('```');
  lines.push('');
  lines.push('3. If this file and source diverge, source code remains authoritative and this file must be regenerated immediately.');

  lines.push(section('Roles'));
  for (const role of roles) lines.push(`- ${role}`);

  lines.push(section('App View States'));
  for (const v of viewStates) lines.push(`- ${v}`);

  lines.push(section('NPM Scripts'));
  Object.entries(scripts).forEach(([k, v]) => lines.push(`- ${k}: ${v}`));

  lines.push(section('Server API Routes'));
  routes
    .sort((a, b) => `${a.path}${a.method}`.localeCompare(`${b.path}${b.method}`))
    .forEach((r) => lines.push(`- ${r.method} ${r.path}`));

  lines.push(section('File Inventory'));
  allFiles.forEach((f) => lines.push(`- ${f}`));

  lines.push(section('Exports by File'));
  exportsByFile
    .sort((a, b) => a.file.localeCompare(b.file))
    .forEach((entry) => {
      lines.push(`- ${entry.file}`);
      entry.exports.forEach((e) => lines.push(`  - ${e.kind} ${e.name}`));
    });

  lines.push(section('Fetch Calls by File'));
  fetchByFile
    .sort((a, b) => a.file.localeCompare(b.file))
    .forEach((entry) => {
      lines.push(`- ${entry.file}`);
      entry.fetches.forEach((f) => lines.push(`  - ${f}`));
    });

  lines.push(section('UI Buttons by Component'));
  buttonByFile
    .sort((a, b) => a.file.localeCompare(b.file))
    .forEach((entry) => {
      lines.push(`- ${entry.file}`);
      entry.buttons.forEach((b, idx) => {
        lines.push(`  - button_${idx + 1}: label="${b.label}"`);
        if (b.onClick) lines.push(`    - onClick=${b.onClick}`);
        if (b.className) lines.push(`    - className=${b.className}`);
      });
    });

  lines.push(section('Color Tokens by Component'));
  colorByFile
    .sort((a, b) => a.file.localeCompare(b.file))
    .forEach((entry) => {
      lines.push(`- ${entry.file}`);
      lines.push(`  - ${entry.colors.join(', ')}`);
    });

  lines.push(section('Database Model Inventory'));
  const prismaSchema = await fs.readFile(path.join(ROOT, 'prisma', 'schema.prisma'), 'utf8');
  const modelLines = prismaSchema.match(/^model\s+\w+|^enum\s+\w+/gm) || [];
  modelLines.forEach((m) => lines.push(`- ${m.trim()}`));

  await fs.writeFile(OUT_FILE, `${lines.join('\n')}\n`, 'utf8');
  console.log(`Documentation generated: ${rel(OUT_FILE)}`);
}

main().catch((err) => {
  console.error('Failed to generate workspace docs:', err);
  process.exit(1);
});
