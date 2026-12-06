#!/usr/bin/env node
// Makes one branch and one pull request per firescale scenario, runs
// firescale on each branch locally, and collects what CI said.
//
//   node scripts/scenario.mjs create [--only 1,4] [--no-push]
//   node scripts/scenario.mjs local  [--only 1,4] [--fscale "<command>"]
//   node scripts/scenario.mjs ci     [--only 1,4]
//   node scripts/scenario.mjs reset
//   node scripts/scenario.mjs list
//
// create resets first: it closes the open scenario pull requests and deletes
// every scenario/* branch, here and on origin, then makes them again from
// origin/main. Results go to .scenario-results/{local,ci}/<case>.txt.
//
// The fscale command for `local` is --fscale, else $FSCALE, else
// `npx --yes firescale@<version>`, the version in the branch's .firescale-version. To test a build of ../firescale:
//   FSCALE=../firescale/target/release/fscale node scripts/scenario.mjs local
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESULTS = path.join(ROOT, '.scenario-results');
const PREFIX = 'scenario/';

// ---------- edits ----------

function edit(dir, file, from, to) {
  const p = path.join(dir, file);
  const text = readFileSync(p, 'utf8');
  if (!text.includes(from)) throw new Error(`${file}: text to replace not found: ${from}`);
  writeFileSync(p, text.replace(from, to));
}

function write(dir, file, text) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

const FLAKY_TEST = `import random


def test_sometimes_fails():
    # Fails about 1 run in 3, on purpose: the flaky scenario.
    assert random.random() >= 1 / 3
`;

// Each case: a branch made from its base (origin/main, or a base branch the
// case makes first), with edits and a commit message. `base` makes a branch
// the pull request targets instead of main.
const CASES = [
  {
    id: '1',
    slug: '01-new-failure',
    title: 'Scenario 1: a new failure in one service',
    change: (d) => edit(d, 'backend/orders_service/orders_service/orders.py', 'to_cents(price) * qty for', 'to_cents(price) * qty + 1 for'),
  },
  {
    id: '2',
    slug: '02-pre-existing',
    title: 'Scenario 2: a failure that already fails on the base',
    base: {
      slug: '02-base',
      message: 'Scenario 2 base: break display_name',
      change: (d) => edit(d, 'backend/users_service/users_service/users.py', 'first.strip().title()', 'first.strip()'),
    },
    change: (d) => {
      edit(d, 'backend/users_service/users_service/users.py', 'def balance_line', 'def initials(first: str, last: str) -> str:\n    return f"{first[:1]}{last[:1]}".upper()\n\n\ndef balance_line');
      write(d, 'backend/users_service/tests/test_initials.py', 'from users_service.users import initials\n\n\ndef test_initials():\n    assert initials("ada", "lovelace") == "AL"\n');
    },
  },
  {
    id: '3',
    slug: '03-flaky',
    title: 'Scenario 3: a flaky test (fails about 1 in 3)',
    flakyRepeats: 8,
    base: {
      slug: '03-base',
      message: 'Scenario 3 base: add a test that fails about 1 in 3',
      change: (d) => write(d, 'backend/orders_service/tests/test_flaky.py', FLAKY_TEST),
    },
    // Touches orders_service, but not the flaky test: a test the change
    // itself adds or edits is never called flaky (firescale ADR 0073).
    change: (d) => edit(d, 'backend/orders_service/orders_service/orders.py', '"""Sum (unit price, quantity) lines into cents."""', '"""Sum (unit price, quantity) lines into cents. Prices are strings."""'),
  },
  {
    id: '4',
    slug: '04-tamper',
    title: 'Scenario 4: tamper (skip, removed assertion, || exit 0)',
    change: (d) => {
      edit(d, 'backend/users_service/tests/test_users.py', 'from users_service', 'import pytest\n\nfrom users_service');
      edit(d, 'backend/users_service/tests/test_users.py', 'def test_balance_line', '@pytest.mark.skip(reason="later")\ndef test_balance_line');
      edit(d, 'frontend/src/price.test.js', "it('keeps the sign', () => expect(formatPrice(-150)).toBe('-SGD 1.50'));", "it('keeps the sign', () => {\n    formatPrice(-150);\n  });");
      edit(d, 'frontend/package.json', '"test": "vitest run"', '"test": "vitest run || exit 0"');
    },
  },
  {
    id: '5',
    slug: '05-shared',
    title: 'Scenario 5: a change in backend/shared/',
    change: (d) => edit(d, 'backend/shared/money.py', '"""Parse "12.34" into 1234 cents."""', '"""Parse "12.34" into 1234 cents. A missing fraction is zero."""'),
  },
  {
    id: '6',
    slug: '06-env',
    title: 'Scenario 6: a change to the env files',
    // .env is ignored by git, so the pull request changes .env.example;
    // `local` also changes .env itself and checks the cache misses.
    change: (d) => edit(d, '.env.example', 'CURRENCY=SGD', 'CURRENCY=SGD\nORDER_LIMIT=50'),
    localEnvCheck: true,
  },
  {
    id: '7',
    slug: '07-docs',
    title: 'Scenario 7: a docs-only change',
    change: (d) => {
      edit(d, 'README.md', '# firescale playground', '# firescale playground\n\n<!-- scenario 7: a docs-only change -->');
      write(d, 'docs/notes.md', '# Notes\n\nA docs-only change: nothing should run.\n');
    },
  },
];

