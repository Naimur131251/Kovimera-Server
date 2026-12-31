// Build a Kovimera lesson-pack import JSON from extracted lesson packs.
//
// Usage:
//   node make-lesson-import.mjs <folder-with-extracted-packs> [out.json]
//
// Each pack folder must contain manifest.json, captions/{en,bn}.vtt,
// script/script-{en,bn}.md, source/topic.en.json and exam-questions-en.json
// (the layout inside the lesson-pack zips — extract them first, this script
// only reads text/JSON, it never runs code from a pack).
//
// The 4 HTML packs map onto the existing published HTML topics 1-4 (order
// slots). Video URLs are left empty on purpose: upload the 16 mp4 files to
// YouTube as Unlisted, then paste each link in /admin/content (or fill the
// "videos" fields in the JSON before importing).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const PACK_ORDER = [
  // [pack slug, existing topic slug (HTML topics 1-4, by order)]
  ["html-what-html-is-and-how-browsers-read-it", "html-document-structure"],
  ["html-document-structure-doctype-html-head-body", "doctype-and-root-element"],
  ["html-text-elements-headings-paragraphs-and-emphasis", "head-element-and-metadata"],
  ["html-links-and-navigation", "body-and-content-flow"],
];

const root = process.argv[2];
const out = process.argv[3] || "kovimera-html-lessons-import.json";
if (!root) {
  console.error("Usage: node make-lesson-import.mjs <folder-with-extracted-packs> [out.json]");
  process.exit(1);
}

const packDirs = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => join(root, d.name))
  .filter((d) => existsSync(join(d, "manifest.json")));
const bySlug = new Map(
  packDirs.map((d) => [JSON.parse(readFileSync(join(d, "manifest.json"), "utf8")).slug, d]),
);

const read = (dir, rel) => readFileSync(join(dir, rel), "utf8");
const topics = [];
for (const [packSlug, topicSlug] of PACK_ORDER) {
  const dir = bySlug.get(packSlug);
  if (!dir) throw new Error(`Pack not found: ${packSlug} (looked in ${root})`);
  const manifest = JSON.parse(read(dir, "manifest.json"));
  const topicEn = JSON.parse(read(dir, "source/topic.en.json"));
  const examEn = JSON.parse(read(dir, "exam-questions-en.json"));
  const durationSec = Math.round(
    Math.max(...Object.values(manifest.combinations).map((c) => c.durationSeconds || 0)),
  );
  const scriptEn = topicEn.lines.map((l) => l.text).join("\n\n");
  topics.push({
    slug: topicSlug,
    packSlug,
    title: manifest.titles.en,
    summary: topicEn.lines[0]?.text || "",
    minutes: Math.max(5, Math.ceil(durationSec / 60) + 3),
    videoDurationSec: durationSec,
    // Fill these 4 after the YouTube Unlisted uploads (or in the panel).
    videos: { enMan: "", enWoman: "", bnMan: "", bnWoman: "" },
    captions: { en: read(dir, "captions/en.vtt"), bn: read(dir, "captions/bn.vtt") },
    scripts: { en: read(dir, "script/script-en.md"), bn: read(dir, "script/script-bn.md") },
    lesson: {
      what: scriptEn,
      why: "",
      how: "",
      codeExample: (topicEn.cheat.code || []).join("\n"),
    },
    practice: {
      prompt: "Recreate the example from the video, then change the words to make it your own.",
      starterCode: "<!-- Write your HTML here -->\n",
    },
    exam: {
      passMark: 70,
      durationSec: 300,
      questions: examEn.questions.map((q) => ({
        q: q.question,
        options: q.options,
        answer: q.answer,
        explain: q.explanation || "",
        topicTag: manifest.titles.en,
        videoTimestampSec: 0,
      })),
    },
    cheatSheet: {
      sections: [
        { heading: "Remember these", items: topicEn.cheat.points || [] },
        ...(topicEn.cheat.remember
          ? [{ heading: "One line to remember", items: [topicEn.cheat.remember] }]
          : []),
      ],
      code: (topicEn.cheat.code || []).join("\n"),
    },
    status: "published",
  });
  console.log(`${packSlug} -> ${topicSlug} (${examEn.questions.length} questions, ${durationSec}s)`);
}
writeFileSync(out, JSON.stringify({ topics }, null, 2) + "\n");
console.log(`Wrote ${out} with ${topics.length} topics.`);
