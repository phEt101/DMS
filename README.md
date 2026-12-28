# Boswell DMS

Document management system using React/Vite, Node.js/Express and MySQL. Apache serves
the frontend and proxies `/api` to the Node.js process.

## Frontend structure

The React frontend is organized by feature. Each feature owns its page,
components, and API services, while reusable infrastructure stays at the root of
`src`.

```text
src/
├── features/
│   ├── dashboard/
│   │   ├── components/
│   │   ├── services/dashboardService.ts
│   │   └── page.tsx
│   ├── projects/
│   │   ├── components/
│   │   ├── services/projectsService.ts
│   │   └── page.tsx
│   ├── report/
│   ├── trash/
│   └── settings/
│       ├── activity/
│       └── user/
├── services/api.ts
├── routes/
├── layout/
├── hooks/
├── locales/
└── utils/
```

`src/services/api.ts` is the shared HTTP client. Feature-specific requests must
remain inside their feature's `services` directory.

## Backend structure

The Express backend is organized by feature. Each feature owns its routes,
controller, and repository. Shared configuration and middleware remain directly
under `server/src`.

```text
server/
├── src/
│   ├── features/
│   │   ├── activity/
│   │   │   ├── routes/
│   │   │   │   └── activity.routes.ts
│   │   │   ├── controllers/
│   │   │   │   └── activity.controller.ts
│   │   │   └── repositories/
│   │   │       └── activity.repository.ts
│   │   ├── dashboard/
│   │   ├── projects/
│   │   ├── health/
│   │   ├── reports/
│   │   ├── users/
│   │   └── index.ts
│   ├── config/
│   ├── middleware/
│   ├── app.ts
│   └── server.ts
├── database/
│   ├── factories/
│   ├── migrations/
│   └── seeders/
├── scripts/
└── tsconfig.json
```

`server/src/features/index.ts` registers every backend feature under `/boswell-api/v1`. Request
handling follows this flow:

```text
feature route → feature controller → feature repository → MySQL
```

- Routes define HTTP methods and paths.
- Controllers validate requests and create HTTP responses.
- Repositories contain database queries.
- Cross-feature configuration and middleware stay outside individual features.

## Development

Run MySQL and phpMyAdmin in Docker, then run React and Express locally for hot
reload. Create the local API environment once:

```bash
cd /Users/support/Public/Project_web/shared-infrastructure
docker compose up -d

cd /Users/support/Public/Project_web/DMS
npm install
npm --prefix server install
cp server/.env.example server/.env
```

Start the frontend and API in separate terminals:

```bash
# Terminal 1: Vite at http://127.0.0.1:5137
npm run dev

# Terminal 2: Express at http://127.0.0.1:3000
npm run server:dev
```

Vite proxies `/api/*` to Express. Express connects to the shared Docker MySQL
through `127.0.0.1:3307`, so local development and Docker use the same data.
The API is written in TypeScript with strict type checking. Run
`npm --prefix server run typecheck` before committing backend changes.

### Sharing on the same Wi-Fi

Bind Vite to all interfaces, then open the printed LAN address from other devices:

```bash
npm run dev:lan        # http://<lan-ip>:5137
```

For a group demo prefer the compiled bundle (one hashed file instead of hundreds
of dev modules, which is much lighter when many clients load it at once):

```bash
npm run share:lan      # build, then serve preview on http://<lan-ip>:4173
```

Express can stay on loopback because Vite proxies `/boswell-api` and `/api`.
The login limiter counts only failed attempts, keyed per IP + email
(`LOGIN_RATE_LIMIT_MAX_FAILURES`, `LOGIN_RATE_LIMIT_WINDOW_MINUTES`), so a group
can sign in at the same time without locking each other out. Behind Apache or a
tunnel set `TRUST_PROXY` to the number of proxy hops (Docker Compose defaults to
1) so each client keeps its own address.

## Docker environment

Docker Compose simulates the DMS application topology. Shared MySQL 5.6 and
phpMyAdmin are managed separately in `/Users/support/Public/Project_web/shared-infrastructure`:

