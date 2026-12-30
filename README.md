# Kovimera — Server

Phase 1 API for **Kovimera** (*LEARN · PROVE · RISE*). The entire backend is
one JavaScript file: [`index.js`](./index.js) (Express, ESM, no TypeScript,
no split files). Product name/tagline live in the `CONFIG` object at the top
of that file, so renaming is a one-place change.

## Run it

```bash
npm install
npm run dev     # node --watch index.js
# or: npm start
```

Default port: `5000` (override with `PORT`). Health check:
`GET http://localhost:5000/api/health`

## Demo mode (keyless, default)

With **no `MONGODB_URI`** set, the server runs in DEMO MODE: full in-memory
seed data (users, posts, comments, notifications, 24-concept curriculum),
reset on restart. The console prints DEMO MODE clearly on boot.

Demo accounts:

| Role    | Email                | Password   |
| ------- | -------------------- | ---------- |
| Learner | `demo@kovimera.app`  | `demo1234` |
| Admin   | `admin@kovimera.app` | `admin1234` |

`POST /api/auth/demo` logs straight into the demo learner (Maya Chen).

## MongoDB mode

Set `MONGODB_URI` (see `.env.example`) and the same code persists to MongoDB
via the native `mongodb` driver. Collections (`users`, `posts`, `comments`,
`notifications`) mirror the in-memory shapes; an empty database is seeded
with the same demo content on first boot. Routes behave identically in both
modes.

Environment variables (all optional):

| Variable      | Purpose                                                        |
| ------------- | -------------------------------------------------------------- |
| `PORT`        | Listen port (default `5000`)                                   |
| `CLIENT_URL`  | Extra allowed CORS origin(s), comma-separated. Localhost any port is always allowed. |
| `JWT_SECRET`  | Secret for signing auth tokens (set a long random value in production) |
| `MONGODB_URI` | Enables MongoDB mode; unset = demo mode                        |

## API summary

Auth: `POST /api/auth/register|login|demo`, `GET /api/auth/me`
Users: `PATCH /api/users/me`, `GET /api/users/:username`,
`POST /api/users/:username/follow`
Feed/posts: `GET /api/feed`, `POST /api/posts`, `GET /api/posts/:id`,
`POST /api/posts/:id/react|save`, `GET|POST /api/posts/:id/comments`
Curriculum: `GET /api/concepts`, `GET /api/concepts/:slug`,
`POST /api/concepts/:slug/complete`
Explore: `GET /api/explore?q=&topic=`
Notifications: `GET /api/notifications`, `POST /api/notifications/read`
Admin: `DELETE /api/admin/posts/:id`, `PATCH /api/admin/users/:id/role`

Errors are always JSON: `{ "error": "..." }` with a sensible status code.
Passwords are bcrypt-hashed; protected routes expect
`Authorization: Bearer <token>`.
