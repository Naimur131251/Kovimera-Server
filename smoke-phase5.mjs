// Kovimera Phase 5 smoke test — boots the demo server on a test port and
// exercises the full learner flow (Video -> Practice -> Exam -> Cheat Sheet
// -> Revision), projects, doubts, the content panel, roles, device sessions
// and rate limiting. Run: node smoke-phase5.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PORT = 5217;
const BASE = `http://127.0.0.1:${PORT}`;
const serverDir = path.dirname(fileURLToPath(import.meta.url));

let passed = 0;
let failed = 0;
function assert(condition, label, extra = "") {
  if (condition) { passed += 1; console.log(`  ok - ${label}`); }
  else { failed += 1; console.log(`  FAIL - ${label} ${extra}`); }
}

async function req(method, urlPath, { token, body, raw = false } = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, buf, text: buf.toString("latin1") };
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, headers: res.headers, json, text };
}

// Correct option text per seeded question (kept in sync with the HTML seed).
const ANSWERS = {
  "What does HTML stand for?": "HyperText Markup Language",
  "Where does the visible content of a page go?": "Inside <body>",
  "Which element wraps the whole document?": "<html>",
  "What is the <head> mainly for?": "Metadata about the page, like title and charset",
  "Why set lang=\"en\" on the html element?": "So browsers and screen readers know the page language",
  "Most HTML elements are written as…": "An opening tag, content, and a closing tag",
  "What happens if the doctype is missing?": "The browser may render in quirks mode with old layout bugs",
  "Where must <!DOCTYPE html> appear?": "As the very first line of the file",
  "Which attribute declares the page language?": "lang",
  "When do you add dir=\"rtl\"?": "For right-to-left languages like Arabic or Hebrew",
  "Is <!DOCTYPE html> an HTML element?": "No, it is a declaration, not an element",
  "Why should the charset meta come first in the head?": "So the browser decodes text correctly from the start",
  "What does the viewport meta do?": "Makes the page scale correctly on mobile screens",
  "Where does the <title> text appear?": "Browser tab and search results",
  "What is the meta description used for?": "The summary text under your link in search results",
  "Which of these does NOT belong in the head?": "A visible navigation menu",
  "Which is a correctly nested example?": "<p><strong>text</strong></p>",
  "What is an attribute?": "A name=\"value\" setting inside an opening tag",
  "Which element is inline by default?": "<a>",
  "How do you write an HTML comment?": "<!-- note -->",
  "Which of these is a void element?": "<img>",
  "Smoke extra question one?": "Correct one",
  "Smoke extra question two?": "Correct two",
  "Smoke extra question three?": "Correct three",
};
const answerAll = (questions, correctly = true) => Object.fromEntries(
  questions.map((q) => {
    const correctIndex = q.options.indexOf(ANSWERS[q.q]);
    if (correctIndex < 0) throw new Error(`No known answer for: ${q.q}`);
    return [q.id, correctly ? correctIndex : (correctIndex + 1) % q.options.length];
  }));

const PRACTICE_CODE = {
  "html-document-structure": {
    pt_doc_code: '<!DOCTYPE html><html lang="en"><head><title>Me</title></head><body><h1>Hello</h1></body></html>',
    pt_doc_bug: '<!DOCTYPE html><html lang="en"><head><title>My Page</title></head><body><h1>Welcome</h1><p>Hello</p></body></html>',
  },
  "doctype-and-root-element": {
    pt_doctype_code: '<!DOCTYPE html><html lang="bn"><head><meta charset="UTF-8"><title>x</title></head><body><p>hi</p></body></html>',
    pt_doctype_bug: '<!DOCTYPE html><html lang="en"><head><title>Page</title></head><body><p>Hello</p></body></html>',
  },
  "head-element-and-metadata": {
    pt_head_code: '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>x</title><meta name="description" content="y"><link rel="stylesheet" href="/s.css"></head>',
    pt_head_bug: '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>x</title></head>',
  },
  "body-and-content-flow": {
    pt_flow_code: '<body><div><h1>Hi</h1><p>Text <strong>bold</strong> <a href="/x">link</a></p></div></body>',
    pt_flow_bug: "<p><strong>Important text</strong></p>",
  },
};

