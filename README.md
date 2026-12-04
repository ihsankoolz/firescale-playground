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
