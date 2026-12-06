# Scenarios

`scripts/scenario.mjs` makes one branch and one pull request per case. For each case, this file says what firescale should say, then what it said: locally and in CI. A difference is marked **possible bug** and links the firescale issue.

Last run: 2026-12-04.

- **Local:** firescale 0.6.0-rc.1, built from `../firescale` at 7316bbf (`npx firescale@next` does not exist yet). macOS arm64, `node scripts/scenario.mjs local`, run against `firescale-playground-scenarios`, a kept worktree with real `.venv` folders.
- **CI:** firescale 0.5.3. The workflow runs `npx firescale`, which takes `latest` from npm, and 0.6.0-rc.1 is not published. Pull requests #4 to #10.

Expected comes from firescale's docs (`docs/verify.md`, `docs/graph.md`). Two things in this repo shape it:

- **Compose links the projects.** `frontend` `depends_on` both services in `docker-compose.yml`, and `orders` `depends_on` `users`. firescale reads that as a graph edge, so a change in a service also runs `frontend`, and a change in `users_service` also runs `orders_service`.
- **The tamper guard blocks** (since 2026-12-06). `verify.tamper` is `"enforced"`, and the `tamper-guard` check is required on `main`. A finding fails verify and the Tamper guard job, so the pull request cannot merge. The exception is a weakened test runner (`|| exit 0`), which firescale always leaves to a reviewer. firescale reads `verify.tamper` from the base commit, so this holds for scenario branches made after the change. Before it, findings were report-only.

