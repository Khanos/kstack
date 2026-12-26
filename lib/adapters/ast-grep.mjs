export const astGrep = {
  args: ['scan', '--json=compact'],
  parse(rows) {
    if (!Array.isArray(rows)) throw new Error('invalid ast-grep report');
    return rows.map((m) => ({
      file: m.file,
      line: (m.range?.start?.line ?? 0) + 1,
      rule: `ast/${m.ruleId || 'rule'}`,
      message: m.message || 'ast-grep match',
      severity: m.severity === 'warning' ? 'warn' : 'error',
    }));
  },
};
