import test from 'node:test';
import assert from 'node:assert/strict';
import { tools } from './tool-fixture.mjs';
import { oxlint } from '../lib/adapters/oxlint.mjs';
import { astGrep } from '../lib/adapters/ast-grep.mjs';
import { knip } from '../lib/adapters/knip.mjs';
import { jscpd } from '../lib/adapters/jscpd.mjs';
import { osvScanner } from '../lib/adapters/osv-scanner.mjs';
import {
  computeCrap,
  computeFunctionCoverage,
  findFunctionEndLine,
  parseOxlintComplexity,
} from '../lib/crap.mjs';

test('Tier 2 adapter parsers normalize diagnostics cleanly', () => {
  const ox = oxlint.parse({
    diagnostics: [
      {
        filename: 'src/a.js',
        code: 'eslint(no-unused-vars)',
        message: 'unused x',
        severity: 'warning',
        labels: [{ span: { line: 4, column: 7, offset: 30, length: 1 } }],
      },
    ],
  });
  assert.deepEqual(ox, [{ file: 'src/a.js', line: 4, rule: 'eslint(no-unused-vars)', message: 'unused x', severity: 'warn' }]);

  const sg = astGrep.parse([
    { file: 'src/a.js', ruleId: 'empty-catch', message: 'empty catch', severity: 'error', range: { start: { line: 9 } } },
  ]);
  assert.equal(sg[0].line, 10);
  assert.equal(sg[0].rule, 'ast/empty-catch');

  const kn = knip.parse({
    files: ['src/orphan.js'],
    issues: [{ file: 'src/util.js', exports: [{ name: 'deadFn', line: 12 }] }],
  });
  assert.equal(kn.length, 2);
  assert.equal(kn[0].rule, 'knip/unused-file');
  assert.equal(kn[1].line, 12);

  const dup = jscpd.parse({
    duplicates: [{ lines: 15, firstFile: { name: 'a.js', start: 1, end: 15 }, secondFile: { name: 'b.js', start: 5, end: 19 } }],
  });
  assert.equal(dup[0].rule, 'dup/jscpd');
  assert.match(dup[0].message, /15 duplicated lines/);

  const osv = osvScanner.parse({
    results: [
      {
        source: { path: 'package-lock.json' },
        packages: [{ package: { name: 'lodash', version: '4.17.15' }, vulnerabilities: [{ id: 'GHSA-1', summary: 'Prototype pollution' }] }],
      },
    ],
  });
  assert.equal(osv[0].rule, 'osv/GHSA-1');
  assert.match(osv[0].message, /lodash@4\.17\.15/);
});

test('doctor probes Tier 2 tools and deslop --with-linter uses oxlint when installed', (t) => {
  const { cli, fake, write, git } = tools(t);
  write('a.js', 'const a = 1;\n');
  git('add', 'a.js');
  write('a.js', 'const b = 2;\n');

  fake('oxlint', 'console.log(JSON.stringify({diagnostics:[{filename:"a.js",code:"eslint(no-unused-vars)",message:"unused b",severity:"warning",labels:[{span:{line:1}}]}]}))', '0.16.0');
  fake('ast-grep', 'console.log("[]")', '0.45.3');
  fake('knip', 'console.log(JSON.stringify({files:[],issues:[]}))', '6.36.0');
  fake('osv-scanner', 'console.log(JSON.stringify({results:[]}))', '2.0.1');

  const doc = JSON.parse(cli('doctor', '--json').stdout);
  const byTool = Object.fromEntries(doc.checks.map((c) => [c.tool, c]));
  assert.equal(byTool.oxlint.version, '0.16.0');
  assert.equal(byTool['ast-grep'].version, '0.45.3');
  assert.equal(byTool.knip.version, '6.36.0');
  assert.equal(byTool['osv-scanner'].version, '2.0.1');
  assert.equal(cli('doctor', '--require-tool=ast-grep@0.45.3').status, 0);
  assert.equal(cli('doctor', '--require-tool=osv-scanner@9.9.9').status, 2);

  // deslop --with-linter selects oxlint when biome is absent
  const res = cli('deslop', '--with-linter', '--json');
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.findings[0].tool, 'oxlint');
  assert.equal(parsed.findings[0].line, 1);

  // deslop --with-tier2 runs installed Tier 2 tools without pinning and skips missing ones
  fake('knip', 'console.log(JSON.stringify({files:["a.js"],issues:[]}))', '6.36.0');
  const t2 = cli('deslop', '--with-tier2', '--json');
  assert.equal(t2.status, 1);
  const t2Parsed = JSON.parse(t2.stdout);
  assert.ok(t2Parsed.findings.some((f) => f.tool === 'knip' && f.rule === 'knip/unused-file'));
  assert.equal(t2Parsed.checks.find((c) => c.tool === 'jscpd').status, 'unavailable');
});

