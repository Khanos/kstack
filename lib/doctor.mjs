import { parseFlags, runGit } from './cli-utils.mjs';
import { printChecks, requiredTool, runChecks } from './adapters.mjs';

export function runDoctorCli(argv) {
  const { flags } = parseFlags(argv, 'doctor');
  const pin = requiredTool(flags['require-tool']);
  const root = runGit(['rev-parse', '--show-toplevel']);
  const { checks } = runChecks(root.ok ? root.stdout : process.cwd(), { doctor: true, pin });
  if (flags.json) console.log(JSON.stringify({ checks }, null, 2));
  else printChecks(checks);
  return checks.some((c) => c.status === 'error' && (!pin || pin.tool === c.tool)) ? 2 : 0;
}
