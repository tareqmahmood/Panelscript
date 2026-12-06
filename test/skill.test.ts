// The Claude Code skill (skill/panelscript): reference.md must match the source, every word it
// lists must parse, the SKILL.md examples must stay valid, and the CLI must behave as documented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { generateReference, REFERENCE_PATH } from '../scripts/gen-skill-reference.ts';
import { ANIMAL_WORDS, PERSON_WORDS, ROBOT_WORD_GROUPS, specFromShorthand } from '../src/pencils/shorthand.ts';
import { parse } from '../src/index.ts';

test('skill: reference.md is generated from the current source', () => {
  assert.equal(readFileSync(REFERENCE_PATH, 'utf8'), generateReference(),
    `${REFERENCE_PATH} is stale: run \`node scripts/gen-skill-reference.ts\``);
});

test('skill: every character word the reference lists parses without a warning', () => {
  const check = (prefix: string[][], groups: Readonly<Record<string, readonly string[]>>) => {
    for (const [g, ws] of Object.entries(groups))
      for (const w of ws) assert.deepEqual(specFromShorthand('x', [...prefix, w.split(' ')]).warnings, [], `${g}: '${w}'`);
  };
  check([], PERSON_WORDS);
  check([['cat']], ANIMAL_WORDS);
  check([['robot']], ROBOT_WORD_GROUPS);
});

test('skill: SKILL.md has frontmatter and its scripts parse without errors', () => {
  const md = readFileSync('skill/panelscript/SKILL.md', 'utf8');
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(md)?.[1] ?? '';
  assert.match(fm, /^name: panelscript$/m);
  assert.match(fm, /^description: .{40,}/m);
  const scripts = [...md.matchAll(/```\n(title:[\s\S]*?)```/g)].map((m) => m[1]!);
  assert.ok(scripts.length >= 1);
  for (const s of scripts) {
    const errors = parse(s).diagnostics.filter((d) => d.severity === 'error');
    assert.deepEqual(errors, []);
  }
});

test('skill: built-in cast ids work without a character line', () => {
  const r = parse('panel wide: park\n  grace (standing, smug): "Hi."\n  arjun (standing, curious): "Hello."\n');
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(parse('character noor:\npanel wide: park\n  noor: "Hi."\n').diagnostics, []);
});

test('cli: check and render print file:line:col diagnostics and set the exit code', () => {
  const dir = 'out/test-cli';
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const run = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' });
  writeFileSync(`${dir}/bad.panel`, 'panel wide: park\n  mia (sittin): "Hi."\n');
  const bad = run('check', `${dir}/bad.panel`);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^out\/test-cli\/bad\.panel:2:8 error E-UNKNOWN-POSE: .*\(fix: did you mean 'sitting'\?\)$/m);
  assert.equal(existsSync(`${dir}/bad.svg`), false);

  writeFileSync(`${dir}/ok.panel`, 'panel wide: park, cubicle\n  mia (sitting): "Hi."\n');
  const ok = run('render', `${dir}/ok.panel`, '-o', `${dir}/ok.svg`, '--style', 'retro');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^out\/test-cli\/ok\.panel: warning .*cubicle/m);
  assert.ok(readFileSync(`${dir}/ok.svg`, 'utf8').startsWith('<svg'));
  assert.equal(run('frobnicate').status, 2);
  assert.equal(run('check', `${dir}/missing.panel`).status, 2);
});
