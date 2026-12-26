export const osvScanner = {
  args: ['scan', 'source', '--format', 'json', '.'],
  noFiles: true,
  findingExit: 1,
  parse(report) {
    if (!report || !Array.isArray(report.results)) throw new Error('invalid osv-scanner report');
    const out = [];
    for (const res of report.results) {
      const file = res.source?.path || 'package-lock.json';
      for (const pkg of Array.isArray(res.packages) ? res.packages : []) {
        const pkgName = pkg.package?.name || 'package';
        const pkgVer = pkg.package?.version ? `@${pkg.package.version}` : '';
        for (const vuln of Array.isArray(pkg.vulnerabilities) ? pkg.vulnerabilities : []) {
          out.push({
            file,
            line: 1,
            rule: `osv/${vuln.id || 'vuln'}`,
            message: `${pkgName}${pkgVer}: ${vuln.summary || vuln.id || 'known vulnerability'}`,
            severity: 'error',
          });
        }
      }
    }
    return out;
  },
};
