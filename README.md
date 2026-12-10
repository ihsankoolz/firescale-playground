# firescale playground

<!-- scenario 7: a docs-only change -->

A small repo shaped like a group project, for testing [firescale](https://github.com/ihsankoolz/firescale) releases without touching a real project.

- `frontend/`: Vite + React, tested with Vitest.
- `backend/orders_service/`, `backend/users_service/`: two Python services, tested with pytest.
- `backend/shared/`: Python code both services import.
- `docker-compose.yml` and `.env.example`: how the services would run together. No test needs Docker.

## Install

```bash
cp .env.example .env
(cd frontend && npm ci)
for s in orders users; do (cd backend/${s}_service && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt); done
```

## Usage

```bash
npx firescale verify
```

The whole suite takes about a second.

## Testing a new firescale release

Seven scenarios, from a new failure to a docs-only change, each with its own branch and pull request. [SCENARIOS.md](SCENARIOS.md) says what firescale should say for each, and what it said last time.

### Pick the firescale version

`.firescale-version` holds the one version that CI, the tamper guard and `scenario.mjs local` run: an npm version or dist-tag. It is `latest` by default. To test the pre-release, change it to `next` on `main`, through a pull request. Scenario branches are made from `main`, and the tamper guard reads `main`'s copy.

```bash
git fetch origin && git switch -c firescale-next origin/main
echo next > .firescale-version
git commit -am "Test firescale@next" && git push -u origin firescale-next
gh pr create --fill                 # merge it when its checks are green
```

Put `latest` back the same way when you are done. The Claude Code stop hook in `.claude/settings.json` does not follow this file yet: it runs `npx --yes firescale`, which is npm's `latest`. See SCENARIOS.md, "Hand edits".

### Run the scenarios

```bash
git switch main && git pull
node scripts/scenario.mjs create   # closes the old scenario PRs, makes all seven again from main
node scripts/scenario.mjs local    # runs firescale@<.firescale-version> on each branch
node scripts/scenario.mjs ci       # waits for each PR's CI and saves what it said
```

Then compare `.scenario-results/local/` and `.scenario-results/ci/` with SCENARIOS.md, and update it.

- To test a build of `../firescale` locally, build it with `cargo build --release -p firescale-cli` in `../firescale`, then run `FSCALE=../firescale/target/release/fscale node scripts/scenario.mjs local`. CI always runs what `.firescale-version` names on npm.
- `local` runs in `../firescale-playground-scenarios`, a worktree it makes once with its own `.venv` folders and `node_modules`. To start clean, run `git worktree remove --force ../firescale-playground-scenarios`.
- `--only 1,4` limits any command to those cases. `node scripts/scenario.mjs reset` closes the scenario pull requests and deletes their branches.
- Scenario 4 (tamper) is red by design: the tamper guard is enforced and required on `main`.
