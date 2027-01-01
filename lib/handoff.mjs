import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { parseFlags, runGit, UsageError } from './cli-utils.mjs';

const VALID_STATUSES = new Set(['done', 'blocked', 'failed']);
const VALID_MODES = new Set(['read-only', 'write']);
const FALSE_GREEN_RE = /(?:\|\|\s*(?:true|:|exit\s+0|echo\b)|(?:;|&&)\s*(?:true|exit\s+0)\b)/i;
const HOST_TLD_RE = /\.(?:com|org|net|io|dev|app|local|localhost|internal)$/i;

function unquote(val) {
  const s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseInlineArray(raw) {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(',').map((item) => unquote(item)).filter(Boolean);
}

// Small zero-dep parser for JSON or the 6-key delegation.md YAML return contract.
export function parseHandoffInput(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) throw new UsageError('Handoff input is empty');
  const unfenced = trimmed.replace(/^```(?:json|yaml|yml)?\s*\n([\s\S]*?)\n```$/i, '$1').trim();
  if (unfenced.startsWith('{')) {
    return JSON.parse(unfenced);
  }

  const out = {};
  let section = null;
  for (const rawLine of unfenced.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const indent = rawLine.search(/\S/);
    const line = rawLine.trim();

    if (indent === 0) {
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const key = line.slice(0, colon).trim();
      const val = line.slice(colon + 1).trim();
      if (!val) {
        out[key] = key === 'verification' ? {} : [];
        section = key;
      } else if (val.startsWith('[') && val.endsWith(']')) {
        out[key] = parseInlineArray(val);
        section = null;
      } else {
        out[key] = unquote(val);
        section = null;
      }
      continue;
    }

    if (section && line.startsWith('- ')) {
      if (!Array.isArray(out[section])) out[section] = [];
      out[section].push(unquote(line.slice(2)));
    } else if (section === 'verification') {
      const colon = line.indexOf(':');
      if (colon > 0) {
        const k = line.slice(0, colon).trim();
        const v = unquote(line.slice(colon + 1).trim());
        out.verification[k] = k === 'exit' || k === 'exitCode' ? Number(v) : v;
      }
    }
  }
  return out;
}

