import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot, parseFlags } from './cli-utils.mjs';

export function getHarnessTargets(home = homedir()) {
  return {
    antigravity: join(home, '.gemini', 'config', 'skills'),
    claude: join(home, '.claude', 'skills'),
    codex: join(home, '.agents', 'skills'),
    cursor: join(home, '.cursor', 'skills'),
  };
}

export function listKstackSkillDirs() {
  const skillsRoot = join(getKstackRoot(), 'skills');
  return readdirSync(skillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(skillsRoot, d.name, 'SKILL.md')))
    .map((d) => ({ name: d.name, source: join(skillsRoot, d.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function inspectSetupStatus(home = homedir()) {
  const targets = getHarnessTargets(home);
  const skills = listKstackSkillDirs();
  const status = {};

  for (const [harness, dir] of Object.entries(targets)) {
    let linked = 0;
    for (const s of skills) {
      const dest = join(dir, s.name);
      if (existsSync(dest)) {
        try {
          const st = lstatSync(dest);
          if (st.isSymbolicLink() && readlinkSync(dest) === s.source) linked += 1;
        } catch {
          // ignore
        }
      }
    }
    status[harness] = {
      dir,
      dirExists: existsSync(dir),
      linkedSkills: linked,
      totalSkills: skills.length,
    };
  }
  return { totalSkills: skills.length, harnesses: status };
}

export function installToHarness(targetName, { apply = false, home = homedir() } = {}) {
  const targets = getHarnessTargets(home);
  const selected = targetName === 'all' ? Object.keys(targets) : [targetName];
  const skills = listKstackSkillDirs();
  const actions = [];

  for (const name of selected) {
    const dir = targets[name];
    if (!dir) throw new Error(`Unknown target "${name}". Use: ${Object.keys(targets).join(', ')}, all`);
    if (apply) mkdirSync(dir, { recursive: true });

    for (const s of skills) {
      const dest = join(dir, s.name);
      if (existsSync(dest)) {
        actions.push({ harness: name, skill: s.name, action: 'exists', dest });
      } else {
        if (apply) symlinkSync(s.source, dest, 'dir');
        actions.push({ harness: name, skill: s.name, action: apply ? 'linked' : 'would-link', dest });
      }
    }
  }
  return { apply, actions };
}

export function runSetupCli(argv) {
  const [sub = 'status', ...rest] = argv;
  const { flags } = parseFlags(rest);

  try {
    if (sub === 'status') {
      const st = inspectSetupStatus();
      if (flags.json) {
        console.log(JSON.stringify(st, null, 2));
        return 0;
      }
      console.log(`[kstack setup] ${st.totalSkills} skills available`);
      for (const [name, info] of Object.entries(st.harnesses)) {
        console.log(`  ${name.padEnd(12)} ${info.linkedSkills}/${info.totalSkills} linked | ${info.dir}`);
      }
      return 0;
    }

    if (sub === 'install') {
      const target = String(flags.target || 'all');
      const apply = Boolean(flags.apply);
      const res = installToHarness(target, { apply });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
        return 0;
      }
      const linked = res.actions.filter((a) => a.action === 'linked' || a.action === 'would-link').length;
      const existing = res.actions.filter((a) => a.action === 'exists').length;
      console.log(
        `[kstack setup] target=${target} | ${apply ? 'linked' : 'would-link'}=${linked} | already-present=${existing}`
      );
      if (!apply && linked > 0) {
        console.log('  (Dry-run. Pass --apply to create symlinks.)');
      }
      return 0;
    }

    console.error('Usage: kstack setup <status|install> [--target antigravity|claude|codex|cursor|all] [--apply] [--json]');
    return 2;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 1;
  }
}