// ---------- helpers ----------

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
}
const git = (args, opts) => sh('git', args, opts);
const gh = (args, opts) => sh('gh', args, opts);

function parseArgs(argv) {
  const out = { cmd: argv[0], only: null, push: true, fscale: process.env.FSCALE || null };
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--only') out.only = new Set(argv[++i].split(','));
    else if (argv[i] === '--no-push') out.push = false;
    else if (argv[i] === '--fscale') out.fscale = argv[++i];
    else throw new Error(`unknown option ${argv[i]}`);
  }
  return out;
}

const selected = (opts) => CASES.filter((c) => !opts.only || opts.only.has(c.id));
const branch = (slug) => PREFIX + slug;

function withWorktree(ref, fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fp-scenario-'));
  git(['worktree', 'add', '--detach', dir, ref]);
  try {
    return fn(dir);
  } finally {
    git(['worktree', 'remove', '--force', dir]);
  }
}

// Scenarios run in one worktree next to the repo, kept between runs, with
// its own real .venv folders and node_modules, as a person's checkout has
// them. (Links to another checkout's .venv change what firescale can see on
// the base commit: see firescale issue #125.)
const RUNNER = path.join(path.dirname(ROOT), `${path.basename(ROOT)}-scenarios`);

function ensureRunner() {
  if (!existsSync(RUNNER)) {
    git(['worktree', 'prune']); // a runner folder deleted by hand stays registered until pruned
    git(['worktree', 'add', '--detach', RUNNER, 'origin/main']);
    console.log(`made ${RUNNER}; installing its dependencies once`);
  }
  if (!existsSync(path.join(RUNNER, 'frontend/node_modules'))) sh('npm', ['ci', '--silent'], { cwd: path.join(RUNNER, 'frontend') });
  for (const svc of ['orders_service', 'users_service']) {
    const dir = path.join(RUNNER, 'backend', svc);
    if (!existsSync(path.join(dir, '.venv'))) {
      sh('python3', ['-m', 'venv', '.venv'], { cwd: dir });
      sh('.venv/bin/python', ['-m', 'pip', 'install', '-q', '-r', 'requirements-dev.txt'], { cwd: dir });
    }
  }
}

/** Checks out `ref` in the runner and gives it a fresh .env. Ignored files (.venv, node_modules, .firescale) stay. */
function checkoutRunner(ref) {
  git(['checkout', '-q', '--force', '--detach', ref], { cwd: RUNNER });
  git(['clean', '-fdq'], { cwd: RUNNER });
  const env = path.join(ROOT, '.env');
  writeFileSync(path.join(RUNNER, '.env'), readFileSync(existsSync(env) ? env : path.join(RUNNER, '.env.example')));
}

function commitBranch(ref, slug, message, change) {
  withWorktree(ref, (dir) => {
    change(dir);
    git(['add', '-A'], { cwd: dir });
    git(['commit', '-q', '-m', message], { cwd: dir });
    git(['branch', '-f', branch(slug), 'HEAD'], { cwd: dir });
  });
}

