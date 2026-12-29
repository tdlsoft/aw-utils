# Ticketing Service (`ticketing-backend`)

Standalone NestJS + PostgreSQL (Sequelize + Umzug) ticketing microservice supporting both **Organization (B2B)** and **Individual (B2C)** tenancy models.

---

## 1. Prerequisites

- **Node.js**: v20+ (v22 LTS recommended)
- **npm**: v10+
- **PostgreSQL**: v14+ running locally or remotely

---

## 2. Installation

```bash
cd "d:\OFFICE WORK\SKJ\Ticketing Module\ticketing-backend"
npm install
```

---

## 3. Environment Setup (`.env`)

Copy `.env.example` to `.env` and update the values for your environment:

```bash
cp .env.example .env
```

| Variable | Description | Example |
| :--- | :--- | :--- |
| `NODE_ENV` | Runtime environment | `development` |
| `PORT` | HTTP server port | `8000` |
| `DATABASE_URL` | PostgreSQL connection string | `postgres://postgres:postgres@localhost:5432/skj_ticketing` |
| `JWT_SECRET` | Secret for signing/verifying JWT tokens | `replace_with_long_random_secret` |
| `LOG_LEVEL` | Logger verbosity | `info` |
| `CORS_ORIGINS` | Comma-separated allowed origins | `http://localhost:3000` |
| `RUN_MIGRATIONS` | Run Umzug DB migrations on startup (`true`/`false`) | `false` |
| `RUN_SEED` | Seed initial data on startup (`true`/`false`) | `false` |
| `SERVICE_API_KEYS` | Optional API keys (`key:tenantId:ORGANIZATION\|INDIVIDUAL`) | `sk_test_123:1:ORGANIZATION` |

> **Tip:** On first run against a fresh database, set `RUN_MIGRATIONS=true` (and optionally `RUN_SEED=true`) in `.env` so tables are created automatically.

---

## 4. Running the Server

### Development Mode (Watch)
```bash
npm run start:dev
```

### Production Build & Start
```bash
npm run build
npm start
```

### Useful URLs (Default `PORT=8000`)
- **Swagger API Docs:** `http://localhost:8000/api/docs`
- **Liveness Probe:** `GET http://localhost:8000/health/live`
- **Readiness Probe (DB Ping):** `GET http://localhost:8000/health/ready`

---

## 5. Authentication

Every `/api/v1/*` endpoint accepts either:
1. **JWT Bearer Token:** `Authorization: Bearer <token>` (signed with `JWT_SECRET`, payload `{ sub, tenantId, roles }`).
2. **Service API Key:** `x-api-key: <key>` configured in `SERVICE_API_KEYS`.

---

## 6. Running Unit & Integration Tests (Jest)

Run the Jest test suite (core functionality + API endpoint tests):

```bash
npm test
```

Run TypeScript type-checking without emitting files:

```bash
npm run typecheck
```

---

## 7. Running the API Simulation Suite

Once the simulation script is added under `scripts/simulate-ticketing.js` (and `simulate` is registered in `package.json`), start the server in one terminal and run the simulation in another:

```bash
# Terminal 1: Start the server
npm run start:dev

# Terminal 2: Run the automated end-to-end simulation
npm run simulate

# Include negative guardrail checks (401/404/400)
npm run simulate:all

# Run the interactive CLI simulator (enter your own values)
npm run simulate:interactive
```

Or run directly with Node:

```bash
node scripts/simulate-ticketing.js
```
