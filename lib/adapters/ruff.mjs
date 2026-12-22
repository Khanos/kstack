export const ruff = {
  args: ['check', '--no-cache', '--no-fix', '--output-format=json', '--'],
  parse: (rows) => rows.map(({ filename, location, code, message }) => ({
    file: filename, line: location.row, rule: code ?? 'syntax', message,
  })),
};
