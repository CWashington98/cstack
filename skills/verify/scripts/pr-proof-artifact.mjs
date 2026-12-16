#!/usr/bin/env node
// Publishes a proof folder as a pull request artifact pinned to the commit it proves.
//
//   node pr-proof-artifact.mjs <pr number or URL> <proof folder> [--repo OWNER/REPO] [--name proof] [--require-readme]
//
// The folder holds:
//   head.txt   the full commit the proof was captured on (`git rev-parse HEAD`)
//   proof.md   the report: status, commands and results, verdicts, screenshots
//   README.md  optional: where the proof ran and what data it shows; copied to the top
//   media      screenshots and videos, shown in the report as ![alt](path)
//
// Every image and video in the folder is attached. The gh-pr-artifact extension points
// each Markdown reference to one of them at its upload, and appends any the report
// doesn't show. Before uploading, GitHub's own renderer lists the images the report
// shows, and the script refuses one it can't attach (missing, outside the folder, a
// symlink, an unsupported type), so no broken image is published. HTML media tags are
// refused because the extension doesn't rewrite them.
//
// It also refuses when head.txt is not the PR's head commit, or proof.md is blank. A later
// push hides the artifact from the PR's default view, so stale proof never looks current.
// Exit codes: 0 published, 1 refused, 2 usage or missing tool, 3 GitHub failed.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

// File types this script attaches; GitHub serves each from a private user-attachments link.
const MEDIA = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.mov']);
const MAX_ATTACHMENTS = 50; // the extension's limit per command
const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const HTML_MEDIA = /<\s*(img|picture|source|video)\b/i;
const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const BODY_FILE = '.pr-proof-artifact-body.md';

class Refusal extends Error {}
class UsageError extends Error {}
class GitHubError extends Error {}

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

function gh(args, { cwd, input } = {}) {
  const res = spawnSync('gh', args, { encoding: 'utf8', cwd, input, maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw new UsageError(`could not run gh: ${res.error.message}`);
  return res;
}

function readText(path) {
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : '';
}

// Every image and video file in the folder, by absolute path. Symlinks are skipped, and a
// file with several names (a hard link) is attached once, under its first name.
function mediaFiles(dir) {
  const files = new Map(); // absolute path -> path relative to the folder
  const seen = new Set();
  const walk = (d) => {
    const entries = readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && MEDIA.has(extname(entry.name).toLowerCase())) {
        const { dev, ino } = lstatSync(full);
        if (seen.has(`${dev}:${ino}`)) continue;
        seen.add(`${dev}:${ino}`);
        files.set(full, relative(dir, full).split(sep).join('/'));
      }
    }
  };
  walk(dir);
  return files;
}

// The local images GitHub would show for this Markdown, as written in it.
function renderedLocalImages(markdown) {
  const res = gh(['api', 'markdown', '-f', 'mode=markdown', '-F', 'text=@-'], { input: markdown });
  if (res.status !== 0) throw new GitHubError(`GitHub could not render the report: ${(res.stderr || res.stdout).trim()}`);
  const srcs = [...res.stdout.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  return srcs.filter((src) => src && !REMOTE.test(src));
}

// Why a local image can't be attached, or null when it can.
function whyNotAttached(src, dir, files) {
  let path = src.split(/[?#]/)[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep it as written
  }
  const full = resolve(dir, path);
  if (files.has(full)) return null;
  const rel = relative(dir, full);
  if (rel.startsWith('..') || isAbsolute(rel)) return `${src} is outside the proof folder; copy it in`;
  // A case-insensitive disk finds D.png for d.png, but GitHub and the extension don't.
  if (!existsSync(full) || !readdirSync(dirname(full)).includes(basename(full))) {
    return `${src} is not in the proof folder (the name must match exactly, including case)`;
  }
  if (lstatSync(full).isSymbolicLink()) return `${src} is a symbolic link; copy the real file into the folder`;
  if (!MEDIA.has(extname(full).toLowerCase())) return `${src}: only ${[...MEDIA].join(' ')} files are attached`;
  return `${src} is a second name for a file that is attached under another name; use one name`;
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
  if (view.status !== 0) throw new GitHubError(`gh pr view ${opts.pr} failed: ${view.stderr.trim()}`);
  const { headRefOid, url } = JSON.parse(view.stdout);
  if (headRefOid !== head) {
    throw new Refusal(`the proof is for ${head.slice(0, 12)}, but the pull request's head is ${headRefOid.slice(0, 12)}. Capture proof for the head commit first.`);
  }

  const report = readText(join(opts.dir, 'proof.md'));
  if (!report.trim()) throw new Refusal(`${join(opts.dir, 'proof.md')} is missing or blank`);
  const readme = readText(join(opts.dir, 'README.md'));
  if (opts.requireReadme && !readme.trim()) throw new Refusal(`${join(opts.dir, 'README.md')} must say where the proof ran and what data it shows`);
  const body = readme.trim() ? `${readme.trim()}\n\n---\n\n${report}` : report;
  if (HTML_MEDIA.test(body)) {
    throw new Refusal('the report has an HTML <img>, <picture>, <source> or <video> tag, which is never attached. Show every image as ![alt](path), even in examples.');
  }

  const files = mediaFiles(opts.dir);
  if (files.size > MAX_ATTACHMENTS) throw new Refusal(`the folder has ${files.size} images and videos; at most ${MAX_ATTACHMENTS} can be attached`);
  const problems = [...new Set(renderedLocalImages(body))].map((src) => whyNotAttached(src, opts.dir, files)).filter(Boolean);
  if (problems.length) throw new Refusal(`the report shows images that can't be attached:\n  ${problems.join('\n  ')}`);

  // The body file sits in the proof folder, where the extension resolves the report's paths.
  const bodyFile = join(opts.dir, BODY_FILE);
  writeFileSync(bodyFile, body);
  try {
    const attach = [...files.values()].flatMap((rel) => ['--attach', rel]);
    const res = gh(['pr-artifact', 'publish', url, ...repoArgs, '--name', opts.name, '--body-file', BODY_FILE, '--commit', head, ...attach], { cwd: opts.dir });
    if (res.status !== 0) throw new GitHubError(`gh pr-artifact publish failed: ${(res.stderr || res.stdout).trim()}`);
    const line = res.stdout.split('\n').find((l) => /^(created|updated)\t\d+\t/.test(l));
    const number = line ? line.split('\t')[1] : null;
    const where = number ? `${url}/artifacts/${number}` : `${url}/artifacts`;
    process.stdout.write(`${line ? line.split('\t')[0] : 'published'} ${opts.name} artifact for ${head.slice(0, 12)}, ${files.size} attachment(s): ${where}\n`);
  } finally {
    rmSync(bodyFile, { force: true });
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
  if (err instanceof GitHubError) {
    process.stderr.write(`${err.message}\n`);
    process.exit(3);
  }
  throw err;
}
