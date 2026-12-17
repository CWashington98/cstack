// Runs skills/verify/scripts/pr-proof-artifact.mjs against a fake `gh` on PATH.
// The fake records every call, so each test checks what would have reached GitHub.
// Its `api markdown` answer is GitHub's real rendering where a test depends on it
// (captured from POST /markdown on 2026-12-16), and its `pr-artifact publish` applies
// the real extension's argument checks: no alt text on a video, no file attached twice.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'verify', 'scripts', 'pr-proof-artifact.mjs');
const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const PR_URL = 'https://github.com/acme/app/pull/12';

const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const log = (entry) => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(entry) + '\\n');
if (args[0] === 'pr-artifact' && args[1] === '--help') process.exit(process.env.FAKE_NO_EXT ? 1 : 0);
if (args[0] === 'pr' && args[1] === 'view') {
  process.stdout.write(JSON.stringify({ headRefOid: process.env.FAKE_HEAD, url: '${PR_URL}' }));
  process.exit(0);
}
if (args[0] === 'api' && args[1] === 'markdown') {
  const md = fs.readFileSync(0, 'utf8');
  log({ args, rendered: md });
  if (process.env.FAKE_RENDER_FAIL || (process.env.FAKE_RENDER_FAIL_AFTER_PUBLISH && fs.existsSync(process.env.FAKE_LOG + '.body'))) { process.stderr.write('HTTP 503'); process.exit(1); }
  // FAKE_RENDER answers the check before upload; FAKE_RENDER_STORED the read-back after it.
  const readBack = fs.existsSync(process.env.FAKE_LOG + '.body');
  const canned = readBack ? process.env.FAKE_RENDER_STORED : process.env.FAKE_RENDER;
  if (canned !== undefined) { process.stdout.write(canned); process.exit(0); }
  // Plain ![alt](path) only; tests of other forms pass GitHub's real output in FAKE_RENDER.
  process.stdout.write(md.replace(/!\\[([^\\]]*)\\]\\(([^)\\s]+)\\)/g, (m, alt, src) => '<img src="' + encodeURI(src) + '" alt="' + alt + '" style="max-width: 100%;">'));
  process.exit(0);
}
if (args[0] === 'pr-artifact' && args[1] === 'publish') {
  const at = (flag) => args[args.indexOf(flag) + 1];
  const attach = args.flatMap((a, i) => (args[i - 1] === '--attach' ? [a] : []));
  const inodes = new Map();
  for (const a of attach) {
    const [file, alt] = a.split('#');
    if (alt !== undefined && /\\.(mp4|mov)$/i.test(file)) { process.stderr.write('cannot set alt text on video'); process.exit(1); }
    const { ino } = fs.statSync(path.resolve(file));
    if (inodes.has(ino)) { process.stderr.write(inodes.get(ino) + ' and ' + file + ' are the same file; attached files must be unique'); process.exit(1); }
    inodes.set(ino, file);
  }
  if (process.env.FAKE_PUBLISH_FAIL) { process.stderr.write('HTTP 422: Validation failed'); process.exit(1); }
  const body = fs.readFileSync(path.resolve(at('--body-file')), 'utf8');
  // Like the extension: a reference is linked only when its path, percent-decoded and
  // nothing stripped, is an attached file.
  const attached = new Set(attach.map((a) => path.resolve(a.split('#')[0])));
  const linked = body.replace(/!\\[([^\\]]*)\\]\\(([^)\\s]+)\\)/g, (m, alt, src) => {
    let p = src;
    try { p = decodeURIComponent(src); } catch {}
    return attached.has(path.resolve(p)) ? '![' + alt + '](https://github.com/user-attachments/assets/x)' : m;
  });
  fs.writeFileSync(process.env.FAKE_LOG + '.body', linked);
  log({ args, cwd: process.cwd(), body, attach });
  process.stdout.write((process.env.FAKE_VERSIONS ? 'updated' : 'created') + '\\t7\\t' + at('--name') + '\\t\\n');
  process.exit(0);
}
// Reading the artifact back: the body as the fake extension linked it.
if (args[0] === 'api' && args[1] === '--hostname') {
  log({ args });
  const published = fs.readFileSync(process.env.FAKE_LOG + '.body', 'utf8');
  const body = process.env.FAKE_STORED_BODY ?? published;
  const count = Number(process.env.FAKE_VERSIONS || 1);
  const versions = Array.from({ length: count }, (_, i) => ({ version: count - i, commit_oid: i === 0 ? (process.env.FAKE_STORED_COMMIT ?? process.env.FAKE_HEAD) : 'c'.repeat(40) })).slice(0, Number(process.env.FAKE_PAGE || count));
  process.stdout.write(JSON.stringify({ artifact: { number: 7, body }, versions }));
  process.exit(0);
}
if (args[0] === 'pr-artifact' && (args[1] === 'delete' || args[1] === 'edit')) {
  log({ args });
  if (process.env.FAKE_ROLLBACK_FAIL) { process.stderr.write('HTTP 500'); process.exit(1); }
  process.exit(0);
}
log({ args });
`;

const roots = [];
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

function setup({ files = {}, head = HEAD } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pr-proof-artifact-'));
  roots.push(root);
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
  rmSync(env.log, { force: true });
  rmSync(`${env.log}.body`, { force: true });
  const res = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${env.bin}:${process.env.PATH}`, FAKE_LOG: env.log, FAKE_HEAD: HEAD, ...extraEnv },
  });
  const calls = existsSync(env.log) ? readFileSync(env.log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const publishes = calls.filter((c) => c.args[0] === 'pr-artifact' && c.args[1] === 'publish');
  return { ...res, calls, publishes, publish: publishes[0], rendered: calls.find((c) => c.args[0] === 'api')?.rendered };
}

