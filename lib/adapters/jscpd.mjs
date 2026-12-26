export const jscpd = {
  args: ['--silent', '--reporters', 'consoleFull'],
  parse(report) {
    if (!report || !Array.isArray(report.duplicates)) throw new Error('invalid jscpd report');
    return report.duplicates.map((d) => ({
      file: d.firstFile?.name,
      line: d.firstFile?.start ?? 1,
      rule: 'dup/jscpd',
      message: `${d.lines ?? 0} duplicated lines with ${d.secondFile?.name}:${d.secondFile?.start ?? 1}-${d.secondFile?.end ?? 1}`,
      severity: 'warn',
    }));
  },
};
