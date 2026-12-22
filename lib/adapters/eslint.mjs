import { relative, resolve } from 'node:path';

export const eslint = {
  args: ['--format', 'json', '--'],
  parse(rows, cwd, files) {
    const covered = new Set(rows.map((r) => relative(cwd, resolve(cwd, r.filePath))));
    if (files.some((file) => !covered.has(file))) throw new Error('incomplete file list');
    return rows.flatMap(({ filePath, messages }) => messages.map((m) => ({
      file: filePath, line: m.line, rule: m.ruleId ?? 'parse', severity: m.severity === 1 ? 'warn' : 'error',
      message: m.message,
    })));
  },
};