const flagValue = (args, flag) => args[args.indexOf(flag) + 1];
const refused = (r, pattern) => {
  assert.equal(r.status, 1, `expected a refusal, got exit ${r.status}: ${r.stderr}`);
  if (pattern) assert.match(r.stderr, pattern);
  assert.equal(r.publishes.length, 0, 'nothing may be published');
};

test('publishes proof.md pinned to head.txt, attaching every image and video in the folder', () => {
  const env = setup({
    files: {
      'proof.md': '## Proof\n\n![before](./before.png)\n![after](shots/after.png)\n![remote](https://example.com/x.png)\n',
      'before.png': 'png',
      'shots/after.png': 'png',
      'extra.gif': 'gif',
      'notes.txt': 'not media',
    },
  });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.publishes.length, 1);
  assert.equal(flagValue(r.publish.args, '--name'), 'proof');
  assert.equal(flagValue(r.publish.args, '--commit'), HEAD);
  assert.deepEqual(r.publish.attach, ['before.png', 'extra.gif', 'shots/after.png']);
  assert.equal(r.publish.body, readFileSync(join(env.proof, 'proof.md'), 'utf8'), 'the report goes up as written');
  assert.match(r.stdout, new RegExp(`${PR_URL}/artifacts/7`));
  assert.match(r.stdout, /aaaaaaaaaaaa/);
  const readBack = r.calls.find((c) => c.args[0] === 'api' && c.args[1] === '--hostname');
  assert.deepEqual(readBack.args, ['api', '--hostname', 'github.com', 'repos/acme/app/pulls/12/artifacts/7?per_page=2']);
});

test('the body file sits in the proof folder while publishing, and is removed afterwards', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(realpathSync(r.publish.cwd), realpathSync(env.proof));
  assert.ok(!flagValue(r.publish.args, '--body-file').includes('/'), 'a name inside the folder');
  assert.deepEqual(readdirSync(env.proof).sort(), ['head.txt', 'proof.md']);
});

