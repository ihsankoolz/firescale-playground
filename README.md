# firescale playground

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

```bash
git pull
node scripts/scenario.mjs create   # closes the old scenario PRs, makes all seven again from main
node scripts/scenario.mjs local    # runs npx firescale@next on each branch
node scripts/scenario.mjs ci       # waits for each PR's CI and saves what it said
```

Then compare `.scenario-results/local/` and `.scenario-results/ci/` with SCENARIOS.md, and update it.

- To test a build of `../firescale` instead of `@next`, build it with `cargo build --release -p firescale-cli` in `../firescale`, then run `FSCALE=../firescale/target/release/fscale node scripts/scenario.mjs local`.
- CI runs `npx firescale`, which is npm's `latest`. A release shows up in CI only once it is `latest`.
- `local` runs in `../firescale-playground-scenarios`, a worktree it makes once with its own `.venv` folders and `node_modules`. To start clean, run `git worktree remove --force ../firescale-playground-scenarios`.
- `--only 1,4` limits any command to those cases. `node scripts/scenario.mjs reset` closes the scenario pull requests and deletes their branches.
