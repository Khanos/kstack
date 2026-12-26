// Diff-scoped documentation link/symbol checker & zero-dep native secret scanner
// (ported from smixs/code-quality, MIT).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseFlags, runGit } from './cli-utils.mjs';
import { addedLines, collectChanges, deletedOrRenamedFiles } from './diff.mjs';

const DOC_EXT_RE = /\.(md|mdx|txt|rst)$/i;
const HISTORY_DOC_RE = /(^|\/)(CHANGELOG|HISTORY|RELEASES|MIGRATION)(\.md)?$|(^|\/)adr\//i;
const PATH_TOKEN = /^[\w.@-]+(\/[\w.@-]*)*(:\d+(-\d+)?)?$/;

const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-(ant-|proj-|or-v1-)?(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{24,}/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/,
];

const PLACEHOLDER_USERS = [
  'user', 'username', 'you', 'me', 'runner', 'ubuntu', 'node', 'example',
  'name', 'alice', 'bob', 'test', 'john', 'jane', 'person', 'foo',
];
const ALLOW_MARK = /(?:^|\s)(?:gitleaks|qg|kstack):allow\s+(\S.*)$/;
const ENV_FILE_RE = /(^|\/)\.env(\.(?!example$|sample$|template$)[\w-]+)?$/;
const LOCK_FILE_RE = /(^|\/)(package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|uv\.lock)$/;
const SENSITIVE_ASSIGNMENT = /\b(api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|password)\s*([=:])\s*["']?[^\s"']{8,}/gi;

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function fencedLines(text) {
  const out = new Set();
  let inside = false;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) inside = !inside;
    else if (inside) out.add(i + 1);
  }
  return out;
}

function backtickSpans(text) {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim());
}

function pathParts(token) {
  const m = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/.exec(token);
  if (!m) return { path: token, line: 0 };
  return { path: m[1].replace(/\/$/, ''), line: m[3] ? Number(m[3]) : m[2] ? Number(m[2]) : 0 };
}

function looksLikeRepoPath(cwd, token) {
  if (!PATH_TOKEN.test(token) || token.startsWith('@')) return false;
  const { path } = pathParts(token);
  if (!path.includes('/')) return false;
  const first = path.split('/')[0];
  return first === '.' || first === '..' || existsSync(join(cwd, first));
}

function resolveDocPath(cwd, docFile, targetPath) {
  const cands = [join(cwd, targetPath), join(cwd, dirname(docFile), targetPath)];
  const hit = cands.find((c) => existsSync(c));
  if (hit) return hit;
  const ignored = runGit(['check-ignore', '-q', targetPath], cwd).ok;
  return ignored ? '(ignored)' : '';
}

function symbolOf(token) {
  const call = /^([\w$.]+)\(\)$/.exec(token);
  const name = (call ? call[1] : token).split('.').pop() || '';
  const ident = /^[A-Za-z_$][\w$]*$/.test(name);
  const camel = /^[a-z][a-z0-9]*[A-Z][\w$]*$/.test(name);
  return ident && (call || camel) ? name : '';
}

function findKnownSymbols(cwd, names) {
  if (!names.length) return new Set();
  const args = ['grep', '-o', '-h', '-w', '-F', ...names.flatMap((n) => ['-e', n]), '--', '.', ':(exclude)*.md'];
  const res = runGit(args, cwd);
  if (!res.ok || !res.stdout) return new Set();
  return new Set(res.stdout.split('\n').map((s) => s.trim()).filter(Boolean));
}

