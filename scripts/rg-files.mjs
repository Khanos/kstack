import { extname } from 'node:path';
import { execute } from '../lib/adapters.mjs';

// Experiment only. Match the native directory-first traversal in each sorted subtree.
export function rgFiles(cwd, scan, ignored, extensions) {
  const args = ['--files', '--no-config', '--hidden', '--no-ignore', '-0'];
  for (const dir of ignored) args.push('-g', '!' + dir + '/');
  const result = execute('rg', args, cwd);
  if (result.error || result.code > 1) throw new Error('rg scan failed: ' + (result.error ?? result.code));
  const files = result.stdout.split('\0').filter((file) => extensions.has(extname(file)));
  files.sort((a, b) => {
    const x = a.split('/');
    const y = b.split('/');
    const i = x.findIndex((part, index) => part !== y[index]);
    return i < 0 ? 0 : x[i] < y[i] ? -1 : 1;
  });
  scan.truncated = files.length > scan.maxFiles;
  return files.slice(0, scan.maxFiles);
}
