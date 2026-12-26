import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, relative, resolve } from 'node:path';
import { UsageError } from './cli-utils.mjs';
import { biome } from './adapters/biome.mjs';
import { oxlint } from './adapters/oxlint.mjs';
import { eslint } from './adapters/eslint.mjs';
import { ruff } from './adapters/ruff.mjs';
import { gitleaks } from './adapters/gitleaks.mjs';
import { astGrep } from './adapters/ast-grep.mjs';
import { knip } from './adapters/knip.mjs';
import { jscpd } from './adapters/jscpd.mjs';
import { osvScanner } from './adapters/osv-scanner.mjs';

const adapters = {
  biome,
  oxlint,
  eslint,
  ruff,
  gitleaks,
  'ast-grep': astGrep,
  knip,
  jscpd,
  'osv-scanner': osvScanner,
};
const js = ['biome', 'oxlint', 'eslint'];
const localOnly = ['biome', 'eslint'];
const localOrPath = ['oxlint', 'ast-grep', 'knip', 'jscpd'];
const scope = (tool) => {
  if (tool === 'gitleaks') return 'staged patch';
  if (tool === 'knip' || tool === 'osv-scanner') return 'repo';
  return 'whole files';
};

export function requiredTool(value) {
  if (!value) return null;
  const match = /^([a-z][a-z0-9-]*)@(\d+\.\d+\.\d+)$/.exec(value);
  if (!match || !Object.hasOwn(adapters, match[1])) {
    throw new UsageError(`Expected --require-tool <${Object.keys(adapters).join('|')}>@x.y.z`);
  }
  return { tool: match[1], version: match[2] };
}

export function locateTool(tool, cwd = process.cwd()) {
  const pathDirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  const dirs = localOnly.includes(tool)
    ? ['node_modules/.bin']
    : localOrPath.includes(tool)
      ? ['node_modules/.bin', ...pathDirs]
      : pathDirs;
  for (const dir of dirs) {
    const file = resolve(cwd, dir, tool);
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      accessSync(file, constants.X_OK);
      return file;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  return null;
}

export function execute(file, args, cwd, timeout = 15000) {
  const res = spawnSync(file, args, { cwd, encoding: 'utf8', timeout, killSignal: 'SIGKILL',
    maxBuffer: 8 * 1024 * 1024, shell: false });
  if (res.error || res.signal || res.status === null) {
    return { error: res.error?.code || res.signal || 'no exit status' };
  }
  return { code: res.status, stdout: res.stdout };
}

function check(tool, status, reason = null) {
  return { tool, version: null, scope: scope(tool), status, reason, fallback: null, selected: false };
}

function discover(tool, cwd, pin) {
  const result = check(tool, 'error');
  try {
    const file = locateTool(tool, cwd);
    if (!file) return check(tool, pin ? 'error' : 'unavailable', 'executable missing');
    const run = execute(file, ['--version'], cwd, 3000);
    if (run.code !== 0) return check(tool, 'error', 'version probe failed: ' + (run.error ?? run.code));
    const version = /(?:^|\s)v?(\d+\.\d+\.\d+)(?:\s|$)/.exec(run.stdout)?.[1];
    if (!version) return check(tool, 'error', 'invalid version');
    result.version = version;
    if (pin && pin.version !== version) return { ...result, reason: 'required ' + pin.version };
    return { ...result, status: 'passed', executable: file };
  } catch {
    return check(tool, 'error', 'cannot access executable');
  }
}

function inspect(result, cwd, files) {
  const { tool, executable } = result;
  const adapter = adapters[tool];
  const cliArgs = adapter.noFiles ? [...adapter.args] : [...adapter.args, ...files.map((f) => './' + f)];
  const run = execute(executable, cliArgs, cwd);
  const fail = (reason) => {
    result.status = 'error';
    result.reason = reason;
    return [];
  };
  if (run.error) return fail(run.error);
  if (run.code !== 0 && run.code !== (adapter.findingExit ?? 1)) return fail('exit ' + run.code);
  try {
    const report = JSON.parse(run.stdout);
    const findings = adapter.parse(report, cwd, files).map((row) => {
      const file = relative(cwd, resolve(cwd, row.file));
      if (!file || file.startsWith('../') || file === '..' || (!adapter.noFiles && tool !== 'gitleaks' && !files.includes(file)) ||
          !Number.isSafeInteger(row.line) || row.line < 1 || typeof row.rule !== 'string' || !row.rule ||
          typeof row.message !== 'string') throw new Error('invalid diagnostic');
      return { severity: 'error', ...row, file, tool };
    });
    if (run.code && !findings.length) return fail('nonzero exit without diagnostics');
    result.status = findings.length ? 'findings' : 'passed';
    return findings;
  } catch {
    return fail('invalid or incomplete report');
  }
}

export function runChecks(cwd, { files = [], pin, doctor = false, lint = false, tier2 = false, secrets = false, hasPatch = true }) {
  const checks = [];
  const findings = [];
  function group(tools, inputs, enabled) {
    const required = tools.includes(pin?.tool) ? pin : null;
    if (!enabled && !required && !doctor) return;
    let selected;
    for (const tool of tools) {
      const preferred = !required || required.tool === tool;
      if (!doctor && (!preferred || selected)) continue;
      if (!doctor && !inputs && !required && !secrets) {
        checks.push(check(tool, 'skipped', 'no applicable inputs'));
        continue;
      }
      const result = discover(tool, cwd, required?.tool === tool ? required : null);
      checks.push(result);
      if (!preferred || selected || result.status === 'unavailable') continue;
      selected = result;
      result.selected = true;
      if (result.status === 'error' || doctor) continue;
      if (!inputs) Object.assign(result, { status: 'skipped', reason: 'no applicable inputs' });
      else findings.push(...inspect(result, cwd, inputs));
    }
    for (const result of checks) {
      if (tools.includes(result.tool) && result.status === 'unavailable') {
        result.fallback = selected?.tool ?? (result.tool === 'gitleaks' ? null : 'native');
        if (secrets && !doctor && result.tool === 'gitleaks') result.status = 'error';
      }
    }
  }
  const py = files.filter((f) => /\.py$/i.test(f));
  const scripts = files.filter((f) => /\.(?:[cm]?js|jsx|tsx?)$/i.test(f));
  group(js, scripts.length ? scripts : null, lint);
  group(['ruff'], py.length ? py : null, lint);
  group(['gitleaks'], hasPatch ? [] : null, secrets);
  if (doctor || tier2 || pin?.tool === 'ast-grep') group(['ast-grep'], files.length ? files : null, tier2);
  if (doctor || tier2 || pin?.tool === 'knip') group(['knip'], [], tier2);
  if (doctor || tier2 || pin?.tool === 'jscpd') group(['jscpd'], files.length ? files : null, tier2);
  if (doctor || tier2 || pin?.tool === 'osv-scanner') group(['osv-scanner'], [], tier2);
  return { checks, findings };
}

export function printChecks(checks) {
  for (const c of checks) {
    const detail = [c.selected && 'selected', c.reason, c.fallback && 'fallback=' + c.fallback].filter(Boolean);
    console.log([c.tool, c.version, '(' + c.scope + ')', c.status, ...detail].filter(Boolean).join(' '));
  }
}
