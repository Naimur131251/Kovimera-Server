# Kovimera — Server

Phase 5 API for **Kovimera** (*LEARN · PROVE · RISE*). The entire backend is
one JavaScript file: [`index.js`](./index.js) (Express, ESM, no TypeScript,
no split files). Product name/tagline live in the `CONFIG` object at the top
of that file, so renaming is a one-place change.

Phase 2 adds stories, groups, messages + study buddies, a daily mission,
spaced revision, a mistake notebook, "X vs Y" comparisons, Full-Stack Web
Level 4, a second track (**Python & Data** Level 0), mentors with
endorsements, a weekly challenge, and a profile activity graph.
Phase 3 adds learning reels with quizzes, live sessions (Jitsi rooms), an
AI mentor in hint mode, interview practice, level assessments with
verifiable certificates, a talent directory, and Full-Stack Web Level 5.
Phase 4 adds a weekly leaderboard and optional Web Push reminders.
Phase 5 adds DB-backed technology tracks (HTML first: 28 topics in 8
modules) managed by admins/moderators in a content panel, with the learner
flow Video → Practice → Exam → Cheat Sheet → Revision, module/final
projects, doubts, device sessions and an audit log — on top of all earlier
behaviour, which is preserved.

## Run it

```bash
npm install
npm run dev     # node --watch index.js
# or: npm start
```

Default port: `5000` (override with `PORT`). Health check:
`GET http://localhost:5000/health` (alias: `/api/health`) → includes
`"phase": 5`.

## Demo mode (keyless, default)

With **no `MONGODB_URI`** set, the server runs in DEMO MODE: full in-memory
seed data (users, posts, comments, notifications, stories, groups, messages,
mistakes, mentor requests, reels, live sessions, a mentor chat, interview
history, a demo certificate, 42-concept curriculum across two tracks),
reset on restart. The console prints DEMO MODE clearly on boot.

Demo accounts:

| Role    | Email                | Password   |
| ------- | -------------------- | ---------- |
| Learner | `demo@kovimera.app`  | `demo1234` |
| Admin   | `admin@kovimera.app` | `admin1234` |

`POST /api/auth/demo` logs straight into the demo learner (Maya Chen). The
demo account is seeded so every Phase 2 + 3 page has content immediately:
fresh stories, group memberships, conversations with unread messages, 3 due
revisions, 3 mistakes, 2 mentor endorsements, an 84-day activity history,
8 seeded reels, a live session hosted by Sofia (plus upcoming/ended ones),
a mentor chat mid-hint, completed interview practice, and a verifiable
CSS Layout certificate (`KV-DEMO-CSS-2026` — try `GET /api/verify/KV-DEMO-CSS-2026`).
Seed mentors are `sofia@kovimera.app` / `sofia1234` and
`david@kovimera.app` / `david1234` **locally only** — in production every
fake seed user (Sofia, David, Liam, …) is seeded with a random unusable
password, so the published seed passwords never work on a live deploy. A
pending mentor application from Priya is waiting in the admin queue.

## MongoDB mode

Set `MONGODB_URI` (see `.env.example`) and the same code persists to MongoDB
via the native `mongodb` driver. Collections (`users`, `posts`, `comments`,
`notifications`, `stories`, `groups`, `messages`, `mistakes`,
`mentorRequests`, `reels`, `reelComments`, `liveSessions`, `liveMessages`,
`mentorChats`, `interviewSessions`, `assessments`, `certificates`,
`techTracks`, `techTopics`, `techProjects`, `techProjectSubmissions`,
`techDoubts`, `techExamAttempts`, `auditLog`) mirror
the in-memory shapes; an empty database is seeded with the same demo
content on first boot, and an existing older database is upgraded in place (new collections seeded,
user fields backfilled). Phase 5 technology content is seeded **once**,
only when `techTracks`/`techTopics` are empty — after that, panel edits by
admins/moderators persist and are never overwritten by the seed.
Routes behave identically in both modes.

