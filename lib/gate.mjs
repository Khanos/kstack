import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { locateTool, requiredTool } from './adapters.mjs';
import { analyzeBlastRadius } from './blast-radius.mjs';
import { parseFlags, runGit, UsageError } from './cli-utils.mjs';
import { evaluateCrap, runOxlintComplexity } from './crap.mjs';
import { analyzeDiffText } from './deslop.mjs';
import { collectChanges, deletedOrRenamedFiles, WHOLE } from './diff.mjs';
import { analyzeDiffCoverage, parseLcov, validLcov } from './diff-cov.mjs';
import { analyzeDocLinks, scanNativeSecrets } from './doc-check.mjs';
import { computeWorktreeFingerprint } from './freshness.mjs';
import { analyzeTamper } from './tamper.mjs';

const DOC_EXT_RE = /\.(md|mdx|txt|rst)$/i;
const TEST_FILE_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$|^test_[^/]*\.py$|_test\.(py|go|rs)$/i;
const JS_TS_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;

export function deriveGatePlan({
  tier = 1,
  readOnly = false,
  changes = new Map(),
  deletedFiles = [],
  availableTools = {},
  lcovPath = null,
  pin = null,
} = {}) {
  const changedFiles = [...changes.keys()];
  const hasTests = changedFiles.some((f) => TEST_FILE_RE.test(f));
  const hasDocs = changedFiles.some((f) => DOC_EXT_RE.test(f)) || deletedFiles.length > 0;
  const hasJsTs = changedFiles.some((f) => JS_TS_EXT_RE.test(f) && !TEST_FILE_RE.test(f));
  const effectiveTier = Number(tier);

  if (effectiveTier === 0 && changedFiles.length <= 1 && !readOnly) {
    return {
      tier: 0,
      readOnly: Boolean(readOnly),
      blastRadius: false,
      deslop: true,
      tamper: hasTests,
      docCheck: false,
      secrets: false,
      diffCov: false,
      crap: false,
      crapReason: null,
    };
  }

  if (effectiveTier === 1 && !readOnly) {
    return {
      tier: 1,
      readOnly: false,
      blastRadius: changedFiles.length > 0,
      deslop: true,
      tamper: true,
      docCheck: hasDocs,
      secrets: false,
      diffCov: Boolean(lcovPath),
      crap: false,
      crapReason: null,
    };
  }

  const requireOxlint = pin?.tool === 'oxlint';
  const hasOxlint = Boolean(availableTools.oxlint);
  return {
    tier: effectiveTier,
    readOnly: Boolean(readOnly),
    blastRadius: changedFiles.length > 0,
    deslop: true,
    tamper: true,
    docCheck: true,
    secrets: true,
    diffCov: Boolean(lcovPath),
    crap: hasJsTs && (hasOxlint || requireOxlint),
    crapReason: !hasJsTs ? 'no JS/TS source changes' : !hasOxlint && !requireOxlint ? 'oxlint unavailable' : null,
  };
}

function buildUntrackedDiffText(changes, trackedDiffText) {
  const extra = [];
  for (const [file, diff] of changes) {
    if (!diff.touched.has(WHOLE)) continue;
    if (trackedDiffText.includes(`+++ b/${file}\n`)) continue;
    const lines = [...diff.added.entries()].sort(([a], [b]) => a - b).map(([, text]) => `+${text}`);
    if (lines.length === 0) continue;
    extra.push(`diff --git a/${file} b/${file}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.join('\n')}`);
  }
  return extra.length ? `${trackedDiffText}${trackedDiffText && !trackedDiffText.endsWith('\n') ? '\n' : ''}${extra.join('\n')}\n` : trackedDiffText;
}
function buildDiffArgs(staged, base) {
  const args = [
    '-c', 'core.quotePath=false', 'diff', '--unified=0', '--no-color', '--no-ext-diff',
    '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/',
  ];
  if (staged) args.push('--cached');
  if (base && !staged) args.push('--end-of-options', base);
  args.push('--');
  return args;
}

