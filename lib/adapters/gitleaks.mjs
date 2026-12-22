export const gitleaks = {
  args: ['git', '--pre-commit', '--staged', '--no-banner', '--redact', '--report-format=json',
    '--report-path=-', '--exit-code=23'],
  findingExit: 23,
  parse: (rows) => rows.map(({ File, StartLine, RuleID }) => ({
    file: File, line: StartLine, rule: RuleID, message: 'Potential secret in staged changes',
  })),
};
