export const oxlint = {
  args: ['--format', 'json'],
  parse(report) {
    if (!report || !Array.isArray(report.diagnostics)) throw new Error('invalid oxlint report');
    return report.diagnostics.map((d) => ({
      file: d.filename,
      line: d.labels?.[0]?.span?.line ?? 1,
      rule: d.code || 'oxlint',
      message: d.message || 'oxlint diagnostic',
      severity: d.severity === 'warning' ? 'warn' : 'error',
    }));
  },
};
