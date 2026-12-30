# Kovimera — Server

Phase 3 API for **Kovimera** (*LEARN · PROVE · RISE*). The entire backend is
one JavaScript file: [`index.js`](./index.js) (Express, ESM, no TypeScript,
no split files). Product name/tagline live in the `CONFIG` object at the top
of that file, so renaming is a one-place change.

Phase 2 adds stories, groups, messages + study buddies, a daily mission,
spaced revision, a mistake notebook, "X vs Y" comparisons, Full-Stack Web
Level 4, a second track (**Python & Data** Level 0), mentors with
endorsements, a weekly challenge, and a profile activity graph.
Phase 3 adds learning reels with quizzes, live sessions (Jitsi rooms), an
AI mentor in hint mode, interview practice, level assessments with
verifiable certificates, a talent directory, and Full-Stack Web Level 5 —
on top of all Phase 1 + 2 behaviour, which is preserved.

## Run it

```bash
npm install
npm run dev     # node --watch index.js
# or: npm start
```

Default port: `5000` (override with `PORT`). Health check:
`GET http://localhost:5000/api/health` → includes `"phase": 3`.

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
`david@kovimera.app` / `david1234`; a pending mentor application from Priya
is waiting in the admin queue.

## MongoDB mode

Set `MONGODB_URI` (see `.env.example`) and the same code persists to MongoDB
via the native `mongodb` driver. Collections (`users`, `posts`, `comments`,
`notifications`, `stories`, `groups`, `messages`, `mistakes`,
`mentorRequests`, `reels`, `reelComments`, `liveSessions`, `liveMessages`,
`mentorChats`, `interviewSessions`, `assessments`, `certificates`) mirror
the in-memory shapes; an empty database is seeded with the same demo
content on first boot, and an existing Phase 1 or Phase 2 database is
upgraded in place (new collections seeded, user fields backfilled).
Routes behave identically in both modes.

Environment variables (all optional):

| Variable      | Purpose                                                        |
| ------------- | -------------------------------------------------------------- |
| `PORT`        | Listen port (default `5000`)                                   |
| `CLIENT_URL`  | Extra allowed CORS origin(s), comma-separated. Localhost any port is always allowed. |
| `JWT_SECRET`  | Secret for signing auth tokens (set a long random value in production) |
| `MONGODB_URI` | Enables MongoDB mode; unset = demo mode                        |
| `GEMINI_API_KEY` | Optional. Enables the Gemini-backed AI mentor (hint mode); unset = guided rule-based hints |
| `GEMINI_MODEL` | Gemini model name (default `gemini-2.5-flash`)               |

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

Errors are always JSON: `{ "error": "..." }` with a sensible status code.
Passwords are bcrypt-hashed; protected routes expect
`Authorization: Bearer <token>`. User/post payloads include `role` and a
`following` boolean for the signed-in viewer where relevant.
