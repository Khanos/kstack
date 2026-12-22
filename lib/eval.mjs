import { readFileSync } from 'node:fs';
import { parseFlags } from './cli-utils.mjs';
import { PLAYBOOK_RULES, routeTask } from './route.mjs';

export const suiteNames = [
  'baseline', 'variations', 'competing-triggers', 'negation', 'tier-boundaries', 'ambiguity', 'formatting',
];

export function loadSuite(name) {
  if (!suiteNames.includes(name)) throw new Error(`Unknown suite "${name}". Choose all or ${suiteNames.join(', ')}`);
  try {
    const cases = JSON.parse(readFileSync(new URL(`../evals/${name}.json`, import.meta.url), 'utf8'));
    validateSuite(cases);
    return cases;
  } catch (error) {
    throw new Error(`${name}: ${error.message}`);
  }
}

const playbooks = new Set(PLAYBOOK_RULES.map((rule) => rule.name));
const fields = new Set(['prompt', 'expectedPlaybook', 'expectedTier']);

function validateSuite(cases) {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error('Expected a nonempty JSON array of evaluation cases');
  }
  for (const [index, item] of cases.entries()) {
    const label = `Case ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${label} must be an object`);
    }
    for (const key of Object.keys(item)) {
      if (!fields.has(key)) throw new Error(`${label} has unknown field "${key}"`);
    }
    if (typeof item.prompt !== 'string' || !item.prompt.trim()) {
      throw new Error(`${label} requires a nonempty string for prompt`);
    }
    if (!playbooks.has(item.expectedPlaybook)) {
      throw new Error(`${label} requires a recognized expectedPlaybook, got ${JSON.stringify(item.expectedPlaybook)}`);
    }
    if (Object.hasOwn(item, 'expectedTier') && ![0, 1, 2].includes(item.expectedTier)) {
      throw new Error(`${label} expectedTier must be 0, 1 or 2`);
    }
  }
}

function score(passed, total) {
  return { passed, total, passRate: total ? Number((100 * passed / total).toFixed(1)) : null };
}

export function runTriggerEval(cases = loadSuite('baseline')) {
  validateSuite(cases);
  const failures = [];
  const covered = new Set();
  let playbookHits = 0;
  let tierHits = 0;
  let tierChecks = 0;
  for (const [index, item] of cases.entries()) {
    const { prompt, expectedPlaybook, expectedTier } = item;
    const { playbook: actualPlaybook, triage: { tier: actualTier } } = routeTask(prompt);
    covered.add(expectedPlaybook);
    const playbookOk = actualPlaybook === expectedPlaybook;
    const checkTier = expectedTier !== undefined;
    const tierOk = !checkTier || actualTier === expectedTier;
    if (playbookOk) playbookHits++;
    if (checkTier) {
      tierChecks++;
      if (tierOk) tierHits++;
    }
    if (!playbookOk || !tierOk) {
      failures.push({ caseNumber: index + 1, prompt, ok: false, expectedPlaybook, actualPlaybook, expectedTier, actualTier });
    }
  }

  return summarize(cases.length, failures, covered, playbookHits, tierHits, tierChecks);
}

export function runSuites(groups) {
  const categories = {};
  const failures = [];
  const covered = new Set();
  let total = 0;
  let playbookHits = 0;
  let tierHits = 0;
  let tierChecks = 0;
  for (const [name, cases] of Object.entries(groups)) {
    const { failures: misses, ...metrics } = runTriggerEval(cases);
    categories[name] = metrics;
    for (const miss of misses) failures.push({ suite: name, ...miss });
    for (const item of cases) covered.add(item.expectedPlaybook);
    total += metrics.total;
    playbookHits += metrics.playbookAccuracy.passed;
    tierHits += metrics.tierAccuracy.passed;
    tierChecks += metrics.tierAccuracy.total;
  }
  if (!total) throw new Error('No evaluation suites selected');
  return { ...summarize(total, failures, covered, playbookHits, tierHits, tierChecks), categories };
}

function summarize(total, failures, covered, playbookHits, tierHits, tierChecks) {
  return {
    ...score(total - failures.length, total),
    failed: failures.length,
    failures,
    playbookAccuracy: score(playbookHits, total),
    tierAccuracy: score(tierHits, tierChecks),
    coverage: {
      covered: covered.size,
      total: playbooks.size,
      uncovered: [...playbooks].filter((name) => !covered.has(name)),
    },
  };
}

function formatScore({ passed, total, passRate }) {
  return total ? `${passed}/${total} (${passRate}%)` : 'N/A (no tier expectations)';
}

export function runEvalCli(argv) {
  const { flags, positional } = parseFlags(argv, 'eval');
  const file = positional[0] ?? null;
  const { suite } = flags;
  const source = suite ? 'suite' : file === null ? 'builtin' : 'custom';
  const label = suite ? `suite ${suite}` : file === null ? source : `${source} ${JSON.stringify(file)}`;
  let report;
  try {
    if (positional.length > 1) throw new Error('Expected at most one cases.json file');
    if (suite && file !== null) throw new Error('Choose either --suite or a cases file');
    if (suite) {
      const names = suite === 'all' ? suiteNames : [suite];
      report = runSuites(Object.fromEntries(names.map((name) => [name, loadSuite(name)])));
    } else {
      report = file === null ? runTriggerEval() : runTriggerEval(JSON.parse(readFileSync(file, 'utf8')));
    }
  } catch (error) {
    if (flags.json) console.log(JSON.stringify({ source, suite, file, error: error.message }));
    else console.error(`[kstack eval] ${label}: ${error.message}`);
    return 2;
  }

  if (flags.json) {
    console.log(JSON.stringify({ source, suite, file, ...report }, null, 2));
  } else {
    const { covered, total, uncovered } = report.coverage;
    console.log(`[kstack eval] ${label}`);
    console.log(`Playbook accuracy: ${formatScore(report.playbookAccuracy)}`);
    console.log(`Tier accuracy: ${formatScore(report.tierAccuracy)}`);
    console.log(`Combined accuracy: ${formatScore(report)}`);
    console.log(`Playbook coverage: ${covered}/${total} | Uncovered: ${uncovered.join(', ') || 'none'}`);
    for (const [name, metrics] of Object.entries(report.categories ?? {})) {
      console.log(`  ${name}: playbook ${formatScore(metrics.playbookAccuracy)} | tier ${formatScore(metrics.tierAccuracy)} | combined ${formatScore(metrics)}`);
    }
    for (const f of report.failures) {
      const expected = f.expectedTier === undefined ? f.expectedPlaybook : `${f.expectedPlaybook}, T${f.expectedTier}`;
      console.log(`  [FAIL] ${f.suite ? f.suite + " " : ""}Case ${f.caseNumber} "${f.prompt}" expected (${expected}), got (${f.actualPlaybook}, T${f.actualTier})`);
    }
  }
  return report.failed === 0 ? 0 : 1;
}
