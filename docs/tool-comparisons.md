# Deterministic tool comparisons

Measured on Linux with Node 24.20.0 on 2026-12-22. These are local observations on small inputs. Times are median / p95 in milliseconds over 15 runs after one warmup. With this sample size the nearest-rank p95 is the slowest run. Token estimates use the existing four-character heuristic. External executables were isolated from the project dependencies.

## Scanning and timing

| Workload | Native | Candidate | Decision |
| --- | ---: | ---: | --- |
| kstack blast radius, 42 source files | 1.65 / 2.51 | 5.24 / 6.65 | Keep native |
| curriculum blast radius, 17 source files | 0.78 / 1.05 | 4.95 / 5.91 | Keep native |
| kstack Git file listing | 1.49 / 1.90 | 0.98 / 1.03 | Keep timings separate |
| curriculum Git file listing | 1.49 / 1.79 | 0.98 / 1.41 | Keep timings separate |

Ripgrep 16.0.0 enumerated paths with hidden files included and ignore rules disabled. Both versions used the same import resolver. Reports matched exactly at roughly 239 and 51 tokens. The 801-file fixture also matched at the 800-file cutoff, including ignored files, aliases, tests and a read failure. An unreadable directory stopped ripgrep while Node returned a partial report. Keep this experiment outside the production CLI.

Hyperfine 1.19.0 used shell-free execution of the same `git ls-files -z` command as `runBench`. Differences include process launch and timer overhead. Hyperfine flagged outliers on the second project. Do not mix samples across runners. Model-based evaluations remain out of scope until provider and budget controls exist.

Run from kstack with ripgrep and Hyperfine on PATH. The optional last two arguments are locally captured failing logs.

```bash
node scripts/compare-tools.mjs . lib/cli-utils.mjs tsc.log pytest.log
node scripts/compare-tools.mjs ../curriculum src/print.js
KSTACK_TEST_RG=1 KSTACK_TEST_GITLEAKS=/directory/containing/gitleaks node --test test/pilots.test.mjs
```

## Verification output

| Captured command | Raw tokens | Generic | Specialized | Evidence retained |
| --- | ---: | ---: | ---: | --- |
| TypeScript 7.1.2 with two assignment failures and `--listFiles` | 2296 | 284 | 38 | Both TS2322 locations and messages |
| pytest 9.2.0 with 12 parameterized cases and one failure | 445 | 158 | 52 | Failed case ID, assertion, source location and counts |

The filters operate on captured output after classification. Keep the original log available for deeper investigation. These cases do not establish savings for other commands, languages or runner versions.

## Lint and evidence checks

- Real Ruff 0.17.8, Biome 2.6.11 and ESLint 10.17.0 reported the expected unused import, unused variable and debugger locations in a temporary project. Biome's JSON reporter carries an experimental warning. Pin versions in CI and check the report shape when upgrading.
- Gitleaks 8.30.1 with a synthetic rule detected the marker in a staged configuration file and ignored it when present only on disk. Neither case leaked the marker. This verifies scope and redaction. Default rule recall remains unmeasured.
- With default rules on isolated JS copies, Oxlint 1.99.0 found one diagnostic in 28 kstack files at 30.99 / 34.25 ms. Biome found 35 at 39.31 / 44.05 ms. Both found zero in two curriculum files at 29.34 / 36.21 and 32.63 / 36.20 ms respectively. Rule sets differ. These counts have no ground-truth labels.
- On a separate eight-line JS fixture, Oxlint found both a debugger and an unused local. Native deslop found the debugger, missed the local and flagged a quoted console call. ast-grep 0.51.4 distinguished the quoted call from code and matched the debugger. Its console search took 3.48 / 3.97 ms. Test more languages and diff alignment before adopting structural rules.
- Knip 6.57.0 found the one orphan module in a two-module package at 169.92 / 196.89 ms. Keep project-wide analysis separate from a staged check.
- Tree-sitter 0.27.0 with JavaScript grammar 0.25.0 and native symbol extraction both recognized two ordinary exports. Both missed an export split before the function declaration. The in-process parser took 0.015 / 0.019 ms excluding startup. A grammar dependency needs a wider accuracy trial.
- Vale 3.32.0 with a local one-word rule and native unslop each found the single prose occurrence and ignored the inline and fenced examples. Vale took 10.93 / 15.83 ms. A second rule distribution adds maintenance without a measured gain on this sample.

All pilots ran locally after installation. No executable, grammar or ruleset ships with kstack. Installed metadata lists MIT for Ruff, ESLint, Oxlint, ast-grep and the Tree-sitter packages, ISC for Knip, and MIT or Apache-2.0 for Biome and Hyperfine. Upstream licenses list MIT for [Gitleaks](https://raw.githubusercontent.com/gitleaks/gitleaks/v8.30.1/LICENSE) and [Vale](https://github.com/vale-cli/vale#license), and MIT or Unlicense for [ripgrep](https://raw.githubusercontent.com/BurntSushi/ripgrep/master/COPYING).