export function runGate(options = {}) {
  const start = Date.now();
  const staged = Boolean(options.staged);
  const base = options.base || null;
  const readOnly = Boolean(options.readOnly);
  const tier = options.tier ?? 1;
  const lcovArg = options.lcov || null;
  const pin = options.pin || null;

  const rootRes = runGit(['rev-parse', '--show-toplevel'], options.cwd || process.cwd(), { raw: true });
  if (!rootRes.ok || !rootRes.stdout.trim()) {
    return {
      ok: false,
      error: rootRes.stderr || 'Not a git repository',
      exitCode: 2,
      tier,
      readOnly,
      checks: [],
      findings: [],
      impactedTests: [],
      changedFiles: [],
      durationMs: Date.now() - start,
    };
  }
  const cwd = rootRes.stdout.replace(/\n$/, '');

  const diffRes = runGit(buildDiffArgs(staged, base), cwd, { raw: true });
  if (!diffRes.ok) {
    return {
      ok: false,
      error: diffRes.stderr || 'git diff failed',
      exitCode: 2,
      tier,
      readOnly,
      checks: [],
      findings: [],
      impactedTests: [],
      changedFiles: [],
      durationMs: Date.now() - start,
    };
  }

  const changes = collectChanges({ cwd, staged, base });
  const deletedFiles = deletedOrRenamedFiles({ cwd, staged, base });
  const changedFiles = [...changes.keys()].sort();
  const hasCodeChanges = changedFiles.some((f) => !DOC_EXT_RE.test(f));
  const oxlintBin = locateTool('oxlint', cwd);
  const plan = deriveGatePlan({
    tier,
    readOnly,
    changes,
    deletedFiles,
    availableTools: { oxlint: Boolean(oxlintBin) },
    lcovPath: lcovArg,
    pin,
  });

  const checks = [];
  const findings = [];
  const notes = [];
  let impactedTests = [];
  let risk = 'low';
  let executionError = false;

  if (plan.blastRadius && hasCodeChanges) {
    const br = analyzeBlastRadius(changedFiles, cwd);
    impactedTests = br.impactedTests;
    risk = br.risk;
    const incompleteTier2 = tier >= 2 && !br.scan.complete && risk === 'unknown';
    checks.push({
      name: 'blast-radius',
      status: incompleteTier2 ? 'failed' : 'passed',
      complete: br.scan.complete,
      risk: br.risk,
      dependents: br.totalDependents,
      tests: br.impactedTests.length,
    });
    if (incompleteTier2) {
      findings.push({
        gate: 'blast-radius',
        rule: 'blast-radius/unknown',
        severity: 'error',
        file: changedFiles[0] || '.',
        line: 1,
        message: 'Blast-radius scan incomplete; risk is unknown on Tier 2 change',
      });
    }
  } else {
    checks.push({ name: 'blast-radius', status: 'skipped', reason: hasCodeChanges ? 'tier 0 fast path' : 'no code changes' });
  }

  if (plan.deslop) {
    const deslopDiff = staged ? diffRes.stdout : buildUntrackedDiffText(changes, diffRes.stdout);
    const ds = analyzeDiffText(deslopDiff, {
      cwd,
      staged,
      maxAddedPerFile: options.maxAdded || 250,
      allowConsole: Boolean(options.allowConsole),
      withLinter: Boolean(options.withLinter) && !staged,
      withTier2: Boolean(options.withTier2) && !staged,
      pin: pin && pin.tool !== 'oxlint' ? pin : null,
      secrets: Boolean(options.secrets),
    });
    const blocking = ds.findings.filter((f) => f.rule !== 'large-diff-file');
    const advisory = ds.findings.filter((f) => f.rule === 'large-diff-file');
    const extErr = ds.checks.some((c) => c.status === 'error');
    if (extErr) executionError = true;
    checks.push({
      name: 'deslop',
      status: extErr ? 'error' : blocking.length ? 'failed' : 'passed',
      findings: blocking.length,
      ...(advisory.length ? { notes: advisory.length } : {}),
    });
    for (const f of blocking) findings.push({ gate: 'deslop', ...f });
    for (const n of advisory) notes.push({ gate: 'deslop', ...n });
  }

  if (plan.tamper) {
    let commitMessages = '';
    if (base) {
      const log = runGit(['log', '--format=%B', `${base}..HEAD`], cwd);
      if (log.ok) commitMessages = log.stdout;
    }
    const tp = analyzeTamper(changes, { cwd, commitMessages });
    checks.push({
      name: 'tamper',
      status: tp.clean ? 'passed' : 'failed',
      findings: tp.findings.length,
      notes: tp.notes.length,
    });
    for (const f of tp.findings) findings.push({ gate: 'tamper', ...f });
  } else {
    checks.push({ name: 'tamper', status: 'skipped', reason: 'no test changes in tier 0' });
  }

  if (plan.docCheck) {
    const docs = analyzeDocLinks(changes, { cwd, staged, base, checkSymbols: true });
    const sec = plan.secrets ? scanNativeSecrets(changes) : { clean: true, findings: [], notes: [] };
    const docFindings = [...docs.findings, ...sec.findings];
    checks.push({
      name: 'doc-check',
      status: docFindings.length ? 'failed' : 'passed',
      findings: docFindings.length,
      secretsChecked: Boolean(plan.secrets),
    });
    for (const f of docFindings) findings.push({ gate: 'doc-check', ...f });
  } else {
    checks.push({ name: 'doc-check', status: 'skipped', reason: 'no docs or deletions in scope' });
  }

  if (plan.diffCov) {
    const lcovFull = resolve(cwd, lcovArg);
    if (!existsSync(lcovFull) || !validLcov(lcovFull)) {
      executionError = true;
      checks.push({ name: 'diff-cov', status: 'error', reason: 'LCOV missing or invalid' });
    } else {
      const cov = analyzeDiffCoverage(changes, lcovFull, { cwd });
      checks.push({ name: 'diff-cov', status: cov.pass ? 'passed' : 'failed', percent: cov.percent });
      if (!cov.pass) {
        findings.push({
          gate: 'diff-cov',
          rule: 'diff-cov/below-min',
          severity: 'error',
          file: cov.uncovered[0]?.split(':')[0] || '.',
          line: Number(cov.uncovered[0]?.split(':')[1]) || 1,
          message: `Executable added-line coverage ${cov.percent}% below minimum ${cov.minPercent}%`,
        });
      }
    }
  }

  if (plan.crap) {
    try {
      const jsFiles = [...changes.entries()]
        .filter(([f, diff]) => !diff.deleted && JS_TS_EXT_RE.test(f) && !TEST_FILE_RE.test(f) && existsSync(resolve(cwd, f)))
        .map(([f]) => f);
      const lcov = lcovArg && existsSync(resolve(cwd, lcovArg)) && validLcov(resolve(cwd, lcovArg))
        ? parseLcov(resolve(cwd, lcovArg), cwd)
        : null;
      const fns = runOxlintComplexity(jsFiles, cwd);
      const crapRes = evaluateCrap(fns, { changes, lcov });
      checks.push({ name: 'crap', status: crapRes.clean ? 'passed' : 'failed', findings: crapRes.findings.length });
      for (const f of crapRes.findings) findings.push({ gate: 'crap', ...f });
    } catch (err) {
      executionError = true;
      checks.push({ name: 'crap', status: 'error', reason: err.message });
    }
  } else if (tier >= 2 || readOnly) {
    checks.push({ name: 'crap', status: 'skipped', reason: plan.crapReason || 'not applicable' });
  }

  const fingerprint = computeWorktreeFingerprint(cwd);
  const hasBlockingFindings = findings.length > 0;
  const ok = !executionError && !hasBlockingFindings && fingerprint.ok;
  const exitCode = executionError ? 2 : ok ? 0 : options.warn ? 0 : 1;

  return {
    ok,
    exitCode,
    tier,
    readOnly,
    risk,
    worktreeHash: fingerprint.ok ? `sha256:${fingerprint.combined.slice(0, 12)}` : null,
    changedFiles,
    impactedTests,
    checks,
    findings,
    notes,
    durationMs: Date.now() - start,
  };
}