export function analyzeDocLinks(changes, { cwd = process.cwd(), staged = false, base = null, checkSymbols = true } = {}) {
  const findings = [];
  const fenceCache = new Map();

  const addedDocLines = addedLines(
    changes,
    (file, diff) => !diff.deleted && DOC_EXT_RE.test(file) && !HISTORY_DOC_RE.test(file) && existsSync(join(cwd, file))
  ).filter((entry) => {
    if (!entry.file.endsWith('.md') && !entry.file.endsWith('.mdx')) return true;
    if (!fenceCache.has(entry.file)) {
      fenceCache.set(entry.file, fencedLines(readFileSync(join(cwd, entry.file), 'utf8')));
    }
    return !fenceCache.get(entry.file).has(entry.line);
  });

  const refs = addedDocLines.flatMap((entry) => backtickSpans(entry.text).map((token) => ({ entry, token })));
  const symbolRefs = [];

  for (const ref of refs) {
    if (looksLikeRepoPath(cwd, ref.token)) {
      const { path, line } = pathParts(ref.token);
      const hit = resolveDocPath(cwd, ref.entry.file, path);
      if (!hit) {
        findings.push({
          rule: 'doc/path',
          severity: 'error',
          file: ref.entry.file,
          line: ref.entry.line,
          message: `\`${ref.token}\` does not exist`,
        });
      } else if (line && !hit.startsWith('(')) {
        const count = readFileSync(hit, 'utf8').split('\n').length;
        if (line > count) {
          findings.push({
            rule: 'doc/line',
            severity: 'error',
            file: ref.entry.file,
            line: ref.entry.line,
            message: `\`${ref.token}\`: ${path} has ${count} lines`,
          });
        }
      }
    } else if (checkSymbols) {
      const name = symbolOf(ref.token);
      if (name) symbolRefs.push({ ref, name });
    }
  }

  if (checkSymbols && symbolRefs.length) {
    const known = findKnownSymbols(cwd, [...new Set(symbolRefs.map((x) => x.name))]);
    for (const item of symbolRefs) {
      if (!known.has(item.name)) {
        findings.push({
          rule: 'doc/symbol',
          severity: 'warn',
          file: item.ref.entry.file,
          line: item.ref.entry.line,
          message: `\`${item.ref.token}\` not found in code (git grep)`,
        });
      }
    }
  }

  // Check if live docs still point at deleted/renamed files
  const gone = deletedOrRenamedFiles({ cwd, staged, base });
  if (gone.length) {
    const tracked = runGit(['-c', 'core.quotePath=false', 'ls-files'], cwd);
    const liveDocs = tracked.ok && tracked.stdout
      ? tracked.stdout
          .split('\n')
          .map((s) => s.trim())
          .filter((f) => f && DOC_EXT_RE.test(f) && !HISTORY_DOC_RE.test(f))
      : [];
    if (liveDocs.length) {
      const grep = runGit(['grep', '-n', '-F', ...gone.flatMap((file) => ['-e', `\`${file}`]), '--', ...liveDocs], cwd);
      if (grep.ok && grep.stdout) {
        for (const row of grep.stdout.split('\n').filter(Boolean)) {
          const [file, lineStr, ...rest] = row.split(':');
          findings.push({
            rule: 'doc/deleted',
            severity: 'error',
            file,
            line: Number(lineStr) || 1,
            message: `points at a deleted/renamed file: ${rest.join(':').trim().slice(0, 120)}`,
          });
        }
      }
    }
  }

  return { clean: findings.length === 0, findings };
}

export function scanNativeSecrets(changes, { allowUsers = [] } = {}) {
  const findings = [];
  const notes = [];
  const users = [...PLACEHOLDER_USERS, ...allowUsers].map(escapeRe).join('|');
  const machineRe = new RegExp(`(?<![\\w.$])/(Users|home)/(?!(${users})/)[A-Za-z][\\w.-]*/`);

  for (const file of changes.keys()) {
    if (ENV_FILE_RE.test(file)) {
      findings.push({ rule: 'secret/env-file', severity: 'error', file, line: 1, message: 'env file in the change' });
    }
  }

  for (const entry of addedLines(changes, (f) => !LOCK_FILE_RE.test(f) && !f.startsWith('.scratch/'))) {
    const allow = ALLOW_MARK.exec(entry.text)?.[1]?.trim() ?? '';
    let hit = null;
    if (SECRET_PATTERNS.some((re) => re.test(entry.text))) {
      hit = {
        rule: 'secret/token',
        severity: 'error',
        file: entry.file,
        line: entry.line,
        message: 'looks like a credential (mark a deliberate fixture with kstack:allow <reason>)',
      };
    } else {
      const m = machineRe.exec(entry.text);
      if (m) {
        hit = {
          rule: 'secret/machine-path',
          severity: 'warn',
          file: entry.file,
          line: entry.line,
          message: `personal home path ${m[0]}`,
        };
      }
    }
    if (!hit) continue;
    if (allow) notes.push(`bypass: ${hit.rule} accepted at ${hit.file}:${hit.line} (${allow})`);
    else findings.push(hit);
  }

  return { clean: findings.length === 0, findings, notes };
}

export function redactSensitiveText(text) {
  let redacted = String(text || '');
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`), '[REDACTED]');
  }
  redacted = redacted.replace(SENSITIVE_ASSIGNMENT, (_m, key, sep) => `${key}${sep}[REDACTED]`);
  return redacted.replace(/\/(?:Users|home)\/[A-Za-z][\w.-]*\//g, '/[REDACTED]/');
}

export function runDocCheckCli(argv) {
  const { flags } = parseFlags(argv, 'doc-check');
  const root = runGit(['rev-parse', '--show-toplevel']);
  const cwd = root.ok && root.stdout ? root.stdout : process.cwd();
  const changes = collectChanges({ cwd, staged: flags.staged, base: flags.base || null });

  const docs = analyzeDocLinks(changes, {
    cwd,
    staged: flags.staged,
    base: flags.base || null,
    checkSymbols: !flags['no-symbols'],
  });
  const secrets = flags.secrets ? scanNativeSecrets(changes) : { clean: true, findings: [], notes: [] };
  const findings = [...docs.findings, ...secrets.findings];
  const notes = secrets.notes;
  const clean = findings.length === 0;

  if (flags.json) {
    console.log(JSON.stringify({ clean, findings, notes }, null, 2));
  } else {
    const status = clean ? 'CLEAN' : flags.warn ? 'WARN' : 'FAIL';
    console.log(`[kstack doc-check] ${status} | findings=${findings.length}`);
    for (const f of findings) {
      console.log(`  ${f.severity.toUpperCase()} [${f.rule}] ${f.file}:${f.line} — ${f.message}`);
    }
    for (const n of notes) {
      console.log(`  ${n}`);
    }
  }
  if (!clean && !flags.warn) return 1;
  return 0;
}