async function passTopic(token, slug) {
  const detail = await req("GET", `/api/tech-tracks/html/topics/${slug}`, { token });
  assert(detail.status === 200, `detail 200 for ${slug}`, JSON.stringify(detail.json));
  await req("POST", `/api/tech-tracks/html/topics/${slug}/watch`,
    { token, body: { watchedPercent: 100, completed: true } });
  for (const task of detail.json.topic.practiceTasks) {
    const done = await req("POST",
      `/api/tech-tracks/html/topics/${slug}/practice/${task.id}/complete`,
      { token, body: { code: PRACTICE_CODE[slug][task.id] } });
    assert(done.json?.correct === true, `practice ${task.id} correct`, JSON.stringify(done.json));
  }
  const start = await req("POST", `/api/tech-tracks/html/topics/${slug}/exam/start`,
    { token, body: {} });
  assert(start.status === 201, `exam start 201 for ${slug}`, JSON.stringify(start.json));
  const submit = await req("POST", `/api/tech-tracks/html/topics/${slug}/exam/submit`, {
    token,
    body: { attemptId: start.json.attemptId, answers: answerAll(start.json.questions), tabSwitches: 0 },
  });
  assert(submit.json?.passed === true && submit.json?.score === 100,
    `exam passed 100 for ${slug}`, JSON.stringify(submit.json));
  return submit.json;
}

