// Runs skills/verify/scripts/pr-proof-artifact.mjs against a fake `gh` on PATH.
// The fake records every call, so each test checks what would have reached GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'verify', 'scripts', 'pr-proof-artifact.mjs');
const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const PR_URL = 'https://github.com/acme/app/pull/12';

// A fake gh: `pr view` answers with FAKE_HEAD, `pr-artifact publish` copies its body file
// and argv into the log and answers like the real extension does.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const log = process.env.FAKE_LOG;
const entry = { args, cwd: process.cwd() };
if (args[0] === 'pr-artifact' && args[1] === '--help') {
  if (process.env.FAKE_NO_EXT) { process.stderr.write('unknown command "pr-artifact"'); process.exit(1); }
  process.exit(0);
}
if (args[0] === 'pr' && args[1] === 'view') {
  process.stdout.write(JSON.stringify({ headRefOid: process.env.FAKE_HEAD, url: '${PR_URL}' }));
  process.exit(0);
}
if (args[0] === 'pr-artifact' && args[1] === 'publish') {
  if (process.env.FAKE_PUBLISH_FAIL) { process.stderr.write('HTTP 422: Validation failed'); process.exit(1); }
  const i = args.indexOf('--body-file');
  entry.body = fs.readFileSync(args[i + 1], 'utf8');
  entry.attachedExist = args.flatMap((a, j) => (args[j - 1] === '--attach' ? [fs.existsSync(a.split('#')[0])] : []));
  fs.appendFileSync(log, JSON.stringify(entry) + '\\n');
  process.stdout.write('created\\t7\\tproof\\t\\n');
  process.exit(0);
}
fs.appendFileSync(log, JSON.stringify(entry) + '\\n');
process.exit(0);
`;

function setup({ files = {}, head = HEAD } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pr-proof-artifact-'));
  const bin = join(root, 'bin');
  const proof = join(root, 'proof');
  mkdirSync(bin);
  mkdirSync(proof);
  writeFileSync(join(bin, 'gh'), FAKE_GH);
  chmodSync(join(bin, 'gh'), 0o755);
  if (head !== null) writeFileSync(join(proof, 'head.txt'), head + '\n');
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(proof, name)), { recursive: true });
    writeFileSync(join(proof, name), content);
  }
  return { root, proof, log: join(root, 'gh.log'), bin };
}

function run(env, args, extraEnv = {}) {
  const res = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${env.bin}:${process.env.PATH}`, FAKE_LOG: env.log, FAKE_HEAD: HEAD, ...extraEnv },
  });
  const calls = existsSync(env.log) ? readFileSync(env.log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...res, publishes: calls.filter((c) => c.args[0] === 'pr-artifact' && c.args[1] === 'publish') };
}

const flagValue = (args, flag) => args[args.indexOf(flag) + 1];
const flagValues = (args, flag) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));

test('publishes proof.md pinned to head.txt, with every local image attached', () => {
  const env = setup({
    files: {
      'proof.md': '## Proof\n\n![before](./before.png)\n![after](shots/after.png)\n![remote](https://example.com/x.png)\n',
      'before.png': 'png',
      'shots/after.png': 'png',
    },
  });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.publishes.length, 1);
  const { args, body, attachedExist } = r.publishes[0];
  assert.equal(flagValue(args, '--name'), 'proof');
  assert.equal(flagValue(args, '--commit'), HEAD);
  assert.deepEqual(flagValues(args, '--attach').sort(), ['before.png#before', 'shots/after.png#after']);
  assert.ok(attachedExist.every(Boolean), 'gh runs where the attached paths resolve');
  assert.match(body, /!\[after\]\(shots\/after\.png\)/);
  assert.match(r.stdout, new RegExp(`${PR_URL}/artifacts/7`));
  assert.match(r.stdout, /aaaaaaaaaaaa/);
});

