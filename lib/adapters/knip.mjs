export const knip = {
  args: ['--reporter', 'json', '--no-exit-code'],
  noFiles: true,
  parse(report) {
    if (!report || typeof report !== 'object') throw new Error('invalid knip report');
    const out = [];
    for (const file of Array.isArray(report.files) ? report.files : []) {
      out.push({ file, line: 1, rule: 'knip/unused-file', message: 'Unused file', severity: 'warn' });
    }
    for (const issue of Array.isArray(report.issues) ? report.issues : []) {
      const file = issue.file;
      if (!file) continue;
      for (const bucket of ['exports', 'types', 'dependencies', 'devDependencies', 'enumMembers', 'classMembers']) {
        for (const item of Array.isArray(issue[bucket]) ? issue[bucket] : []) {
          out.push({
            file,
            line: Number.isSafeInteger(item.line) && item.line >= 1 ? item.line : 1,
            rule: `knip/unused-${bucket.replace(/s$/, '')}`,
            message: `Unused ${bucket}: ${item.name || String(item)}`,
            severity: 'warn',
          });
        }
      }
    }
    return out;
  },
};
