// Smoke: lesson video variants (en/bn x man/woman), captions, import,
// role checks, enrollment/lock rules, preferences, regression.
// Run against a demo-mode server:  SMOKE_BASE=http://localhost:5000 node smoke-video-player.mjs
const B = process.env.SMOKE_BASE || "http://localhost:5000";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra); }
};
async function req(path, { method = "GET", token, body } = {}) {
  const r = await fetch(B + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const reg = async (name) => {
  const r = await req("/api/auth/register", {
    method: "POST",
    body: { name, username: name, email: `${name}@test.app`, password: "test1234" },
  });
  if (!r.data?.token) throw new Error("register " + name + " " + JSON.stringify(r));
  return r.data.token;
};

let r = await req("/health");
ok("health", r.status === 200 && r.data.ok);
r = await req("/api/auth/login", { method: "POST", body: { email: "admin@kovimera.app", password: "admin1234" } });
const admin = r.data.token;
ok("admin login", Boolean(admin));

const learner = await reg("vp_learner");
const mod = await reg("vp_mod");
r = await req("/api/admin/users/by-username/vp_mod/role", { method: "PATCH", token: admin, body: { role: "moderator" } });
ok("admin makes moderator", r.status === 200 && r.data.user?.role === "moderator", JSON.stringify(r.data));

const slug1 = "html-document-structure";
const slug2 = "doctype-and-root-element";
const captionsBn = "WEBVTT\n\n1\n00:00:00.000 --> 00:00:04.000\nব্রাউজার লেখাকে ওয়েব পেজে বদলে দেয়।\n";
const captionsEn = "1\n00:00:00,000 --> 00:00:04,000\nA browser turns text into a web page.\n";

// Role checks: learner cannot edit content or import.
r = await req(`/api/admin/content/topics/${slug1}`, { method: "PATCH", token: learner, body: { videos: { bnWoman: "https://youtu.be/dQw4w9WgXcQ" } } });
ok("learner PATCH topic 403", r.status === 403, JSON.stringify(r.data));
r = await req("/api/admin/content/import", { method: "POST", token: learner, body: { topics: [{ slug: slug1 }] } });
ok("learner import 403", r.status === 403);
r = await req(`/api/admin/content/topics/${slug1}`, { method: "PATCH", body: { videos: {} } });
ok("guest PATCH topic 401", r.status === 401);

// Moderator sets variants + captions (YouTube + direct mp4).
r = await req(`/api/admin/content/topics/${slug1}`, {
  method: "PATCH", token: mod,
  body: {
    videos: {
      bnWoman: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      enMan: "https://example.com/lessons/en-man.mp4",
    },
    captions: { bn: captionsBn, en: captionsEn },
    scripts: { en: "Script EN", bn: "Script BN" },
    videoDurationSec: 104,
  },
});
ok("moderator sets videos+captions", r.status === 200 && r.data.topic.videos.bnWoman.includes("youtube"), JSON.stringify(r.data).slice(0, 300));

// Invalid values rejected, topic unchanged.
r = await req(`/api/admin/content/topics/${slug1}`, { method: "PATCH", token: mod, body: { videos: { bnMan: "https://example.com/not-a-video" } } });
ok("invalid variant URL 400", r.status === 400, JSON.stringify(r.data));
r = await req(`/api/admin/content/topics/${slug1}`, { method: "PATCH", token: mod, body: { captions: { bn: "just some text" } } });
ok("invalid caption text 400", r.status === 400);
r = await req(`/api/admin/content/topics/${slug1}`, { token: mod });
ok("topic unchanged after rejects", r.data.topic.videos.bnMan === "" && r.data.topic.captions.bn === captionsBn);

// Learner access: enrollment + sequential lock still enforced.
r = await req(`/api/tech-tracks/html/topics/${slug1}`, { token: learner });
ok("not-enrolled topic 403", r.status === 403, JSON.stringify(r.data));
r = await req("/api/enrollments", { method: "POST", token: learner, body: { kind: "technology", key: "html" } });
ok("enroll html", r.status === 201 || r.status === 200, JSON.stringify(r.data));
r = await req(`/api/tech-tracks/html/topics/${slug1}`, { token: learner });
const t = r.data?.topic || {};
ok("learner gets variants", r.status === 200 && t.hasVideo && t.videos?.bnWoman?.kind === "youtube" && t.videos?.bnWoman?.youtubeId === "dQw4w9WgXcQ" && t.videos?.enMan?.kind === "file", JSON.stringify(t.videos));
ok("learner gets captions en+bn", t.captions?.bn === captionsBn && t.captions?.en === captionsEn);
ok("scripts not exposed to learner", !("scripts" in t));
ok("exam answers not exposed", !JSON.stringify(r.data).includes('"answer"'));
r = await req(`/api/tech-tracks/html/topics/${slug2}`, { token: learner });
ok("locked topic 2 still 403", r.status === 403);

// Import endpoint: patch existing + report unknown slug.
r = await req("/api/admin/content/import", {
  method: "POST", token: mod,
  body: {
    topics: [
      {
        slug: slug2, title: "Document Structure: doctype, html, head, body",
        captions: { bn: captionsBn, en: captionsEn },
        scripts: { en: "Imported script", bn: "আমদানি স্ক্রিপ্ট" },
        exam: { passMark: 70, durationSec: 300, questions: [1, 2, 3].map((n) => ({ q: `Q${n}?`, options: ["right", "wrong"], answer: 0, explain: "right" })) },
        cheatSheet: { sections: [{ heading: "Remember", items: ["doctype first"] }], code: "<!DOCTYPE html>" },
        status: "published",
      },
      { slug: "no-such-topic", title: "Nope" },
    ],
  },
});
ok("import patches + reports unknown", r.status === 200 && r.data.results?.[0]?.ok && r.data.results?.[1]?.ok === false, JSON.stringify(r.data));
r = await req(`/api/admin/content/topics/${slug2}`, { token: admin });
ok("imported scripts/captions stored", r.data.topic.scripts.en === "Imported script" && r.data.topic.captions.en === captionsEn);

// Re-import with empty video placeholders must not wipe existing links.
r = await req("/api/admin/content/import", { method: "POST", token: mod, body: { topics: [{ slug: slug1, videos: { bnWoman: "", enMan: "" }, captions: { bn: "", en: "" } }] } });
ok("re-import empty placeholders ok", r.status === 200 && r.data.results?.[0]?.ok);
r = await req(`/api/admin/content/topics/${slug1}`, { token: mod });
ok("existing links/captions preserved", r.data.topic.videos.bnWoman.includes("youtube") && r.data.topic.captions.bn === captionsBn);

// Legacy single videoUrl still works (mp4 now allowed too).
r = await req(`/api/admin/tech-topics/${slug2}`, { method: "PATCH", token: mod, body: { videoUrl: "https://example.com/legacy.mp4" } });
ok("legacy videoUrl mp4 accepted", r.status === 200 && r.data.hasVideo, JSON.stringify(r.data));

// Preferences persist on profile.
r = await req("/api/users/me", { method: "PATCH", token: learner, body: { videoPreferences: { language: "en", voice: "man", cc: false } } });
ok("save video preferences", r.status === 200 && r.data.user.videoPreferences?.language === "en" && r.data.user.videoPreferences?.cc === false, JSON.stringify(r.data.user?.videoPreferences));
r = await req("/api/auth/me", { token: learner });
ok("preferences on /me", r.data.user.videoPreferences?.voice === "man");

// Regression: watch -> exam flow + lists.
r = await req(`/api/tech-tracks/html/topics/${slug1}/watch`, { method: "POST", token: learner, body: { watchedPercent: 100, completed: true } });
ok("watch complete", r.status === 200, JSON.stringify(r.data));
r = await req(`/api/tech-tracks/html/topics/${slug1}/exam/start`, { method: "POST", token: learner, body: {} });
ok("exam start (practice gate may block)", [200, 201, 400, 403].includes(r.status), JSON.stringify(r.data).slice(0, 200));
r = await req("/api/tech-tracks", { token: learner });
ok("tech tracks list", r.status === 200 && r.data.tracks?.[0]?.modules?.[0]?.topics?.[0]?.hasVideo === true);
r = await req("/api/feed");
ok("feed regression", r.status === 200);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