const child = spawn(process.execPath, ["index.js"], {
  cwd: serverDir,
  env: {
    ...process.env, PORT: String(PORT), NODE_ENV: "development",
    MONGODB_URI: "", JWT_SECRET: "smoke-test-jwt-secret-0123456789",
    CONTENT_TOKEN_SECRET: "smoke-test-content-secret-012345",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
child.stdout.on("data", (d) => { serverLog += d; });
child.stderr.on("data", (d) => { serverLog += d; });

try {
  // Wait for boot (seed password hashing takes a moment).
  let health = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      health = await req("GET", "/api/health");
      if (health.status === 200) break;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert(health?.json?.phase === 5, "health reports phase 5", JSON.stringify(health?.json));
  assert((health.headers.get("content-security-policy") || "").includes("default-src 'none'"),
    "CSP header present");
  assert(health.headers.get("x-frame-options") === "DENY", "X-Frame-Options DENY");

  console.log("Regression: demo, concepts, leaderboard");
  const demo = await req("POST", "/api/auth/demo", { body: { deviceId: "smoke-demo", deviceName: "Smoke" } });
  assert(demo.status === 200 && demo.json.token && demo.json.sessionId, "demo login with session");
  const concepts = await req("GET", "/api/concepts", { token: demo.json.token });
  assert(concepts.status === 200 && concepts.json.concepts.length > 0, "concepts still work");
  const board = await req("GET", "/api/leaderboard", { token: demo.json.token });
  assert(board.status === 200 && Array.isArray(board.json.entries), "leaderboard still works");

  console.log("Learner A: track, locks, practice gate, exam, cheat sheet");
  const regA = await req("POST", "/api/auth/register", {
    body: { name: "Smoke Learner A", username: "smoke_p5_a", email: "smoke-a@example.com", password: "smoke1234", deviceId: "a-1", deviceName: "A laptop" },
  });
  assert(regA.status === 201 && regA.json.sessionId, "register A with sessionId");
  const tokenA = regA.json.token;

  const tracks = await req("GET", "/api/tech-tracks", { token: tokenA });
  const html = tracks.json.tracks.find((t) => t.slug === "html");
  assert(html && html.totalTopics === 4 && html.passedCount === 0 && html.percent === 0,
    "only first module (4 topics) published", JSON.stringify(html));
  const firstModuleTopics = html.modules[0].topics;
  assert(firstModuleTopics[0].status === "current" && firstModuleTopics[1].status === "locked",
    "first topic current, second locked");
  assert(firstModuleTopics[0].practiceTotal === 2, "practiceTotal exposed in track list");
  assert(!JSON.stringify(tracks.json).includes("headings-and-paragraphs"),
    "draft topics invisible in track list");

  const locked = await req("GET", "/api/tech-tracks/html/topics/doctype-and-root-element", { token: tokenA });
  assert(locked.status === 403, "locked topic detail 403");
  const draft = await req("GET", "/api/tech-tracks/html/topics/headings-and-paragraphs", { token: tokenA });
  assert(draft.status === 403, "draft topic detail 403");
  const unknown = await req("GET", "/api/tech-tracks/html/topics/no-such-topic", { token: tokenA });
  assert(unknown.status === 404, "unknown topic 404");

  const slug1 = "html-document-structure";
  const sheetEarly = await req("GET", `/api/tech-tracks/html/topics/${slug1}/cheatsheet`, { token: tokenA });
  assert(sheetEarly.status === 403, "cheat sheet 403 before pass");
  const tokenEarly = await req("POST", `/api/tech-tracks/html/topics/${slug1}/cheatsheet-token`, { token: tokenA, body: {} });
  assert(tokenEarly.status === 403, "cheat-sheet token 403 before pass");
  const examEarly = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/start`, { token: tokenA, body: {} });
  assert(examEarly.status === 403, "exam start 403 before watch");

  const detail1 = await req("GET", `/api/tech-tracks/html/topics/${slug1}`, { token: tokenA });
  assert(detail1.status === 200 && detail1.json.topic.practiceTasks.length === 2,
    "topic detail with 2 practice tasks");
  assert(!JSON.stringify(detail1.json).includes("checkContains"),
    "checkContains never sent to learner");
  assert(!("cheatSheet" in detail1.json.topic) && !JSON.stringify(detail1.json).includes('"answer"'),
    "no cheat sheet or answers in topic detail");

  await req("POST", `/api/tech-tracks/html/topics/${slug1}/watch`,
    { token: tokenA, body: { watchedPercent: 100, completed: true } });
  const examNoPractice = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/start`, { token: tokenA, body: {} });
  assert(examNoPractice.status === 403 && /practice/i.test(examNoPractice.json.error),
    "practice gate blocks exam", JSON.stringify(examNoPractice.json));

  const wrongPractice = await req("POST",
    `/api/tech-tracks/html/topics/${slug1}/practice/pt_doc_code/complete`,
    { token: tokenA, body: { code: "<p>not a document</p>" } });
  assert(wrongPractice.json?.correct === false, "wrong practice code rejected");
  for (const task of detail1.json.topic.practiceTasks) {
    const done = await req("POST",
      `/api/tech-tracks/html/topics/${slug1}/practice/${task.id}/complete`,
      { token: tokenA, body: { code: PRACTICE_CODE[slug1][task.id] } });
    assert(done.json?.correct === true, `practice ${task.id} accepted`);
  }

  const examStart = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/start`, { token: tokenA, body: {} });
  assert(examStart.status === 201 && examStart.json.questions.length === 6, "exam start with 6 questions");
  assert(!JSON.stringify(examStart.json).includes('"answer"') &&
         !JSON.stringify(examStart.json).includes("explain"),
    "exam payload has no answers/explanations");
  const examSubmit = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/submit`, {
    token: tokenA,
    body: { attemptId: examStart.json.attemptId, answers: answerAll(examStart.json.questions), tabSwitches: 1 },
  });
  assert(examSubmit.json?.passed === true && examSubmit.json?.score === 100, "exam passed with 100");
  assert(examSubmit.json?.cheatSheetUnlocked === true, "cheat sheet unlocked after pass");
  assert(examSubmit.json?.nextTopicSlug === "doctype-and-root-element", "next topic unlocked");
  assert(examSubmit.json?.certificateCode === null, "no certificate before track complete");

  const sheet = await req("GET", `/api/tech-tracks/html/topics/${slug1}/cheatsheet`, { token: tokenA });
  assert(sheet.status === 200 && sheet.json.sections.length >= 1 && sheet.json.verifyCode,
    "cheat sheet 200 after pass");
  assert(sheet.json.watermark.email === "smoke-a@example.com", "watermark carries learner email");
  const pdfToken = await req("POST", `/api/tech-tracks/html/topics/${slug1}/cheatsheet-token`, { token: tokenA, body: {} });
  assert(pdfToken.status === 200 && pdfToken.json.url.includes("/api/cheatsheets/"), "cheat-sheet token issued");
  const pdf = await req("GET", pdfToken.json.url, { raw: true });
  assert(pdf.status === 200 && pdf.text.startsWith("%PDF"), "PDF downloads as %PDF");
  assert((pdf.headers.get("content-disposition") || "").startsWith("inline"), "PDF inline disposition");
  assert(pdf.headers.get("cache-control") === "no-store", "PDF no-store");
  assert(pdf.text.includes("smoke-a@example.com"), "PDF watermark contains learner email");
  const tampered = await req("GET", `${pdfToken.json.url}x`, { raw: true });
  assert(tampered.status === 403, "tampered PDF token rejected");

  console.log("Learner B: fail feedback, weak areas, mistakes, cooldown");
  const regB = await req("POST", "/api/auth/register", {
    body: { name: "Smoke Learner B", username: "smoke_p5_b", email: "smoke-b@example.com", password: "smoke1234", deviceId: "b-1" },
  });
  const tokenB = regB.json.token;
  const otherUserPdf = await req("GET", pdfToken.json.url, { token: tokenB, raw: true });
  assert(otherUserPdf.status === 403, "other user's PDF token with auth header rejected");
  await req("POST", `/api/tech-tracks/html/topics/${slug1}/watch`,
    { token: tokenB, body: { watchedPercent: 100, completed: true } });
  for (const taskId of Object.keys(PRACTICE_CODE[slug1])) {
    await req("POST", `/api/tech-tracks/html/topics/${slug1}/practice/${taskId}/complete`,
      { token: tokenB, body: { code: PRACTICE_CODE[slug1][taskId] } });
  }
  const failStart = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/start`, { token: tokenB, body: {} });
  const failSubmit = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/submit`, {
    token: tokenB,
    body: { attemptId: failStart.json.attemptId, answers: answerAll(failStart.json.questions, false), tabSwitches: 0 },
  });
  assert(failSubmit.json?.passed === false && failSubmit.json?.score === 0, "all-wrong exam fails");
  assert(Array.isArray(failSubmit.json?.weakAreas) && failSubmit.json.weakAreas.length > 0 &&
         failSubmit.json.weakAreas[0].tag, "weakAreas aggregated with tags");
  assert(failSubmit.json.results[0].tag && "videoTimestampSec" in failSubmit.json.results[0],
    "results include tag + videoTimestampSec");
  assert(Boolean(failSubmit.json?.cooldownUntil), "cooldown set after fail");
  const mistakes = await req("GET", "/api/mistakes", { token: tokenB });
  assert(mistakes.json.mistakes.some((m) => m.question === "What does HTML stand for?"),
    "wrong answers saved to Mistake Notebook");
  const cooldownStart = await req("POST", `/api/tech-tracks/html/topics/${slug1}/exam/start`, { token: tokenB, body: {} });
  assert(cooldownStart.status === 403 && cooldownStart.json.cooldownUntil, "exam start blocked in cooldown");

  console.log("Revision: schedule, early start, submit");
  const revision = await req("GET", "/api/tech-revision", { token: tokenA });
  assert(revision.json.dueCount === 0 && revision.json.upcoming.length === 1 &&
         revision.json.upcoming[0].stage === 1, "revision scheduled stage 1 in 1 day");
  const revStart = await req("POST", `/api/tech-revision/${slug1}/start`, { token: tokenA, body: {} });
  assert(revStart.status === 201 && revStart.json.questions.length === 3 &&
         !JSON.stringify(revStart.json).includes('"answer"'), "revision start: 3 questions, no answers");
  const revSubmit = await req("POST", `/api/tech-revision/${slug1}/submit`, {
    token: tokenA,
    body: { attemptId: revStart.json.attemptId, answers: answerAll(revStart.json.questions) },
  });
  assert(revSubmit.json?.passed === true && revSubmit.json?.stage === 2 &&
         new Date(revSubmit.json.nextDueAt) > new Date(), "revision pass advances to stage 2");

  console.log("Projects + doubts (learner)");
  const projects = await req("GET", "/api/tech-tracks/html/projects", { token: tokenA });
  const mini = projects.json.projects.find((p) => p.kind === "mini");
  const finalProject = projects.json.projects.find((p) => p.kind === "final");
  assert(mini && finalProject && mini.mySubmission === null, "mini + final projects listed");
  const badSubmit = await req("POST", `/api/tech-tracks/html/projects/${mini.id}/submit`,
    { token: tokenA, body: { liveUrl: "not-a-url", githubUrl: "https://github.com/x/y" } });
  assert(badSubmit.status === 400, "invalid project URL rejected");
  const miniSubmit = await req("POST", `/api/tech-tracks/html/projects/${mini.id}/submit`, {
    token: tokenA,
    body: { liveUrl: "https://example.com/profile", githubUrl: "https://github.com/example/profile", note: "Done" },
  });
  assert(miniSubmit.status === 201 && miniSubmit.json.submission.state === "pending",
    "mini project submitted pending");
  const doubt = await req("POST", `/api/tech-tracks/html/topics/${slug1}/doubts`,
    { token: tokenA, body: { question: "Why does the title go in the head and not the body?", timestampSec: 90 } });
  assert(doubt.status === 201 && doubt.json.doubt.status === "open", "doubt asked");
  const myDoubts = await req("GET", `/api/tech-tracks/html/topics/${slug1}/doubts`, { token: tokenA });
  assert(myDoubts.json.doubts.length === 1, "learner sees own doubt");

  console.log("Roles: learner blocked, moderator panel, admin powers");
  const learnerPanel = await req("GET", "/api/admin/content/tracks", { token: tokenA });
  assert(learnerPanel.status === 403, "learner 403 on content panel");
  const learnerDoubts = await req("GET", "/api/admin/content/doubts", { token: tokenA });
  assert(learnerDoubts.status === 403, "learner 403 on staff doubts");
  const learnerProjects = await req("GET", "/api/admin/content/projects", { token: tokenA });
  assert(learnerProjects.status === 403, "learner 403 on staff projects");

  const regC = await req("POST", "/api/auth/register", {
    body: { name: "Smoke Moderator", username: "smoke_p5_mod", email: "smoke-mod@example.com", password: "smoke1234", deviceId: "c-1" },
  });
  const admin = await req("POST", "/api/auth/login", {
    body: { email: "admin@kovimera.app", password: "admin1234", deviceId: "admin-1", deviceName: "Admin PC" },
  });
  assert(admin.status === 200 && admin.json.sessionId, "admin login with session");
  const tokenAdmin = admin.json.token;
  const promote = await req("PATCH", "/api/admin/users/by-username/smoke_p5_mod/role",
    { token: tokenAdmin, body: { role: "moderator" } });
  assert(promote.status === 200 && promote.json.user.role === "moderator",
    "admin promotes moderator by username");
  const promoteUnknown = await req("PATCH", "/api/admin/users/by-username/no_such_user/role",
    { token: tokenAdmin, body: { role: "moderator" } });
  assert(promoteUnknown.status === 404, "role change unknown user 404");
  const selfDemote = await req("PATCH", "/api/admin/users/by-username/admin/role",
    { token: tokenAdmin, body: { role: "learner" } });
  assert(selfDemote.status === 400, "admin cannot change own role");
  const tokenMod = regC.json.token;

  const panelTracks = await req("GET", "/api/admin/content/tracks", { token: tokenMod });
  const panelHtml = panelTracks.json.tracks.find((t) => t.slug === "html");
  assert(panelTracks.status === 200 && panelHtml.totalTopics === 28 &&
         panelHtml.publishedCount === 4 && panelHtml.draftCount === 24,
    "moderator sees all 28 topics (4 published, 24 draft)", JSON.stringify(panelHtml && {
      total: panelHtml.totalTopics, pub: panelHtml.publishedCount, draft: panelHtml.draftCount }));
  assert(panelHtml.modules[0].topics[0].questionCount === 6, "panel topic questionCount");

  const modRoleChange = await req("PATCH", "/api/admin/users/by-username/smoke_p5_a/role",
    { token: tokenMod, body: { role: "admin" } });
  assert(modRoleChange.status === 403, "moderator 403 on role change");
  const modAudit = await req("GET", "/api/admin/audit-log", { token: tokenMod });
  assert(modAudit.status === 403, "moderator 403 on audit log");

  const createTopic = await req("POST", "/api/admin/content/topics", {
    token: tokenMod,
    body: { trackSlug: "html", moduleTitle: "Document Foundations", title: "Smoke Extra Topic", order: 99, minutes: 5, status: "draft" },
  });
  assert(createTopic.status === 201 && createTopic.json.topic.slug === "smoke-extra-topic",
    "moderator creates draft topic (slug auto)");
  const tracksAfterDraft = await req("GET", "/api/tech-tracks", { token: tokenA });
  assert(tracksAfterDraft.json.tracks.find((t) => t.slug === "html").totalTopics === 4,
    "new draft invisible to learner");
  const publishIncomplete = await req("PATCH", "/api/admin/content/topics/smoke-extra-topic",
    { token: tokenMod, body: { status: "published" } });
  assert(publishIncomplete.status === 400, "publishing incomplete topic rejected");
  const publishFull = await req("PATCH", "/api/admin/content/topics/smoke-extra-topic", {
    token: tokenMod,
    body: {
      status: "published", summary: "Extra topic from the smoke test.",
      lesson: { what: "Extra lesson.", why: "Testing.", how: "Read and answer.", codeExample: "<p>extra</p>" },
      exam: {
        passMark: 70, durationSec: 300,
        questions: [
          { q: "Smoke extra question one?", options: ["Correct one", "Wrong"], answer: 0, explain: "One.", topicTag: "Extra", videoTimestampSec: 5 },
          { q: "Smoke extra question two?", options: ["Wrong", "Correct two"], answer: 1, explain: "Two.", topicTag: "Extra", videoTimestampSec: 10 },
          { q: "Smoke extra question three?", options: ["Correct three", "Wrong"], answer: 0, explain: "Three.", topicTag: "Extra", videoTimestampSec: 15 },
        ],
      },
      cheatSheet: { sections: [{ heading: "Extra", items: ["Remember the extra thing"] }], code: "<p>extra</p>" },
    },
  });
  assert(publishFull.status === 200 && publishFull.json.topic.status === "published",
    "moderator completes and publishes topic", JSON.stringify(publishFull.json));
  const tracksAfterPublish = await req("GET", "/api/tech-tracks", { token: tokenA });
  assert(tracksAfterPublish.json.tracks.find((t) => t.slug === "html").totalTopics === 5,
    "published topic visible to learner");

  const videoBad = await req("PATCH", `/api/admin/tech-topics/${slug1}`,
    { token: tokenMod, body: { videoUrl: "https://vimeo.com/123" } });
  assert(videoBad.status === 400, "non-YouTube video rejected");
  const videoGood = await req("PATCH", `/api/admin/tech-topics/${slug1}`,
    { token: tokenMod, body: { videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoDurationSec: 212 } });
  assert(videoGood.status === 200 && videoGood.json.hasVideo === true &&
         videoGood.json.youtubeId === "dQw4w9WgXcQ", "YouTube video set via alias endpoint");
  await req("PATCH", `/api/admin/tech-topics/${slug1}`, { token: tokenMod, body: { videoUrl: "" } });

  const modDeleteTopic = await req("DELETE", "/api/admin/content/topics/smoke-extra-topic", { token: tokenMod });
  assert(modDeleteTopic.status === 403, "moderator cannot delete topics (admin only)");

  const createTrack = await req("POST", "/api/admin/content/tracks",
    { token: tokenMod, body: { slug: "css", name: "CSS", description: "Style the web." } });
  assert(createTrack.status === 201, "moderator creates CSS track");
  const tracksWithCss = await req("GET", "/api/tech-tracks", { token: tokenA });
  const css = tracksWithCss.json.tracks.find((t) => t.slug === "css");
  assert(css && css.totalTopics === 0 && css.percent === 0 && css.modules.length === 0,
    "empty track listed with zero topics");
  const modDeleteTrack = await req("DELETE", "/api/admin/content/tracks/css", { token: tokenMod });
  assert(modDeleteTrack.status === 403, "moderator cannot delete tracks (admin only)");
  const adminDeleteTrack = await req("DELETE", "/api/admin/content/tracks/css", { token: tokenAdmin });
  assert(adminDeleteTrack.status === 200, "admin deletes empty track");

  console.log("Moderator reviews project + answers doubt");
  const submissions = await req("GET", "/api/admin/content/project-submissions", { token: tokenMod });
  assert(submissions.json.submissions[0]?.state === "pending", "pending submission first for staff");
  const approveMini = await req("PATCH",
    `/api/admin/content/project-submissions/${miniSubmit.json.submission.id}`,
    { token: tokenMod, body: { state: "approved", feedback: "Clean structure!" } });
  assert(approveMini.status === 200 && approveMini.json.submission.state === "approved",
    "moderator approves mini project");
  const staffDoubts = await req("GET", "/api/admin/content/doubts", { token: tokenMod });
  assert(staffDoubts.json.doubts[0]?.status === "open", "open doubt first for staff");
  const answerDoubt = await req("POST",
    `/api/admin/content/doubts/${doubt.json.doubt.id}/answer`,
    { token: tokenMod, body: { answer: "The title is metadata about the page, so it lives in the head; the body holds visible content." } });
  assert(answerDoubt.status === 200 && answerDoubt.json.doubt.status === "answered",
    "moderator answers doubt");
  const myDoubtsAfter = await req("GET", `/api/tech-tracks/html/topics/${slug1}/doubts`, { token: tokenA });
  assert(myDoubtsAfter.json.doubts[0].status === "answered" && myDoubtsAfter.json.doubts[0].answer,
    "learner sees the answer");

  console.log("Complete the track: topics 2-4 + extra, final project, certificate");
  await passTopic(tokenA, "doctype-and-root-element");
  await passTopic(tokenA, "head-element-and-metadata");
  await passTopic(tokenA, "body-and-content-flow");
  await passTopic(tokenA, "smoke-extra-topic");
  const finalSubmit = await req("POST", `/api/tech-tracks/html/projects/${finalProject.id}/submit`, {
    token: tokenA,
    body: { liveUrl: "https://example.com/final", githubUrl: "https://github.com/example/final", note: "Final" },
  });
  assert(finalSubmit.status === 201, "final project submitted");
  const approveFinal = await req("PATCH",
    `/api/admin/content/project-submissions/${finalSubmit.json.submission.id}`,
    { token: tokenMod, body: { state: "approved", feedback: "Excellent work." } });
  assert(approveFinal.status === 200 && approveFinal.json.certificateCode,
    "certificate issued on final approval", JSON.stringify(approveFinal.json));
  const verify = await req("GET", `/api/verify/${approveFinal.json.certificateCode}`);
  assert(verify.status === 200 && verify.json.valid === true &&
         verify.json.certificate.skillName === "HTML — Complete Track",
    "certificate verifies publicly", JSON.stringify(verify.json));

  const audit = await req("GET", "/api/admin/audit-log", { token: tokenAdmin });
  const actions = audit.json.entries.map((e) => e.action);
  for (const expected of ["content_topic_create", "content_topic_update", "exam_pass",
    "exam_fail", "cheatsheet_view", "cheatsheet_pdf", "project_submission_approved",
    "doubt_answer", "user_role_change"]) {
    assert(actions.includes(expected), `audit log contains ${expected}`);
  }
  const adminDeleteTopic = await req("DELETE", "/api/admin/content/topics/smoke-extra-topic", { token: tokenAdmin });
  assert(adminDeleteTopic.status === 200, "admin deletes topic");

  console.log("Device sessions: limit, revoke, logout");
  const regD = await req("POST", "/api/auth/register", {
    body: { name: "Smoke Devices", username: "smoke_p5_d", email: "smoke-d@example.com", password: "smoke1234", deviceId: "d-1", deviceName: "Phone" },
  });
  const loginD2 = await req("POST", "/api/auth/login",
    { body: { email: "smoke-d@example.com", password: "smoke1234", deviceId: "d-2", deviceName: "Laptop" } });
  const loginD3 = await req("POST", "/api/auth/login",
    { body: { email: "smoke-d@example.com", password: "smoke1234", deviceId: "d-3", deviceName: "Tablet" } });
  const meD1 = await req("GET", "/api/auth/me", { token: regD.json.token });
  assert(meD1.status === 401, "oldest device revoked beyond 2-device limit");
  const meD3 = await req("GET", "/api/auth/me", { token: loginD3.json.token });
  assert(meD3.status === 200, "newest device still valid");
  const sessions = await req("GET", "/api/auth/sessions", { token: loginD3.json.token });
  assert(sessions.json.sessions.length === 2 &&
         sessions.json.sessions.some((s) => s.current && s.deviceName === "Tablet"),
    "sessions list shows 2 with current marked", JSON.stringify(sessions.json));
  await req("POST", "/api/auth/logout-others", { token: loginD3.json.token, body: {} });
  const meD2 = await req("GET", "/api/auth/me", { token: loginD2.json.token });
  assert(meD2.status === 401, "logout-others revokes other devices");
  await req("POST", "/api/auth/logout", { token: loginD3.json.token, body: {} });
  const meD3After = await req("GET", "/api/auth/me", { token: loginD3.json.token });
  assert(meD3After.status === 401, "logout revokes current session");

  console.log("Rate limit: cheat-sheet token endpoint");
  let rateLimited = false;
  for (let i = 0; i < 35; i += 1) {
    const attempt = await req("POST", `/api/tech-tracks/html/topics/${slug1}/cheatsheet-token`,
      { token: tokenA, body: {} });
    if (attempt.status === 429) { rateLimited = true; break; }
  }
  assert(rateLimited, "token endpoint rate-limits with 429");

  console.log(`\nSmoke Phase 5: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("\n--- server log tail ---\n", serverLog.slice(-2000));
    process.exitCode = 1;
  }
} catch (err) {
  console.error("Smoke crashed:", err);
  console.log("\n--- server log tail ---\n", serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  child.kill("SIGTERM");
}