```text
Browser
  └── localhost:8090 (Apache + React)
        └── /api/* → api:3000 (Express, internal)
                        └── shared-mysql:3306 (shared MySQL, internal)

localhost:8081 → shared phpMyAdmin (shared-infrastructure)
localhost:3307 → shared MySQL (shared-infrastructure)
```

Start shared infrastructure first, then create the local Docker environment file
and start DMS:

```bash
cd /Users/support/Public/Project_web/shared-infrastructure
docker compose up -d

cd /Users/support/Public/Project_web/DMS
cp .env.example .env
npm run docker:up
```

Open:

- DMS application: `http://localhost:8090`
- DMS API health through Apache: `http://localhost:8090/api/v1/health`
- phpMyAdmin: `http://localhost:8081`

The API applies pending migrations and then starts Express. Shared infrastructure
uses the `shared-mysql-data` volume and does not use the XAMPP database at
`127.0.0.1:3306`. Host port `3307` is used to avoid that port.
The MySQL service uses the existing `mysql:5.6` AMD64 image through Docker's
platform emulation. Database migrations therefore avoid data types introduced
after MySQL 5.6, such as native `JSON`.

The shared container creates two isolated databases while both applications use
the same credentials from `.env`:

```text
shared-mysql (MySQL 5.6)
├── boswell_dms
└── personal_loan
```

Both application Compose projects join the external network named
`shared-database`. Start shared infrastructure first, then either application.

Useful commands:

```bash
npm run docker:logs
npm run docker:down
docker compose ps
```

`docker:down` now stops only DMS Web/API and does not stop MySQL or phpMyAdmin.
Manage those services from `/Users/support/Public/Project_web/shared-infrastructure`.

## API and database

```bash
docker compose run --rm api npm run db:migrate
docker compose run --rm api npm run db:seed
```

The migration files live in `server/database/migrations`. The runner creates the `boswell_dms` database when needed, then creates
`users`, `departments`, `roles`, `permissions`, `role_permissions`,
`project_types`, `projects`, `pm_projects`, `pm_equipment`,
`pm_equipment_work_details`, `pm_equipment_uploads`, `activity_logs`, and
`schema_migrations`. Docker injects the MySQL connection from the root `.env`; never commit that
file. SQL and TypeScript seeders belong in `server/database/seeders`, while development/test
factories belong in `server/database/factories`. The API is mounted under `/boswell-api/v1`, with `GET /boswell-api/v1/health` available for
a database health check.

The announcements feature is available to every department. HR and admins can
publish company-wide news, policy, annual, or monthly notices, attach images or
documents, and save drafts; image previews appear directly in the announcement
feed, while employees can read notices and open their attachments. New and unread
announcements also appear in the topbar notification menu.
Its migration creates the announcements, attachment, and read-receipt tables and
grants the announcement module to departments.

### Realtime topbar notifications

The backend exposes `GET /boswell-api/v1/realtime/notifications` as a
cookie-authenticated Server-Sent Events stream. Events contain only a
`notifications-changed` signal; the topbar fetches employee requests, tax
certificate notifications, announcements, and unread counts through their
existing company-scoped APIs. No notification data or database schema is added
to the event stream.

The stream reconnects after network or server restarts. The client refreshes on
reconnect and when returning online or to a visible tab. It also polls every
30 seconds while the stream is unavailable and performs a two-minute
reconciliation while connected. The latter covers missed in-memory events,
including when Passenger routes a stream and a write to different processes.

Realtime event delivery is in-process and best-effort; MySQL-backed APIs remain
the source of truth. For cPanel/CloudLinux Passenger, verify that SSE responses
are not buffered, proxy idle timeouts exceed the 25-second heartbeat, and the
account permits the required concurrent connections. Multiple app processes do
not share an event bus, so the reconciliation interval is required unless a
shared message broker is introduced. No broker or database migration is needed
for the current deployment.

For production, build the frontend with `npm run build`, adjust the paths and
hostname in `config/apache/boswell-dms.conf`, enable Apache's `proxy`,
`proxy_http`, and `rewrite` modules, and run the API with a process supervisor.