function insideRepo(cwd, relPath) {
  const root = realpathSync(cwd);
  const abs = resolve(root, relPath);
  const rel = relative(root, abs);
  if (isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return null;
  return abs;
}

function matchesAllowed(file, allowedList) {
  const normalized = file.replace(/\\/g, '/').replace(/^\.\//, '');
  return allowedList.some((pattern) => {
    const p = pattern.replace(/\\/g, '/').replace(/^\.\//, '').trim();
    if (!p) return false;
    if (p.endsWith('/*')) return normalized.startsWith(p.slice(0, -1));
    if (p.endsWith('/**')) return normalized.startsWith(p.slice(0, -2));
    return normalized === p;
  });
}

function dirtyFiles(cwd) {
  const res = runGit(['-c', 'core.quotePath=false', 'status', '--porcelain'], cwd);
  if (!res.ok) return null;
  if (!res.stdout) return [];
  return res.stdout
    .split('\n')
    .map((line) => line.slice(3).trim().split(' -> ').pop())
    .filter((p) => p && p !== '.kstack' && !p.startsWith('.kstack/'));
}

export function validateHandoff(payload, { cwd = process.cwd(), mode = null, allowedFiles = null, baselineDirty = null } = {}) {
  const errors = [];
  const warnings = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['Handoff must be a JSON/YAML object'], warnings };
  }

  const status = String(payload.status || '');
  if (!VALID_STATUSES.has(status)) {
    errors.push(`Invalid or missing status "${status}" (expected done, blocked, or failed)`);
  }

  const actualMode = String(payload.mode || '');
  if (!VALID_MODES.has(actualMode)) {
    errors.push(`Invalid or missing mode "${actualMode}" (expected read-only or write)`);
  } else if (mode && actualMode !== mode) {
    errors.push(`Handoff mode "${actualMode}" does not match expected "${mode}"`);
  }

  const files = Array.isArray(payload.files) ? payload.files : null;
  if (!files) {
    errors.push('Missing required "files" array');
  } else {
    for (const file of files) {
      if (typeof file !== 'string' || !file.trim()) {
        errors.push('Invalid empty entry in "files"');
        continue;
      }
      const abs = insideRepo(cwd, file);
      if (!abs) {
        errors.push(`File path escapes repository root: ${file}`);
        continue;
      }
      if (!existsSync(abs)) {
        errors.push(`Referenced file does not exist: ${file}`);
      }
      if (actualMode === 'write' && Array.isArray(allowedFiles) && allowedFiles.length > 0 && !matchesAllowed(file, allowedFiles)) {
        errors.push(`File outside allowed slice: ${file}`);
      }
    }
  }

  const verification = payload.verification;
  if (!verification || typeof verification !== 'object') {
    errors.push('Missing required "verification" object');
  } else {
    const cmd = String(verification.cmd || '').trim();
    const exitRaw = verification.exit ?? verification.exitCode;
    const exitNum = typeof exitRaw === 'number' ? exitRaw : exitRaw !== undefined && exitRaw !== '' ? Number(exitRaw) : NaN;

    if (cmd && FALSE_GREEN_RE.test(cmd)) {
      errors.push(`Verification command contains false-green exit masking: "${cmd}"`);
    }

    if (status === 'done' && actualMode === 'write') {
      if (!cmd || cmd === 'none') errors.push('Completed write handoff requires a non-empty verification.cmd');
      if (!Number.isInteger(exitNum) || exitNum !== 0) {
        errors.push(`Completed write handoff requires verification.exit === 0 (got ${String(exitRaw)})`);
      }
      if (!String(verification.counts || '').trim()) {
        warnings.push('verification.counts is recommended for auditability');
      }
    }
  }

  const findings = Array.isArray(payload.findings) ? payload.findings : null;
  if (findings) {
    for (const entry of findings) {
      const text = typeof entry === 'string' ? entry : '';
      for (const locMatch of text.matchAll(/(?:^|\s)([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)\b/g)) {
        const [, rel, lineStr] = locMatch;
        const lineNo = Number(lineStr);
        const abs = insideRepo(cwd, rel);
        if (!rel.includes('/') && HOST_TLD_RE.test(rel) && (!abs || !existsSync(abs))) {
          continue;
        }
        if (!abs || !existsSync(abs)) {
          errors.push(`Finding cites missing file: ${rel}:${lineNo}`);
          continue;
        }
        try {
          const st = lstatSync(abs);
          if (!st.isFile()) continue;
          const count = readFileSync(abs, 'utf8').split('\n').length;
          if (lineNo < 1 || lineNo > count) {
            errors.push(`Finding line out of range: ${rel}:${lineNo} (file has ${count} lines)`);
          }
        } catch {
          warnings.push(`Could not inspect cited file: ${rel}`);
        }
      }
    }
  }

  if (actualMode === 'read-only') {
    const dirty = dirtyFiles(cwd);
    if (dirty !== null) {
      const baseSet = new Set(baselineDirty || []);
      const unexpected = dirty.filter((f) => !baseSet.has(f));
      if (unexpected.length > 0) {
        errors.push(`Read-only handoff violated: modified/untracked file(s) ${unexpected.join(', ')}`);
      }
    }
  }

  if (actualMode === 'write' && Array.isArray(allowedFiles) && allowedFiles.length > 0) {
    const dirty = dirtyFiles(cwd);
    if (dirty !== null) {
      const baseSet = new Set(baselineDirty || []);
      const outOfSlice = dirty.filter((f) => !baseSet.has(f) && !matchesAllowed(f, allowedFiles));
      if (outOfSlice.length > 0) {
        errors.push(`Write handoff edited file(s) outside allowed slice: ${outOfSlice.join(', ')}`);
      }
    }
  }

  if (!Array.isArray(payload.risks)) {
    warnings.push('Missing "risks" array (use ["none"] if empty)');
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function runHandoffCli(argv) {
  const { flags, positional: [sub, fileArg] } = parseFlags(argv, 'handoff');
  if (sub !== 'check') {
    throw new UsageError('Usage: kstack handoff check [<file> | --stdin] [--mode read-only|write] [--allowed a,b] [--baseline-dirty a,b] [--json]');
  }
  if (flags.stdin && fileArg) {
    throw new UsageError('Choose either a handoff file or --stdin');
  }

  let raw = '';
  if (flags.stdin || !fileArg) {
    if (process.stdin.isTTY && !fileArg) {
      throw new UsageError('Provide a handoff file path or pipe input with --stdin');
    }
    raw = readFileSync(0, 'utf8');
  } else {
    if (!existsSync(fileArg)) {
      throw new UsageError(`Handoff file not found: ${fileArg}`);
    }
    raw = readFileSync(fileArg, 'utf8');
  }

  let payload;
  try {
    payload = parseHandoffInput(raw);
  } catch (err) {
    if (flags.json) console.log(JSON.stringify({ ok: false, errors: [err.message], warnings: [] }, null, 2));
    else console.error(`[kstack handoff] Invalid payload: ${err.message}`);
    return 2;
  }

  const mode = flags.mode ? String(flags.mode) : null;
  if (mode && !VALID_MODES.has(mode)) {
    throw new UsageError('--mode must be read-only or write');
  }
  const allowedFiles = flags.allowed ? String(flags.allowed).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const baselineDirty = flags['baseline-dirty']
    ? String(flags['baseline-dirty']).split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  const result = validateHandoff(payload, { cwd: process.cwd(), mode, allowedFiles, baselineDirty });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[kstack handoff] ${result.ok ? 'VALID' : 'INVALID'} | errors=${result.errors.length} | warnings=${result.warnings.length}`);
    for (const e of result.errors) console.log(`  [ERROR] ${e}`);
    for (const w of result.warnings) console.log(`  [WARN]  ${w}`);
  }
  return result.ok ? 0 : 1;
}