test('crap formula, brace/arrow range scanner, and nested coverage exclusion', () => {
  assert.equal(computeCrap(10, 1), 10);
  assert.equal(computeCrap(5, 0), 30);
  assert.equal(computeCrap(6, 0), 42);
  assert.equal(computeCrap(10, null), null);

  const src = [
    'export function outer(a = { x: 1 }) {',
    '  const s = "} not end";',
    '  function inner(b) {',
    '    return b + 1;',
    '  }',
    '  return inner(a.x);',
    '}',
    'const arrow = (x) => x * 2;',
  ].join('\n');

  assert.equal(findFunctionEndLine(src, 1, 0), 7);
  assert.equal(findFunctionEndLine(src, 3, src.indexOf('function inner')), 5);
  assert.equal(findFunctionEndLine(src, 8, src.indexOf('const arrow')), 8);

  const fns = parseOxlintComplexity(
    {
      diagnostics: [
        {
          filename: 'src/demo.js',
          code: 'eslint(complexity)',
          message: "The cyclomatic complexity of function 'outer' is 6, which is higher than the allowed maximum of 0.",
          labels: [{ span: { line: 1, offset: 0 } }],
        },
        {
          filename: 'src/demo.js',
          code: 'eslint(complexity)',
          message: "The cyclomatic complexity of function 'inner' is 1, which is higher than the allowed maximum of 0.",
          labels: [{ span: { line: 3, offset: src.indexOf('function inner') } }],
        },
      ],
    },
    '/repo',
    () => src
  );
  // outer's nested range excludes inner (lines 3-5)
  const outer = fns.find((f) => f.name === 'outer');
  assert.deepEqual(outer.nested, [[3, 5]]);
  const fileLcov = new Map([
    [2, 1], // outer covered
    [4, 0], // inner uncovered (must not penalize outer!)
    [6, 1], // outer covered
  ]);
  assert.equal(computeFunctionCoverage(outer, fileLcov), 1);
});

test('kstack crap CLI gates changed functions via oxlint + LCOV', (t) => {
  const { cli, fake, write, git } = tools(t);
  const source = [
    'export function complex(x) {',
    '  if (x === 1) return 1;',
    '  if (x === 2) return 2;',
    '  return 0;',
    '}',
    '',
  ].join('\n');
  write('app.js', source);
  git('add', 'app.js');
  git('-c', 'user.name=T', '-c', 'user.email=t@e.org', 'commit', '-m', 'init');

  // Touch line 2
  write('app.js', source.replace('return 1;', 'return 10;'));
  write('lcov.info', 'SF:app.js\nDA:2,0\nDA:3,0\nDA:4,0\nend_of_record\n');

  // Missing oxlint -> exit 2
  assert.equal(cli('crap', 'lcov.info').status, 2);

  // Mock oxlint reporting cc=6 on complex() -> uncovered CRAP = 42 > 30 -> exit 1
  fake(
    'oxlint',
    'console.log(JSON.stringify({diagnostics:[{filename:"app.js",code:"eslint(complexity)",message:"The cyclomatic complexity of function \'complex\' is 6, which is higher than the allowed maximum of 0.",labels:[{span:{line:1,offset:0}}]}]}))',
    '0.16.0'
  );

  const fail = cli('crap', 'lcov.info', '--json');
  assert.equal(fail.status, 1, fail.stderr);
  const report = JSON.parse(fail.stdout);
  assert.equal(report.clean, false);
  assert.equal(report.findings[0].rule, 'crap/score');
  assert.equal(report.functions[0].crap, 42);

  // --warn exits 0
  assert.equal(cli('crap', 'lcov.info', '--warn').status, 0);

  // Full coverage lowers CRAP from 42 to 6 -> exit 0
  write('lcov.info', 'SF:app.js\nDA:2,1\nDA:3,1\nDA:4,1\nend_of_record\n');
  const pass = cli('crap', 'lcov.info', '--json');
  assert.equal(pass.status, 0, pass.stderr);
  assert.equal(JSON.parse(pass.stdout).functions[0].crap, 6);
});
