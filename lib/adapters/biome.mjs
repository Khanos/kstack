export const biome = {
  args: ['lint', '--reporter=json', '--max-diagnostics=none'],
  parse({ diagnostics, summary }) {
    if (summary?.diagnosticsNotPrinted || summary?.skipped) throw new Error('incomplete report');
    return diagnostics.map(({ location, category, severity, message }) => ({
      file: location.path, line: location.start.line, rule: category, message,
      severity: severity === 'warning' ? 'warn' : severity,
    }));
  },
};
