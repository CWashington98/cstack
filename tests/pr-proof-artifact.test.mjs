// Runs skills/verify/scripts/pr-proof-artifact.mjs against a fake `gh` on PATH.
// The fake records every call, so each test checks what would have reached GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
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
  assert.deepEqual(flagValues(args, '--attach').sort(), ['./before.png#before', 'shots/after.png#after']);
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
