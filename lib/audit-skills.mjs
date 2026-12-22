import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { estimateTokens, getKstackRoot, parseFlags } from './cli-utils.mjs';

function collectMarkdownFiles(dir) {
  const results = [];
  if (!existsSync(dir)) return results;

  function walk(curr) {
    for (const entry of readdirSync(curr, { withFileTypes: true })) {
      const full = join(curr, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) results.push(full);
    }
  }
  walk(dir);
  return results.sort();
}

function validateSkillFrontmatter(filePath) {
  const content = readFileSync(filePath, 'utf8');
  const m = content.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return { valid: false, reason: 'Missing YAML frontmatter' };
  const fm = m[1];
  const hasName = /^name:\s+\S+/m.test(fm);
  const hasDesc = /^description:\s+\S+/m.test(fm);
  if (!hasName || !hasDesc) {
    return { valid: false, reason: 'Frontmatter must include name and description' };
  }
  return { valid: true };
}

export function auditSkillsDir(skillsDir) {
  const files = collectMarkdownFiles(skillsDir);
  let totalBytes = 0;
  let totalTokens = 0;
  const skillEntries = [];
  const errors = [];

  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const bytes = Buffer.byteLength(content, 'utf8');
    const tokens = estimateTokens(content);
    totalBytes += bytes;
    totalTokens += tokens;

    const rel = relative(skillsDir, file);
    if (rel.endsWith('SKILL.md')) {
      const check = validateSkillFrontmatter(file);
      if (!check.valid) errors.push(`${rel}: ${check.reason}`);
      skillEntries.push({ path: rel, bytes, tokens });
    }
  }

  return {
    skillsDir,
    markdownFiles: files.length,
    skillCount: skillEntries.length,
    totalBytes,
    totalTokens,
    skills: skillEntries,
    errors,
  };
}

export function runAuditSkillsCli(argv) {
  const { flags } = parseFlags(argv, 'audit-skills');
  const kstackSkills = join(getKstackRoot(), 'skills');
  const report = auditSkillsDir(kstackSkills);

  let comparison = null;
  if (flags.compare) {
    const upstreamSkills = existsSync(join(String(flags.compare), 'skills'))
      ? join(String(flags.compare), 'skills')
      : String(flags.compare);
    const up = auditSkillsDir(upstreamSkills);
    const savedTokens = up.totalTokens - report.totalTokens;
    const reductionPct = up.totalTokens > 0 ? ((savedTokens / up.totalTokens) * 100).toFixed(1) : '0.0';
    comparison = {
      upstream: {
        skillCount: up.skillCount,
        markdownFiles: up.markdownFiles,
        totalTokens: up.totalTokens,
      },
      savedTokens,
      reductionPct: Number(reductionPct),
    };
  }

  if (flags.json) {
    console.log(JSON.stringify({ report, comparison }, null, 2));
    return report.errors.length === 0 ? 0 : 1;
  }

  console.log(
    `[kstack audit-skills] ${report.skillCount} skills | ${report.markdownFiles} md files | ~${report.totalTokens} total tokens`
  );
  for (const s of report.skills) {
    console.log(`  ${s.path.padEnd(36)} ~${String(s.tokens).padStart(4)} tokens`);
  }
  if (comparison) {
    console.log('--- Comparison vs upstream ---');
    console.log(
      `  Upstream: ${comparison.upstream.skillCount} skills, ${comparison.upstream.markdownFiles} md files, ~${comparison.upstream.totalTokens} tokens`
    );
    console.log(
      `  kstack:   ${report.skillCount} skills, ${report.markdownFiles} md files, ~${report.totalTokens} tokens`
    );
    console.log(`  Savings:  ~${comparison.savedTokens} tokens (${comparison.reductionPct}% smaller)`);
  }
  if (report.errors.length > 0) {
    console.error('Validation errors:');
    for (const err of report.errors) console.error(`  - ${err}`);
    return 1;
  }
  return 0;
}