Environment variables (see [`.env.example`](./.env.example) for the full
annotated list; all optional locally, several required for a real launch):

| Variable      | Purpose                                                        |
| ------------- | -------------------------------------------------------------- |
| `PORT`        | Listen port (default `5000`; Render sets it automatically)     |
| `NODE_ENV`    | `production` on the live host — enables the production guards below |
| `CLIENT_URL`  | Extra allowed CORS origin(s), comma-separated. `https://kovimera.craftdev.workers.dev` and localhost any port are always allowed. |
| `JWT_SECRET`  | Secret for signing auth tokens. **Required in production** (≥16 chars, use 32+ random); the server refuses to boot without it. Dev fallback exists for local only. |
| `MONGODB_URI` | Enables MongoDB mode; unset = demo mode (in-memory, resets)    |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Admin account credentials. Set a real email + strong password in production; env stays authoritative across restarts. |
| `DEMO_EMAIL` / `DEMO_PASSWORD` | Demo learner credentials (defaults `demo@kovimera.app` / `demo1234` locally). |
| `GEMINI_API_KEY` | Optional. Enables the Gemini-backed AI mentor (hint mode); unset = guided rule-based hints |
| `GEMINI_MODEL` | Gemini model name (default `gemini-2.5-flash`)               |
| `CONTENT_TOKEN_SECRET` | Optional. Signs 5-minute cheat-sheet PDF tokens; falls back to `JWT_SECRET` |
| `SESSION_DEVICE_LIMIT` | Optional. Max active devices per account (default `2`, demo exempt) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Optional Web Push keys (Phase 4); unset = push off |

## Deploy (free: Render + MongoDB Atlas)

1. **Atlas**: create a free cluster + database user, then in
   *Network Access* allow `0.0.0.0/0` (Render's free tier has no fixed
   outbound IP). Copy the `mongodb+srv://…/kovimera` connection string.
2. **GitHub**: push this `server/` folder as its own repo (so
   [`render.yaml`](./render.yaml) sits at the repo root; `.gitignore`
   already excludes `node_modules/` and `.env`).
3. **Render**: *New → Blueprint* → pick the repo. It creates the free web
   service (`npm install` / `npm start`, health check `/health`,
   `NODE_ENV=production`, `CLIENT_URL` preset, `JWT_SECRET` auto-generated)
   and prompts for `MONGODB_URI`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`,
   `DEMO_PASSWORD`. Paste them there — never commit real secrets.
4. First boot seeds the empty Atlas database with the demo content;
   check `https://<your-service>.onrender.com/health` → `"mode":"mongo"`.
   Free-tier note: the service sleeps when idle, so the first request
   after a quiet spell takes ~30–60s to wake.

If the server folder stays inside a bigger repo, create the Render Web
Service manually with *Root Directory* = `server` and copy the settings
from `render.yaml`.

### Production security notes

- **Demo account decision**: the one-click demo login
  (`POST /api/auth/demo`) stays public by design so visitors can explore
  instantly — it is a plain learner account with no admin powers.
  `DEMO_PASSWORD` only guards direct email+password login to that account;
  set it anyway. The account to protect is the admin: strong unique
  `ADMIN_PASSWORD`, never shared.
- Fake seed users (Sofia, David, …) get random unusable passwords in
  production; if a database was seeded before this hardening, any seed
  account still holding a known seed password is randomized on boot.
  `ADMIN_*` / `DEMO_PASSWORD` env values are re-synced to the seeded
  admin/demo accounts on every production boot, so rotating them on the
  host + restarting works.
- `NODE_ENV=production` without a strong `JWT_SECRET` fails boot with a
  clear message instead of silently using the dev secret.
- Production without `MONGODB_URI` still boots (demo mode) but logs a
  loud warning: all data resets on restart/sleep-wake. Not a real launch.
- A wrong `MONGODB_URI` fails boot within ~10s with a message pointing at
  the URI/Atlas allowlist (no silent hang).