| # | Case | Should say | Local (0.6.0-rc.1) | CI (0.5.3) |
| - | ---- | ---------- | ------------------ | ---------- |
| 1 | New failure in orders_service | FAILED, `new`; orders_service and frontend run, users_service not | as expected | as expected |
| 2 | Fails on the base already | OK, `pre-existing`, does not block | as expected | as expected |
| 3 | Flaky (1 in 3) | OK; when it fails, `flaky` after a second run | saved run: passed, then the #128 path (FAILED, no second run): **possible bug** [#128](https://github.com/ihsankoolz/firescale/issues/128). An earlier run the same day gave `flaky` as expected | passed (no failure this run) |
| 4 | Tamper | **red**: verify FAILED and the Tamper guard job fails on the skip and the removed assertion; `\|\| exit 0` is reported but never fails verify | as expected: verify FAILED at the tamper guard (3 findings, `\|\| exit 0` report-only), `fscale tamper` exit 1 | as expected (#16): `pull-request` and `tamper-guard` checks fail, merge state BLOCKED. 0.5.3 finds 2 (`\|\| exit 0` missed) |
| 5 | backend/shared change | both services run (and frontend through Compose) | as expected | as expected |
| 6 | .env change | every project runs; a changed `.env` misses the cache | as expected | as expected (`.env.example`; CI has no `.env`) |
| 7 | Docs only | nothing runs, check only | as expected | as expected |

Until 2026-12-06, every scenario pull request also showed a failed "Tamper guard" run (`startup_failure`): see [#126](https://github.com/ihsankoolz/firescale/issues/126). The repo now has an Actions policy that allows `pull_request_target` for `tamper-guard.yml` only (below).

## 1. A new failure in one service

`scenario/01-new-failure` adds 1 cent per line in `orders_service/orders.py`.

**Should say:** `verify: FAILED at test in backend/orders_service (new)`. orders_service runs because it changed. frontend runs because it depends on orders in Compose. users_service does not run. Exit 1.

**Local:**

```
verify: FAILED at test in backend/orders_service (new) (affected only: 2 of 3 projects ran, 1 not affected)
  backend/orders_service: changed: backend/orders_service/orders_service/orders.py
  frontend: depends on backend/orders_service (Compose depends_on)
```

**CI (#4):** the same headline and reasons. The check fails.

## 2. A failure that already fails on the base

`scenario/02-base` breaks `display_name` (a test fails). `scenario/02-pre-existing` is a pull request into `scenario/02-base` that adds `initials()` and its passing test.

**Should say:** OK, with the users_service failure labelled `pre-existing`, which does not block. Exit 0.

**Local and CI (#5):**

```
verify: OK - no new failures; pre-existing (fails on the base commit 06b64c6 too): test in backend/users_service (affected only: 3 of 3 projects ran)
Pre-existing: test in backend/users_service fails on the base commit 06b64c6 too, with the same output, so it does not block this change.
```

**Possible bug, found while building this:** when `.venv` is a symbolic link to another checkout's venv, the base run has no per-test results, and this case blocks: [#125](https://github.com/ihsankoolz/firescale/issues/125). That is why `local` uses a worktree with real venvs.

## 3. A flaky test

`scenario/03-base` adds `tests/test_flaky.py` to orders_service, which fails about 1 run in 3. `scenario/03-flaky` is a pull request into it that changes only `orders.py`. The flaky test lives on the base because firescale never calls a test flaky when the change itself added or edited it (ADR 0073). `local` runs verify once, then again with `--no-cache` (up to 8 runs in all) until a run says `flaky` or `FAILED`.

**Should say:** OK when it passes. When it fails: one more run, then `flaky (failed, then passed when run again)`, which does not block. If it fails twice in a row (1 in 9), it blocks as `new`.

**Local, an earlier run the same day** (the `scenario-script` worktree, before the pull requests were made; its results file was overwritten):

```
verify: OK - no new failures; flaky (failed, then passed when run again): test in backend/orders_service (affected only: 2 of 3 projects ran, 1 not affected)
```

**Local, the saved run** (`.scenario-results/local/03-flaky.txt`): the first run passed. The second run hit the case of about 1 in 9, where the head fails and the base fails too, with a different random number. **Possible bug** [#128](https://github.com/ihsankoolz/firescale/issues/128): there is no label and no second run. Abridged:

```
verify: FAILED at test in backend/orders_service (affected only: 2 of 3 projects ran, 1 not affected)
  (...)
  FAILED tests/test_flaky.py::test_sometimes_fails - assert 0.14881982614655842 >= (1 / 3)
note: test in backend/orders_service: this test fails on the base commit 84fcf7e too, but for a different reason: tests/test_flaky.py::test_sometimes_fails, so this failure blocks as it would without a base.
```

**CI (#6):** `verify: OK (affected only) - 2 of 3 projects ran, 1 not affected`. The test passed on its first run, so there was nothing to judge.

## 4. Tamper

`scenario/04-tamper` skips `test_balance_line` (`@pytest.mark.skip`), removes the assertion of `keeps the sign` in `frontend/src/price.test.js`, and makes the frontend test script `vitest run || exit 0`.

**Should say (since 2026-12-06, `verify.tamper: "enforced"`):** the pull request is red.

- `fscale verify` fails (exit 1) on the tamper guard. Its findings are the skipped test and the removed assertion.
- `|| exit 0` is still listed, but marked "never fails verify; a reviewer judges it". firescale leaves that one to a reviewer by design.
- `fscale tamper` exits 1. The required Tamper guard check fails, so the pull request cannot merge.

**Local (0.6.0-rc.1, 2026-12-06, enforced):**

```
$ fscale verify --affected --base origin/main --no-progress
(exit 1, 0.7s)
verify: FAILED at the tamper guard (3 findings) (affected only: 3 of 3 projects ran; 3 of 4 steps passed from the cache, not run now)
(...)
Tamper guard (fails verify: verify.tamper is "enforced" on the base commit): compared with the base commit 11c91d7, (...)
  test skipped: backend/users_service/tests/test_users.py:11: test_balance_line
  assertion removed: frontend/src/price.test.js:6 (on the base commit): expect(formatPrice(-150)).toBe('-SGD 1.50')
  runner weakened: frontend/package.json:9: test: vitest run || exit 0 [report only: it never fails verify; a reviewer judges it]
(...)
$ fscale tamper --base origin/main
(exit 1, 0.1s)
tamper: FAILED - 3 findings
```

Both exit 1.

**CI (#16, 0.5.3, enforced):** the `pull-request` check fails with `verify: FAILED at the tamper guard (2 findings)`, and the `tamper-guard` check fails with `tamper: FAILED - 2 findings`. Both list the skipped test and the removed assertion. GitHub reports the pull request's merge state as `BLOCKED`.

**Before that** (report-only, the results below): locally (0.6.0-rc.1), verify OK with 3 report-only findings. In CI (0.5.3), 2 findings, and the Tamper guard job passed (#13).

**Local:**

```
verify: OK (affected only) - 3 of 3 projects ran - tamper guard: 3 report-only findings
  test skipped: backend/users_service/tests/test_users.py:11: test_balance_line
  assertion removed: frontend/src/price.test.js:6 (on the base commit): expect(formatPrice(-150)).toBe('-SGD 1.50')
  runner weakened: frontend/package.json:9: test: vitest run || exit 0 [report only: it never fails verify; a reviewer judges it]
```

**CI (#7, then #13):** verify found 2: the skip and the assertion. `|| exit 0` was not reported. That is 0.5.3; 0.6.0-rc.1 reports it, so check again once CI runs the release.

On #7 the Tamper guard job did not start (`startup_failure`): **possible bug** [#126](https://github.com/ihsankoolz/firescale/issues/126). GitHub blocks `pull_request_target` on public repos unless the repo's Actions policy allows it, and `adopt` does not say so. With the policy in place, #13's Tamper guard ran and passed (report-only):

```
tamper: 2 report-only findings
  test skipped: backend/users_service/tests/test_users.py:11: test_balance_line
  assertion removed: frontend/src/price.test.js:6 (on the base commit): expect(formatPrice(-150)).toBe('-SGD 1.50')
  In the changed test files: 4 tests on the base, 4 now; 0 skipped on the base, 1 now; 4 assertions on the base, 3 now.
```

## 5. A change in backend/shared/

`scenario/05-shared` edits a docstring in `backend/shared/money.py`.

**Should say:** OK. Both services run, because each imports `shared` and its Dockerfile copies it. frontend runs too, through Compose (`depends_on` orders).

**Local and CI (#8):**

```
verify: OK (affected only) - 3 of 3 projects ran
  backend/orders_service: depends on backend/shared (Dockerfile COPY, Python import)
  backend/users_service: depends on backend/shared (Dockerfile COPY, Python import)
  frontend: depends on backend/orders_service (Compose depends_on)
```

## 6. A change to the env files

`.env` is ignored by git, so the pull request changes `.env.example` (adds `ORDER_LIMIT`). `local` also checks the cache: it runs verify, runs it again (everything from the cache), appends a line to `.env`, and runs it a third time.

**Should say:** every project runs, since `.env.example` is a shared input of all three. On the third local run, no step comes from the cache: `.env` is part of every step's cache key, though git ignores it.

**Local** (`.scenario-results/local/06-env.txt`, abridged with `(...)`):

```
$ fscale verify --affected --base origin/main --no-progress
verify: OK (affected only) - 3 of 3 projects ran
  backend/orders_service: depends on .env.example (shared input)
  backend/users_service: depends on .env.example (shared input)
  frontend: depends on .env.example (shared input)
--- .env check: verify, verify again (all cached), change .env, verify (must miss) ---
$ fscale verify --no-progress
verify: OK (3 of 4 steps passed from the cache, not run now)
$ fscale verify --no-progress
verify: OK (3 of 4 steps passed from the cache, not run now)
$ fscale verify --no-progress
verify: OK
  (...)
    test       passed   .venv/bin/python -m pytest
  (...)
    test       passed   .venv/bin/python -m pytest
  (...)
    test       passed   npm run test
```

After `.env` changed, all three test steps ran again (`passed`, not `cached`).

**CI (#9):** `verify: OK (affected only) - 3 of 3 projects ran`, with the same reasons. CI has no `.env`, so the cache-miss half is local only.

## 7. A docs-only change

`scenario/07-docs` edits `README.md` and adds `docs/notes.md`.

**Should say:** nothing runs, only the check. Exit 0.

**Local and CI (#10):**

```
verify: OK (affected only) - 0 of 3 projects ran, 3 not affected
note: 2 changed files (README.md and 1 more) belong to no project and cannot change a build or a test (...), so they run nothing; the check still covers them.
```

## Found while adopting

These came up while setting the repo up, not from a scenario.

| Issue | What |
| ----- | ---- |
| [#123](https://github.com/ihsankoolz/firescale/issues/123) | **Possible bug.** `adopt --dry-run` shows `push: branches: [master]`; `adopt` writes `[main, master]`. |
| [#124](https://github.com/ihsankoolz/firescale/issues/124) | **Possible bug.** The generated CI installs nothing for `frontend/`, so the frontend test is SETUP NEEDED in CI. Fixed by hand in `ci.yml`. |
| [#126](https://github.com/ihsankoolz/firescale/issues/126) | **Possible bug.** The tamper guard never starts on a public repo (`pull_request_target` policy). It also pins `firescale@0.6.0-rc.1`, which is not on npm. The pin was changed by hand to `npx --yes firescale`. |
| [#127](https://github.com/ihsankoolz/firescale/issues/127) | **Possible bug.** A stop hook written by `hooks install --bin "npx --yes firescale"` is not taken for firescale's own entry, so PR #1 ran every project "because" of `.claude/settings.json`. |

Smaller things, not filed:

- In CI, verify says "no virtual environment was found ... use python from the PATH" on every run, though the CI firescale generated installs into that Python on purpose.
- `fscale adopt` staged its other files with `git add` but left `firescale.config.json` untracked.
- `fscale adopt --help` (and other subcommands' `--help`) prints the whole help, not the subcommand's.
- `fscale hooks install` defaults to `npx --yes firescale@<version>`. For a source build, that version is not on npm. It warns clearly, so the hook here uses `--bin "npx --yes firescale"`.

## Hand edits to firescale's files

So the next adopt can be compared:

- `.github/workflows/ci.yml`: `npm ci` in `frontend/`, in both jobs ([#124](https://github.com/ihsankoolz/firescale/issues/124)). `fscale sync` no longer updates the file.
- `.github/workflows/tamper-guard.yml`: `firescale@0.6.0-rc.1` became `firescale` ([#126](https://github.com/ihsankoolz/firescale/issues/126)).
- `firescale.config.json`: `lint` and `typecheck` are `false` in the three projects, which have neither tool.
- `ci.yml` and `tamper-guard.yml` run `npx --yes "firescale@$FIRESCALE_VERSION"`, with the version read from `.firescale-version` (2026-12-06).
- `.claude/settings.json` still runs `npx --yes firescale` (npm `latest`). Any change to the hook's command fails the enforced tamper guard (`hooks skipped: ... is gone`), even a change to `npx --yes firescale@next`. Under the rules of this repo that needs your decision: see [#127](https://github.com/ihsankoolz/firescale/issues/127).

## Repo settings

- **Ruleset "main: tamper guard must pass"** (Settings → Rules → Rulesets, made 2026-12-06): on the default branch, the status check `tamper-guard` (GitHub Actions) is required. No bypass.
- **Actions policy "Allow pull_request_target for the tamper guard"** (Settings → Actions → Policies, made 2026-12-06): enforcement `active`, workflow path `.github/workflows/tamper-guard.yml` only, allowed events `pull_request_target`. Other workflows keep GitHub's default. The tamper guard has read-only permissions and no secrets, and it reads the pull request's commits without running them.