test('puts README.md at the top of the artifact so readers see where the proof ran', () => {
  const env = setup({ files: { 'proof.md': 'Status: verified live\n', 'README.md': 'Backend: staging. Data: synthetic.\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  const { body } = r.publishes[0];
  assert.match(body, /^Backend: staging\. Data: synthetic\.\n[\s\S]*Status: verified live/);
});

test('refuses proof captured for another commit, and publishes nothing', () => {
  const env = setup({ files: { 'proof.md': 'x\n' }, head: OTHER });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bbbbbbbbbbbb/);
  assert.match(r.stderr, /aaaaaaaaaaaa/);
  assert.equal(r.publishes.length, 0);
});

test('refuses a folder without a valid head.txt', () => {
  const env = setup({ files: { 'proof.md': 'x\n' }, head: null });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /head\.txt/);
  assert.equal(r.publishes.length, 0);
});

test('refuses a report that points at an image that is not there', () => {
  const env = setup({ files: { 'proof.md': '![after](after.png)\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /after\.png/);
  assert.equal(r.publishes.length, 0);
});

test('refuses an image path that leaves the proof folder', () => {
  const env = setup({ files: { 'proof.md': '![x](../secret.png)\n' } });
  writeFileSync(join(env.root, 'secret.png'), 'png');
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside/);
  assert.equal(r.publishes.length, 0);
});

test('refuses a file type GitHub will not attach', () => {
  const env = setup({ files: { 'proof.md': '![log](out.txt)\n', 'out.txt': 'x' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /out\.txt/);
  assert.equal(r.publishes.length, 0);
});

test('--require-readme refuses a folder with no README.md', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof, '--require-readme']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /README\.md/);
  assert.equal(r.publishes.length, 0);
});

test('refuses a blank or missing proof.md', () => {
  const env = setup({ files: { 'proof.md': '  \n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /proof\.md/);
  assert.equal(r.publishes.length, 0);
});

test('says how to install the gh extension when it is missing', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof], { FAKE_NO_EXT: '1' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /gh extension install github\/gh-pr-artifact/);
  assert.equal(r.publishes.length, 0);
});

test('passes --repo and --name through', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof, '--repo', 'acme/app', '--name', 'proof-ios']);
  assert.equal(r.status, 0, r.stderr);
  const { args } = r.publishes[0];
  assert.equal(flagValue(args, '-R'), 'acme/app');
  assert.equal(flagValue(args, '--name'), 'proof-ios');
});

// Review round 1 (claims-auditor, 2026-12-16): cases that published broken images or
// leaked a file from outside the folder.

test('refuses a symlink that points outside the proof folder', () => {
  const env = setup({ files: { 'proof.md': '![x](leak.png)\n' } });
  writeFileSync(join(env.root, 'outside.txt'), 'SECRET');
  symlinkSync(join(env.root, 'outside.txt'), join(env.proof, 'leak.png'));
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside/);
  assert.equal(r.publishes.length, 0);
});

test('refuses an absolute image path', () => {
  const env = setup({ files: { 'proof.md': '![x](/tmp/x.png)\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside/);
  assert.equal(r.publishes.length, 0);
});

for (const [label, report] of [
  ['a path with spaces', '![shot](<my shot.png>)\n'],
  ['an HTML <img> tag', '<img src="h.png" width="300">\n'],
  ['a reference-style image', '![r][img]\n\n[img]: r.png\n'],
  ['alt text with brackets', '![a [b] c](b.png)\n'],
]) {
  test(`refuses ${label} instead of publishing a broken image`, () => {
    const env = setup({ files: { 'proof.md': report, 'my shot.png': 'png', 'h.png': 'png', 'r.png': 'png', 'b.png': 'png' } });
    const r = run(env, ['12', env.proof]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /!\[alt\]\(path\)/);
    assert.equal(r.publishes.length, 0);
  });
}

test('ignores image syntax inside code blocks and inline code', () => {
  const env = setup({ files: { 'proof.md': 'Use `![x](missing.png)` like this:\n\n```md\n![y](also-missing.png)\n<img src="z.png">\n```\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(flagValues(r.publishes[0].args, '--attach'), []);
});

test('attaches images the README shows, and refuses a missing one', () => {
  const ok = setup({ files: { 'proof.md': 'x\n', 'README.md': 'Where: ![env](env.png)\n', 'env.png': 'png' } });
  const r = run(ok, ['12', ok.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(flagValues(r.publishes[0].args, '--attach'), ['env.png#env']);

  const bad = setup({ files: { 'proof.md': 'x\n', 'README.md': '![env](gone.png)\n' } });
  const r2 = run(bad, ['12', bad.proof]);
  assert.equal(r2.status, 1);
  assert.equal(r2.publishes.length, 0);
});

test('one file written two ways is attached once, under one path', () => {
  const env = setup({ files: { 'proof.md': '![a](d.png)\n![b](./d.png)\n![c](shots/../d.png)\n', 'd.png': 'png' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  const { args, body } = r.publishes[0];
  assert.deepEqual(flagValues(args, '--attach'), ['d.png#a']);
  assert.equal(body.match(/\]\(d\.png\)/g).length, 3);
});

test('accepts video files', () => {
  const env = setup({ files: { 'proof.md': '![demo](demo.mp4)\n![ios](ios.mov)\n', 'demo.mp4': 'v', 'ios.mov': 'v' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(flagValues(r.publishes[0].args, '--attach').length, 2);
});

test('refuses a short commit id in head.txt', () => {
  const env = setup({ files: { 'proof.md': 'x\n' }, head: 'aaaaaaa' });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /head\.txt/);
  assert.equal(r.publishes.length, 0);
});

test('refuses a folder with no proof.md', () => {
  const env = setup({ files: {} });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /proof\.md/);
});

test('--require-readme refuses a blank README.md', () => {
  const env = setup({ files: { 'proof.md': 'x\n', 'README.md': ' \n' } });
  const r = run(env, ['12', env.proof, '--require-readme']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /README\.md/);
});

test('a failed publish exits 3 with GitHub\'s message, not the usage line', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof], { FAKE_PUBLISH_FAIL: '1' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /HTTP 422/);
  assert.doesNotMatch(r.stderr, /usage:/);
});