- Auth endpoints (`login` / `register` / `demo`) are rate-limited per IP:
  30 attempts per 15 minutes → `429` JSON. `trust proxy` is on so the
  limit sees real client IPs behind Render. Security headers (CSP
  `default-src 'none'`, frame `DENY`, `nosniff`, referrer + permissions
  policies, HSTS in production/HTTPS) are set on every response,
  `x-powered-by` is disabled, and auth/exam/cheat-sheet/admin responses are
  `Cache-Control: no-store`. The cheat-sheet PDF route alone relaxes
  framing for the trusted client origin so it can be embedded.
- Phase 5 sessions: every login creates a device session; JWTs carry its
  `sid` and stop working when the session is revoked (logout, device
  limit). Accounts keep at most `SESSION_DEVICE_LIMIT` (default 2) active
  devices; the shared demo account is exempt. Pre-Phase-5 tokens without a
  `sid` remain valid until they expire.

## API summary

Phase 1:

Auth: `POST /api/auth/register|login|demo`, `GET /api/auth/me`
(register accepts an optional `track`: `"Full-Stack Web"` or `"Python & Data"`)
Users: `PATCH /api/users/me`, `GET /api/users/:username` (now includes
`user.activity` — last 84 days — plus top-level `endorsements` and a
`following` boolean), `POST /api/users/:username/follow`
Feed/posts: `GET /api/feed`, `POST /api/posts` (accepts optional
`groupSlug`; posting auto-joins the group, post gains `group: {slug, name} | null`),
`GET /api/posts/:id`, `POST /api/posts/:id/react|save`,
`GET|POST /api/posts/:id/comments`
Curriculum: `GET /api/concepts` (`levels` = Full-Stack Web 0–5,
plus `tracks` grouped by track and a flat `concepts` list; every concept has
`track`, `level`, `status`; unlock is sequential **per track**),
`GET /api/concepts/:slug`, `POST /api/concepts/:slug/complete` (also
schedules spaced revision + completes today's lesson mission)
Explore: `GET /api/explore?q=&topic=` (now also returns `comparisons` and a
full `challenge` payload)
Notifications: `GET /api/notifications` (generates a once-a-day
revision-due notification when reviews are waiting),
`POST /api/notifications/read`
Admin: `DELETE /api/admin/posts/:id`, `PATCH /api/admin/users/:id/role`

Phase 2:

Stories: `GET /api/stories` (unexpired <24h, newest first),
`POST /api/stories {text, bg}`, `POST /api/stories/:id/seen`
Groups: `GET /api/groups`, `POST /api/groups {name, description, emoji}`,
`GET /api/groups/:slug` (group + posts), `POST /api/groups/:slug/join` (toggle)
Messages: `GET /api/conversations`, `GET /api/conversations/:username`
(marks read), `POST /api/conversations/:username {text}`,
`GET /api/study-buddies`
Daily mission: `GET /api/mission`, `POST /api/mission/:taskId/complete`
(tasks: lesson 30xp, revision 20xp, community 15xp, explore 10xp, plus
Phase 3 reel 10xp and interview 15xp; lesson / revision / community / reel /
interview auto-complete from real actions; XP awarded once)
Spaced revision: `GET /api/revision` (due + upcoming; correct index never
revealed), `POST /api/revision/:slug/answer {answerIndex}` (correct advances
stage 1→2→3→4 at +1/+3/+7/+30 days; wrong retries tomorrow and files a
mistake)
Mistake notebook: `GET /api/mistakes`,
`POST /api/mistakes` (quiz mistake `{conceptSlug, question, chosen,
correctAnswer, explanation}` or manual note `{title, note}`),
`PATCH /api/mistakes/:id {mastered}`, `DELETE /api/mistakes/:id`
Compare: `GET /api/compare`, `GET /api/compare/:slug` (React vs Next.js,
SQL vs NoSQL, REST vs GraphQL, JavaScript vs Python)
Mentors: `GET /api/mentors` (mentors + `myRequest`),
`POST /api/mentor/apply {message}` (409 if already mentor/pending),
`GET /api/admin/mentor-requests`,
`POST /api/admin/mentor-requests/:id/approve` (also `/reject`),
`POST /api/users/:username/endorse {text}` (mentor-only)
Challenge: `GET /api/challenge`, `POST /api/challenge/join` (toggle)

Phase 3:

Reels: `GET /api/reels`, `POST /api/reels {title, body, code, conceptSlug,
youtubeUrl}` (YouTube URLs validated + id extracted; non-YouTube rejected),
`POST /api/reels/:id/like|save` (toggles), `GET|POST /api/reels/:id/comments`,
`POST /api/reels/:id/quiz {choice}` (+15xp first correct answer only;
attempting completes today's reel mission task)
Live: `GET /api/live` (live first, then upcoming, ended last),
`POST /api/live {title, topic, description, startsAt, startNow}` (creates a
`https://meet.jit.si/kovimera-<slug>-<rand>` room), `GET /api/live/:id`,
`POST /api/live/:id/join`, `POST /api/live/:id/start|end` (host only),
`GET|POST /api/live/:id/messages` (posting auto-joins)
AI mentor (hint mode — never gives the final answer in chat):
`POST /api/mentor/chat {message, conceptSlug?, chatId?}` →
`{chatId, reply, hintLevel, canShowAnswer, mode}` where mode is `gemini`
when `GEMINI_API_KEY` is set and the call succeeds, else `guided`
(rule-based hints from the matched concept). `GET /api/mentor/chats`,
`GET /api/mentor/chats/:id`, `POST /api/mentor/chats/:id/reveal` (model
answer, only once `hintLevel >= 2`, else 403)
Interview: `GET /api/interview/meta` (36 questions, 6 topics, levels 1–4),
`POST /api/interview/sessions {topic?, level?, count?}` (model answers
withheld), `GET /api/interview/sessions/:id`,
`POST /api/interview/sessions/:id/answer {questionId, answer, selfRating}`
(reveals model answer + key points; score = avg self-rating / 5 × 100 when
complete; weak topics = topic averages ≤ 3), `GET /api/interview/history`
Assessments: `GET /api/assessments` (Levels 0–5, 10 questions, 15 minutes,
pass mark 70, per-level cooldown/best score/verified),
`POST /api/assessments/:level/start` (shuffled questions, correct answers
server-side only; 429 + `cooldownUntil` during a 24h post-fail cooldown),
`POST /api/assessments/attempts/:id/submit {answers, projectTitle,
projectLiveUrl, projectGithubUrl, explain}` (explain ≥ 80 chars, http(s)
URLs, 410 when expired). Passing adds/replaces the verified level skill,
adds the project, issues a certificate and awards +100xp the first time
that skill is verified; failing sets a 24h cooldown.
Certificates: `GET /api/verify/:code` (public proof page payload),
`GET /api/certificates/me`
Talent: `GET /api/talent?q=&skill=&level=&role=` (only learners with at
least one verified skill, admin excluded; `level` = minimum user level)

Phase 4:

Leaderboard: `GET /api/leaderboard?period=week|all` (weekly XP from the
per-day XP log; public fields only, admin excluded)
Push (optional, off without VAPID keys): `GET /api/push/config`,
`POST /api/push/subscribe|unsubscribe|test`,
`POST /api/admin/push/reminders` (admin)

Phase 5 — Technology tracks (HTML first) + content panel:

Content is DB-backed and panel-managed: admins **and moderators** edit
tracks/topics/projects and answer doubts; roles, users, security and the
audit log stay admin-only. The HTML seed (28 topics, 8 modules, 117 exam
questions) fills empty collections once — the first module (4 topics) is
seeded published, the rest draft with structured content ready to edit and
publish. Learners only ever see published topics, and the unlock chain runs
over published topics in order. Cheat-sheet PDFs are generated from the
structured cheat-sheet content (no file-upload storage needed) with a
repeated name/email/date watermark.

Learner flow per topic: **Video → Practice → Exam → Cheat Sheet → Revision**
(exam unlocks only after the video/lesson is complete AND all practice
tasks are done; 15-minute cooldown after a failed exam; +50 XP on first
pass; revision at 1/3/7/30 days; wrong answers auto-save to the Mistake
Notebook; certificate `HTML — Complete Track` when every published topic is
passed and the published final project is approved):

Tracks/topics: `GET /api/tech-tracks` (published only, per-user status),
`GET /api/tech-tracks/html/topics/:slug` (403 locked/draft, never contains
exam answers or cheat-sheet content),
`POST .../topics/:slug/watch {watchedPercent, completed}`,
`POST .../topics/:slug/practice/:taskId/complete {code}` (server-side
checks; `checkContains` is never sent to learners)
Exam: `POST .../topics/:slug/exam/start` (shuffled questions/options,
answers server-side only), `POST .../topics/:slug/exam/submit
{attemptId, answers, tabSwitches}` → score, per-question results with
`tag`/`videoTimestampSec`, `weakAreas`, `cooldownUntil`,
`nextTopicSlug`, `certificateCode`
Cheat sheet: `GET .../topics/:slug/cheatsheet` (403 before pass),
`POST .../topics/:slug/cheatsheet-token` (5-minute signed token),
`GET /api/cheatsheets/:slug?token=` (watermarked PDF, inline, `no-store`;
another learner's token presented with an Authorization header is rejected)
Revision: `GET /api/tech-revision` (due/upcoming; due count also rides on
`GET /api/notifications`), `POST /api/tech-revision/:slug/start|submit`
(3 shuffled questions; early revision allowed, schedule stays 1/3/7/30)
Projects: `GET /api/tech-tracks/html/projects` (published, with
`mySubmission`), `POST /api/tech-tracks/html/projects/:id/submit
{liveUrl, githubUrl, note}`
Doubts: `POST|GET /api/tech-tracks/html/topics/:slug/doubts`
Sessions: auth responses add `sessionId` and accept optional
`{deviceId, deviceName}`; `GET /api/auth/sessions`,
`DELETE /api/auth/sessions/:id`, `POST /api/auth/logout`,
`POST /api/auth/logout-others`

Content panel (admin + moderator, audit-logged; deletes admin-only):
`GET|POST /api/admin/content/tracks`, `PATCH|DELETE
/api/admin/content/tracks/:slug`,
`POST /api/admin/content/topics` (slug auto from title),
`GET|PATCH|DELETE /api/admin/content/topics/:slug` (full edit view incl.
exam answers; publishing requires title, `lesson.what`, ≥3 valid exam
questions and a cheat-sheet section — drafts may be incomplete),
`PATCH /api/admin/tech-topics/:slug {videoUrl}` (YouTube-only or empty),
`GET|POST /api/admin/content/projects`,
`PATCH|DELETE /api/admin/content/projects/:id`,
`GET /api/admin/content/project-submissions`,
`PATCH /api/admin/content/project-submissions/:id {state, feedback}`,
`GET /api/admin/content/doubts`,
`POST /api/admin/content/doubts/:id/answer {answer}`
Roles/audit (admin only): `PATCH /api/admin/users/:id/role` and
`PATCH /api/admin/users/by-username/:username/role` with
`{role: learner|mentor|moderator|admin}` (cannot change your own role or
demote the last admin), `GET /api/admin/audit-log` (latest 100)

Smoke test: `npm run smoke:phase5` boots demo mode on a test port and
asserts the full flow above (118 checks).

Errors are always JSON: `{ "error": "..." }` with a sensible status code.
Passwords are bcrypt-hashed; protected routes expect
`Authorization: Bearer <token>`. User/post payloads include `role` and a
`following` boolean for the signed-in viewer where relevant.
