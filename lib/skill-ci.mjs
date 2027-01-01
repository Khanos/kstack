import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { estimateTokens, getKstackRoot, parseFlags } from './cli-utils.mjs';
import { loadSuite, runSuites, suiteNames } from './eval.mjs';

function collectMd(dir) {
  const out = [];
  function walk(curr) {
    for (const e of readdirSync(curr, { withFileTypes: true })) {
      const full = join(curr, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name.endsWith('.md')) out.push(full);
    }
  }
  walk(dir);
  return out.sort();
}

export function runSkillCi(options = {}) {
  const root = getKstackRoot();
  const skillsDir = join(root, 'skills');
  const maxTokens = Number(options.maxTokens || 700);
  const strictBudget = options.strictBudget ?? true;
  const errors = [];
  const warnings = [];
  const mdFiles = collectMd(skillsDir);

  let skillCount = 0;
  for (const file of mdFiles) {
    const rel = relative(root, file);
    const content = readFileSync(file, 'utf8');
    const tokens = estimateTokens(content);

    if (basename(file) === 'SKILL.md') {
      skillCount += 1;
      const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
      if (!fmMatch) {
        errors.push(`${rel}: missing YAML frontmatter`);
      } else {
        const nameMatch = fmMatch[1].match(/^name:\s*(\S+)/m);
        const descMatch = fmMatch[1].match(/^description:\s*\S+/m);
        const expectedName = basename(dirname(file));
        if (!nameMatch) errors.push(`${rel}: missing name in frontmatter`);
        else if (nameMatch[1] !== expectedName) {
          errors.push(`${rel}: frontmatter name "${nameMatch[1]}" !== directory "${expectedName}"`);
        }
        if (!descMatch) errors.push(`${rel}: missing description in frontmatter`);
      }
      const budget = expectedBudget(basename(dirname(file)), maxTokens);
      if (tokens > budget) {
        const msg = `${rel}: ~${tokens} tokens exceeds budget (${budget})`;
        if (strictBudget) errors.push(msg);
        else warnings.push(msg);
      }
    }

    // Check relative markdown links resolve on disk
    const linkRe = /\[[^\]]+\]\(([^)#\s]+)(?:#[^)]+)?\)/g;
    let m;
    while ((m = linkRe.exec(content)) !== null) {
      const target = m[1];
      if (/^https?:\/\//i.test(target) || target.startsWith('mailto:')) continue;
      const resolved = resolve(dirname(file), target);
      if (!existsSync(resolved)) {
        errors.push(`${rel}: broken link -> ${target}`);
      }
    }
  }

  const evalReport = runSuites(Object.fromEntries(suiteNames.map((name) => [name, loadSuite(name)])));
  if (evalReport.failed > 0) {
    for (const f of evalReport.failures) {
      errors.push(`eval trigger failed: "${f.prompt}" expected ${f.expectedPlaybook}/T${f.expectedTier}, got ${f.actualPlaybook}/T${f.actualTier}`);
    }
  }

  return {
    ok: errors.length === 0,
    skillCount,
    markdownFiles: mdFiles.length,
    evalPassed: evalReport.passed,
    evalTotal: evalReport.total,
    errors,
    warnings,
  };
}

function expectedBudget(_skillName, defaultMax) {
  return defaultMax;
}

export function runSkillCiCli(argv) {
  const { flags } = parseFlags(argv, 'skill-ci');
  const strictDisabled = argv.some((arg) => arg.startsWith('--strict-budget=')) && !flags['strict-budget'];
  const res = runSkillCi({
    maxTokens: flags['max-tokens'] || 700,
    strictBudget: !strictDisabled,
  });

  if (flags.json) {
    console.log(JSON.stringify(res, null, 2));
    return res.ok ? 0 : 1;
  }

  console.log(
    `[kstack skill-ci] ${res.ok ? 'PASS' : 'FAIL'} | skills=${res.skillCount} | md=${res.markdownFiles} | eval=${res.evalPassed}/${res.evalTotal} | errors=${res.errors.length} | warnings=${res.warnings.length}`
  );
  for (const e of res.errors) console.log(`  [ERROR] ${e}`);
  for (const w of res.warnings) console.log(`  [WARN]  ${w}`);
  return res.ok ? 0 : 1;
}
