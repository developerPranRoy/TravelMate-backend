# TravelMate-backend

Express + TypeScript + Prisma API for the TravelMate travel and tour booking platform.

## Stack

- Node.js + Express.js + TypeScript
- PostgreSQL 16 + Prisma ORM
- Zod validation
- JWT auth via HttpOnly cookies
- Vitest + Supertest

## Setup

```bash
npm install
cp .env.example .env   # then set DATABASE_URL and JWT secrets
npx prisma generate
npx prisma migrate dev
npm run seed
npm run dev
```

The API listens on `http://localhost:5000` and exposes a health check at `GET /api/health`.

## Environment

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | Secret used to sign access tokens |
| `JWT_ACCESS_EXPIRES_IN` | Token lifetime, e.g. `7d` |
| `CLIENT_ORIGIN` | Allowed frontend origin for CORS |
| `PORT` | Server port (default `5000`) |
| `NODE_ENV` | `development` / `production` |
| `DUFFEL_API_KEY` | Server-side Duffel token. `duffel_test_` tokens return simulated fares; use a live token for live availability and pricing. |
| `DUFFEL_API_URL` | Duffel API URL (default `https://api.duffel.com`) |
| `DUFFEL_API_VERSION` | Duffel API version (default `v2`) |
| `PLACES_SYNC_TOKEN` | Shared secret so a scheduled job can call `POST /api/places/sync` with an `x-sync-token` header instead of an admin login |
| `OVERPASS_URL` | Overpass API endpoint for OpenStreetMap places (default `https://overpass-api.de/api/interpreter`) |
| `NOMINATIM_URL` | Nominatim endpoint used to geocode destinations (default `https://nominatim.openstreetmap.org`) |
| `OSM_USER_AGENT` | Descriptive User-Agent both OSM services require; include a contact address |

When running the API directly, restart the backend after changing its environment. With
Docker Compose, update the project-root `.env` and recreate the backend container:
`docker compose up -d --force-recreate backend`.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start with hot reload |
| `npm run build` | Compile TypeScript |
| `npm start` | Run the compiled server |
| `npm run prisma:migrate` | Create/apply dev migrations |
| `npm run prisma:deploy` | Apply migrations in production |
| `npm run prisma:studio` | Open Prisma Studio |
| `npm run seed` | Seed demo data |
| `npm run places:export -- <file>` | Dump the OSM places in the local DB as JSON |
| `npm test` | Run unit tests |

## Places data

Hotels and attractions come from OpenStreetMap (Overpass + Nominatim), stored as
plain facts with ODbL attribution in the UI. `POST /api/places/sync` refreshes
them, authenticated by an admin token or an `x-sync-token` header.

Some hosts block outbound requests to Overpass. For those, run
`npm run places:export -- places.json` on a machine that can reach it, then push
the snapshot per destination:

```
curl -X POST "$API/api/places/import" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"destinationId":"…","replace":true,"places":[…]}'
```

## Demo accounts (after seeding)

| Role | Email | Password |
|---|---|---|
| Admin | admin@travelmate.com | admin123 |
| Agency | agency@travelmate.com | agency123 |
| Customer | customer@travelmate.com | customer123 |

## Deploying to Render

The production Docker stage (`--target production`, the default) builds TypeScript, applies migrations, seeds demo data (idempotent upserts), then runs the compiled server on `$PORT`.

1. Create a **PostgreSQL** instance and a **Web Service** from this repo (Docker runtime).
2. Set these environment variables on the web service:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Render Postgres internal connection string |
| `JWT_ACCESS_SECRET` | Long random string |
| `JWT_ACCESS_EXPIRES_IN` | e.g. `7d` |
| `CLIENT_ORIGIN` | Frontend origin(s), comma-separated, e.g. `https://your-frontend.onrender.com` |

3. Deploy. Startup runs `prisma migrate deploy` and the seed script before the API starts serving.

In production the auth cookie is `SameSite=None; Secure` so the browser sends it from a different site (frontend and API are separate Render subdomains). `CLIENT_ORIGIN` must list the exact frontend origin, otherwise CORS blocks the browser.

## API

Base path: `/api`

| Module | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Destinations | `GET /destinations`, `GET /destinations/:id`, `POST/PATCH/DELETE /destinations` (Admin) |
| Packages | `GET /packages`, `GET /packages/:id`, `POST/PATCH/DELETE /packages` (Agency/Admin) |
| Bookings | `POST /bookings`, `GET /bookings/me`, `PATCH /bookings/:id/cancel`, `GET /bookings/agency`, `PATCH /bookings/agency/:id/status` |
| Admin | `GET /admin/dashboard`, `GET /admin/users`, `PATCH /admin/agencies/:id/status`, `GET /admin/bookings` |