export function runGateCli(argv) {
  const { flags } = parseFlags(argv, 'gate');
  if (flags.staged && flags['with-linter']) {
    throw new UsageError('--staged cannot use working tree linters.');
  }
  const pin = requiredTool(flags['require-tool']);
  const result = runGate({
    tier: flags.tier ?? 1,
    base: flags.base || null,
    staged: Boolean(flags.staged),
    readOnly: Boolean(flags['read-only']),
    withLinter: Boolean(flags['with-linter']),
    withTier2: Boolean(flags['with-tier2']),
    lcov: flags.lcov || null,
    allowConsole: Boolean(flags['allow-console']),
    maxAdded: flags['max-added'],
    pin,
    warn: Boolean(flags.warn),
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.exitCode;
  }

  if (result.error) {
    console.error(`[kstack gate] ERROR: ${result.error}`);
    return 2;
  }

  const status = result.ok ? 'PASS' : flags.warn ? 'WARN' : 'FAIL';
  console.log(
    `[kstack gate] ${status} (tier ${result.tier}${result.readOnly ? ', read-only' : ''}) | ${result.durationMs}ms | changed=${result.changedFiles.length} | risk=${result.risk} | findings=${result.findings.length}`
  );
  for (const c of result.checks) {
    const extra = c.reason ? ` (${c.reason})` : c.findings !== undefined ? ` (findings=${c.findings})` : c.tests !== undefined ? ` (tests=${c.tests})` : '';
    console.log(`  - ${c.name.padEnd(13)} ${c.status.toUpperCase()}${extra}`);
  }
  for (const f of result.findings.slice(0, 20)) {
    console.log(`  [${f.gate}:${f.rule}] ${f.file}:${f.line} — ${f.message}`);
  }
  if (result.findings.length > 20) {
    console.log(`  ... (${result.findings.length - 20} more finding(s))`);
  }
  for (const n of result.notes || []) {
    console.log(`  [note:${n.rule}] ${n.file}:${n.line} — ${n.message}`);
  }
  return result.exitCode;
}