test('puts README.md at the top of the artifact so readers see where the proof ran', () => {
  const env = setup({ files: { 'proof.md': 'Status: verified live\n', 'README.md': 'Backend: staging. Data: synthetic.\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.publish.body, /^Backend: staging\. Data: synthetic\.\n[\s\S]*Status: verified live/);
});

test('checks the README images too', () => {
  const env = setup({ files: { 'proof.md': 'x\n', 'README.md': 'Where: ![env](gone.png)\n' } });
  refused(run(env, ['12', env.proof]), /gone\.png/);
});

test('refuses proof captured for another commit', () => {
  const env = setup({ files: { 'proof.md': 'x\n' }, head: OTHER });
  const r = run(env, ['12', env.proof]);
  refused(r, /bbbbbbbbbbbb/);
  assert.match(r.stderr, /aaaaaaaaaaaa/);
});

for (const [label, head] of [['no head.txt', null], ['a short commit id', 'aaaaaaa']]) {
  test(`refuses a folder with ${label}`, () => {
    const env = setup({ files: { 'proof.md': 'x\n' }, head });
    refused(run(env, ['12', env.proof]), /head\.txt/);
  });
}

for (const [label, files] of [['a blank proof.md', { 'proof.md': '  \n' }], ['no proof.md', {}]]) {
  test(`refuses ${label}`, () => {
    const env = setup({ files });
    refused(run(env, ['12', env.proof]), /proof\.md/);
  });
}

for (const [label, files] of [['no README.md', {}], ['a blank README.md', { 'README.md': ' \n' }]]) {
  test(`--require-readme refuses ${label}`, () => {
    const env = setup({ files: { 'proof.md': 'x\n', ...files } });
    refused(run(env, ['12', env.proof, '--require-readme']), /README\.md/);
  });
}

test('refuses an image that is not there', () => {
  const env = setup({ files: { 'proof.md': '![after](after.png)\n' } });
  refused(run(env, ['12', env.proof]), /after\.png/);
});

test('refuses an image name that differs only in case', () => {
  const env = setup({ files: { 'proof.md': '![a](D.png)\n', 'd.png': 'png' } });
  refused(run(env, ['12', env.proof]), /D\.png is not in the proof folder \(the path must match a file exactly, including case/);
});

for (const [label, ref] of [['a path out of the folder', '../secret.png'], ['an absolute path', '/tmp/x.png']]) {
  test(`refuses ${label}`, () => {
    const env = setup({ files: { 'proof.md': `![x](${ref})\n` } });
    writeFileSync(join(env.root, 'secret.png'), 'png');
    refused(run(env, ['12', env.proof]), /outside/);
  });
}

test('never attaches a symlink, and refuses a report that shows one', () => {
  const env = setup({ files: { 'proof.md': '![x](leak.png)\n' } });
  writeFileSync(join(env.root, 'outside.txt'), 'SECRET');
  symlinkSync(join(env.root, 'outside.txt'), join(env.proof, 'leak.png'));
  refused(run(env, ['12', env.proof]), /symbolic link/);

  const quiet = setup({ files: { 'proof.md': 'no images\n' } });
  writeFileSync(join(quiet.root, 'outside.png'), 'SECRET');
  symlinkSync(join(quiet.root, 'outside.png'), join(quiet.proof, 'leak.png'));
  const r = run(quiet, ['12', quiet.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.publish.attach, []);
});

test('refuses a file type it does not attach', () => {
  const env = setup({ files: { 'proof.md': '![log](out.txt)\n', 'out.txt': 'x' } });
  refused(run(env, ['12', env.proof]), /out\.txt/);
});

test('a file with two names (hard link) is attached once; showing the second name is refused', () => {
  const env = setup({ files: { 'proof.md': '![a](d.png)\n', 'd.png': 'png' } });
  linkSync(join(env.proof, 'd.png'), join(env.proof, 'hard.png'));
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.publish.attach, ['d.png']);

  writeFileSync(join(env.proof, 'proof.md'), '![a](d.png)\n![b](hard.png)\n');
  refused(run(env, ['12', env.proof]), /hard\.png/);
});

test('the same file written several ways is attached once', () => {
  const env = setup({ files: { 'proof.md': '![a](d.png)\n![b](./d.png)\n![c](shots/../d.png)\n', 'd.png': 'png' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.publish.attach, ['d.png']);
});

test('attaches videos without alt text, as the extension requires', () => {
  const env = setup({ files: { 'proof.md': '![demo](demo.mp4)\n', 'demo.mp4': 'v', 'ios.mov': 'v' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.publish.attach, ['demo.mp4', 'ios.mov']);
});

// The forms below depend on how GitHub renders them, so the fake answers with GitHub's output.
test('accepts a file name with spaces, as GitHub renders it', () => {
  const env = setup({ files: { 'proof.md': '![sp](<my shot.png>)\n', 'my shot.png': 'png' } });
  const r = run(env, ['12', env.proof], { FAKE_RENDER: '<p><img src="my%20shot.png" alt="sp" style="max-width: 100%;"></p>' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.publish.attach, ['my shot.png']);
});

test('checks reference-style images by what GitHub renders', () => {
  const env = setup({ files: { 'proof.md': '![r][img]\n\n[img]: r.png\n' } });
  refused(run(env, ['12', env.proof], { FAKE_RENDER: '<p><img src="r.png" alt="r" style="max-width: 100%;"></p>' }), /r\.png/);
});

test('ignores images GitHub shows as code', () => {
  const env = setup({ files: { 'proof.md': 'Use `![x](missing.png)`:\n\n```md\n![y](also-missing.png)\n```\n' } });
  const html = '<p>Use <code>![x](missing.png)</code>:</p>\n<pre><code>![y](also-missing.png)\n</code></pre>';
  const r = run(env, ['12', env.proof], { FAKE_RENDER: html, FAKE_RENDER_STORED: html });
  assert.equal(r.status, 0, r.stderr);
});

test('ignores remote images', () => {
  const env = setup({ files: { 'proof.md': '![remote](https://example.com/x.png) ![p](//cdn.example.com/y.png)\n' } });
  const r = run(env, ['12', env.proof], {
    FAKE_RENDER: '<img src="https://camo.githubusercontent.com/f8" alt="remote" data-canonical-src="https://example.com/x.png"><img src="" alt="p">',
  });
  assert.equal(r.status, 0, r.stderr);
});

test('sends the whole body, README included, to the renderer', () => {
  const env = setup({ files: { 'proof.md': 'report\n', 'README.md': 'readme\n' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.rendered, 'readme\n\n---\n\nreport\n');
});

for (const tag of ['<img src="h.png">', '<picture><source srcset="dark.png"></picture>', '<video src="demo.mp4"></video>']) {
  test(`refuses HTML media tags: ${tag}`, () => {
    const env = setup({ files: { 'proof.md': `${tag}\n`, 'h.png': 'png' } });
    refused(run(env, ['12', env.proof]), /HTML/);
  });
}

test('refuses more images than one publish can attach', () => {
  const files = { 'proof.md': 'x\n' };
  for (let i = 0; i < 51; i++) files[`s${i}.png`] = 'png';
  const env = setup({ files });
  refused(run(env, ['12', env.proof]), /51/);
});

test('says how to install the gh extension when it is missing', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof], { FAKE_NO_EXT: '1' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /gh extension install github\/gh-pr-artifact/);
  assert.equal(r.publishes.length, 0);
});

for (const [label, env] of [['publish', { FAKE_PUBLISH_FAIL: '1' }], ['render', { FAKE_RENDER_FAIL: '1' }]]) {
  test(`a failed ${label} exits 3 with GitHub's message, not the usage line`, () => {
    const e = setup({ files: { 'proof.md': 'x\n' } });
    const r = run(e, ['12', e.proof], env);
    assert.equal(r.status, 3);
    assert.match(r.stderr, /HTTP (422|503)/);
    assert.doesNotMatch(r.stderr, /usage:/);
    assert.deepEqual(readdirSync(e.proof).sort(), ['head.txt', 'proof.md'], 'no body file left behind');
  });
}

test('passes --repo and --name through', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  const r = run(env, ['12', env.proof, '--repo', 'acme/app', '--name', 'proof-ios']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(flagValue(r.publish.args, '-R'), 'acme/app');
  assert.equal(flagValue(r.publish.args, '--name'), 'proof-ios');
});

// Review round 3 (claims-auditor, 2026-12-16): references GitHub shows but the extension
// can't link. Checked up front where the name says so, and after publishing otherwise.

test('refuses a ?query or #fragment on a local image, which the extension does not strip', () => {
  const env = setup({ files: { 'proof.md': '![a](d.png#gh-dark-mode-only)\n![b](d.png?raw=true)\n', 'd.png': 'png' } });
  const r = run(env, ['12', env.proof]);
  refused(r, /d\.png#gh-dark-mode-only is not in the proof folder/);
  assert.match(r.stderr, /d\.png\?raw=true is not in the proof folder/);
});

test('refuses a folder name that differs only in case', () => {
  const env = setup({ files: { 'proof.md': '![a](Shots/d.png)\n', 'shots/d.png': 'png' } });
  refused(run(env, ['12', env.proof]), /Shots\/d\.png is not in the proof folder/);
});

test('refuses an HTML <image> tag, but not a less-than sign in prose', () => {
  const env = setup({ files: { 'proof.md': '<image src="d.png">\n', 'd.png': 'png' } });
  refused(run(env, ['12', env.proof]), /HTML/);
  const prose = setup({ files: { 'proof.md': 'p95 < video budget, a<b, x <imgur link>\n' } });
  assert.equal(run(prose, ['12', prose.proof]).status, 0);
});

test('never touches a file of the user that is named like the body file', () => {
  const env = setup({ files: { 'proof.md': 'x\n', '.pr-proof-artifact-body.md': 'mine' } });
  const r = run(env, ['12', env.proof]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(env.proof, '.pr-proof-artifact-body.md'), 'utf8'), 'mine');
  assert.deepEqual(readdirSync(env.proof).sort(), ['.pr-proof-artifact-body.md', 'head.txt', 'proof.md']);
});

const BROKEN = 'See[^1].\n\n[^1]: ![after](d.png)\n';
const BROKEN_HTML = '<p>See<sup><a href="#fn-1">1</a></sup>.</p><section data-footnotes><ol><li><p><img src="d.png" alt="after"></p></li></ol></section>';

test('deletes a new artifact whose stored images the extension could not link, and refuses', () => {
  const env = setup({ files: { 'proof.md': BROKEN, 'd.png': 'png' } });
  const r = run(env, ['12', env.proof], { FAKE_STORED_BODY: BROKEN, FAKE_RENDER: BROKEN_HTML, FAKE_RENDER_STORED: BROKEN_HTML });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /could not link d\.png/);
  assert.match(r.stderr, /deleted it/);
  const del = r.calls.find((c) => c.args[1] === 'delete');
  assert.deepEqual(del.args, ['pr-artifact', 'delete', PR_URL, '7', '--yes']);
});

test('restores the previous version when an update has broken images', () => {
  const env = setup({ files: { 'proof.md': BROKEN, 'd.png': 'png' } });
  const r = run(env, ['12', env.proof], { FAKE_STORED_BODY: BROKEN, FAKE_RENDER: BROKEN_HTML, FAKE_RENDER_STORED: BROKEN_HTML, FAKE_VERSIONS: '3' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /restored version 2/);
  const edit = r.calls.find((c) => c.args[1] === 'edit');
  assert.deepEqual(edit.args, ['pr-artifact', 'edit', PR_URL, '7', '--restore-version', '2']);
  assert.equal(r.calls.filter((c) => c.args[1] === 'delete').length, 0);
});

test('a failed rollback exits 3 and says to fix the artifact by hand', () => {
  const env = setup({ files: { 'proof.md': BROKEN, 'd.png': 'png' } });
  const r = run(env, ['12', env.proof], { FAKE_STORED_BODY: BROKEN, FAKE_RENDER: BROKEN_HTML, FAKE_RENDER_STORED: BROKEN_HTML, FAKE_ROLLBACK_FAIL: '1' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /could not be rolled back/);
});

// Review round 4 (claims-auditor, 2026-12-16): never delete an updated artifact, and act
// only on the version just published.

test('never deletes an updated artifact when its previous version is missing from the read-back', () => {
  const env = setup({ files: { 'proof.md': BROKEN, 'd.png': 'png' } });
  const r = run(env, ['12', env.proof], { FAKE_STORED_BODY: BROKEN, FAKE_RENDER: BROKEN_HTML, FAKE_RENDER_STORED: BROKEN_HTML, FAKE_VERSIONS: '6', FAKE_PAGE: '1' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /unchecked: .*previous version could not be found/);
  assert.equal(r.calls.filter((c) => c.args[1] === 'delete' || c.args[1] === 'edit').length, 0);
});

test('does nothing to an artifact whose read-back is not the version just published', () => {
  const env = setup({ files: { 'proof.md': BROKEN, 'd.png': 'png' } });
  const r = run(env, ['12', env.proof], { FAKE_STORED_BODY: BROKEN, FAKE_RENDER: BROKEN_HTML, FAKE_RENDER_STORED: BROKEN_HTML, FAKE_STORED_COMMIT: 'c'.repeat(40) });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /created .*artifacts\/7, but it is unchecked: .*another version/);
  assert.equal(r.calls.filter((c) => c.args[1] === 'delete' || c.args[1] === 'edit').length, 0);
});

test('a failed read-back render says the artifact is live but unchecked', () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  // The first render (before upload) succeeds; the fake fails only once a body was published.
  const r = run(env, ['12', env.proof], { FAKE_RENDER_FAIL_AFTER_PUBLISH: '1' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /created .*artifacts\/7, but it is unchecked: GitHub could not render/);
});

test('a folder that cannot be written is a refusal, not a crash', { skip: process.getuid?.() === 0 }, () => {
  const env = setup({ files: { 'proof.md': 'x\n' } });
  chmodSync(env.proof, 0o555);
  try {
    const r = run(env, ['12', env.proof]);
    refused(r, /^refused: can't write a file in/m);
  } finally {
    chmodSync(env.proof, 0o755);
  }
});