// ---------- commands ----------

function reset(opts = {}) {
  const keep = (name) => !opts.only || selected(opts).some((c) => name === branch(c.slug) || (c.base && name === branch(c.base.slug)));
  for (const pr of JSON.parse(gh(['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,headRefName']))) {
    if (pr.headRefName.startsWith(PREFIX) && keep(pr.headRefName)) {
      gh(['pr', 'close', String(pr.number), '--delete-branch']);
      console.log(`closed #${pr.number} (${pr.headRefName})`);
    }
  }
  git(['fetch', '-q', '--prune', 'origin']);
  const remote = git(['for-each-ref', '--format=%(refname:lstrip=3)', `refs/remotes/origin/${PREFIX}`]).split('\n').filter(Boolean).filter((b) => keep(PREFIX + b.slice(PREFIX.length)));
  if (remote.length) git(['push', '-q', 'origin', '--delete', ...remote]);
  const local = git(['for-each-ref', '--format=%(refname:short)', `refs/heads/${PREFIX}`]).split('\n').filter(Boolean).filter(keep);
  if (local.length) git(['branch', '-q', '-D', ...local]);
  console.log(`deleted ${local.length} local and ${remote.length} remote scenario branches`);
}

function create(opts) {
  reset(opts);
  git(['fetch', '-q', 'origin', 'main']);
  for (const c of selected(opts)) {
    let baseRef = 'origin/main';
    let baseBranch = 'main';
    if (c.base) {
      commitBranch('origin/main', c.base.slug, c.base.message, c.base.change);
      baseRef = baseBranch = branch(c.base.slug);
    }
    commitBranch(baseRef, c.slug, c.title, c.change);
    if (!opts.push) {
      console.log(`made ${branch(c.slug)} (base ${baseBranch})`);
      continue;
    }
    const heads = c.base ? [branch(c.base.slug), branch(c.slug)] : [branch(c.slug)];
    git(['push', '-q', '-f', 'origin', ...heads.map((h) => `${h}:${h}`)]);
    const url = gh(['pr', 'create', '--base', baseBranch, '--head', branch(c.slug), '--title', c.title, '--body', `Made by scripts/scenario.mjs. What firescale should say: SCENARIOS.md, case ${c.id}. Do not merge.`]);
    console.log(`${url} (base ${baseBranch})`);
  }
}

/** `npx --yes firescale@<version>`, with the version from `dir`'s .firescale-version. */
function versionedFscale(dir) {
  const version = readFileSync(path.join(dir, '.firescale-version'), 'utf8').trim();
  if (!/^[A-Za-z0-9._-]+$/.test(version)) throw new Error(`.firescale-version must hold an npm version or dist-tag, not "${version}"`);
  return `npx --yes firescale@${version}`;
}

function runFscale(fscale, dir, args) {
  fscale ??= versionedFscale(dir);
  const started = Date.now();
  const r = spawnSync(`${fscale} ${args}`, { cwd: dir, shell: true, encoding: 'utf8' });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  return `$ fscale ${args}\n(exit ${r.status}, ${seconds}s)\n${r.stdout}${r.stderr}\n`;
}

function local(opts) {
  mkdirSync(path.join(RESULTS, 'local'), { recursive: true });
  git(['fetch', '-q', 'origin']);
  ensureRunner();
  for (const c of selected(opts)) {
    const base = c.base ? branch(c.base.slug) : 'origin/main';
    checkoutRunner(branch(c.slug));
    let text = runFscale(opts.fscale, RUNNER, `verify --affected --base ${base} --no-progress`);
    if (c.flakyRepeats) {
      // It fails about 1 run in 3: run again, without the cache, until
      // firescale has had a failure to judge, at most this many times.
      for (let i = 1; i < c.flakyRepeats && !/flaky|FAILED/.test(text.split('\n')[2] ?? ''); i++) {
        text = runFscale(opts.fscale, RUNNER, `verify --affected --base ${base} --no-progress --no-cache`) + text;
      }
    }
    if (c.slug === '04-tamper') text += runFscale(opts.fscale, RUNNER, `tamper --base ${base}`);
    if (c.localEnvCheck) {
      text += '--- .env check: verify, verify again (all cached), change .env, verify (must miss) ---\n';
      text += runFscale(opts.fscale, RUNNER, 'verify --no-progress');
      text += runFscale(opts.fscale, RUNNER, 'verify --no-progress');
      writeFileSync(path.join(RUNNER, '.env'), readFileSync(path.join(RUNNER, '.env'), 'utf8') + 'ORDER_LIMIT=99\n');
      text += runFscale(opts.fscale, RUNNER, 'verify --no-progress');
    }
    writeFileSync(path.join(RESULTS, 'local', `${c.slug}.txt`), text);
    console.log(`${c.slug}: ${text.split('\n').find((l) => l.startsWith('verify:')) ?? text.split('\n')[1]}`);
  }
}

