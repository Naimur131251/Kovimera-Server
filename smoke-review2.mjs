// Kovimera Review 2 smoke test — boots the demo server on a test port and
// exercises: assessment optional project links, delete post/comment/message
// (authz + success), mentor booking (availability/create/conflict/cancel),
// password reset (forgot/reset + session revocation), interview exact count,
// plus register/login, mentor apply and live create/join/host-start.
// Run: node smoke-review2.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PORT = 5219;
const BASE = `http://127.0.0.1:${PORT}`;
const serverDir = path.dirname(fileURLToPath(import.meta.url));

let passed = 0;
let failed = 0;
function assert(condition, label, extra = "") {
  if (condition) { passed += 1; console.log(`  ok - ${label}`); }
  else { failed += 1; console.log(`  FAIL - ${label} ${extra}`); }
}

async function req(method, urlPath, { token, body } = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
}

const child = spawn(process.execPath, ["index.js"], {
  cwd: serverDir,
  env: {
    ...process.env, PORT: String(PORT), NODE_ENV: "development",
    MONGODB_URI: "", JWT_SECRET: "smoke-review2-jwt-secret-0123456789",
    DEMO_EMAIL: "demo@kovimera.app", DEMO_PASSWORD: "demo1234",
    ADMIN_EMAIL: "admin@kovimera.app", ADMIN_PASSWORD: "admin1234",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
child.stdout.on("data", (d) => { serverLog += d; });
child.stderr.on("data", (d) => { serverLog += d; });

async function waitForHealth() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await req("GET", "/api/health");
      if (r.status === 200) return true;
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const EXPLAIN =
  "I built this project to practise the concepts from this level end to end: " +
  "semantic markup, responsive layout, state, data fetching and honest error " +
  "handling, and I tested it on phone and desktop before sharing it here.";

async function assessmentSubmit(token, level, links) {
  const start = await req("POST", `/api/assessments/${level}/start`,
    { token, body: {} });
  assert(start.status === 201, `assessment L${level} start 201`,
    JSON.stringify(start.json));
  const attempt = start.json.attempt;
  const answers = Object.fromEntries(attempt.questions.map((q) => [q.id, 0]));
  const submit = (extra) => req(
    "POST", `/api/assessments/attempts/${attempt.id}/submit`,
    { token, body: { answers, projectTitle: "Smoke Project", explain: EXPLAIN, ...extra } });
  return { attempt, submit, links };
}

try {
  assert(await waitForHealth(), "server boots (demo mode)");

  console.log("Register / login");
  const alice = await req("POST", "/api/auth/register", { body: {
    name: "Alice Smoke", username: "alice_smoke",
    email: "alice-smoke@example.com", password: "alice1234" } });
  assert(alice.status === 201 && alice.json.token, "register alice 201 + token",
    JSON.stringify(alice.json));
  const bob = await req("POST", "/api/auth/register", { body: {
    name: "Bob Smoke", username: "bob_smoke",
    email: "bob-smoke@example.com", password: "bob12345" } });
  assert(bob.status === 201 && bob.json.token, "register bob 201 + token");
  const carol = await req("POST", "/api/auth/register", { body: {
    name: "Carol Smoke", username: "carol_smoke",
    email: "carol-smoke@example.com", password: "carol1234" } });
  assert(carol.status === 201 && carol.json.token, "register carol 201 + token");
  const aliceT = alice.json.token;
  const bobT = bob.json.token;
  const carolT = carol.json.token;
  const login = await req("POST", "/api/auth/login", { body: {
    email: "alice-smoke@example.com", password: "alice1234" } });
  assert(login.status === 200 && login.json.token, "login alice 200");
  const admin = await req("POST", "/api/auth/login", { body: {
    email: "admin@kovimera.app", password: "admin1234" } });
  assert(admin.status === 200 && admin.json.user.role === "admin", "login admin");
  const adminT = admin.json.token;
  const sofia = await req("POST", "/api/auth/login", { body: {
    email: "sofia@kovimera.app", password: "sofia1234" } });
  assert(sofia.status === 200 && sofia.json.user.role === "mentor",
    "login seed mentor sofia (demo mode)", JSON.stringify(sofia.json));
  const sofiaT = sofia.json.token;

  console.log("Assessment: project links truly optional");
  {
    const { submit } = await assessmentSubmit(aliceT, 0);
    const invalid = await submit({ projectLiveUrl: "not-a-link", projectGithubUrl: "" });
    assert(invalid.status === 400 &&
      invalid.json.error === "Enter a valid link, or leave it empty.",
      "invalid live link -> 400 friendly error", JSON.stringify(invalid.json));
    const invalidGh = await submit({ projectLiveUrl: "", projectGithubUrl: "github.com/x" });
    assert(invalidGh.status === 400 &&
      invalidGh.json.error === "Enter a valid link, or leave it empty.",
      "invalid github link -> 400 friendly error", JSON.stringify(invalidGh.json));
    const bothEmpty = await submit({ projectLiveUrl: "", projectGithubUrl: "" });
    assert(bothEmpty.status === 200 && typeof bothEmpty.json.score === "number",
      "both links empty -> submit ok", JSON.stringify(bothEmpty.json));
  }
  {
    const { submit } = await assessmentSubmit(aliceT, 1);
    const liveOnly = await submit({
      projectLiveUrl: "https://example.com/app" });
    assert(liveOnly.status === 200, "live link only (github omitted) -> ok",
      JSON.stringify(liveOnly.json));
  }
  {
    const { submit } = await assessmentSubmit(aliceT, 2);
    const githubOnly = await submit({
      projectGithubUrl: "https://github.com/example/app" });
    assert(githubOnly.status === 200, "github link only (live omitted) -> ok",
      JSON.stringify(githubOnly.json));
  }

  console.log("Delete post / comment (authz + cascade)");
  const post = await req("POST", "/api/posts", { token: aliceT, body: {
    type: "progress", title: "Smoke post to delete", body: "hello", tags: [] } });
  assert(post.status === 201, "alice creates post");
  const postId = post.json.post.id;
  const comment = await req("POST", `/api/posts/${postId}/comments`,
    { token: bobT, body: { body: "bob comment" } });
  assert(comment.status === 201, "bob comments");
  const commentId = comment.json.comment.id;
  const comment2 = await req("POST", `/api/posts/${postId}/comments`,
    { token: aliceT, body: { body: "alice comment" } });
  const comment2Id = comment2.json.comment.id;
  await req("POST", `/api/posts/${postId}/save`, { token: bobT, body: {} });

  const bobDeletePost = await req("DELETE", `/api/posts/${postId}`, { token: bobT });
  assert(bobDeletePost.status === 403, "non-owner delete post -> 403",
    JSON.stringify(bobDeletePost.json));
  const carolDeleteComment = await req(
    "DELETE", `/api/posts/${postId}/comments/${commentId}`, { token: carolT });
  assert(carolDeleteComment.status === 403,
    "third party delete comment -> 403", JSON.stringify(carolDeleteComment.json));
  const ownerDeleteComment = await req(
    "DELETE", `/api/posts/${postId}/comments/${comment2Id}`, { token: bobT });
  assert(ownerDeleteComment.status === 403,
    "comment non-owner (not post owner) delete -> 403");
  const postOwnerDelete = await req(
    "DELETE", `/api/posts/${postId}/comments/${commentId}`, { token: aliceT });
  assert(postOwnerDelete.status === 200 && postOwnerDelete.json.ok === true &&
    postOwnerDelete.json.commentCount === 1,
    "post owner deletes bob's comment, commentCount=1",
    JSON.stringify(postOwnerDelete.json));
  const ownDelete = await req(
    "DELETE", `/api/posts/${postId}/comments/${comment2Id}`, { token: aliceT });
  assert(ownDelete.status === 200 && ownDelete.json.commentCount === 0,
    "comment owner deletes own comment, commentCount=0");

  const comment3 = await req("POST", `/api/posts/${postId}/comments`,
    { token: bobT, body: { body: "will cascade" } });
  assert(comment3.status === 201, "bob comments again (cascade check)");
  const deletePost = await req("DELETE", `/api/posts/${postId}`, { token: aliceT });
  assert(deletePost.status === 200 && deletePost.json.ok === true &&
    deletePost.json.deletedComments === 1,
    "owner deletes post, comments cascade", JSON.stringify(deletePost.json));
  const gonePost = await req("GET", `/api/posts/${postId}`, { token: aliceT });
  assert(gonePost.status === 404, "deleted post -> 404");
  const goneComments = await req("GET", `/api/posts/${postId}/comments`,
    { token: aliceT });
  assert(goneComments.status === 404, "deleted post comments -> 404");
  const bobProfile = await req("GET", "/api/users/bob_smoke", { token: bobT });
  assert(bobProfile.status === 200, "bob profile still loads after saved-post cleanup");
  const deleteAgain = await req("DELETE", `/api/posts/${postId}`, { token: aliceT });
  assert(deleteAgain.status === 404, "delete missing post -> 404");

  // Staff (admin) can delete someone else's post.
  const bobPost = await req("POST", "/api/posts", { token: bobT, body: {
    type: "question", title: "Bob post", body: "admin will remove", tags: [] } });
  const adminDelete = await req("DELETE",
    `/api/posts/${bobPost.json.post.id}`, { token: adminT });
  assert(adminDelete.status === 200, "admin deletes another user's post");

  console.log("Delete (unsend) message");
  const msg = await req("POST", "/api/conversations/bob_smoke",
    { token: aliceT, body: { text: "secret hello" } });
  assert(msg.status === 201 && msg.json.message.id, "alice messages bob");
  const msgId = msg.json.message.id;
  const bobUnsend = await req("DELETE",
    `/api/conversations/alice_smoke/messages/${msgId}`, { token: bobT });
  assert(bobUnsend.status === 403, "recipient unsend other's message -> 403",
    JSON.stringify(bobUnsend.json));
  const aliceUnsend = await req("DELETE",
    `/api/conversations/bob_smoke/messages/${msgId}`, { token: aliceT });
  assert(aliceUnsend.status === 200 && aliceUnsend.json.ok === true &&
    aliceUnsend.json.message.deleted === true &&
    aliceUnsend.json.message.text === "",
    "sender unsends own message", JSON.stringify(aliceUnsend.json));
  const bobThread = await req("GET", "/api/conversations/alice_smoke",
    { token: bobT });
  const tombstone = bobThread.json.messages.find((m) => m.id === msgId);
  assert(tombstone && tombstone.deleted === true && tombstone.text === "",
    "other user sees deleted tombstone, text cleared",
    JSON.stringify(tombstone));
  const bobList = await req("GET", "/api/conversations", { token: bobT });
  const conv = bobList.json.conversations
    .find((c) => c.user.username === "alice_smoke");
  assert(conv && conv.lastMessage === "Message deleted",
    "conversation list shows 'Message deleted'", JSON.stringify(conv));

  console.log("Mentor booking");
  const learnerPut = await req("PUT", "/api/mentors/me/availability",
    { token: aliceT, body: { availability: [
      { weekday: 1, startHour: 18, endHour: 21 }] } });
  assert(learnerPut.status === 403, "learner set availability -> 403");
  const badPut = await req("PUT", "/api/mentors/me/availability",
    { token: sofiaT, body: { availability: [
      { weekday: 9, startHour: 18, endHour: 21 }] } });
  assert(badPut.status === 400, "invalid availability -> 400");
  const put = await req("PUT", "/api/mentors/me/availability",
    { token: sofiaT, body: { availability: [0, 1, 2, 3, 4, 5, 6].map(
      (weekday) => ({ weekday, startHour: 18, endHour: 21 })) } });
  assert(put.status === 200 && put.json.availability.length === 7,
    "mentor sets availability", JSON.stringify(put.json));
  const avail = await req("GET", "/api/mentors/sofia/availability?days=7",
    { token: aliceT });
  assert(avail.status === 200 && avail.json.slots.length > 0 &&
    avail.json.timezone === "Asia/Dhaka" &&
    avail.json.slots.every((s) => s.available === true &&
      new Date(s.start).getTime() > Date.now() &&
      new Date(s.end).getTime() - new Date(s.start).getTime() === 3600e3),
    "availability slots: future 60-min Dhaka slots",
    JSON.stringify(avail.json.slots?.slice(0, 2)));
  const slot = avail.json.slots[0];
  const availUnknown = await req("GET", "/api/mentors/nobody_here/availability",
    { token: aliceT });
  assert(availUnknown.status === 404, "unknown mentor availability -> 404");
  const availLearner = await req("GET", "/api/mentors/bob_smoke/availability",
    { token: aliceT });
  assert(availLearner.status === 404, "non-mentor availability -> 404");

  const past = await req("POST", "/api/bookings", { token: aliceT, body: {
    mentorUsername: "sofia",
    start: new Date(Date.now() - 3600e3).toISOString(), topic: "CSS" } });
  assert(past.status === 400, "past booking -> 400");
  const selfBook = await req("POST", "/api/bookings", { token: sofiaT, body: {
    mentorUsername: "sofia", start: slot.start, topic: "CSS" } });
  assert(selfBook.status === 400, "self booking -> 400");
  const notMentor = await req("POST", "/api/bookings", { token: aliceT, body: {
    mentorUsername: "bob_smoke", start: slot.start, topic: "CSS" } });
  assert(notMentor.status === 400, "booking a learner -> 400");
  const booking = await req("POST", "/api/bookings", { token: aliceT, body: {
    mentorUsername: "sofia", start: slot.start, topic: "CSS layout review" } });
  assert(booking.status === 201 && booking.json.booking.status === "confirmed" &&
    booking.json.booking.role === "learner" &&
    booking.json.booking.mentor.username === "sofia" &&
    booking.json.booking.learner.username === "alice_smoke" &&
    booking.json.booking.start === slot.start &&
    booking.json.booking.end === slot.end,
    "booking created 201", JSON.stringify(booking.json));
  const bookingId = booking.json.booking.id;
  const conflict = await req("POST", "/api/bookings", { token: bobT, body: {
    mentorUsername: "sofia", start: slot.start, topic: "React" } });
  assert(conflict.status === 409, "overlapping booking -> 409",
    JSON.stringify(conflict.json));
  const availAfter = await req("GET", "/api/mentors/sofia/availability?days=7",
    { token: aliceT });
  assert(!availAfter.json.slots.some((s) => s.start === slot.start),
    "booked slot excluded from availability");

  const mineLearner = await req("GET", "/api/bookings/me", { token: aliceT });
  assert(mineLearner.json.bookings.some((b) =>
    b.id === bookingId && b.role === "learner"),
    "learner sees booking with role=learner");
  const mineMentor = await req("GET", "/api/bookings/me", { token: sofiaT });
  assert(mineMentor.json.bookings.some((b) =>
    b.id === bookingId && b.role === "mentor"),
    "mentor sees booking with role=mentor");
  const aliceNotifs = await req("GET", "/api/notifications", { token: aliceT });
  assert(aliceNotifs.json.notifications.some((n) => n.type === "booking"),
    "learner notified on booking create");
  const sofiaNotifs = await req("GET", "/api/notifications", { token: sofiaT });
  assert(sofiaNotifs.json.notifications.some((n) => n.type === "booking"),
    "mentor notified on booking create");

  const bobCancel = await req("POST", `/api/bookings/${bookingId}/cancel`,
    { token: bobT, body: {} });
  assert(bobCancel.status === 403, "third party cancel booking -> 403");
  const cancel = await req("POST", `/api/bookings/${bookingId}/cancel`,
    { token: aliceT, body: {} });
  assert(cancel.status === 200 && cancel.json.booking.status === "cancelled",
    "learner cancels booking", JSON.stringify(cancel.json));
  const cancelAgain = await req("POST", `/api/bookings/${bookingId}/cancel`,
    { token: sofiaT, body: {} });
  assert(cancelAgain.status === 409, "cancel already-cancelled -> 409");
  const availFreed = await req("GET", "/api/mentors/sofia/availability?days=7",
    { token: aliceT });
  assert(availFreed.json.slots.some((s) => s.start === slot.start),
    "cancelled slot becomes available again");

  console.log("Interview exact count + topic availability");
  const meta = await req("GET", "/api/interview/meta", { token: aliceT });
  assert(meta.status === 200 && Array.isArray(meta.json.topicCounts) &&
    meta.json.topicCounts.every((t) => t.count > 0 && t.levels),
    "meta returns per-topic available counts",
    JSON.stringify(meta.json.topicCounts));
  const jsTopic = meta.json.topicCounts.find((t) => t.topic === "JavaScript");
  const interview = await req("POST", "/api/interview/sessions",
    { token: aliceT, body: { topic: "JavaScript", level: 1, count: 10 } });
  assert(interview.status === 201 &&
    interview.json.session.questions.length === 10 &&
    interview.json.session.totalCount === 10 &&
    interview.json.requestedCount === 10 &&
    interview.json.returnedCount === 10 &&
    interview.json.availableCount === jsTopic.count,
    "topic+level count=10 respected exactly (prioritised fill)",
    JSON.stringify({ total: interview.json.session?.totalCount,
      available: interview.json.availableCount }));
  const interview3 = await req("POST", "/api/interview/sessions",
    { token: aliceT, body: { topic: "Mixed", level: "Beginner", count: 3 } });
  assert(interview3.status === 201 &&
    interview3.json.session.questions.length === 3,
    "Mixed/Beginner labels accepted, count=3 exact",
    JSON.stringify(interview3.json).slice(0, 200));

  console.log("Mentor apply + live create/join/host start");
  const apply = await req("POST", "/api/mentor/apply", { token: bobT, body: {
    message: "I would love to mentor beginners on APIs and testing habits." } });
  assert(apply.status === 201 && apply.json.request.status === "pending",
    "mentor apply 201 pending", JSON.stringify(apply.json));
  const applyAgain = await req("POST", "/api/mentor/apply", { token: bobT, body: {
    message: "again" } });
  assert(applyAgain.status === 409, "duplicate pending mentor apply -> 409");

  const live = await req("POST", "/api/live", { token: aliceT, body: {
    title: "Smoke live session", topic: "CSS",
    description: "review2 smoke",
    startsAt: new Date(Date.now() + 2 * 3600e3).toISOString() } });
  assert(live.status === 201 && live.json.session.status === "upcoming",
    "live create 201 upcoming", JSON.stringify(live.json).slice(0, 200));
  const liveId = live.json.session.id;
  const bobStart = await req("POST", `/api/live/${liveId}/start`,
    { token: bobT, body: {} });
  assert(bobStart.status === 403, "non-host start live -> 403");
  const join = await req("POST", `/api/live/${liveId}/join`,
    { token: bobT, body: {} });
  assert(join.status === 200, "bob joins live session");
  const hostStart = await req("POST", `/api/live/${liveId}/start`,
    { token: aliceT, body: {} });
  assert(hostStart.status === 200 && hostStart.json.session.status === "live",
    "host starts live session");

  console.log("Password reset");
  const forgotUnknown = await req("POST", "/api/auth/forgot-password",
    { body: { email: "nobody-smoke@example.com" } });
  assert(forgotUnknown.status === 200 && forgotUnknown.json.ok === true &&
    !forgotUnknown.json.demoResetToken,
    "forgot unknown email -> generic 200, no token");
  const forgot = await req("POST", "/api/auth/forgot-password",
    { body: { email: "carol-smoke@example.com" } });
  assert(forgot.status === 200 && forgot.json.ok === true &&
    typeof forgot.json.demoResetToken === "string" &&
    forgot.json.demoResetToken.length >= 32,
    "forgot known email -> 200 + demoResetToken (demo mode)");
  const badReset = await req("POST", "/api/auth/reset-password", { body: {
    token: "deadbeef".repeat(8), newPassword: "newcarol123" } });
  assert(badReset.status === 400, "reset with bad token -> 400");
  const reset = await req("POST", "/api/auth/reset-password", { body: {
    token: forgot.json.demoResetToken, newPassword: "newcarol123" } });
  assert(reset.status === 200 && reset.json.ok === true, "reset password ok",
    JSON.stringify(reset.json));
  const reuse = await req("POST", "/api/auth/reset-password", { body: {
    token: forgot.json.demoResetToken, newPassword: "another123" } });
  assert(reuse.status === 400, "reset token reuse -> 400");
  const carolOldToken = await req("GET", "/api/auth/me", { token: carolT });
  assert(carolOldToken.status === 401,
    "sessions revoked after reset (old token 401)");
  const oldLogin = await req("POST", "/api/auth/login", { body: {
    email: "carol-smoke@example.com", password: "carol1234" } });
  assert(oldLogin.status === 401, "old password no longer works");
  const newLogin = await req("POST", "/api/auth/login", { body: {
    email: "carol-smoke@example.com", password: "newcarol123" } });
  assert(newLogin.status === 200 && newLogin.json.token,
    "new password login works");

  console.log(`\nSmoke Review 2: ${passed} passed, ${failed} failed`);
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
