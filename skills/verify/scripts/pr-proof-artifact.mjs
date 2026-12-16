#!/usr/bin/env node
// Publishes a proof folder as a pull request artifact pinned to the commit it proves.
//
//   node pr-proof-artifact.mjs <pr number or URL> <proof folder> [--repo OWNER/REPO] [--name proof] [--require-readme]
//
// The folder holds:
//   head.txt   the full commit the proof was captured on (`git rev-parse HEAD`)
//   proof.md   the report: status, commands and results, verdicts, screenshots
//   README.md  optional: where the proof ran and what data it shows; copied to the top
//   images     referenced from proof.md by relative path, e.g. ![after](after.png)
//
// It refuses, publishing nothing, when head.txt is not the PR's head commit, when proof.md
// is blank, or when a referenced image is missing, outside the folder or not a type GitHub
// attaches. A later push hides the artifact from the PR's default view, so stale proof
// never looks current. Exit codes: 0 published, 1 refused, 2 usage or missing tool.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';

const ATTACHABLE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.mov']);
const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// ![alt](path) or ![alt](<path> "title")
const IMAGE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;

class Refusal extends Error {}
class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { name: 'proof', repo: null, requireReadme: false, positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo' || a === '-R') opts.repo = argv[++i];
    else if (a === '--name') opts.name = argv[++i];
    else if (a === '--require-readme') opts.requireReadme = true;
    else if (a === '-h' || a === '--help') throw new UsageError('');
    else if (a.startsWith('-')) throw new UsageError(`unknown flag ${a}`);
    else opts.positional.push(a);
  }
  if (opts.positional.length !== 2 || !opts.name || opts.repo === undefined) throw new UsageError('need a pull request and a proof folder');
  [opts.pr, opts.dir] = opts.positional;
  opts.dir = resolve(opts.dir);
  return opts;
}

function gh(args, { cwd } = {}) {
  const res = spawnSync('gh', args, { encoding: 'utf8', cwd });
  if (res.error) throw new UsageError(`could not run gh: ${res.error.message}`);
  return res;
}

function readText(path) {
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : '';
}

// Every local image the report points at, as written, with its alt text.
function localImages(report, dir) {
  const found = new Map();
  for (const [, alt, ref] of report.matchAll(IMAGE)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) continue; // https:, data: and other URLs stay as they are
    const full = resolve(dir, ref);
    const rel = relative(dir, full);
    if (isAbsolute(ref) || rel.startsWith('..') || isAbsolute(rel)) throw new Refusal(`${ref} is outside the proof folder; copy it into ${dir}`);
    if (!ATTACHABLE.has(extname(ref).toLowerCase())) throw new Refusal(`${ref}: GitHub attaches only ${[...ATTACHABLE].join(' ')}`);
    if (!existsSync(full) || !statSync(full).isFile()) throw new Refusal(`proof.md shows ${ref}, but ${full} does not exist`);
    if (!found.has(ref)) found.set(ref, alt.replace(/[\r\n]+/g, ' ').trim() || basename(ref));
  }
  return found;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoArgs = opts.repo ? ['-R', opts.repo] : [];

  if (gh(['pr-artifact', '--help']).status !== 0) {
    throw new UsageError('the gh-pr-artifact extension is missing. Install it: gh extension install github/gh-pr-artifact');
  }

  const head = readText(join(opts.dir, 'head.txt')).trim();
  if (!OID.test(head)) throw new Refusal(`${join(opts.dir, 'head.txt')} must hold the full commit the proof was captured on (git rev-parse HEAD)`);

  const view = gh(['pr', 'view', opts.pr, ...repoArgs, '--json', 'headRefOid,url']);
  if (view.status !== 0) throw new UsageError(`gh pr view ${opts.pr} failed: ${view.stderr.trim()}`);
  const { headRefOid, url } = JSON.parse(view.stdout);
  if (headRefOid !== head) {
    throw new Refusal(`the proof is for ${head.slice(0, 12)}, but the pull request's head is ${headRefOid.slice(0, 12)}. Capture proof for the head commit first.`);
  }

  const report = readText(join(opts.dir, 'proof.md'));
  if (!report.trim()) throw new Refusal(`${join(opts.dir, 'proof.md')} is missing or blank`);
  const readme = readText(join(opts.dir, 'README.md'));
  if (opts.requireReadme && !readme.trim()) throw new Refusal(`${join(opts.dir, 'README.md')} must say where the proof ran and what data it shows`);
  const images = localImages(report, opts.dir);

  const body = readme.trim() ? `${readme.trim()}\n\n---\n\n${report}` : report;
  const tmp = mkdtempSync(join(tmpdir(), 'pr-proof-artifact-'));
  try {
    const bodyFile = join(tmp, 'proof.md');
    writeFileSync(bodyFile, body);
    const attach = [...images].flatMap(([ref, alt]) => ['--attach', `${ref}#${alt}`]);
    // gh runs inside the proof folder, so each --attach path matches the reference in the report.
    const res = gh(['pr-artifact', 'publish', url, ...repoArgs, '--name', opts.name, '--body-file', bodyFile, '--commit', head, ...attach], { cwd: opts.dir });
    if (res.status !== 0) throw new UsageError(`gh pr-artifact publish failed: ${(res.stderr || res.stdout).trim()}`);
    const line = res.stdout.split('\n').find((l) => /^(created|updated)\t\d+\t/.test(l));
    const number = line ? line.split('\t')[1] : null;
    const where = number ? `${url}/artifacts/${number}` : `${url}/artifacts`;
    process.stdout.write(`${line ? line.split('\t')[0] : 'published'} ${opts.name} artifact for ${head.slice(0, 12)}: ${where}\n`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  if (err instanceof Refusal) {
    process.stderr.write(`refused: ${err.message}\n`);
    process.exit(1);
  }
  if (err instanceof UsageError) {
    if (err.message) process.stderr.write(`${err.message}\n`);
    process.stderr.write('usage: pr-proof-artifact.mjs <pr number or URL> <proof folder> [--repo OWNER/REPO] [--name proof] [--require-readme]\n');
    process.exit(2);
  }
  throw err;
}