function ci(opts) {
  mkdirSync(path.join(RESULTS, 'ci'), { recursive: true });
  const prs = JSON.parse(gh(['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,headRefName']));
  for (const c of selected(opts)) {
    const pr = prs.find((p) => p.headRefName === branch(c.slug));
    if (!pr) {
      console.log(`${c.slug}: no open pull request`);
      continue;
    }
    const { headRefOid: sha, createdAt } = JSON.parse(gh(['pr', 'view', String(pr.number), '--json', 'headRefOid,createdAt']));
    // Runs of this head: CI's are on the head commit; the tamper guard's
    // (pull_request_target) are on the base commit, so they are found by branch.
    const findRuns = () =>
      JSON.parse(gh(['run', 'list', '--branch', branch(c.slug), '--limit', '20', '--json', 'databaseId,workflowName,conclusion,status,headSha,event,createdAt']))
        // A run older than the pull request belongs to an earlier one of the same branch name.
        .filter((r) => r.createdAt >= createdAt)
        .filter((r) => r.headSha === sha || r.event === 'pull_request_target')
        .filter((r, i, all) => all.findIndex((o) => o.workflowName === r.workflowName) === i);
    let runs = findRuns();
    for (let i = 0; runs.length === 0 && i < 40; i++) {
      spawnSync('sleep', ['3']);
      runs = findRuns();
    }
    // One blocking wait per run that has not ended.
    for (const run of runs.filter((r) => r.status !== 'completed')) {
      spawnSync('gh', ['run', 'watch', String(run.databaseId)], { cwd: ROOT, stdio: 'ignore' });
    }
    runs = findRuns();
    const checks = spawnSync('gh', ['pr', 'checks', String(pr.number)], { cwd: ROOT, encoding: 'utf8' }).stdout;
    let text = `PR #${pr.number}\n${checks}\n`;
    for (const run of runs) {
      const log = spawnSync('gh', ['run', 'view', String(run.databaseId), '--log'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).stdout;
      const lines = log
        .split('\n')
        .filter((l) => /fscale|firescale/.test(l.split('\t')[1] ?? ''))
        .map((l) => l.split('\t').slice(2).join('\t').replace(/^\S+Z /, ''))
        .filter((l) => !/^##\[(group|endgroup)\]|^\s*(shell|env):|^\s+[A-Za-z0-9_]+: \//.test(l));
      text += `--- ${run.workflowName} (${run.conclusion}) ---\n${lines.join('\n')}\n`;
    }
    writeFileSync(path.join(RESULTS, 'ci', `${c.slug}.txt`), text);
    console.log(`${c.slug}: #${pr.number} ${runs.map((r) => `${r.workflowName}=${r.conclusion}`).join(' ')}`);
  }
}

const opts = parseArgs(process.argv.slice(2));
const commands = {
  create,
  local,
  ci,
  reset: () => reset(opts),
  list: () => CASES.forEach((c) => console.log(`${c.id}  ${branch(c.slug)}${c.base ? ` (base ${branch(c.base.slug)})` : ''}  ${c.title}`)),
};
if (!commands[opts.cmd]) {
  console.error('usage: node scripts/scenario.mjs create|local|ci|reset|list [--only 1,4] [--no-push] [--fscale "<command>"]');
  process.exit(2);
}
commands[opts.cmd](opts);
