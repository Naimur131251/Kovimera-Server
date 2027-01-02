// ============================================================================
// Kovimera — Phase 5 server (technology tracks + content panel; Phase 1-4 preserved)
// ALL backend code lives in this ONE JavaScript file (Express, ESM).
// Sections: 1 Config · 2 Curriculum + comparisons + interview bank ·
//           3 Seed data · 4 Data layer (demo in-memory / MongoDB) ·
//           5 Helpers & auth · 6 Routes (Phase 1 + 2 + 3) · 7 Boot
// Phase 2 adds: stories, groups, messages/study buddies, daily mission,
// spaced revision, mistake notebook, comparisons, Level 4 + a second track
// (Python & Data), mentors/endorsements, challenge, activity graph.
// Phase 3 adds: learning reels, live sessions (Jitsi), an AI mentor in
// hint mode (Gemini when configured, guided rule-based fallback otherwise),
// interview practice, level assessments with verifiable certificates,
// a talent directory, and Full-Stack Web Level 5.
// Phase 4 adds: weekly leaderboard + optional Web Push reminders.
// Phase 5 adds: DB-backed technology tracks (HTML first) edited by admins/
// moderators in a content panel — Video -> Practice -> Exam -> Cheat Sheet
// (watermarked PDF) -> Revision, module/final projects, doubts, device
// sessions with a 2-device limit, and an audit log.
// ============================================================================

import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { randomUUID, createHmac, randomBytes, createHash } from "node:crypto";

dotenv.config();

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const envOr = (key, fallback) => (process.env[key] || "").trim() || fallback;

// ----------------------------------------------------------------------------
// 1. CONFIG — rename the product here and it changes everywhere.
// Demo/admin credentials come from the environment so a live deploy never
// ships known passwords; the fallbacks below are for local/demo use only.
// Set DEMO_EMAIL / DEMO_PASSWORD / ADMIN_EMAIL / ADMIN_PASSWORD on the host
// (see .env.example / render.yaml).
// ----------------------------------------------------------------------------
const CONFIG = {
  name: "Kovimera",
  tagline: "LEARN · PROVE · RISE",
  demoEmail: envOr("DEMO_EMAIL", "demo@kovimera.app").toLowerCase(),
  demoPassword: envOr("DEMO_PASSWORD", "demo1234"),
  adminEmail: envOr("ADMIN_EMAIL", "admin@kovimera.app").toLowerCase(),
  adminPassword: envOr("ADMIN_PASSWORD", "admin1234"),
};

const PORT = Number(process.env.PORT) || 5000;
const DEV_JWT_SECRET = "kovimera-dev-secret-change-me";
const JWT_SECRET = (process.env.JWT_SECRET || "").trim() || DEV_JWT_SECRET;
if (IS_PRODUCTION && (JWT_SECRET === DEV_JWT_SECRET || JWT_SECRET.length < 16)) {
  console.error(
    `[${CONFIG.name}] FATAL: JWT_SECRET is missing or too short. ` +
    "In production (NODE_ENV=production) set JWT_SECRET to a long random " +
    "value (at least 16 characters, ideally 32+) in the host environment. " +
    "Refusing to start with an insecure default.");
  process.exit(1);
}
const MONGODB_URI = (process.env.MONGODB_URI || "").trim();
const MODE = MONGODB_URI ? "mongo" : "demo";
// Optional AI mentor brain. Without a key the mentor runs in guided
// (rule-based hint) mode; the key is only ever sent to Google's API.
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || "").trim() || "gemini-2.5-flash";
// Optional Web Push (Phase 4 PWA). Without VAPID keys push is silently off —
// the app works exactly as before. Generate keys once (see GUIDE):
//   npx web-push generate-vapid-keys
// then set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT on the host.
const VAPID_PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || "").trim();
const VAPID_PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || "").trim();
const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || "").trim() || "mailto:admin@kovimera.app";
const PUSH_ENABLED = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
// Phase 5: secret for short-lived cheat-sheet PDF tokens (falls back to the
// JWT secret) and the per-account active-device limit (demo account exempt).
const CONTENT_TOKEN_SECRET = (process.env.CONTENT_TOKEN_SECRET || "").trim() || JWT_SECRET;
const SESSION_DEVICE_LIMIT = Math.min(5, Math.max(1,
  Number(process.env.SESSION_DEVICE_LIMIT) || 2));

// ----------------------------------------------------------------------------
// 2. CURRICULUM — Full-Stack Web Levels 0–5 (6 concepts per level) plus
//    Python & Data Level 0. Fresh, original structured lessons throughout.
//    Helpers keep every concept in exactly the same shape.
// ----------------------------------------------------------------------------
const flow = (...steps) => steps.map(([label, sub]) => ({ label, sub }));
const quiz = (...items) =>
  items.map(([q, options, answer, explain]) => ({ q, options, answer, explain }));
const TRACK_WEB = "Full-Stack Web";
const TRACK_PYTHON = "Python & Data";
const concept = (slug, title, summary, level, order, minutes, xp, topic, lesson, track = TRACK_WEB) => ({
  slug, title, summary, level, order, minutes, xp, topic, lesson, track,
});

const LEVEL_TITLES = {
  0: "Foundations — How Things Work",
  1: "Build the Page — HTML, CSS, JavaScript",
  2: "Connect the App — APIs & React",
  3: "Own the Backend — Data, Auth, Deploy",
  4: "Scale & Ship — Frameworks, Realtime, Payments, Security",
  5: "Architect & Lead — System Design, Scale, Analytics",
};
// Level titles are per track (Python & Data has its own Level 0).
const TRACK_LEVEL_TITLES = {
  [TRACK_WEB]: LEVEL_TITLES,
  [TRACK_PYTHON]: { 0: "Python Foundations — Code & Data Basics" },
};
const TRACKS = [TRACK_WEB, TRACK_PYTHON];

const CONCEPTS = [
  // ---- Level 0 -------------------------------------------------------------
  concept("how-computers-work", "How Computers Work",
    "CPU, memory, storage and programs — the machine underneath every app you will build.",
    0, 1, 12, 40, "Foundations", {
      what: "A computer is a machine that follows instructions extremely fast. The CPU (processor) does the thinking, RAM is its short-term desk where open programs live, and storage (SSD/HDD) is the long-term shelf where files stay when the power is off. Every app — browser, editor, game — is just a list of instructions the CPU runs step by step.",
      why: "When you know which part does what, errors stop being magic. 'Out of memory', a slow disk, or a frozen tab each point to a different part, and you can guess the fix instead of guessing randomly.",
      how: "You open an app: the operating system copies it from storage into RAM, the CPU executes its instructions one after another (billions per second), and results are drawn to the screen or saved back to storage. Input from keyboard, mouse or network arrives as data the program reacts to.",
      when: "Every time any program runs — including the code you write. Your JavaScript runs on the visitor's CPU, your server code runs on a rented computer in a data centre.",
      where: "In the device in front of you, in phones, and in cloud servers. A 'server' is simply a computer that stays on and answers requests.",
      which: "More RAM helps many open programs; a faster CPU helps heavy calculation; an SSD makes loading feel instant. For web development, RAM and SSD usually matter more than a top CPU.",
      whatIf: "If RAM fills up, the system swaps data to slow storage and everything crawls. If storage fails, files not backed up are gone — which is why Git and cloud copies matter later.",
      flow: flow(
        ["Storage", "App and files saved on SSD"],
        ["RAM", "Loaded into fast short-term memory"],
        ["CPU", "Executes instructions step by step"],
        ["Screen / Network", "Result shown or sent out"],
      ),
      code: { lang: "text", code: "Open editor  -> copied from SSD into RAM\nType code    -> CPU runs editor instructions\nPress save   -> file written back to SSD\nClose editor -> RAM copy released, file stays" },
      quiz: quiz(
        ["Where does an open program live while it runs?",
          ["On the SSD only", "In RAM", "In the monitor", "On the internet"], 1,
          "Running programs are loaded into RAM; storage keeps the saved copy."],
        ["What does the CPU actually do?",
          ["Stores files forever", "Draws the screen by itself", "Executes instructions step by step", "Connects to Wi-Fi"], 2,
          "The CPU fetches and executes instructions — billions per second."],
        ["Your laptop feels slow with 40 tabs open. Most likely cause?",
          ["RAM is full and swapping to storage", "The screen is tired", "Too many files on the desktop", "The battery is old"], 0,
          "Each tab uses RAM; when it runs out, slow storage swapping begins."],
      ),
    }),
  concept("how-the-internet-works", "How the Internet Works",
    "Requests, responses, DNS and IP addresses — what really happens when you open a website.",
    0, 2, 14, 45, "Foundations", {
      what: "The internet is a network of computers that send each other small packets of data. When you open a website, your browser asks a server for files (a request) and the server sends them back (a response). Every device has an IP address, like a house number, and DNS is the phone book that turns names like example.com into those numbers.",
      why: "Every web app you build is requests and responses. Debugging 'the page did not load' means finding which step broke: name lookup, connection, server, or the files themselves.",
      how: "You type a URL. DNS translates the domain to an IP address. Your browser opens a connection to that server and sends an HTTP request ('GET /index.html'). The server replies with HTML, then the browser asks for the CSS, JavaScript and images, and paints the page.",
      when: "On every page load, every API call, every message sent. Frontend and backend talk exactly this way.",
      where: "Between your device and servers worldwide, through routers and undersea cables, usually in well under a second.",
      which: "HTTP is the language of web requests; HTTPS is the same language encrypted, which is why browsers warn on plain HTTP. Always ship HTTPS.",
      whatIf: "If DNS fails, the site 'does not exist' even though the server is fine. If the server is down, you get a timeout or a 5xx error. Each failure looks different — learn to read them.",
      flow: flow(
        ["Type URL", "Browser reads the domain"],
        ["DNS lookup", "Domain -> IP address"],
        ["HTTP request", "Browser asks the server"],
        ["Response", "HTML, CSS, JS come back"],
        ["Render", "Browser paints the page"],
      ),
      code: { lang: "http", code: "GET /index.html HTTP/1.1\nHost: example.com\n\nHTTP/1.1 200 OK\nContent-Type: text/html\n\n<!doctype html> ..." },
      quiz: quiz(
        ["What does DNS do?",
          ["Encrypts passwords", "Turns domain names into IP addresses", "Stores websites", "Speeds up Wi-Fi"], 1,
          "DNS is the phone book: name in, IP address out."],
        ["In a request/response pair, who starts the conversation?",
          ["The server", "The database", "The client (browser)", "DNS"], 2,
          "Clients ask, servers answer. That one rule explains most web architecture."],
        ["Why prefer HTTPS over HTTP?",
          ["It is faster", "Traffic is encrypted", "It needs no server", "It works offline"], 1,
          "HTTPS encrypts data in transit so others on the network cannot read it."],
      ),
    }),
  concept("files-folders-and-terminal", "Files, Folders & the Terminal",
    "Paths, extensions and the command line — the developer's everyday workspace.",
    0, 3, 10, 35, "Foundations", {
      what: "Code lives in files inside folders. A path is an address to a file, and the extension (.js, .html, .css) tells tools what kind of file it is. The terminal is a text window where you type commands to move around folders, run programs and start servers.",
      why: "Every tutorial, error message and deploy step assumes you can find files and run commands. This is the steering wheel of development.",
      how: "Use cd to change folder, ls (or dir) to list files, mkdir to create a folder, and node file.js to run JavaScript. Relative paths start from where you are; absolute paths start from the drive root.",
      when: "Daily: starting projects, installing packages, running servers, using Git.",
      where: "In VS Code's built-in terminal or your system's terminal app — same commands.",
      which: "Graphical file explorers are fine for browsing; the terminal wins for repeatable, scriptable actions.",
      whatIf: "Running a command in the wrong folder is the classic beginner bug: 'file not found' usually means 'wrong place', not 'broken code'. Check with pwd.",
      flow: flow(
        ["pwd", "Where am I?"],
        ["cd project", "Move into the folder"],
        ["ls", "See what is here"],
        ["node index.js", "Run the program"],
      ),
      code: { lang: "bash", code: "cd my-project\nls\nmkdir src\nnode index.js" },
      quiz: quiz(
        ["What does cd do?", ["Deletes a file", "Changes folder", "Copies data", "Closes the terminal"], 1,
          "cd = change directory."],
        ["'Cannot find module' most often means…",
          ["The computer is broken", "You are in the wrong folder or the package is not installed", "The internet is down", "The file is too big"], 1,
          "Check your folder and whether dependencies were installed."],
      ),
    }),
  concept("how-websites-are-built", "How Websites Are Built",
    "Frontend, backend and database — the three layers behind every product.",
    0, 4, 11, 40, "Foundations", {
      what: "A website has a frontend (what users see and click, running in the browser), a backend (server code that enforces rules and talks to data), and usually a database (organised long-term storage). HTML gives structure, CSS gives style, JavaScript gives behaviour.",
      why: "Knowing which layer owns a problem tells you where to fix it: a wrong colour is frontend, a wrong total is backend or data.",
      how: "The browser loads HTML/CSS/JS. When the user acts, frontend code calls the backend API; the backend checks permissions, reads or writes the database, and returns JSON; the frontend updates the screen.",
      when: "In every product with accounts, saved data or payments. A pure brochure page may be frontend only.",
      where: "Frontend on the user's device; backend and database on servers you rent or a platform manages.",
      which: "Static site for fixed content; full-stack app when data changes per user.",
      whatIf: "If the backend is down, the page may still load but data actions fail — which is why good apps show clear error states instead of spinning forever.",
      flow: flow(
        ["User clicks", "Frontend event"],
        ["API call", "Frontend -> backend"],
        ["Database", "Backend reads/writes"],
        ["JSON response", "Frontend re-renders"],
      ),
      code: { lang: "text", code: "Browser (HTML/CSS/JS)\n   |  fetch('/api/posts')\nServer (Express)\n   |  query\nDatabase (MongoDB)" },
      quiz: quiz(
        ["Where does frontend code run?", ["In the database", "In the user's browser", "Only on your laptop", "In DNS"], 1,
          "Frontend = browser. Backend = server."],
        ["Why keep secrets (API keys) on the backend?",
          ["It is faster", "Browser code is visible to everyone", "Databases require it", "CSS cannot hold keys"], 1,
          "Anything shipped to the browser can be read by any visitor."],
      ),
    }),
  concept("developer-tools", "Developer Tools & Debugging",
    "Inspect elements, read the console, watch network calls — find bugs like a pro.",
    0, 5, 10, 35, "Tools", {
      what: "Every browser ships DevTools: Elements (inspect HTML/CSS live), Console (JavaScript errors and logs), and Network (every request and response). Debugging is the skill of narrowing a problem until the cause is obvious.",
      why: "Professionals spend as much time debugging as writing code. DevTools turns guessing into evidence.",
      how: "Reproduce the bug, read the first red console error, check the Network tab for failed requests, and change one thing at a time. console.log values at each step to see where reality diverges from your expectation.",
      when: "Whenever something looks wrong, does nothing, or loads forever.",
      where: "Press F12 or right-click → Inspect in any modern browser.",
      which: "Console for code errors, Network for API problems, Elements for layout problems.",
      whatIf: "If you change five things at once and it works, you learned nothing and may have broken something else. One change, one test.",
      flow: flow(
        ["Reproduce", "Make the bug happen"],
        ["Read error", "First red message"],
        ["Narrow down", "Log values step by step"],
        ["Fix + retest", "Confirm it is gone"],
      ),
      code: { lang: "js", code: "console.log('posts loaded:', posts.length);\n// Red error in Console? Read the first line\n// and the file + line number it points to." },
      quiz: quiz(
        ["An API call fails. Which tab shows it?", ["Elements", "Network", "Sources", "Memory"], 1,
          "Network lists every request with its status code."],
        ["Best first debugging step?", ["Rewrite everything", "Reproduce it and read the first error", "Restart the PC", "Add more code"], 1,
          "Evidence first: reproduce, then read the actual error."],
      ),
    }),
  concept("thinking-like-a-programmer", "Thinking Like a Programmer",
    "Break problems into steps, spot patterns, and write instructions a computer can follow.",
    0, 6, 12, 40, "Foundations", {
      what: "Programming is turning a fuzzy goal into exact steps. Computers do precisely what you say, not what you meant. The core moves are: break the problem down, name the data, list the steps in order, handle the edge cases.",
      why: "Syntax can be Googled; problem decomposition is the actual job. It transfers to every language and framework.",
      how: "Write the steps in plain words first (pseudocode), test them mentally with a simple example, then translate to code. Variables hold data, conditions choose paths, loops repeat work, functions package steps for reuse.",
      when: "Before writing any non-trivial feature — five minutes of steps saves an hour of tangled code.",
      where: "On paper, in comments, or in a notes app; the medium does not matter, the clarity does.",
      which: "Pseudocode for logic, flowcharts for branching, small examples for verifying.",
      whatIf: "Skipping edge cases (empty list, zero, missing value) is where most crashes are born. Ask 'what if this is empty?' every time.",
      flow: flow(
        ["Goal", "What should happen?"],
        ["Data", "What do we know?"],
        ["Steps", "Ordered instructions"],
        ["Edge cases", "Empty? Zero? Missing?"],
        ["Code", "Translate and test"],
      ),
      code: { lang: "text", code: "Goal: show total price\nData: list of item prices\nSteps: total = 0; for each price, add it\nEdge: empty list -> total stays 0" },
      quiz: quiz(
        ["A computer does…", ["What you meant", "Exactly what you wrote", "What looks right", "What it did yesterday"], 1,
          "Literal execution is why precise steps matter."],
        ["First move on a hard problem?", ["Type code fast", "Break it into smaller steps", "Install a library", "Ask for the answer"], 1,
          "Decomposition turns one hard problem into several easy ones."],
      ),
    }),

  // ---- Level 1 -------------------------------------------------------------
  concept("html-structure", "HTML Structure & Semantics",
    "Tags, elements and meaning — build pages that browsers, search engines and screen readers understand.",
    1, 7, 14, 50, "HTML", {
      what: "HTML describes the structure and meaning of a page with elements: headings (h1–h6), paragraphs (p), links (a), images (img), lists, and landmark regions like header, nav, main and footer. Each element is usually an opening tag, content, and a closing tag; attributes add extra information such as href or alt.",
      why: "Semantic HTML gives you accessibility, SEO and maintainable code for free. A button that is really a <button> works with keyboards and screen readers; a clickable <div> does none of that unless you rebuild it by hand.",
      how: "Start with <!doctype html>, a head (title, meta, styles) and a body. Use one h1 per page, nest elements properly, give images meaningful alt text, and label every form input. Think of the document as an outline first, decoration second.",
      when: "Every page, every component. In React you write JSX, but it still becomes these same elements in the browser.",
      where: "In .html files or inside components; the browser parses it into the DOM tree that CSS styles and JavaScript manipulates.",
      which: "button for actions, a for navigation, nav/main/article/section for regions, div/span only when no semantic element fits.",
      whatIf: "Skipping alt text or labels locks out blind users and hurts search ranking. Invalid nesting (a div inside a p) makes browsers 'repair' your page unpredictably.",
      flow: flow(
        ["Outline", "Headings and regions"],
        ["Elements", "Text, links, images, forms"],
        ["Attributes", "href, alt, labels"],
        ["Validate", "Check nesting + a11y"],
      ),
      code: { lang: "html", code: "<main>\n  <h1>My first page</h1>\n  <p>Hello, web.</p>\n  <a href=\"/about\">About me</a>\n  <img src=\"cat.jpg\" alt=\"A cat sleeping\" />\n</main>" },
      quiz: quiz(
        ["Which element is for a clickable action?",
          ["<div onclick>", "<button>", "<span>", "<a> without href"], 1,
          "Real buttons get keyboard focus and screen-reader support for free."],
        ["Why does an <img> need alt text?",
          ["It loads faster", "Screen readers and broken-image cases use it", "SEO only", "It is decorative"], 1,
          "Alt text is the image's meaning for people who cannot see it."],
        ["How many <h1> elements should a page normally have?",
          ["As many as look good", "One main heading", "Zero", "One per section"], 1,
          "One h1 keeps the document outline clear."],
      ),
    }),
  concept("css-layout", "CSS Layout: Flexbox & Grid",
    "Boxes, spacing and modern layout — place anything exactly where it belongs, on any screen.",
    1, 8, 16, 55, "CSS", {
      what: "CSS styles HTML: colours, fonts, spacing and layout. Every element is a box with content, padding, border and margin. Flexbox arranges items in one direction (row or column); Grid arranges them in two dimensions (rows and columns together).",
      why: "Layout is most of visual quality. Flexbox and Grid replaced years of float hacks and make responsive design straightforward.",
      how: "Select elements, set properties. Use display:flex with justify-content and align-items to distribute and centre items; use display:grid with grid-template-columns for galleries and page shells. Prefer gap for spacing between items, and rem units so sizes scale with user font settings.",
      when: "Navbars, cards, forms, dashboards — essentially every screen. Flexbox for a line of things, Grid for a page of things.",
      where: "In stylesheets, style tags, or utility classes like Tailwind that compile to the same properties.",
      which: "One dimension → Flexbox. Two dimensions → Grid. They combine happily: a Grid page containing Flexbox cards.",
      whatIf: "Fixed pixel widths overflow small phones. Use max-width, percentages and minmax() so layouts bend instead of break.",
      flow: flow(
        ["Box model", "Content + padding + border + margin"],
        ["Flexbox", "One-direction layout"],
        ["Grid", "Rows and columns"],
        ["Responsive", "Bend, do not break"],
      ),
      code: { lang: "css", code: ".row {\n  display: flex;\n  gap: 16px;\n  align-items: center;\n  justify-content: space-between;\n}\n.gallery {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));\n  gap: 16px;\n}" },
      quiz: quiz(
        ["A navbar with logo left and links right is a job for…",
          ["Grid only", "Flexbox with justify-content: space-between", "Floats", "Tables"], 1,
          "One row, distributed ends — classic Flexbox."],
        ["What does gap do in Flexbox/Grid?",
          ["Adds page margins", "Spaces items apart", "Hides overflow", "Sets font size"], 1,
          "gap is clean spacing between layout items."],
        ["Why avoid fixed 1200px widths?",
          ["They are slow", "They overflow small screens", "Browsers ignore them", "They break colours"], 1,
          "Fluid widths with max-width adapt to any device."],
      ),
    }),
  concept("javascript-basics", "JavaScript Basics",
    "Variables, types, functions and logic — the language that makes pages interactive.",
    1, 9, 18, 60, "JavaScript", {
      what: "JavaScript is the programming language of the browser (and, via Node.js, of servers too). You store data in variables (let/const), work with types (string, number, boolean, array, object), make decisions with if/else, repeat with loops, and package steps into functions.",
      why: "HTML and CSS are static; JavaScript reacts to clicks, fetches data and updates the page without reloading. It is also the language of this whole stack — frontend, backend, tooling.",
      how: "Declare data with const by default, let when it changes. Write small functions that take inputs and return outputs. Use array methods like map/filter/find instead of manual loops where they read clearer, and template literals for building strings.",
      when: "Any interaction: menus, forms, live search, games, and all server logic in Node.",
      where: "In the browser via <script> or bundled modules, and on servers via Node.js.",
      which: "const first; arrow functions for short callbacks; === for comparisons (never ==, which coerces types surprisingly).",
      whatIf: "Reading a property of undefined throws and stops your script. Guard with optional chaining (user?.name) and defaults.",
      flow: flow(
        ["Data", "Variables and types"],
        ["Logic", "if / else decisions"],
        ["Repeat", "Loops and array methods"],
        ["Functions", "Reusable steps"],
      ),
      code: { lang: "js", code: "const prices = [120, 80, 200];\nconst total = prices.reduce((sum, p) => sum + p, 0);\nconsole.log(`Total: ${total}`); // Total: 400\n\nfunction greet(name) {\n  return `Hello, ${name}!`;\n}" },
      quiz: quiz(
        ["Which declares a value that should not be reassigned?",
          ["var", "let", "const", "static"], 2,
          "const by default; let only when reassignment is needed."],
        ["What does [1,2,3].map(n => n * 2) return?",
          ["[1,2,3]", "[2,4,6]", "6", "undefined"], 1,
          "map transforms each item into a new array."],
        ["Why use === instead of ==?",
          ["It is shorter", "It avoids surprising type coercion", "It is faster only", "== is invalid"], 1,
          "=== compares value and type; == converts types first."],
      ),
    }),
  concept("responsive-design", "Responsive Design",
    "One site, every screen — fluid layouts, media queries and mobile-first thinking.",
    1, 10, 12, 45, "CSS", {
      what: "Responsive design means a page adapts to phones, tablets and desktops instead of assuming one size. Tools: fluid units (%, rem, vw), flexible images, Flexbox/Grid, and media queries that apply different styles past certain widths (breakpoints).",
      why: "Most visitors are on phones. A site that needs pinch-zoom loses them in seconds.",
      how: "Design mobile-first: write the small-screen layout, then add min-width media queries to enhance for larger screens. Test by resizing the browser and with DevTools device emulation.",
      when: "Every public page. Internal tools still benefit — people check dashboards on phones.",
      where: "In CSS, or via responsive utility prefixes in Tailwind (sm:, md:, lg:).",
      which: "Content decides breakpoints, not specific devices: change layout when it starts looking broken.",
      whatIf: "Hiding important content on mobile ('display:none for phones') usually means mobile users get a worse product, not a simpler one.",
      flow: flow(
        ["Mobile first", "Small screen layout"],
        ["Fluid units", "%, rem, max-width"],
        ["Breakpoints", "Enhance as width grows"],
        ["Test", "Resize + real devices"],
      ),
      code: { lang: "css", code: ".cards { display: grid; gap: 16px; }\n@media (min-width: 768px) {\n  .cards { grid-template-columns: repeat(3, 1fr); }\n}" },
      quiz: quiz(
        ["Mobile-first means…",
          ["Building a separate mobile site", "Styling small screens first, enhancing upward", "Ignoring desktop", "Using only media queries"], 1,
          "Base styles for phones; min-width queries add desktop layout."],
        ["A good breakpoint is chosen when…",
          ["A new phone launches", "The layout starts to break", "At exactly 1000px always", "Never"], 1,
          "Let content, not device names, decide."],
      ),
    }),
  concept("git-and-github", "Git & GitHub",
    "Version control without fear — commit, branch, push, and collaborate safely.",
    1, 11, 14, 50, "Tools", {
      what: "Git tracks changes to your code as a series of snapshots called commits. GitHub hosts those repositories online so you can back up work, share it, and collaborate through branches and pull requests. A branch is a parallel line of work you can merge back when ready.",
      why: "Git is your undo button for the whole project and the industry's default collaboration tool. Employers read your GitHub like a portfolio.",
      how: "git init once, then repeat: edit files, git add, git commit -m 'message'. git push sends commits to GitHub; git pull brings others' work down. Branch for features, merge via pull request, resolve conflicts by choosing the right lines.",
      when: "From day one of any project — small, frequent commits with clear messages.",
      where: "Git on your machine; GitHub (or GitLab) as the shared remote copy.",
      which: "Commit early and often; never commit secrets (.env, keys) — use .gitignore.",
      whatIf: "A secret pushed to a public repo is compromised forever, even if deleted later. Rotate it immediately; history remembers.",
      flow: flow(
        ["Edit", "Change files"],
        ["add + commit", "Snapshot with message"],
        ["push", "Send to GitHub"],
        ["Pull request", "Review and merge"],
      ),
      code: { lang: "bash", code: "git init\ngit add .\ngit commit -m \"Add homepage layout\"\ngit branch feature/login\ngit push origin main" },
      quiz: quiz(
        ["What is a commit?",
          ["A backup of the whole PC", "A snapshot of changes with a message", "A branch", "A deploy"], 1,
          "Commits are named snapshots you can return to."],
        ["You accidentally pushed an API key publicly. First move?",
          ["Delete the file and relax", "Rotate/revoke the key immediately", "Rename the repo", "Nothing, it is fine"], 1,
          "History keeps it; only rotating the key makes it useless."],
        ["Branches let you…",
          ["Work in parallel without breaking main", "Store secrets", "Speed up Git", "Skip commits"], 0,
          "Isolated lines of work, merged when ready."],
      ),
    }),
  concept("accessibility-basics", "Accessibility Basics",
    "Build for everyone — keyboard, contrast, labels and focus states.",
    1, 12, 11, 45, "HTML", {
      what: "Accessibility (a11y) means people using keyboards, screen readers, magnification or voice control can use your site. The foundations: semantic HTML, sufficient colour contrast, visible focus outlines, labels on inputs, and alt text on images.",
      why: "It is the right thing, often the law, and it improves UX for everyone — including you in bright sunlight with one hand free.",
      how: "Tab through your page: can you reach and see every interactive element? Check contrast ratios (4.5:1 for normal text). Never remove focus outlines without replacing them. Test with a screen reader occasionally.",
      when: "During design and build, not as a final patch — retrofitting costs far more.",
      where: "In markup and CSS choices; automated checkers (Lighthouse, axe) catch the easy half.",
      which: "Native elements first; ARIA only when native HTML cannot express the widget.",
      whatIf: "Colour alone should never carry meaning ('red fields are wrong') — add text or icons too, for colour-blind users.",
      flow: flow(
        ["Semantics", "Real buttons, labels, headings"],
        ["Contrast", "Readable text ratios"],
        ["Keyboard", "Tab order + visible focus"],
        ["Test", "Lighthouse + screen reader"],
      ),
      code: { lang: "html", code: "<label for=\"email\">Email</label>\n<input id=\"email\" type=\"email\" />\n<button type=\"submit\">Join</button>" },
      quiz: quiz(
        ["Removing focus outlines without replacement harms…",
          ["Nobody", "Keyboard users who cannot see where they are", "SEO only", "Load speed"], 1,
          "Focus visibility is how keyboard users navigate."],
        ["First rule of ARIA?",
          ["Use it everywhere", "Prefer native HTML elements", "ARIA replaces labels", "Only for images"], 1,
          "Native semantics beat bolted-on ARIA."],
      ),
    }),

  // ---- Level 2 -------------------------------------------------------------
  concept("what-is-an-api", "What Is an API?",
    "The contract between frontend and backend — endpoints, methods, status codes and JSON.",
    2, 13, 15, 60, "Backend", {
      what: "An API (Application Programming Interface) is a defined way for two programs to talk. A web API exposes endpoints — URLs like GET /api/posts — that accept requests and return data, usually JSON. The HTTP method says the intent: GET reads, POST creates, PATCH updates, DELETE removes. Status codes report the outcome: 200 OK, 201 created, 400 bad input, 401 not logged in, 404 not found, 500 server error.",
      why: "APIs decouple frontend from backend: the same API can power a website, a mobile app and a partner integration. Almost every modern product is 'a nice UI over an API'.",
      how: "Design resources as nouns (/users, /posts), use methods as verbs, validate input on the server, and always return predictable JSON — data on success, { error: '...' } on failure. The frontend calls it with fetch and renders whatever comes back, including error states.",
      when: "Whenever data must be shared, saved, or protected: accounts, feeds, payments, search.",
      where: "On your server (Express, Next.js routes) or a third party's (weather, maps, payments).",
      which: "REST over HTTP/JSON is the default for web apps; reach for GraphQL or websockets only when their specific strengths are needed.",
      whatIf: "An API that trusts the client ('the form already validated it') will be abused by anyone with curl. The server must re-check everything: auth, ownership, input shape.",
      flow: flow(
        ["Frontend", "fetch('/api/posts')"],
        ["Endpoint", "Route + method match"],
        ["Server logic", "Auth, validate, query"],
        ["JSON response", "Data or { error }"],
        ["Render", "UI updates / error state"],
      ),
      code: { lang: "js", code: "// Frontend\nconst res = await fetch('/api/posts');\nconst data = await res.json();\n\n// Backend (Express)\napp.get('/api/posts', (req, res) => {\n  res.json({ posts });\n});" },
      quiz: quiz(
        ["Which method creates a new resource?",
          ["GET", "POST", "DELETE", "HEAD"], 1,
          "POST creates; GET only reads and must not change data."],
        ["A 401 status code means…",
          ["Server crashed", "Not authenticated — log in first", "Page moved", "Success"], 1,
          "401 = who are you? 403 = I know you, but no."],
        ["Why validate input again on the server?",
          ["Forms are slow", "Anyone can call the API directly, bypassing your UI", "JSON requires it", "Browsers demand it"], 1,
          "The client is untrusted territory; the server is the gatekeeper."],
      ),
    }),
  concept("fetch-and-json", "Fetch & JSON in Practice",
    "Load real data into the page — async/await, loading states and honest error handling.",
    2, 14, 13, 55, "JavaScript", {
      what: "fetch() is the browser's built-in way to make HTTP requests; it returns a Promise. JSON is the text format APIs use for structured data — objects, arrays, strings, numbers, booleans, null. async/await lets you write asynchronous code that reads top-to-bottom.",
      why: "Real apps are mostly 'fetch data, show data'. Handling the waiting and the failing gracefully is what separates a demo from a product.",
      how: "await the fetch, check res.ok, await res.json(), then render. Wrap in try/catch, show a loading indicator while waiting, and an error message with a retry when it fails. Send data with method, headers and a JSON.stringify body.",
      when: "Feeds, search, forms, dashboards — any dynamic content.",
      where: "Browser code (and Node 18+, which also has fetch).",
      which: "Native fetch for most cases; a data library (React Query/SWR) when caching and refetching get complex.",
      whatIf: "fetch only rejects on network failure — a 404 or 500 still 'succeeds'. Forgetting the res.ok check means rendering error JSON as if it were data.",
      flow: flow(
        ["Loading state", "Skeleton / spinner"],
        ["fetch", "Request in flight"],
        ["Check res.ok", "Handle 4xx/5xx"],
        ["Render or error", "Data, or retry UI"],
      ),
      code: { lang: "js", code: "async function loadPosts() {\n  try {\n    const res = await fetch('/api/posts');\n    if (!res.ok) throw new Error('Failed to load');\n    const { posts } = await res.json();\n    return posts;\n  } catch (err) {\n    showError(err.message);\n  }\n}" },
      quiz: quiz(
        ["fetch() rejects its Promise when…",
          ["Status is 404", "Status is 500", "Network fails entirely", "JSON is empty"], 2,
          "HTTP error statuses still resolve — check res.ok yourself."],
        ["JSON.stringify does what?",
          ["Parses text to object", "Turns an object into JSON text", "Encrypts data", "Validates a form"], 1,
          "stringify: object → text. parse: text → object."],
      ),
    }),
  concept("react-components", "React Components",
    "Build UIs from reusable pieces — props in, JSX out.",
    2, 15, 15, 60, "React", {
      what: "React builds interfaces from components: functions that receive props (inputs) and return JSX describing UI. Compose small components (Button, Card, Avatar) into screens. When data changes, React re-renders the affected components and updates the DOM efficiently.",
      why: "Component thinking scales: fix a Button once, every screen improves. It is also the most hired frontend skill in the industry.",
      how: "Split UI by responsibility, pass data down via props, render lists with map and stable keys, and keep components focused on one job. JSX looks like HTML but is JavaScript — className not class, {} for expressions.",
      when: "Any interactive UI beyond a page or two; Next.js builds on React for full apps.",
      where: "In .tsx/.jsx files; components render in the browser or on the server (Next.js).",
      which: "Function components with hooks — the modern standard. Class components are legacy.",
      whatIf: "Using array index as key breaks list updates when items reorder. Use the item's real id.",
      flow: flow(
        ["Split UI", "Screens -> components"],
        ["Props in", "Data flows down"],
        ["JSX out", "Describe the UI"],
        ["Re-render", "Data change -> update"],
      ),
      code: { lang: "tsx", code: "function PostCard({ post }) {\n  return (\n    <article>\n      <h3>{post.title}</h3>\n      <p>{post.body}</p>\n    </article>\n  );\n}" },
      quiz: quiz(
        ["Props are…", ["Mutable global state", "Inputs passed from parent to child", "CSS classes", "Server data only"], 1,
          "Data flows down through props; children do not edit them."],
        ["List keys should be…", ["Random each render", "The array index always", "Stable unique ids", "The item text"], 2,
          "Stable ids let React track items across re-renders."],
      ),
    }),
  concept("state-and-props", "State, Props & Events",
    "Make components remember and react — useState, controlled inputs, lifting state up.",
    2, 16, 14, 60, "React", {
      what: "Props are inputs from a parent; state is a component's own memory. useState gives a component a value plus a setter; calling the setter re-renders with the new value. Events (onClick, onChange) connect user actions to state changes.",
      why: "State is where interactivity lives: open menus, typed text, fetched data, selected tabs. Mastering it is mastering React's core loop.",
      how: "Declare state near where it is used; if siblings need it, lift it to their common parent and pass down values + callbacks. Controlled inputs bind value to state and update on every keystroke. Never mutate state directly — create new arrays/objects.",
      when: "Forms, toggles, filters, counters, fetched-data holders.",
      where: "Inside components via hooks; shared app state may later move to context or a store.",
      which: "Local state first; context for theme/auth; a store library only when prop-drilling truly hurts.",
      whatIf: "Mutating state in place (posts.push(x)) often skips re-render because React compares references. Always produce a new reference.",
      flow: flow(
        ["Event", "Click / typing"],
        ["setState", "New value stored"],
        ["Re-render", "UI reflects state"],
        ["Lift up", "Share via parent"],
      ),
      code: { lang: "tsx", code: "const [count, setCount] = useState(0);\n<button onClick={() => setCount(count + 1)}>\n  Clicked {count} times\n</button>" },
      quiz: quiz(
        ["Calling a state setter does what?",
          ["Mutates silently", "Schedules a re-render with the new value", "Reloads the page", "Saves to database"], 1,
          "State change → re-render is React's heartbeat."],
        ["Two siblings need the same value. You should…",
          ["Duplicate state in both", "Lift state to their common parent", "Use a global variable", "Store it in CSS"], 1,
          "Lift up, pass down: one source of truth."],
      ),
    }),
  concept("routing-and-forms", "Routing & Forms",
    "Many pages, one app — URLs, navigation and validated user input.",
    2, 17, 13, 55, "React", {
      what: "Routing maps URLs to screens (/feed, /users/maya, /concepts/what-is-an-api) so links are shareable and the back button works. Forms collect input; controlled components validate as you type and submit to an API.",
      why: "URLs are the web's superpower: bookmarkable, shareable, crawlable. Forms are how users create everything — posts, accounts, orders.",
      how: "In Next.js, folders become routes and [slug] folders become dynamic segments. For forms: controlled inputs, validate on submit (and gently while typing), disable the button while sending, show server errors next to fields.",
      when: "Any app with more than one screen or any user-created content.",
      where: "Client router or framework file routing; submission goes to your API.",
      which: "File-based routing (Next.js) for full apps; React Router for pure SPAs.",
      whatIf: "Client-only validation is UX, not security — the server must validate again, always.",
      flow: flow(
        ["URL", "/concepts/[slug]"],
        ["Route match", "Screen component"],
        ["Form submit", "Validate, then POST"],
        ["Feedback", "Success or field errors"],
      ),
      code: { lang: "tsx", code: "// app/concepts/[slug]/page.tsx\nexport default function ConceptPage({ params }) {\n  return <h1>Concept: {params.slug}</h1>;\n}" },
      quiz: quiz(
        ["Dynamic route segments like [slug] let you…",
          ["Hide pages", "Serve many items from one template", "Skip the server", "Encrypt URLs"], 1,
          "One template, thousands of concept pages."],
        ["While a form submits, the button should…",
          ["Stay clickable for retries", "Be disabled to prevent double-submit", "Disappear", "Turn red"], 1,
          "Prevent duplicate posts/orders with a pending state."],
      ),
    }),
  concept("typescript-basics", "TypeScript Basics",
    "Types that catch bugs before users do — interfaces, unions and safe refactoring.",
    2, 18, 13, 55, "TypeScript", {
      what: "TypeScript is JavaScript plus a type system: you annotate what shape data has (string, number, Post[], { id: string }), and the compiler flags mismatches before the code runs. It compiles away to plain JavaScript.",
      why: "Most runtime crashes are 'undefined is not a function' style shape mistakes. Types catch them in the editor, and make refactoring large codebases safe.",
      how: "Type your props, API responses and function signatures. Use interfaces/types for objects, union types for fixed options ('project' | 'progress' | 'question'), and let inference handle the rest. Avoid any — it switches the safety off.",
      when: "Any project that will grow or be shared; the default for serious React/Next.js work.",
      where: "In .ts/.tsx files; checked by the editor and build, erased at runtime.",
      which: "Strict mode on; type boundaries (API, props) thoroughly, internals lightly.",
      whatIf: "Types do not validate real API data at runtime — a lying server still breaks you. Validate untrusted input separately.",
      flow: flow(
        ["Annotate", "Shapes for data"],
        ["Editor checks", "Errors as you type"],
        ["Refactor safely", "Compiler finds breakage"],
        ["Compile", "Plain JS ships"],
      ),
      code: { lang: "ts", code: "type Post = {\n  id: string;\n  title: string;\n  tags: string[];\n};\nfunction headline(post: Post): string {\n  return post.title.toUpperCase();\n}" },
      quiz: quiz(
        ["TypeScript types exist…", ["At runtime in the browser", "Only at compile time", "In the database", "In CSS"], 1,
          "Types are erased; they protect you while writing code."],
        ["Using `any` everywhere…", ["Speeds the app", "Disables the safety you adopted TS for", "Is required", "Improves inference"], 1,
          "any is an escape hatch, not a strategy."],
      ),
    }),

  // ---- Level 3 -------------------------------------------------------------
  concept("databases-and-mongodb", "Databases & MongoDB",
    "Store data that survives restarts — collections, documents, queries and indexes.",
    3, 19, 16, 65, "Database", {
      what: "A database stores data durably and answers queries fast. MongoDB is a document database: data lives in collections of JSON-like documents, so a user document can hold name, email, skills and progress in one flexible shape. SQL databases instead split data into strict tables joined by keys.",
      why: "In-memory data dies on restart and cannot be shared between servers. Every real product — accounts, posts, orders — needs a database, and choosing shapes well prevents painful migrations.",
      how: "Model around how you query: embed data you read together (a post's tags), reference data that lives independently (a post's author). Query with filters (find({ authorId })), sort and limit for feeds, and add indexes on fields you filter by often.",
      when: "As soon as data must persist or be shared: users, content, progress, payments.",
      where: "Managed cloud (MongoDB Atlas free tier) or self-hosted; your server connects with a connection string kept in environment variables.",
      which: "MongoDB for flexible, document-shaped app data; PostgreSQL when relations and transactions dominate. Both are respectable defaults.",
      whatIf: "No index on a growing collection means every query scans everything — fine at 100 rows, painful at 100,000. Index your hot query paths early.",
      flow: flow(
        ["Model", "Documents around queries"],
        ["Insert", "Save users, posts"],
        ["Query", "Filter, sort, limit"],
        ["Index", "Fast lookups at scale"],
      ),
      code: { lang: "js", code: "await db.collection('posts').insertOne({\n  title: 'My first API',\n  authorId: user.id,\n  tags: ['backend'],\n  createdAt: new Date(),\n});\nconst feed = await db.collection('posts')\n  .find({}).sort({ createdAt: -1 }).limit(20).toArray();" },
      quiz: quiz(
        ["A MongoDB document is most like…",
          ["A spreadsheet row only", "A JSON object", "A CSS rule", "An image"], 1,
          "Documents are JSON-like, nested fields included."],
        ["Why add an index?",
          ["To encrypt data", "To make filtered queries fast at scale", "To back up data", "To validate input"], 1,
          "Indexes trade a little write cost for fast reads."],
        ["Connection strings with passwords belong…",
          ["In the repo README", "In environment variables, never committed", "In frontend code", "In the page title"], 1,
          "Secrets live in env vars; repos get leaked, envs rotate."],
      ),
    }),
  concept("express-servers", "Express Servers",
    "Build your backend — routes, middleware, and clean JSON responses.",
    3, 20, 15, 60, "Backend", {
      what: "Express is the standard Node.js web framework: you define routes (app.get('/api/posts', handler)), and middleware functions that run before handlers — parsing JSON, checking auth, logging, handling errors. It turns HTTP requests into function calls and your return values into responses.",
      why: "It is small, unopinionated and everywhere: understanding Express means understanding most Node backends, and the request/response cycle itself.",
      how: "Create the app, add cors and express.json(), mount routes, validate input, return JSON with correct status codes, and finish with a 404 + error handler so failures are predictable. Keep secrets and config in environment variables.",
      when: "Any custom API: auth, feeds, payments, webhooks, admin tools.",
      where: "On a server or platform (Render, Railway, a VPS); locally on http://localhost:5000 during development.",
      which: "Express for control and learning; frameworks like NestJS when a large team wants enforced structure.",
      whatIf: "Forgetting error handling means one bad request can hang or crash the process. Wrap async handlers and always respond — even on failure.",
      flow: flow(
        ["Request arrives", "Method + path"],
        ["Middleware", "CORS, JSON, auth"],
        ["Route handler", "Logic + database"],
        ["JSON response", "Status + body"],
      ),
      code: { lang: "js", code: "import express from 'express';\nconst app = express();\napp.use(express.json());\napp.get('/api/health', (req, res) => {\n  res.json({ ok: true });\n});\napp.listen(5000);" },
      quiz: quiz(
        ["Middleware runs…", ["After the response", "Before route handlers, in order", "Only on errors", "In the browser"], 1,
          "Middleware is a pipeline each request flows through."],
        ["express.json() is needed to…", ["Send JSON", "Parse JSON request bodies", "Compress responses", "Enable CORS"], 1,
          "Without it, req.body is empty for JSON posts."],
      ),
    }),
  concept("authentication-and-jwt", "Authentication & JWT",
    "Who are you, and may you? — hashed passwords, tokens and protected routes.",
    3, 21, 15, 65, "Backend", {
      what: "Authentication proves identity (login); authorization decides permissions (roles). Passwords are stored hashed with bcrypt — never plain, never reversible. After login the server issues a JWT: a signed token the client sends with each request so the server can verify identity without session storage.",
      why: "Accounts are the backbone of personalised products, and auth mistakes leak real people's data. Getting hashing, tokens and role checks right is non-negotiable.",
      how: "Register: hash the password, store the user. Login: compare hash, sign a JWT containing the user id and role with a secret. Middleware verifies the token on protected routes and attaches the user; admin routes additionally check role. Tokens expire; secrets live in env vars.",
      when: "Any feature tied to a person: profiles, posting, progress, payments.",
      where: "Hashing and signing on the server only. The client stores the token and sends Authorization: Bearer <token>.",
      which: "JWT for stateless APIs and mobile clients; server sessions/cookies for classic web apps. Both need HTTPS.",
      whatIf: "A leaked JWT secret lets anyone forge admin tokens. Rotate it and every token dies — plan for that day before it comes.",
      flow: flow(
        ["Register", "Hash password, store"],
        ["Login", "Verify, sign JWT"],
        ["Request", "Bearer token attached"],
        ["Middleware", "Verify + role check"],
      ),
      code: { lang: "js", code: "const hash = await bcrypt.hash(password, 10);\nconst token = jwt.sign(\n  { sub: user.id, role: user.role },\n  process.env.JWT_SECRET,\n  { expiresIn: '7d' },\n);" },
      quiz: quiz(
        ["Passwords should be stored…", ["Plain text", "Encrypted reversibly", "Hashed with bcrypt", "In the JWT"], 2,
          "Hashing is one-way; login compares hashes, never originals."],
        ["A JWT's signature proves…", ["The password", "The token was issued by your server and unaltered", "The user is admin", "The request is fast"], 1,
          "Anyone can read a JWT; only your secret can sign one."],
      ),
    }),
  concept("rest-api-design", "REST API Design",
    "Design endpoints other developers love — resources, errors, pagination.",
    3, 22, 12, 55, "Backend", {
      what: "REST is a convention for APIs: resources as plural nouns (/posts, /users/:username), methods as verbs, status codes that mean something, and consistent JSON shapes. Good design also covers error format, pagination for long lists, and versioning when shapes must change.",
      why: "A predictable API is faster to build against, easier to debug, and survives new clients. Inconsistent shapes are where frontend bugs breed.",
      how: "Sketch the contract before coding: routes, request/response examples, error cases. Return { error } consistently, paginate feeds (?page=&limit=), and never break existing fields silently — add, deprecate, then remove.",
      when: "Before building any API others (including future you) will consume.",
      where: "In a README or contract doc next to the server code.",
      which: "REST/JSON default; document with examples, not just prose.",
      whatIf: "Returning 200 with an error message inside breaks every client's error handling. Status codes are part of the contract.",
      flow: flow(
        ["Resources", "Nouns, plural"],
        ["Methods", "GET/POST/PATCH/DELETE"],
        ["Shapes", "Consistent JSON + errors"],
        ["Pagination", "Bounded list responses"],
      ),
      code: { lang: "text", code: "GET    /api/posts          list (paginated)\nPOST   /api/posts          create\nGET    /api/posts/:id      one post\nDELETE /api/posts/:id      remove (admin)\nError: 400 { \"error\": \"Title is required\" }" },
      quiz: quiz(
        ["Best route for creating a comment on post 9?",
          ["POST /api/makeComment", "POST /api/posts/9/comments", "GET /api/comments/new", "POST /api/do-it"], 1,
          "Nouns + hierarchy + method-as-verb."],
        ["Why paginate list endpoints?",
          ["Style points", "Unbounded lists get slow and heavy as data grows", "JSON requires it", "To hide data"], 1,
          "Bound every response size from day one."],
      ),
    }),
  concept("deployment-and-hosting", "Deployment & Hosting",
    "Ship it — free tiers, environment variables, domains and HTTPS.",
    3, 23, 12, 55, "Tools", {
      what: "Deployment puts your app on the public internet: frontend on a static/edge host (Cloudflare Pages, Vercel), backend on a server platform (Render, Railway), database on a managed service (Atlas). Environment variables carry secrets and config per environment; a custom domain plus HTTPS makes it feel real.",
      why: "Code on your laptop helps nobody. Shipping early — even imperfectly — is how portfolios, users and feedback happen.",
      how: "Push to GitHub, connect the repo to the host, set build/start commands and env vars, deploy, then test the live URL like a stranger. Watch free-tier limits (sleep, bandwidth, build minutes) so launches do not surprise you.",
      when: "As soon as a first slice works; then on every meaningful improvement.",
      where: "Free tiers are perfect for learning and portfolios; paid tiers buy uptime and scale.",
      which: "Static frontend + separate API server is a flexible, cheap default architecture.",
      whatIf: "Works locally, breaks live — usually env vars, CORS origins, or case-sensitive file paths. Check those three first.",
      flow: flow(
        ["Push", "GitHub repo updated"],
        ["Build", "Host installs + builds"],
        ["Env vars", "Secrets configured"],
        ["Live URL", "Test like a stranger"],
      ),
      code: { lang: "bash", code: "# Server start command on the host:\nnpm start\n# Env vars to set on the host:\n# PORT, JWT_SECRET, MONGODB_URI, CLIENT_URL" },
      quiz: quiz(
        ["Secrets on a host belong in…", ["The repo", "Environment variables", "Frontend code", "The README"], 1,
          "Env vars per environment; never committed."],
        ["Live site cannot call your API; local works. First suspect?",
          ["CSS", "CORS allowed origins / CLIENT_URL", "Font loading", "Git branch name"], 1,
          "CORS and env config cause most deploy-day API failures."],
      ),
    }),
  concept("testing-and-debugging", "Testing & Debugging Systems",
    "Prove it works — smoke tests, edge cases and reading logs calmly.",
    3, 24, 12, 55, "Tools", {
      what: "Testing means verifying behaviour on purpose: unit tests for functions, API smoke tests (register → login → create → read), and manual checks of real user journeys. Logs are your server's diary — structured, timestamped, and the first place to look when production misbehaves.",
      why: "Confidence to change code comes from tests. Without them, every fix risks breaking something silent, and releases become fear.",
      how: "Test the happy path and the edges: empty input, wrong password, missing token, huge lists. Automate the critical flows, run them before deploys, and when a bug escapes, add the test that would have caught it.",
      when: "Before every deploy, after every fix, and whenever code will be touched again.",
      where: "Locally, in CI on each push, and via health endpoints in production.",
      which: "A few end-to-end smoke tests beat hundreds of brittle unit tests for small apps; grow coverage where bugs actually occur.",
      whatIf: "Tests that always pass prove nothing. Break the code on purpose once to confirm the test can fail.",
      flow: flow(
        ["Happy path", "Main flow works"],
        ["Edge cases", "Empty, wrong, missing"],
        ["Automate", "Run before deploy"],
        ["Logs", "Watch production"],
      ),
      code: { lang: "bash", code: "curl -s localhost:5000/api/health\ncurl -s -X POST localhost:5000/api/auth/demo \\\n  -H 'Content-Type: application/json' -d '{}'" },
      quiz: quiz(
        ["A smoke test verifies…", ["Every pixel", "Critical flows work end to end", "Code style", "Database size"], 1,
          "Smoke = the building is not on fire: core journeys pass."],
        ["A production bug is fixed. Next step?",
          ["Move on", "Add a test that would have caught it", "Delete logs", "Rewrite the module"], 1,
          "Regression tests turn one bug into permanent protection."],
      ),
    }),
  // ---- Full-Stack Web, Level 4 ---------------------------------------------
  concept("nextjs-app-router", "Next.js App Router & Server Components",
    "Full-stack React in one framework — file routing, server rendering and data fetching without a separate API for every page.",
    4, 25, 18, 80, "Next.js", {
      what: "Next.js is a React framework that adds routing, server rendering and backend endpoints to React. With the App Router, folders under app/ become routes, page.tsx files become screens, and components render on the server by default (Server Components) — they can read databases directly and ship zero JavaScript to the browser. Adding 'use client' turns a component into a Client Component that can use state, effects and browser APIs.",
      why: "Server Components make pages faster (less JS, data fetched where it lives) and SEO-friendly, while Client Components keep interactivity. Knowing which side of that boundary code runs on is the core Next.js skill employers test.",
      how: "Fetch data in Server Components with async/await, pass plain data down to small Client Components for buttons and forms, use route handlers (app/api/.../route.ts) for webhooks and public APIs, and loading.tsx / error.tsx for instant feedback states. Keep secrets in server code and env vars only.",
      when: "Marketing pages, dashboards, e-commerce — any React product that needs SEO, fast first paint, or a backend in the same repo.",
      where: "Server Components run on your host (Node or edge); Client Components run in the browser after hydration.",
      which: "Server by default; 'use client' only where you need interactivity, browser APIs or hooks like useState.",
      whatIf: "Importing a database client into a Client Component leaks server code (and possibly secrets) into the browser bundle. The build usually errors — treat that error as a safety net, not an obstacle.",
      flow: flow(
        ["Request", "URL matches a folder route"],
        ["Server Component", "Fetches data, renders HTML"],
        ["Stream", "HTML arrives, loading states fill in"],
        ["Hydration", "Client Components become interactive"],
      ),
      code: { lang: "tsx", code: "// app/posts/page.tsx — Server Component (default)\nexport default async function PostsPage() {\n  const posts = await db.posts.findMany();\n  return posts.map((p) => <PostCard key={p.id} post={p} />);\n}\n// app/posts/LikeButton.tsx — needs interactivity\n'use client';\nimport { useState } from 'react';" },
      quiz: quiz(
        ["Server Components can…",
          ["Use useState", "Fetch from a database directly and ship no JS for themselves", "Access window/localStorage", "Only render on the client"], 1,
          "They run on the server, so data access is direct and their code never reaches the browser."],
        ["When do you add 'use client'?",
          ["On every file", "Only where you need state, effects or browser APIs", "On page.tsx always", "Never"], 1,
          "Push the client boundary as low as possible to keep bundles small."],
        ["Where do API secrets belong in Next.js?",
          ["In Client Components", "In NEXT_PUBLIC_ variables", "In server code and non-public env vars", "In the page title"], 2,
          "Anything NEXT_PUBLIC_ or in client code is visible to every visitor."],
      ),
    }),
  concept("sql-and-postgresql", "SQL & PostgreSQL Essentials",
    "Tables, rows, joins and transactions — the relational model behind banking, booking and billing systems.",
    4, 26, 16, 75, "Database", {
      what: "SQL databases store data in tables with strict columns; rows reference each other with foreign keys. A JOIN combines tables at query time (orders + the customer who placed each). PostgreSQL is the most popular open-source SQL database, adding JSON columns, full-text search and rock-solid transactions — groups of writes that all succeed or all roll back.",
      why: "Money, bookings and inventory need guarantees MongoDB-style flexibility does not give by default: no double-booked seats, no half-saved payments. SQL is also a career-long skill — every analytics tool speaks it.",
      how: "Model entities as tables (users, posts, comments), give each row a primary key, link with foreign keys, and query with SELECT ... WHERE ... JOIN ... ORDER BY ... LIMIT. Use parameterized queries ($1, $2) always, indexes on foreign keys and filtered columns, and transactions around multi-step writes.",
      when: "Anything relational or transactional: orders, payments, reservations, permissions, reporting.",
      where: "Managed Postgres (Neon, Supabase, Railway free tiers) or self-hosted; your server connects with a connection string in env vars.",
      which: "PostgreSQL when relations/transactions dominate; MongoDB when documents are self-contained and shapes evolve fast. Many products use both.",
      whatIf: "Building SQL strings with user input ('... WHERE name = ' + input) opens SQL injection — attackers can read or drop tables. Parameterized queries make input data, never code.",
      flow: flow(
        ["Model", "Tables + foreign keys"],
        ["Insert", "Rows with constraints"],
        ["Join", "Combine related tables"],
        ["Transaction", "All-or-nothing writes"],
      ),
      code: { lang: "sql", code: "SELECT p.title, u.name AS author\nFROM posts p\nJOIN users u ON u.id = p.author_id\nWHERE p.created_at > now() - interval '7 days'\nORDER BY p.created_at DESC\nLIMIT 20;" },
      quiz: quiz(
        ["A JOIN does what?",
          ["Merges two databases", "Combines rows from related tables in one query", "Backs up a table", "Creates an index"], 1,
          "Joins follow foreign keys to assemble related data at read time."],
        ["A transaction guarantees…",
          ["Faster queries", "All writes in the group succeed or none do", "Automatic backups", "No duplicate rows ever"], 1,
          "Atomicity: a payment and its order record live or die together."],
        ["Safe way to put user input into a query?",
          ["String concatenation", "Parameterized queries ($1 placeholders)", "Escaping quotes by hand", "Trusting the form"], 1,
          "Parameters are sent as data, so injection is impossible."],
      ),
    }),
  concept("realtime-with-websockets", "Realtime with WebSockets",
    "Live chat, notifications and presence — push updates the moment they happen instead of polling.",
    4, 27, 15, 75, "Backend", {
      what: "HTTP is request/response: the client asks, the server answers, the connection closes. WebSockets keep one connection open so either side can send messages any time — the foundation of live chat, typing indicators, live scores and collaborative editing. Socket.io is the common library: it adds rooms (channels), automatic reconnection and fallbacks on top of raw WebSockets.",
      why: "Polling every few seconds wastes bandwidth and still feels laggy. Realtime is now expected in chat, dashboards and multiplayer features — and it changes how you design state and scaling.",
      how: "The client connects with its auth token; the server verifies it, joins the socket to rooms (user:<id>, group:<slug>), and emits events when data changes. Persist messages in the database first, then broadcast — the socket is delivery, not storage. Handle disconnect/reconnect by re-fetching missed data over HTTP.",
      when: "Chat, live notifications, presence ('3 people viewing'), live auctions, collaborative docs. Not for ordinary page loads.",
      where: "A long-running Node server (Render/Railway/VPS). Serverless functions cannot hold connections open — that constraint drives architecture choices.",
      which: "Socket.io for features and reliability; raw ws for minimal overhead; a hosted service (Pusher/Ably) when you cannot run a stateful server.",
      whatIf: "Trusting the client to say who it is ('join room admin') lets anyone listen to anything. Authenticate the handshake and authorize every room join on the server.",
      flow: flow(
        ["Connect", "Handshake with auth token"],
        ["Join rooms", "user / group channels"],
        ["Emit event", "Server pushes updates"],
        ["Reconnect", "Refetch anything missed"],
      ),
      code: { lang: "js", code: "// Server (Socket.io)\nio.use((socket, next) => verifyToken(socket, next));\nio.on('connection', (socket) => {\n  socket.join(`user:${socket.user.id}`);\n});\n// After saving a message:\nio.to(`user:${toId}`).emit('message:new', message);" },
      quiz: quiz(
        ["WebSockets differ from HTTP because…",
          ["They are encrypted", "The connection stays open for two-way messages", "They need no server", "They only send JSON"], 1,
          "Persistent, bidirectional — either side can speak first."],
        ["A chat message should be…",
          ["Only sent over the socket", "Saved to the database, then broadcast", "Stored in the browser only", "Emailed as backup"], 1,
          "Sockets deliver; databases remember. Offline users catch up from storage."],
        ["Room joins must be authorized because…",
          ["Rooms are slow", "Otherwise anyone can listen to private channels", "Socket.io requires it", "It saves bandwidth"], 1,
          "Never trust the client's claimed identity or room name."],
      ),
    }),
  concept("payments-and-webhooks", "Payments & Webhooks",
    "Take money safely — hosted checkout, signed webhooks, and never trusting the browser's word that someone paid.",
    4, 28, 15, 80, "Backend", {
      what: "Payment providers (Stripe, SSLCommerz) handle cards so you never touch card numbers. The flow: your server creates a checkout session, the user pays on the provider's hosted page, and the provider calls your server back — a webhook — to confirm the result. Webhooks are signed so you can verify the call really came from the provider.",
      why: "Payments are where bugs become lost money or free products. The golden rule: the browser redirect back to your site proves nothing; only the verified webhook (or a server-side API check) proves payment.",
      how: "Create the order in your DB as 'pending', start checkout with the order id in metadata, then in the webhook handler: verify the signature, check the amount and currency against your order, mark it paid exactly once (idempotency — providers retry webhooks), and only then grant access. Log every webhook for disputes.",
      when: "Subscriptions, course sales, bookings, donations — any real money movement.",
      where: "Checkout on the provider's domain; webhook endpoint on your public server (must be HTTPS and reachable).",
      which: "Stripe where available for developer experience; SSLCommerz or local gateways for Bangladesh mobile banking (bKash/Nagad) — many products offer both.",
      whatIf: "Marking orders paid on the success-page visit means anyone can open /success and get the product free. Webhook verification exists precisely to prevent that.",
      flow: flow(
        ["Create order", "Pending in your DB"],
        ["Hosted checkout", "Provider collects payment"],
        ["Webhook", "Signed confirmation to your server"],
        ["Fulfil once", "Verify amount, grant access"],
      ),
      code: { lang: "js", code: "app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), (req, res) => {\n  const event = stripe.webhooks.constructEvent(\n    req.body, req.headers['stripe-signature'], WEBHOOK_SECRET);\n  if (event.type === 'checkout.session.completed') {\n    markOrderPaidOnce(event.data.object.metadata.orderId);\n  }\n  res.json({ received: true });\n});" },
      quiz: quiz(
        ["Proof of payment comes from…",
          ["The browser landing on /success", "A signature-verified webhook or server API check", "The user saying so", "A screenshot"], 1,
          "Redirects can be faked by visiting the URL; signed webhooks cannot."],
        ["Idempotency in webhook handling means…",
          ["Responding slowly", "Processing the same event twice has the same effect as once", "Ignoring errors", "Charging twice"], 1,
          "Providers retry; your handler must not double-grant or double-charge."],
        ["Why use hosted checkout?",
          ["It looks nicer", "Card data never touches your server, reducing PCI burden", "It is free", "No webhook needed"], 1,
          "The provider carries the compliance and security weight."],
      ),
    }),
  concept("web-security-essentials", "Web Security Essentials",
    "XSS, CSRF, injection, rate limits — the attacks every public app faces and the habits that stop them.",
    4, 29, 16, 80, "Security", {
      what: "The classic web attacks: XSS (injecting script into pages other users view), SQL/NoSQL injection (input treated as query code), CSRF (tricking a logged-in browser into acting), broken access control (changing an id in the URL to see someone else's data), and credential stuffing against login forms. Defences are boring and effective: escape output, parameterize queries, check ownership on every request, hash passwords, rate-limit auth, set secure headers, keep dependencies updated.",
      why: "Public apps get scanned by bots within hours. One leaked database ends user trust — and for a portfolio project, demonstrating security habits is a hiring signal.",
      how: "Treat all input as hostile: validate shape and length on the server, let frameworks escape HTML (React does by default — dangerouslySetInnerHTML is the exception to avoid), verify the logged-in user owns the resource before reading or changing it, add rate limits to login/OTP endpoints, and serve everything over HTTPS with helmet-style headers.",
      when: "From the first public deploy; revisited whenever you add auth, uploads, payments or admin powers.",
      where: "Mostly server-side checks plus framework defaults; the browser enforces CSP and cookie flags you set.",
      which: "Framework defaults first (React escaping, parameterized queries), then explicit ownership checks — the step beginners skip most.",
      whatIf: "Hiding admin buttons in the UI is not security: anyone can call the API directly. Every privileged action must re-check role and ownership on the server.",
      flow: flow(
        ["Validate input", "Shape, length, type"],
        ["Escape output", "Framework defaults on"],
        ["Check ownership", "Every request, server-side"],
        ["Rate limit + headers", "Slow bots, harden browser"],
      ),
      code: { lang: "js", code: "// Ownership check — the habit that prevents most leaks\napp.delete('/api/posts/:id', requireAuth, async (req, res) => {\n  const post = await findPost(req.params.id);\n  if (!post) return res.status(404).json({ error: 'Not found' });\n  if (post.authorId !== req.user.id && req.user.role !== 'admin') {\n    return res.status(403).json({ error: 'Not your post' });\n  }\n  await deletePost(post.id);\n  res.json({ ok: true });\n});" },
      quiz: quiz(
        ["A user changes /api/orders/41 to /api/orders/42 and sees another customer's order. This is…",
          ["XSS", "Broken access control (missing ownership check)", "CSRF", "A caching bug"], 1,
          "IDs are guessable; authorization must be checked per request."],
        ["React protects against XSS by default because it…",
          ["Encrypts HTML", "Escapes values rendered into JSX", "Blocks scripts", "Uses HTTPS"], 1,
          "Escaping turns <script> into harmless text — until you bypass it."],
        ["Rate limiting login endpoints mainly stops…",
          ["Slow networks", "Credential stuffing and password guessing", "SQL injection", "Large uploads"], 1,
          "Thousands of guesses per minute become a handful."],
      ),
    }),
  concept("ci-cd-and-monitoring", "CI/CD, Logs & Monitoring",
    "Ship on every push with confidence — automated checks, preview deploys, and knowing when production breaks before users tell you.",
    4, 30, 14, 75, "Tools", {
      what: "CI (continuous integration) runs your tests and build automatically on every push; CD (continuous deployment) ships passing code to production without manual steps. Monitoring closes the loop: health endpoints, structured logs, error tracking (Sentry) and uptime checks tell you the moment something breaks — with the stack trace attached.",
      why: "Manual deploys are where 'works on my machine' goes to die, and silent production errors cost users. Automation turns shipping from an event into a habit, which is how real teams move fast safely.",
      how: "Add a GitHub Actions workflow: install, lint, type-check, test, build on every push and pull request. Connect your host to auto-deploy main, use preview URLs per PR, set env vars per environment, and add a /api/health endpoint plus an uptime pinger. Log errors with context (user id, route) but never passwords or tokens.",
      when: "As soon as a project has users or collaborators — ideally from the first deploy.",
      where: "GitHub Actions (free for public repos) for CI; your host's Git integration for CD; Sentry free tier for errors.",
      which: "Start minimal: build + smoke test in CI beats a perfect pipeline you never finish. Add checks where bugs actually escaped.",
      whatIf: "Deploying without a health check means a broken release looks 'deployed' while users see errors. Verify the live URL after every release — automatically if possible.",
      flow: flow(
        ["Push", "Code to GitHub"],
        ["CI checks", "Lint, types, tests, build"],
        ["Deploy", "Host ships passing code"],
        ["Monitor", "Health, logs, alerts"],
      ),
      code: { lang: "yaml", code: "# .github/workflows/ci.yml\nname: CI\non: [push, pull_request]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with: { node-version: 20 }\n      - run: npm ci\n      - run: npm run build" },
      quiz: quiz(
        ["CI's main job is to…",
          ["Deploy to production", "Automatically verify every change (tests/build) before merge", "Write code", "Monitor uptime"], 1,
          "CI catches breakage early; CD ships what passed."],
        ["A health endpoint helps because…",
          ["It speeds the site", "Monitors can detect a broken deploy immediately", "It replaces tests", "Users love JSON"], 1,
          "Uptime checks + health = you learn about outages first."],
        ["Logs should never contain…",
          ["Timestamps", "Route names", "Passwords or tokens", "Error messages"], 2,
          "Logs get shared and stored; secrets in them become leaks."],
      ),
    }),

  // ---- Full-Stack Web, Level 5 ---------------------------------------------
  concept("system-design-basics", "System Design Basics",
    "Design before you build — requirements, capacity, components and trade-offs for systems that grow.",
    5, 31, 18, 90, "System Design", {
      what: "System design is deciding how the pieces of a product fit together before writing code: what the system must do (functional requirements), how well it must do it (latency, availability, scale), and which components — clients, load balancers, app servers, databases, caches, queues, storage — carry each responsibility. Every choice is a trade-off: consistency versus availability, simplicity versus scale, cost versus speed.",
      why: "Code-level skill builds features; design skill decides whether those features survive real users. Interviews test it directly, and real products die from architecture that assumed ten users forever.",
      how: "Start with requirements and rough numbers: users, requests per second, data size, read/write ratio. Draw the happy path first (client → API → database), then add components only where a number demands it: a cache when reads repeat, a queue when work is slow, object storage when files grow. Name the trade-off of each box you draw.",
      when: "Before building anything expected to grow, and whenever a system starts creaking: slow pages, hot databases, deploy fear.",
      where: "On a whiteboard or doc first; the design then guides code, infrastructure and cost decisions.",
      which: "The simplest design that meets the numbers wins. A monolith with one database honestly beats microservices for most products under serious scale.",
      whatIf: "Designing for imaginary millions wastes months; designing for only today guarantees a rewrite. Estimate honestly, leave seams (clean APIs, stateless servers) where growth will plug in.",
      flow: flow(
        ["Requirements", "Features + quality goals"],
        ["Estimate", "Users, RPS, data size"],
        ["Components", "API, DB, cache, queue"],
        ["Trade-offs", "Name what each choice costs"],
        ["Bottlenecks", "What breaks first?"],
      ),
      code: { lang: "text", code: "URL shortener sketch:\n  POST /shorten  -> generate code, save mapping\n  GET  /:code    -> look up, 302 redirect\n  Reads >> writes, so cache hot codes.\n  100M URLs x 500 bytes = ~50 GB storage." },
      quiz: quiz(
        ["First step in a system design exercise?",
          ["Pick a database", "Clarify requirements and scale numbers", "Draw microservices", "Choose a cloud vendor"], 1,
          "Requirements and estimates decide everything downstream."],
        ["A read-heavy feature is slow because the database answers the same query thousands of times. First component to add?",
          ["A second database for writes", "A cache in front of hot reads", "More frontend code", "A bigger logo"], 1,
          "Repeated identical reads are exactly what caches exist for."],
        ["Why keep app servers stateless?",
          ["They use less RAM", "Any server can handle any request, so scaling out is trivial", "State is illegal", "Databases require it"], 1,
          "State in the database/cache means load balancers can spread requests freely."],
      ),
    }),
  concept("caching-and-cdn", "Caching & CDNs",
    "Serve the same answer faster — browser cache, Redis, CDN edges and the invalidation problem.",
    5, 32, 15, 85, "Performance", {
      what: "A cache stores a copy of expensive or repeated work close to where it is needed: the browser caches static files, a CDN (content delivery network) caches pages and assets on edge servers near users worldwide, and an in-memory store like Redis caches database results and computed values on the server side. Cache headers (Cache-Control, ETag) tell each layer how long a copy may live.",
      why: "The fastest request is the one you never make. Caching cuts latency, server load and bandwidth bills — often the cheapest 10x performance win available.",
      how: "Classify data by freshness: static assets cache for a year with hashed filenames; public pages cache minutes at the CDN; personalised data caches seconds or not at all. Use TTLs (time to live), invalidate on writes when correctness matters, and measure hit rate — a cache nobody hits is just complexity.",
      when: "Static assets always; product pages, feeds and reference data when reads repeat; expensive computations whose inputs change rarely.",
      where: "Browser, CDN edge (Cloudflare and friends), and server-side (Redis, in-memory maps).",
      which: "CDN for public/static, Redis for shared server-side values, HTTP headers to control both. Private user data stays out of shared caches.",
      whatIf: "Stale caches show yesterday's price or a deleted post. The two hard problems joke exists for a reason: choose TTLs you can defend and invalidate deliberately on writes.",
      flow: flow(
        ["Request", "User asks for a page"],
        ["Edge / browser", "Fresh copy? Serve instantly"],
        ["Origin", "Miss: fetch from server"],
        ["Store copy", "Cache with a TTL"],
      ),
      code: { lang: "http", code: "# Hashed static asset: cache for a year\nCache-Control: public, max-age=31536000, immutable\n\n# Public page: CDN 60s, browser revalidates\nCache-Control: public, s-maxage=60, stale-while-revalidate=300" },
      quiz: quiz(
        ["A CDN mainly reduces…",
          ["Database size", "Distance and load: copies served from edge servers near users", "Code bugs", "Password risk"], 1,
          "Closer copies mean lower latency and fewer origin requests."],
        ["Why give hashed asset files (app.a1b2c3.js) a year-long cache?",
          ["The hash changes when content changes, so stale copies are impossible", "Browsers require it", "It saves disk", "It improves SEO"], 0,
          "New content = new URL, so the old cached file is simply never requested."],
        ["Personalised account pages should…",
          ["Cache publicly at the CDN", "Not enter shared caches; private/no-store headers", "Cache for a year", "Cache with the user id in the URL"], 1,
          "Shared caches serving private data is a leak, not a feature."],
      ),
    }),
  concept("queues-and-background-jobs", "Queues & Background Jobs",
    "Move slow work off the request path — emails, image processing, reports and retries that survive crashes.",
    5, 33, 15, 85, "Backend", {
      what: "A job queue decouples accepting work from doing it: the API records a job ('send welcome email', 'resize this image') and responds immediately; worker processes pull jobs from the queue (Redis/BullMQ, RabbitMQ, cloud queues) and execute them, retrying with backoff when they fail. Scheduled jobs (cron) are the time-triggered cousin: nightly reports, cleanup, reminders.",
      why: "Users should not wait 8 seconds for an email to send, and a crashed request should not lose the work. Queues make systems responsive and resilient, and let you scale workers independently of the API.",
      how: "Enqueue after the database write commits, make every job idempotent (running it twice is safe — check 'already sent' flags), cap retries with exponential backoff, and park repeatedly failing jobs in a dead-letter queue for inspection. Monitor queue depth: a growing backlog is your early-warning system.",
      when: "Emails, notifications, media processing, PDF/report generation, third-party syncs, anything slow or flaky that the user need not watch.",
      where: "Queue in Redis or a cloud service; workers as separate processes/containers beside your API.",
      which: "BullMQ on Redis for Node apps; cloud queues (SQS) when already on that cloud; plain cron for simple schedules.",
      whatIf: "Non-idempotent jobs double-send emails and double-charge cards when retried. Retries are guaranteed — design for them from the first job.",
      flow: flow(
        ["API accepts", "Save + enqueue job"],
        ["Respond fast", "User sees success"],
        ["Worker runs", "Pull job, do the work"],
        ["Retry / DLQ", "Backoff, then park failures"],
      ),
      code: { lang: "js", code: "// API: respond immediately, work happens later\nawait queue.add('welcome-email', { userId: user.id });\nres.status(201).json({ user });\n\n// Worker: idempotent handler\nasync function sendWelcome({ userId }) {\n  const user = await findUser(userId);\n  if (user.welcomeSentAt) return; // already done\n  await mailer.send(user.email, 'Welcome!');\n  await markWelcomeSent(userId);\n}" },
      quiz: quiz(
        ["The main user-facing benefit of a queue is…",
          ["Cheaper hosting", "Fast responses: slow work happens after the reply", "Better SEO", "Fewer bugs"], 1,
          "Accept now, process in the background."],
        ["Idempotent job handlers matter because…",
          ["Workers are slow", "Retries will run some jobs more than once", "Queues reorder jobs", "Redis requires it"], 1,
          "At-least-once delivery means duplicates are normal; effects must not duplicate."],
        ["A steadily growing queue depth signals…",
          ["Success", "Workers cannot keep up — scale workers or find the slow job", "Too much cache", "A DNS problem"], 1,
          "Backlog growth is the queue telling you it is drowning."],
      ),
    }),
  concept("observability-and-logging", "Observability & Logging",
    "Logs, metrics and traces — know what production is doing before users tell you it is broken.",
    5, 34, 14, 80, "Tools", {
      what: "Observability is how well you can answer 'what is the system doing right now?' from its outputs. The three pillars: logs (timestamped event records, ideally structured JSON), metrics (numbers over time — request rate, error rate, latency percentiles, queue depth), and traces (one request's journey across services). Alerts fire when a metric crosses a line that means users are hurting.",
      why: "Production failures are guaranteed; blind production failures are optional. The difference between a 10-minute fix and a 3-hour mystery is usually one good log line with the right context.",
      how: "Log structured events with request ids, user ids and outcomes — never passwords or tokens. Track the golden signals (latency, traffic, errors, saturation), dashboard them, and alert on symptoms users feel (error rate, p95 latency) rather than every internal wiggle. Add a health endpoint and an uptime check from outside.",
      when: "From the first public deploy; deepened whenever an incident teaches you what you could not see.",
      where: "Platform log drains, Sentry for errors, Prometheus/Grafana or hosted metrics; free tiers cover small products.",
      which: "Structured JSON logs + error tracking first; metrics dashboards next; distributed tracing when services multiply.",
      whatIf: "Alerting on everything trains you to ignore alerts. Few, meaningful, actionable alerts beat a noisy pager nobody reads.",
      flow: flow(
        ["Instrument", "Structured logs + metrics"],
        ["Collect", "Drain to one place"],
        ["Dashboard", "Golden signals visible"],
        ["Alert", "Symptoms, not noise"],
        ["Debug", "Request id ties it together"],
      ),
      code: { lang: "js", code: "// Structured log line (JSON) — searchable, alertable\nlogger.info({\n  msg: 'order_paid', orderId, userId,\n  amount, durationMs, requestId,\n});\n// Never log: passwords, tokens, full card data." },
      quiz: quiz(
        ["Structured (JSON) logs beat plain text because…",
          ["They are shorter", "Fields are searchable and filterable by machines", "They encrypt themselves", "Browsers prefer them"], 1,
          "Query 'all order_paid over 1000' instead of grepping sentences."],
        ["p95 latency tells you…",
          ["Average speed", "95% of requests were faster than this — the slow tail users feel", "Server uptime", "Error count"], 1,
          "Averages hide pain; percentiles expose it."],
        ["Good alerts fire on…",
          ["Every error log line", "User-visible symptoms like error rate or latency spikes", "CPU above 10%", "Each deploy"], 1,
          "Alert on pain, investigate causes in dashboards."],
      ),
    }),
  concept("advanced-ci-cd", "Advanced CI/CD & Release Safety",
    "Preview deploys, feature flags, migrations and rollbacks — ship daily without shipping fear.",
    5, 35, 15, 85, "Tools", {
      what: "Mature delivery pipelines go beyond 'tests pass, deploy': preview environments per pull request, database migrations that run safely alongside old code, feature flags that decouple deploying from releasing, gradual rollouts (5% → 50% → 100%), and one-click rollback to the previous version. The goal is small, reversible changes instead of big-bang releases.",
      why: "Fear of deploying makes teams batch changes, and big batches make failures bigger. Reversibility is what makes speed safe — the core insight of modern engineering practice.",
      how: "Keep main always deployable behind CI checks; ship schema changes expand-first (add new column, backfill, switch code, drop old later) so old and new code both work during rollout; gate risky features behind flags you can flip without deploying; watch error rates after each release and roll back first, debug second.",
      when: "Once real users depend on uptime, or a team merges daily. Solo projects benefit from previews and rollbacks immediately.",
      where: "GitHub Actions/GitLab CI, host preview deploys (Vercel/Cloudflare/Render), flag services or a simple config table.",
      which: "Trunk-based development with flags over long-lived release branches; expand-contract migrations over breaking schema changes.",
      whatIf: "A migration that drops a column the old code still reads breaks production mid-deploy. Sequence changes so every intermediate state works.",
      flow: flow(
        ["PR + CI", "Tests, types, build"],
        ["Preview", "Real URL per change"],
        ["Flag / rollout", "Release gradually"],
        ["Watch metrics", "Errors? Roll back fast"],
      ),
      code: { lang: "text", code: "Expand-contract migration:\n  1. Add new column (old code ignores it)\n  2. Deploy code writing both columns\n  3. Backfill old rows\n  4. Deploy code reading new column\n  5. Drop old column (later, calmly)" },
      quiz: quiz(
        ["Feature flags let you…",
          ["Skip tests", "Deploy code dark and release it later by flipping a switch", "Avoid databases", "Hide bugs forever"], 1,
          "Deploy ≠ release: flags separate the two decisions."],
        ["Why expand-contract for schema changes?",
          ["It is faster to type", "Old and new code both keep working during rollout", "Databases require it", "It saves storage"], 1,
          "Every intermediate state must be a working system."],
        ["Error rate spikes right after a release. First move?",
          ["Debug live for an hour", "Roll back to the last good version, then investigate", "Deploy a hotfix blind", "Blame the CDN"], 1,
          "Restore service first; root-cause with the pressure off."],
      ),
    }),
  concept("product-analytics", "Product Analytics & Growth Basics",
    "Funnels, retention and honest metrics — measure whether people actually get value.",
    5, 36, 14, 80, "Product", {
      what: "Product analytics measures behaviour inside your product: activation (new users reaching the first 'aha'), funnels (where people drop between steps), retention (who returns after a week), and north-star metrics that capture real value delivered. Events ('lesson_completed', 'project_published') with properties feed these views; cohorts group users by when they started.",
      why: "Building features without measuring is guessing with extra steps. Analytics tells you which work mattered, where users silently quit, and what to build next — and it is how product-minded engineers stand out.",
      how: "Define the one action that means value, instrument the few events around it, and review funnel drop-off weekly. Pair numbers with qualitative feedback (five user conversations beat fifty dashboard charts). Respect privacy: collect what you need, anonymise where possible, and honour consent.",
      when: "As soon as real users arrive; before that, instrument so launch day has data from hour one.",
      where: "PostHog, Plausible, Mixpanel/Amplitude free tiers, or your own events table for small scale.",
      which: "Privacy-friendly, self-hostable tools for indie products; event analytics over raw pageviews for product decisions.",
      whatIf: "Vanity metrics (total signups, pageviews) always go up and teach nothing. Retention and activation are the honest mirrors.",
      flow: flow(
        ["Define value", "The 'aha' action"],
        ["Instrument", "Few, named events"],
        ["Funnel + retention", "Where users drop / return"],
        ["Decide", "Build what moves the metric"],
      ),
      code: { lang: "js", code: "// One well-named event beats twenty vague clicks\nanalytics.capture('lesson_completed', {\n  conceptSlug: 'caching-and-cdn',\n  score: 92,\n  minutesSpent: 14,\n});" },
      quiz: quiz(
        ["Activation measures…",
          ["Total signups", "New users reaching the first moment of real value", "Pageviews", "Server uptime"], 1,
          "Activation is the bridge between signup and habit."],
        ["A funnel shows…",
          ["Server load", "How many users survive each step, and where they drop", "Code coverage", "Ad spend"], 1,
          "Drop-off points are your highest-leverage fixes."],
        ["Which is a vanity metric?",
          ["Week-4 retention", "Total registered users (ever)", "Activation rate", "Funnel conversion"], 1,
          "Cumulative totals only grow; they cannot tell you if the product works."],
      ),
    }),

  // ---- Python & Data, Level 0 ----------------------------------------------
  concept("python-first-steps", "Python First Steps",
    "Install Python, run your first script, and learn why this language powers data, AI and automation.",
    0, 101, 12, 40, "Python", {
      what: "Python is a readable, general-purpose language famous for data analysis, AI, automation and backend APIs. Code runs top to bottom; indentation (spaces) defines blocks instead of braces. print() shows output, variables hold values, and comments start with #. You run a script with python file.py, or experiment line by line in the REPL.",
      why: "Python reads almost like English, so beginners reach real projects fast — and the same language scales to machine learning and production backends. It is the most common first language in universities and data teams.",
      how: "Install Python from python.org, check with python --version, write hello.py in VS Code, and run it. Use the REPL for tiny experiments, scripts for anything you will run twice. f-strings (f\"Hello {name}\") build text with values inside.",
      when: "Automation scripts, data cleaning, APIs (FastAPI/Django), AI experiments, and learning programming concepts without syntax noise.",
      where: "On your PC, in notebooks (Jupyter/Colab), and on servers. Indentation must be consistent — 4 spaces is the convention.",
      which: "Python for data/AI/automation; JavaScript when the product lives in the browser. Many developers use both.",
      whatIf: "Mixing tabs and spaces causes IndentationError — the classic first Python bug. Set your editor to insert 4 spaces and the problem disappears.",
      flow: flow(
        ["Install", "python.org + VS Code"],
        ["Write", "hello.py with print()"],
        ["Run", "python hello.py"],
        ["Experiment", "REPL for quick tests"],
      ),
      code: { lang: "python", code: "name = \"Maya\"\nlessons = 12\nprint(f\"Hello, {name}!\")\nprint(f\"You finished {lessons} lessons.\")" },
      quiz: quiz(
        ["What defines a block of code in Python?",
          ["Curly braces {}", "Indentation", "Semicolons", "begin/end keywords"], 1,
          "Consistent indentation is Python's structure — 4 spaces by convention."],
        ["Which prints a value with a variable inside?",
          ["print(\"Hello \" name)", "print(f\"Hello {name}\")", "echo name", "console.log(name)"], 1,
          "f-strings embed expressions directly in text."],
        ["The REPL is best for…",
          ["Deploying apps", "Quick line-by-line experiments", "Storing data", "Designing UI"], 1,
          "Instant feedback for tiny tests; scripts for repeatable work."],
      ),
    }, TRACK_PYTHON),
  concept("python-variables-and-types", "Variables & Data Types in Python",
    "Numbers, strings, booleans and None — the building blocks every Python program manipulates.",
    0, 102, 13, 45, "Python", {
      what: "Variables are names pointing at values; you create them by assignment (score = 90) with no type declaration. Core types: int (whole numbers), float (decimals), str (text), bool (True/False) and None (the absence of a value). type() tells you what you are holding; int(), float() and str() convert between types. Strings support indexing, slicing (name[0:3]) and methods like .upper(), .strip() and .split().",
      why: "Every program is data in, transformation, data out. Knowing types prevents the classic crash of adding a number to text — and input() always returns a string, which surprises every beginner once.",
      how: "Name variables clearly (total_price, not tp), convert input immediately (age = int(input(...))), and use f-strings for output. Remember strings are immutable: methods return new strings rather than changing the original.",
      when: "Constantly — calculations, text processing, reading user input and files.",
      where: "In every Python script; the same types appear in JSON data from APIs (with None becoming null).",
      which: "int for counts, float for measurements (careful with money — use round or Decimal), str for text, bool for flags, None for 'nothing yet'.",
      whatIf: "int(\"abc\") raises ValueError and crashes the script. Validate or wrap conversions in try/except when the text comes from users or files.",
      flow: flow(
        ["Assign", "name = value"],
        ["Check type", "type(value)"],
        ["Convert", "int() / float() / str()"],
        ["Use", "Math, text, output"],
      ),
      code: { lang: "python", code: "price = 249.5\nquantity = int(input(\"How many? \"))\ntotal = price * quantity\nprint(f\"Total: {total:.2f}\")\nprint(type(quantity))  # <class 'int'>" },
      quiz: quiz(
        ["input() always returns…",
          ["An int", "A string", "A float", "Whatever you typed, typed"], 1,
          "Convert with int()/float() before doing math."],
        ["Which is a valid boolean in Python?",
          ["true", "TRUE", "True", "yes"], 2,
          "Python capitalises True and False."],
        ["name = \"kovimera\"; name.upper() returns…",
          ["The same string, changed", "\"KOVIMERA\" as a new string", "An error", "None"], 1,
          "Strings are immutable; methods return new values."],
      ),
    }, TRACK_PYTHON),
  concept("python-conditions-and-loops", "Conditions & Loops in Python",
    "if/elif/else decisions and for/while repetition — how programs choose and repeat.",
    0, 103, 14, 50, "Python", {
      what: "Conditions choose paths: if / elif / else with comparisons (==, !=, <, >=) and logic (and, or, not). Loops repeat work: for iterates over a sequence (a list, a string, range(10)); while repeats until a condition turns false. break exits a loop early; continue skips to the next round. Indentation decides what belongs to each block.",
      why: "Decisions plus repetition are the whole engine of programming: grading scripts, data cleaning, games and automation are all 'for each item, if this, do that'.",
      how: "Write the condition in plain words first, test boundary values (exactly 50? exactly 0?), and prefer for loops over while when you know the sequence. range(start, stop, step) generates number sequences; enumerate() gives index and value together.",
      when: "Filtering data, validating input, processing lists of records, retrying until success.",
      where: "Everywhere in Python; the same logic appears in spreadsheet formulas and SQL WHERE clauses.",
      which: "for when iterating known items; while when waiting for a condition (user input, convergence). Avoid while True without a clear break.",
      whatIf: "A while loop whose condition never changes runs forever — Ctrl+C is the escape. Always make sure something inside moves toward the exit condition.",
      flow: flow(
        ["Condition", "if / elif / else"],
        ["For loop", "Each item in sequence"],
        ["While loop", "Until condition fails"],
        ["break / continue", "Exit or skip"],
      ),
      code: { lang: "python", code: "scores = [72, 45, 90, 58]\nfor score in scores:\n    if score >= 80:\n        print(score, \"excellent\")\n    elif score >= 50:\n        print(score, \"pass\")\n    else:\n        print(score, \"retry\")" },
      quiz: quiz(
        ["range(3) produces…",
          ["1, 2, 3", "0, 1, 2", "0, 1, 2, 3", "3 only"], 1,
          "range stops before the end value, starting at 0."],
        ["break inside a loop…",
          ["Skips one round", "Exits the loop immediately", "Restarts the loop", "Pauses the program"], 1,
          "continue skips a round; break leaves entirely."],
        ["An infinite while loop usually means…",
          ["Python is broken", "The exit condition never becomes false", "Too much RAM", "A missing import"], 1,
          "Something inside must change the condition."],
      ),
    }, TRACK_PYTHON),
  concept("python-functions", "Functions in Python",
    "def, parameters, return values and scope — package steps once, reuse them everywhere.",
    0, 104, 13, 50, "Python", {
      what: "A function packages steps under a name: def greet(name): ... with parameters as inputs and return sending a value back. Default parameters (def greet(name=\"learner\")) make arguments optional; keyword arguments make calls readable. Variables created inside a function are local — invisible outside — which keeps programs predictable. Docstrings (\"\"\"...\"\"\") document what a function does.",
      why: "Functions are how code stays manageable: fix logic in one place, test pieces independently, and read programs as named steps instead of repeated lines. Libraries are just collections of other people's functions.",
      how: "One job per function, descriptive verb names (calculate_total), return values instead of printing inside (so callers decide what to do), and keep functions short enough to see at once. print() is for humans; return is for programs.",
      when: "Whenever steps repeat, logic needs a name, or a script grows past a screenful.",
      where: "Defined once, called anywhere after; import brings functions from other files and libraries (from math import sqrt).",
      which: "return for reusable logic; print only at the edges (CLI output, debugging).",
      whatIf: "Forgetting return gives back None — then math on None crashes far from the cause. If a function's result matters, return it explicitly.",
      flow: flow(
        ["Define", "def name(params):"],
        ["Call", "name(arguments)"],
        ["Return", "Value back to caller"],
        ["Reuse", "Import anywhere"],
      ),
      code: { lang: "python", code: "def total_price(price, quantity, discount=0):\n    \"\"\"Return the final price after a % discount.\"\"\"\n    subtotal = price * quantity\n    return subtotal * (1 - discount / 100)\n\nprint(total_price(250, 4))            # 1000.0\nprint(total_price(250, 4, discount=10))  # 900.0" },
      quiz: quiz(
        ["A function without return gives back…",
          ["0", "An empty string", "None", "An error"], 2,
          "Implicit None — a common source of confusing crashes."],
        ["Default parameters let callers…",
          ["Skip the function", "Omit that argument", "Change the function", "Call it faster"], 1,
          "Defaults fill in when the argument is not provided."],
        ["Local variables are…",
          ["Shared everywhere", "Visible only inside their function", "Saved to disk", "Always strings"], 1,
          "Scope keeps functions independent and predictable."],
      ),
    }, TRACK_PYTHON),
  concept("python-lists-and-dictionaries", "Lists & Dictionaries",
    "Ordered collections and key-value records — the two structures that hold almost all real data.",
    0, 105, 15, 55, "Python", {
      what: "A list is an ordered, changeable sequence: scores = [72, 45, 90], accessed by index (scores[0]), grown with .append(), sliced with scores[1:3], and sorted with sorted(). A dictionary maps keys to values: user = {\"name\": \"Maya\", \"xp\": 860} — exactly the shape of JSON from APIs. Tuples are immutable lists; sets hold unique values. List comprehensions ([s * 2 for s in scores]) build new lists in one readable line.",
      why: "Real data is collections of records: a list of dictionaries is a table, an API response, a dataset. Mastering these two structures unlocks data work, APIs and most interview questions.",
      how: "Iterate lists with for, dictionaries with .items(); check membership with in; use .get(key, default) to avoid KeyError on missing keys. Copy before mutating when the original must survive (new = old.copy()).",
      when: "Storing records, counting occurrences, grouping data, parsing API/JSON responses.",
      where: "In memory in every script; dictionaries convert to JSON with json.dumps for APIs and files.",
      which: "List for ordered items, dict for named fields, set for uniqueness/membership, tuple for fixed pairs like coordinates.",
      whatIf: "Assigning b = a for a list shares the same object — appending to b also changes a. Use .copy() (or list(a)) when you need an independent copy.",
      flow: flow(
        ["List", "Ordered items by index"],
        ["Dictionary", "Values by key"],
        ["Iterate", "for / .items()"],
        ["Transform", "Comprehensions"],
      ),
      code: { lang: "python", code: "learners = [\n    {\"name\": \"Maya\", \"xp\": 860},\n    {\"name\": \"Kenji\", \"xp\": 1950},\n]\nfor learner in learners:\n    print(learner[\"name\"], learner.get(\"xp\", 0))\nnames = [l[\"name\"] for l in learners]" },
      quiz: quiz(
        ["user.get(\"email\", \"unknown\") returns…",
          ["An error if missing", "\"unknown\" if the key is missing", "None always", "The whole dict"], 1,
          ".get with a default avoids KeyError crashes."],
        ["b = a where a is a list means…",
          ["b is an independent copy", "b and a point at the same list", "b is a tuple", "An error"], 1,
          "Assignment shares; .copy() duplicates."],
        ["A list of dictionaries most resembles…",
          ["A CSS file", "A table / JSON array of records", "An image", "A function"], 1,
          "Rows as dicts, the table as a list — the shape of API data."],
      ),
    }, TRACK_PYTHON),
  concept("python-data-and-files", "Files, CSV & Data Thinking",
    "Read real data from files, clean it, and summarise it — the first step of every data project.",
    0, 106, 14, 55, "Data", {
      what: "Data work starts with files: text, CSV (comma-separated rows, like a spreadsheet export) and JSON. Python's with open(...) as f: pattern opens and reliably closes files; the csv module turns rows into dictionaries; json.load parses JSON into lists/dicts. Data thinking means asking: what does each row represent, what is missing or messy, and what summary answers the question — counts, averages, group totals.",
      why: "Analysts and AI engineers spend most of their time loading and cleaning data, not modelling. Reading a CSV, handling missing values and computing honest summaries is the foundation everything else stands on.",
      how: "Open with encoding=\"utf-8\", read rows as dicts, convert numeric strings to numbers, skip or flag empty fields, then aggregate with loops and dictionaries (totals by category). Write results back with csv/json writers. Later, pandas does all of this faster — but the thinking stays identical.",
      when: "Reports, datasets, logs, exports from other tools, preparing data for charts or ML.",
      where: "Local files first; the same patterns read from APIs and databases once the basics click.",
      which: "csv module for tabular exports, json for nested/API data, plain text for logs. Always specify encoding.",
      whatIf: "Numbers in CSV files arrive as strings — \"90\" + \"10\" gives \"9010\", not 100. Convert types explicitly and decide what missing values mean before averaging.",
      flow: flow(
        ["Open", "with open(...) as f"],
        ["Parse", "csv / json into dicts"],
        ["Clean", "Types, missing values"],
        ["Summarise", "Counts, averages, groups"],
      ),
      code: { lang: "python", code: "import csv\n\ntotals = {}\nwith open(\"scores.csv\", encoding=\"utf-8\") as f:\n    for row in csv.DictReader(f):\n        name = row[\"name\"]\n        totals[name] = totals.get(name, 0) + int(row[\"xp\"])\nprint(totals)" },
      quiz: quiz(
        ["Values read from a CSV file are…",
          ["Numbers automatically", "Strings until you convert them", "Booleans", "Dictionaries"], 1,
          "CSV is text; int()/float() conversion is your job."],
        ["The with open(...) pattern guarantees…",
          ["Faster reading", "The file is closed even if an error occurs", "The file is encrypted", "No encoding issues"], 1,
          "Context managers clean up resources reliably."],
        ["Before averaging a column you should check…",
          ["The file name", "Missing/empty values and what they mean", "Your Python version", "The folder size"], 1,
          "Silent missing data quietly corrupts every summary."],
      ),
    }, TRACK_PYTHON),
];

const CONCEPT_BY_SLUG = new Map(CONCEPTS.map((c) => [c.slug, c]));
const trackRank = (t) => (t === TRACK_WEB ? 0 : 1);
const ORDERED_CONCEPTS = [...CONCEPTS].sort(
  (a, b) => trackRank(a.track) - trackRank(b.track) || a.order - b.order);

// ----------------------------------------------------------------------------
// 2b. COMPARISONS — fresh "X vs Y" explainers for the Explore/compare pages.
// ----------------------------------------------------------------------------
const COMPARISONS = [
  {
    slug: "react-vs-nextjs", title: "React vs Next.js", a: "React", b: "Next.js",
    tag: "Frontend",
    summary: "React is the UI library; Next.js is the full framework built on top of it. The question is rarely either/or — it is how much structure your project needs.",
    intro: "React gives you components, state and rendering — and leaves routing, data fetching, SEO and deployment choices to you. Next.js makes those choices for you: file-based routing, server rendering, API routes and image optimisation in one opinionated package. Almost every Next.js app is a React app; not every React app needs Next.js.",
    rows: [
      { aspect: "What it is", a: "A JavaScript library for building user interfaces from components.", b: "A React framework with routing, server rendering and backend endpoints built in." },
      { aspect: "Routing", a: "Bring your own (React Router) or none for single-screen apps.", b: "File-based: folders in app/ become URLs, including dynamic [slug] routes." },
      { aspect: "Rendering", a: "Client-side by default; SSR needs extra setup.", b: "Server Components, SSR, static generation and streaming out of the box." },
      { aspect: "SEO & first paint", a: "Weak by default — crawlers see an empty shell until JS runs.", b: "Strong — HTML arrives rendered, metadata APIs included." },
      { aspect: "Backend", a: "Separate server required (Express, etc.).", b: "Route handlers and Server Actions in the same repo." },
      { aspect: "Learning curve", a: "Smaller surface; master components and hooks first.", b: "More concepts: server/client boundary, caching, layouts." },
    ],
    chooseA: [
      "You are learning React fundamentals and want the smallest possible surface.",
      "Your app is a dashboard behind login where SEO does not matter.",
      "You already have a separate backend and only need an interactive UI.",
    ],
    chooseB: [
      "Public pages must rank on Google and load fast on phones.",
      "You want frontend + API in one deployable project.",
      "You are building a product, portfolio or e-commerce site to ship.",
    ],
    verdict: "Learn React first — components, props, state — then adopt Next.js when you ship real products. That order makes Next.js feel like a superpower instead of magic, and it is the combination most job posts ask for.",
  },
  {
    slug: "sql-vs-nosql", title: "SQL vs NoSQL", a: "SQL (PostgreSQL)", b: "NoSQL (MongoDB)",
    tag: "Database",
    summary: "Tables with strict relations versus flexible documents. Both are excellent; the shape of your data and the guarantees you need decide.",
    intro: "SQL databases model data as tables linked by foreign keys and enforce structure with schemas and constraints. NoSQL document databases like MongoDB store JSON-like documents that can nest related data together and evolve shape freely. The debate is not about which is 'better' — it is about relations and transactions versus flexibility and document-shaped reads.",
    rows: [
      { aspect: "Data model", a: "Tables, rows, columns; relations via foreign keys and JOINs.", b: "Collections of JSON-like documents; nesting and arrays allowed." },
      { aspect: "Schema", a: "Strict and enforced — migrations to change shape.", b: "Flexible per document; discipline is your job." },
      { aspect: "Transactions", a: "Strong ACID guarantees across tables by default.", b: "Single-document atomicity; multi-document transactions exist but cost more." },
      { aspect: "Query style", a: "SQL: declarative, joins, aggregations, decades of tooling.", b: "Query objects and aggregation pipelines, close to JavaScript." },
      { aspect: "Scaling", a: "Vertical first; horizontal needs planning (read replicas, sharding).", b: "Built-in sharding story for very large write volumes." },
      { aspect: "Best fit", a: "Orders, payments, bookings, permissions, reporting.", b: "Feeds, catalogs, user profiles, rapidly evolving product data." },
    ],
    chooseA: [
      "Money, bookings or inventory must never be inconsistent.",
      "Your data is naturally relational and reports matter.",
      "You want the database to enforce correctness for you.",
    ],
    chooseB: [
      "Records are self-contained documents read as a whole (posts, profiles).",
      "The shape of data is still evolving every week.",
      "You think in JSON and want the database to match your API.",
    ],
    verdict: "For a first full-stack product either works. Choose PostgreSQL when correctness and relations dominate, MongoDB when documents and speed of iteration dominate — and learn the other next, because real teams run both.",
  },
  {
    slug: "rest-vs-graphql", title: "REST vs GraphQL", a: "REST", b: "GraphQL",
    tag: "API",
    summary: "Fixed endpoints returning fixed shapes versus one endpoint where clients ask for exactly the fields they need.",
    intro: "REST exposes resources as URLs (/posts, /users/:id) with HTTP methods as verbs; each endpoint returns a shape the server decides. GraphQL exposes a single endpoint and a typed schema; clients send queries naming exactly the fields they want, including nested relations, in one request. REST optimises for simplicity and caching; GraphQL optimises for flexible, precise data fetching across many clients.",
    rows: [
      { aspect: "Endpoints", a: "Many URLs, one per resource/action.", b: "One URL; queries and mutations describe the operation." },
      { aspect: "Response shape", a: "Server decides; clients may over- or under-fetch.", b: "Client decides field by field; no wasted data." },
      { aspect: "Caching", a: "HTTP caching works naturally per URL.", b: "Harder — POST queries bypass standard HTTP caches." },
      { aspect: "Versioning", a: "URL versions (/v2) or careful additive changes.", b: "Schema evolves additively; fields deprecated, rarely versioned." },
      { aspect: "Tooling & learning", a: "curl, browsers and status codes — universally understood.", b: "Schema explorers are lovely; setup and N+1 pitfalls add complexity." },
      { aspect: "File uploads / simple CRUD", a: "Straightforward multipart and forms.", b: "Possible but awkward; often kept on REST endpoints." },
    ],
    chooseA: [
      "You are building your first APIs and want debuggable simplicity.",
      "Public APIs, webhooks, uploads and HTTP caching matter.",
      "One web client consumes the API — shapes can match screens.",
    ],
    chooseB: [
      "Web, mobile and partner clients need different shapes of the same data.",
      "Screens need deeply nested relations in one round trip.",
      "Your team can invest in schema design and query-cost guardrails.",
    ],
    verdict: "Default to REST — it is simpler to build, cache, secure and hire for. Reach for GraphQL when many clients over-fetching becomes a measured problem, not a hypothetical one. Many products run REST for actions and GraphQL for reads.",
  },
  {
    slug: "javascript-vs-python", title: "JavaScript vs Python", a: "JavaScript", b: "Python",
    tag: "Languages",
    summary: "The language of the browser versus the language of data and AI. Career-wise, the honest answer is often 'both, in some order'.",
    intro: "JavaScript runs everywhere the web runs — browsers natively, servers via Node.js — making it the only language that covers frontend and backend in one stack. Python prioritises readability and dominates data science, machine learning, automation and scripting, with strong backend frameworks too. They solve overlapping problems with different centres of gravity.",
    rows: [
      { aspect: "Home turf", a: "The browser; full-stack web with Node/Next.js.", b: "Data, AI/ML, automation, scientific computing." },
      { aspect: "Syntax feel", a: "Braces, async everywhere, fast-moving ecosystem.", b: "Indentation, reads like pseudocode, batteries included." },
      { aspect: "Frontend", a: "Native — React, Vue, plain DOM.", b: "Not a browser language (transpiler experiments aside)." },
      { aspect: "Backend", a: "Node/Express, Next.js route handlers.", b: "FastAPI, Django, Flask." },
      { aspect: "Data & AI", a: "Growing (TensorFlow.js) but secondary.", b: "Dominant: pandas, NumPy, PyTorch, scikit-learn." },
      { aspect: "Job market", a: "Huge for web/product roles everywhere.", b: "Huge for data/AI/backend and automation roles." },
    ],
    chooseA: [
      "You want to build websites and web apps end to end.",
      "You like instant visual feedback in the browser.",
      "Your target roles say React, Next.js or Node.",
    ],
    chooseB: [
      "You are heading toward data analysis, AI or automation.",
      "You want the gentlest first language for concepts.",
      "Your work involves scripts, files, spreadsheets and datasets.",
    ],
    verdict: "Pick by destination: web products → JavaScript first; data/AI → Python first. Concepts transfer almost completely, so the second language later costs weeks, not months — which is why Kovimera teaches both tracks.",
  },
];
const COMPARISON_BY_SLUG = new Map(COMPARISONS.map((c) => [c.slug, c]));

// Daily mission tasks (Phase 2 + Phase 3 reel/interview) — display order.
const MISSION_TASKS = [
  { id: "lesson", label: "Complete a lesson", description: "Finish one concept lesson and its quiz.", xp: 30, href: "/learn" },
  { id: "revision", label: "Finish a revision quiz", description: "Answer one spaced-revision question.", xp: 20, href: "/revision" },
  { id: "community", label: "Post or comment", description: "Share progress or help another learner.", xp: 15, href: "/create" },
  { id: "explore", label: "Explore a comparison or concept", description: "Read a comparison or open a new concept.", xp: 10, href: "/compare" },
  { id: "reel", label: "Watch a reel quiz", description: "Answer the quiz on one learning reel.", xp: 10, href: "/reels" },
  { id: "interview", label: "Practice one interview question", description: "Answer one interview practice question and rate yourself.", xp: 15, href: "/interview" },
];
// Spaced-revision intervals per stage (days): stage 1 → +1d, 2 → +3d, 3 → +7d, 4 → +30d.
const REVISION_INTERVALS = [1, 3, 7, 30];
const CHALLENGE = {
  id: "7-day-build-challenge",
  title: "7-Day Build Challenge",
  description: "Complete one concept and ship one tiny project every day for a week. Post your progress daily and react to two other learners.",
  xp: 100,
};


// ----------------------------------------------------------------------------
// 2c. INTERVIEW BANK — 36 fresh practice questions (6 topics × 6), levels 1–4.
//     Model answers stay server-side until the learner answers + self-rates.
// ----------------------------------------------------------------------------
const iq = (id, topic, level, question, modelAnswer, keyPoints, conceptSlug) =>
  ({ id, topic, level, question, modelAnswer, keyPoints, conceptSlug });
const INTERVIEW_QUESTIONS = [
  // JavaScript
  iq("iq_js_1", "JavaScript", 1, "What is the difference between let, const and var?",
    "const declares a binding that cannot be reassigned (the value inside an object/array can still change), let is block-scoped and reassignable, and var is the old function-scoped declaration that hoists in surprising ways. Modern code uses const by default, let when reassignment is needed, and avoids var.",
    ["const = no reassignment, not deep immutability", "let/const are block-scoped; var is function-scoped", "Default to const"], "javascript-basics"),
  iq("iq_js_2", "JavaScript", 1, "What does === check that == does not?",
    "=== compares value and type with no conversion, while == coerces types first, so 0 == '' and null == undefined are true. Strict equality is predictable, so it is the default choice; the one common == idiom is x == null to catch both null and undefined.",
    ["No type coercion with ===", "== surprises: 0 == '' is true", "x == null checks null+undefined"], "javascript-basics"),
  iq("iq_js_3", "JavaScript", 2, "Explain closures with a practical example.",
    "A closure is a function that remembers variables from the scope where it was created, even after that scope finishes. Example: a counter factory returns an increment function that keeps private access to count. Closures power event handlers, memoisation and module privacy.",
    ["Function + remembered lexical scope", "Private state example (counter)", "Used in handlers, factories, memoisation"], "javascript-basics"),
  iq("iq_js_4", "JavaScript", 2, "How does the event loop handle promises versus setTimeout?",
    "JavaScript runs one call stack. When async work finishes, callbacks queue: promise reactions go to the microtask queue, timers to the macrotask queue. After each macrotask, the engine drains all microtasks before the next macrotask — so a resolved promise's .then runs before a setTimeout(0) callback.",
    ["Single call stack", "Microtasks (promises) before macrotasks (timers)", "Explains async ordering surprises"], "fetch-and-json"),
  iq("iq_js_5", "JavaScript", 3, "How would you debounce a search input, and why?",
    "Debouncing waits until typing pauses before firing: keep a timer id, clear it on every keystroke, and schedule the search after e.g. 300ms of quiet. It cuts API calls dramatically and avoids out-of-order responses; pair it with ignoring stale responses or AbortController.",
    ["Clear + reset timer per keystroke", "Fire after a quiet pause", "Guard against stale responses"], "fetch-and-json"),
  iq("iq_js_6", "JavaScript", 4, "A page freezes when processing a large list. How do you diagnose and fix it?",
    "Profile first (Performance tab) to find the long task. Fixes: chunk work with setTimeout/requestIdleCallback or a Web Worker, virtualise rendering so only visible rows exist in the DOM, memoise expensive computations, and avoid layout thrashing by batching DOM reads/writes. Measure again to prove the fix.",
    ["Profile before optimising", "Chunk work or Web Worker", "Virtualise long lists", "Verify with measurements"], "developer-tools"),
  // React
  iq("iq_react_1", "React", 1, "What is the difference between props and state?",
    "Props are inputs a parent passes down — read-only for the child. State is a component's own memory via useState; updating it re-renders the component. Data flows down through props, events flow up through callback props.",
    ["Props: parent-owned, read-only", "State: component-owned, triggers re-render", "Data down, events up"], "state-and-props"),
  iq("iq_react_2", "React", 1, "Why do lists in React need keys, and what makes a good key?",
    "Keys give each item a stable identity so React can match old and new lists efficiently and keep component state attached to the right item when the list reorders. A good key is the item's unique id; array index breaks when items insert, delete or reorder.",
    ["Stable identity across renders", "Use real ids", "Index keys break on reorder"], "react-components"),
  iq("iq_react_3", "React", 2, "When does a component re-render, and how do you avoid unnecessary ones?",
    "A component re-renders when its state changes, its parent re-renders, or context it consumes changes. Avoid waste by splitting components so state lives low, memoising expensive children with React.memo, stabilising props with useMemo/useCallback where it measurably helps — and profiling before optimising.",
    ["State, parent, context triggers", "Colocate state", "memo/useMemo with evidence"], "state-and-props"),
  iq("iq_react_4", "React", 2, "How do you fetch data in a React component safely?",
    "Track loading, data and error states; fetch in useEffect (or a data library) with an AbortController to cancel on unmount or when inputs change; check res.ok because fetch does not reject on HTTP errors; render skeleton, error-with-retry and empty states — not just the happy path.",
    ["Loading/data/error states", "Abort stale requests", "Check res.ok", "Design empty + error UI"], "fetch-and-json"),
  iq("iq_react_5", "React", 3, "Server Components versus Client Components in Next.js — how do you decide?",
    "Server Components render on the server, can read databases directly and ship no JS; Client Components ('use client') run in the browser and own state, effects and event handlers. Default to server, push the client boundary down to the smallest interactive leaves, and pass plain serialisable data across.",
    ["Server: data + zero JS", "Client: interactivity", "Boundary as low as possible"], "nextjs-app-router"),
  iq("iq_react_6", "React", 4, "Design the state architecture for a large dashboard with filters, live updates and shared user data.",
    "Separate server state (fetched data — cache, refetch, invalidate with a query library) from client state (UI: filters, selection — local or URL search params so views are shareable) and session state (auth/theme in context). Live updates patch the cache via websocket events. Keep derived values computed, not stored.",
    ["Server state vs client state vs URL state", "Query cache + invalidation", "Websocket patches cache", "Derive, do not duplicate"], "realtime-with-websockets"),
  // Backend
  iq("iq_be_1", "Backend", 1, "What do HTTP status codes 200, 201, 400, 401, 403, 404 and 500 mean?",
    "200 OK, 201 Created, 400 Bad Request (invalid input), 401 Unauthorized (not logged in — who are you?), 403 Forbidden (known user, not allowed), 404 Not Found, 500 Internal Server Error. Returning the right code is part of the API contract clients code against.",
    ["2xx success, 4xx client fault, 5xx server fault", "401 vs 403 distinction", "Codes are contract"], "what-is-an-api"),
  iq("iq_be_2", "Backend", 1, "Why must the server validate input even if the form already does?",
    "Anyone can call the API directly with curl, bypassing your UI entirely. Client validation is user experience; server validation is security and data integrity. The server re-checks shape, length, types, auth and ownership on every request.",
    ["Client is untrusted", "Direct API calls bypass UI", "Validate shape + ownership server-side"], "what-is-an-api"),
  iq("iq_be_3", "Backend", 2, "How does JWT authentication work, end to end?",
    "On login the server verifies the bcrypt-hashed password, then signs a token containing the user id and role with a secret. The client sends it as Authorization: Bearer <token>; middleware verifies the signature and expiry on protected routes. Anyone can read a JWT's payload — the signature only proves your server issued it — so no secrets inside, short expiry, HTTPS always.",
    ["Hash verify → sign token", "Bearer header + middleware verify", "Payload is readable; signature is proof"], "authentication-and-jwt"),
  iq("iq_be_4", "Backend", 2, "Design REST endpoints for a blog with posts and comments.",
    "Resources as plural nouns: GET/POST /api/posts, GET/PATCH/DELETE /api/posts/:id, GET/POST /api/posts/:id/comments. Consistent JSON shapes, { error } on failure, correct status codes, pagination on lists, and ownership checks on every mutation.",
    ["Nouns + methods as verbs", "Nested comments under posts", "Pagination + consistent errors"], "rest-api-design"),
  iq("iq_be_5", "Backend", 3, "A payment webhook arrives twice. How do you stay correct?",
    "Verify the signature first, then make handling idempotent: record processed event ids, check the order is still 'pending' before marking paid, and compare amount/currency against your own order record. Providers retry webhooks by design, so duplicates are normal traffic, not an attack.",
    ["Verify signature", "Idempotency via event ids + state check", "Trust your DB amount, not the payload alone"], "payments-and-webhooks"),
  iq("iq_be_6", "Backend", 4, "Your API is slow under load. Walk through your investigation.",
    "Measure first: latency percentiles and error rate per route, then find where time goes — database queries (slow query log, missing indexes, N+1), external calls, or CPU. Fix the biggest term: index, cache hot reads, paginate, move slow work to a queue, scale stateless app servers horizontally. Re-measure after each change.",
    ["Percentiles per route", "DB vs external vs CPU split", "Index/cache/queue/scale in order of evidence"], "observability-and-logging"),
  // Database
  iq("iq_db_1", "Database", 1, "SQL versus NoSQL — how do you choose for a new product?",
    "SQL (PostgreSQL) gives strict schemas, relations and transactions — ideal for money, bookings and reporting. NoSQL documents (MongoDB) give flexible JSON-shaped records that read as a whole — ideal for feeds, catalogs and fast-evolving shapes. Choose by data shape and consistency needs, not fashion.",
    ["Relations/transactions → SQL", "Documents/flexibility → NoSQL", "Shape decides"], "databases-and-mongodb"),
  iq("iq_db_2", "Database", 1, "What is a database index and what does it cost?",
    "An index is a sorted lookup structure (like a book index) that turns full scans into fast seeks on filtered/sorted columns. Costs: extra storage and slower writes, since every insert updates the index. Index your hot query paths, not every column.",
    ["Seek instead of scan", "Write + storage cost", "Index hot paths"], "databases-and-mongodb"),
  iq("iq_db_3", "Database", 2, "Explain the N+1 query problem and how to fix it.",
    "Fetching a list then querying once per item (1 + N queries) — e.g. 50 posts, then 50 author lookups. Fixes: a JOIN in SQL, $lookup/populate or a single $in query in MongoDB, or a dataloader that batches. Spot it in query logs: many similar small queries per request.",
    ["1 list query + N item queries", "Join / batch with $in", "Visible in query logs"], "sql-and-postgresql"),
  iq("iq_db_4", "Database", 2, "When do you embed data in a document versus reference it?",
    "Embed data read together and owned by the parent (a post's tags, an order's line items) for one fast read. Reference data that lives independently, is shared, or grows unboundedly (a post's author, a user's posts) to avoid duplication and giant documents. Model around your queries.",
    ["Embed: read together, owned", "Reference: shared or unbounded", "Query patterns decide"], "databases-and-mongodb"),
  iq("iq_db_5", "Database", 3, "How do transactions protect a money transfer?",
    "A transaction groups writes atomically: debit one account and credit the other both commit or both roll back, so money never vanishes mid-transfer. Isolation levels control what concurrent transactions see; constraints (balance >= 0) are the last line of defence in the schema itself.",
    ["Atomicity: all or nothing", "Isolation vs concurrency", "Constraints in schema"], "sql-and-postgresql"),
  iq("iq_db_6", "Database", 4, "Your main table has 100M rows and queries are timing out. Options?",
    "First confirm indexes match real query patterns and statistics are fresh. Then: archive cold data, partition by date/tenant, add read replicas for read load, cache hot results, and only then consider sharding by a key that matches access patterns. Each step trades complexity — measure which one the numbers demand.",
    ["Indexes + stats first", "Archive/partition/replicas/cache", "Sharding last, keyed by access pattern"], "system-design-basics"),
  // CSS
  iq("iq_css_1", "CSS", 1, "Flexbox versus Grid — when do you reach for each?",
    "Flexbox lays out in one direction (a row or a column): navbars, button groups, card internals. Grid lays out in two dimensions: page shells, galleries, dashboards. They compose — a Grid page full of Flexbox cards is the everyday pattern.",
    ["One dimension → Flexbox", "Two dimensions → Grid", "Compose both"], "css-layout"),
  iq("iq_css_2", "CSS", 1, "Explain the box model and box-sizing: border-box.",
    "Every element is content + padding + border + margin. With the default content-box, width means content only, so padding adds size and layouts overflow. border-box makes width include padding and border — predictable sizing, which is why most resets set it globally.",
    ["Content/padding/border/margin", "border-box = width includes padding+border", "Global reset standard"], "css-layout"),
  iq("iq_css_3", "CSS", 2, "How do you build a responsive layout mobile-first?",
    "Write base styles for small screens, then enhance with min-width media queries as space allows. Use fluid units (%, rem), max-width containers, Flexbox/Grid with minmax() and auto-fit, and let content — not device names — decide breakpoints. Test by resizing and on real phones.",
    ["Base = mobile, min-width enhances", "Fluid units + minmax", "Content-driven breakpoints"], "responsive-design"),
  iq("iq_css_4", "CSS", 2, "A modal must centre on screen and trap focus. How?",
    "Centre with Flexbox/Grid on a fixed overlay (or margin auto with inset 0). For accessibility: role=dialog + aria-modal, move focus into the modal on open, keep Tab cycling inside, close on Escape, and return focus to the opener on close. Native <dialog> with showModal() gives much of this free.",
    ["Fixed overlay + grid centring", "Focus trap + Escape + return focus", "Native dialog element"], "accessibility-basics"),
  iq("iq_css_5", "CSS", 3, "How do you keep CSS maintainable in a large app?",
    "Design tokens (CSS variables for colour/spacing/type), component-scoped styles (CSS Modules, Tailwind utilities, or styled components — pick one system), naming discipline, and deleting dead styles. Specificity wars are the smell: flat, single-class selectors keep overrides predictable.",
    ["Tokens as CSS variables", "One styling system, component scope", "Flat specificity"], "css-layout"),
  iq("iq_css_6", "CSS", 4, "A page feels janky while scrolling. CSS/rendering causes and fixes?",
    "Likely layout thrash or expensive paint: animating width/top instead of transform/opacity, huge box-shadows/filters repainting, un-sized images causing layout shift. Fixes: animate transform/opacity (compositor-only), will-change sparingly, reserve image aspect-ratio, content-visibility for long pages, and profile with the Performance panel.",
    ["Animate transform/opacity only", "Reserve space: aspect-ratio", "Profile paint/layout"], "responsive-design"),
  // System Design
  iq("iq_sd_1", "System Design", 1, "Design a URL shortener at a high level.",
    "POST /shorten generates a short code (base62 of an id or random with collision check), stores code → long URL, returns the short link. GET /:code looks up and 302-redirects. Reads vastly outnumber writes, so cache hot codes; add rate limits, expiry and click counting via a queue so redirects stay fast.",
    ["Generate + store mapping", "Redirect path optimised", "Cache hot codes, queue analytics"], "system-design-basics"),
  iq("iq_sd_2", "System Design", 1, "What does a load balancer do and why do servers need to be stateless behind one?",
    "A load balancer spreads requests across healthy app servers and stops sending traffic to dead ones. Stateless servers (session/data in DB or cache, not local memory) mean any server can handle any request, so you scale by adding machines and survive individual crashes.",
    ["Spread + health checks", "Stateless = any server, any request", "Horizontal scaling"], "system-design-basics"),
  iq("iq_sd_3", "System Design", 2, "Where would you add caching in a social feed, and what invalidation strategy?",
    "CDN for static assets and public pages; Redis for hot feed pages and counts with short TTLs; per-user feeds are harder — cache with TTL and accept seconds of staleness, invalidate on the author's new post for followers' first page if freshness matters. Measure hit rate and staleness complaints.",
    ["CDN public, Redis hot data", "Short TTL for feeds", "Invalidate on write where it matters"], "caching-and-cdn"),
  iq("iq_sd_4", "System Design", 2, "Design a notification system (email + push) for 1M users.",
    "Events enqueue jobs per channel; workers send via providers with retries/backoff and idempotency keys so users never get duplicates. Respect preferences and rate limits per user, batch digests for low-priority mail, dead-letter failures, and monitor queue depth and provider error rates.",
    ["Queue per channel + workers", "Idempotent sends, retries", "Preferences, digests, DLQ"], "queues-and-background-jobs"),
  iq("iq_sd_5", "System Design", 3, "How do you make a chat system realtime and reliable?",
    "WebSockets for delivery with authenticated handshake and authorised rooms; persist every message to the database before broadcasting so offline users catch up over HTTP; presence via heartbeat with TTL; scale socket servers with a pub/sub backplane (Redis) so rooms work across machines.",
    ["Persist first, broadcast second", "Auth + room authorisation", "Pub/sub backplane to scale"], "realtime-with-websockets"),
  iq("iq_sd_6", "System Design", 4, "Your product goes viral: traffic 50x overnight. First 24 hours?",
    "Protect the core: enable CDN caching aggressively, scale stateless app servers, check database connections/indexes and add read replicas or cache hot queries, queue non-critical work, shed load with rate limits on expensive endpoints, and watch error rate/latency dashboards. Communicate status; optimise properly after the spike.",
    ["Cache + scale stateless tier", "DB: indexes, replicas, connection limits", "Queue + rate-limit to shed load", "Observe and communicate"], "observability-and-logging"),
];
const INTERVIEW_BY_ID = new Map(INTERVIEW_QUESTIONS.map((q) => [q.id, q]));
const INTERVIEW_TOPICS = [...new Set(INTERVIEW_QUESTIONS.map((q) => q.topic))];

// ----------------------------------------------------------------------------
// 2b. PHASE 5 — Technology tracks (HTML first). This is only the SEED: on
// first boot / upgrade the topics are copied into the techTracks/techTopics
// collections, and from then on admins/moderators edit them in the panel.
// Panel edits persist in MongoDB and are never overwritten by this seed.
// First module is seeded "published" (testable learner flow); the rest are
// "draft" with structured content ready to review, edit and publish.
// Exam answers + cheat sheets live server-side only until a learner passes.
// ----------------------------------------------------------------------------
const techQ = (q, correct, wrong1, wrong2, wrong3, explain) => {
  // Rotate the correct option to a varied position (deterministic).
  const options = [wrong1, wrong2, wrong3];
  const answer = (q.length + correct.length) % 4;
  options.splice(answer, 0, correct);
  return { q, options, answer, explain };
};
const techTopic = (slug, title, moduleTitle, order, minutes, summary, lesson, practice, cheat, questions) => ({
  id: `tt_${slug}`,
  trackSlug: "html",
  slug, title, summary, moduleTitle, order, minutes,
  status: order <= 4 ? "published" : "draft",
  lesson: { what: lesson[0], why: lesson[1], how: lesson[2], codeExample: lesson[3] },
  practice: practice ? { prompt: practice[0], starterCode: practice[1] } : null,
  practiceTasks: [],
  videoUrl: "", videoDurationSec: 0,
  videos: { enMan: "", enWoman: "", bnMan: "", bnWoman: "" },
  captions: { en: "", bn: "" }, scripts: { en: "", bn: "" },
  exam: { passMark: 70, durationSec: Math.max(300, questions.length * 60), questions },
  cheatSheet: {
    sections: cheat[0].map(([heading, items]) => ({ heading, items })),
    code: cheat[1],
  },
  createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z",
  createdBy: "seed", updatedBy: "seed",
});

const HTML_SEED_TRACK = {
  id: "track_html", slug: "html", name: "HTML", order: 1,
  description: "Build the structure of every web page: documents, text, links, media, tables, forms, semantics, accessibility and modern HTML APIs — topic by topic, with an exam and a cheat sheet for each.",
  createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z",
};

const HTML_SEED_TOPICS = [
  // ---- Module 1: Document Foundations (published) -------------------------
  techTopic("html-document-structure", "HTML Document Structure", "Document Foundations", 1, 12,
    "Every web page is an HTML document: a doctype, an html root, a head for metadata and a body for visible content.",
    ["HTML (HyperText Markup Language) describes the structure and meaning of a web page with elements written as tags. A complete document has a doctype declaration, one html root element, a head section for information about the page, and a body section for everything the visitor sees.",
     "Browsers, search engines and assistive technology all read this structure first. A correct skeleton means your page renders predictably everywhere and every later topic (CSS, JavaScript, SEO) has a solid base to attach to.",
     "Start every file with <!DOCTYPE html>, then <html lang=\"en\">, a <head> with charset, viewport and title, and a <body> with your content. Elements nest inside each other like boxes, and most need a matching closing tag.",
     `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My First Page</title>
  </head>
  <body>
    <h1>Hello, web!</h1>
    <p>This is my first HTML page.</p>
  </body>
</html>`],
    ["Create a complete HTML document with a title, one heading and two paragraphs about yourself.",
     `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>About Me</title>
  </head>
  <body>
    <!-- your heading and paragraphs here -->
  </body>
</html>`],
    [[["The skeleton", ["<!DOCTYPE html> first, always", "<html> wraps everything", "<head> = about the page", "<body> = visible content"]],
      ["Rules that matter", ["Close the tags you open", "Nest elements, never overlap them", "One <title> per page, inside <head>", "Set lang so screen readers pronounce correctly"]]],
     `<!DOCTYPE html>
<html lang="en">
  <head><title>Page title</title></head>
  <body>Visible content</body>
</html>`],
    [techQ("What does HTML stand for?", "HyperText Markup Language", "HighText Machine Language", "Hyperlinks and Text Mode Language", "Home Tool Markup Language", "HTML is HyperText Markup Language — markup that describes page structure."),
     techQ("Where does the visible content of a page go?", "Inside <body>", "Inside <head>", "Inside <title>", "After </html>", "Everything the visitor sees lives in the body element."),
     techQ("Which element wraps the whole document?", "<html>", "<body>", "<main>", "<document>", "The html element is the root that contains head and body."),
     techQ("What is the <head> mainly for?", "Metadata about the page, like title and charset", "The page header banner", "Headings h1 to h6", "Navigation links", "Head holds machine-readable information, not visible content."),
     techQ("Why set lang=\"en\" on the html element?", "So browsers and screen readers know the page language", "To translate the page automatically", "To load English fonts", "It is required for CSS to work", "The lang attribute declares the content language for accessibility and tools."),
     techQ("Most HTML elements are written as…", "An opening tag, content, and a closing tag", "A single word with no brackets", "A function call with parentheses", "JSON key-value pairs", "Example: <p>text</p> — opening tag, content, closing tag.")]),

  techTopic("doctype-and-root-element", "Doctype & the Root Element", "Document Foundations", 2, 8,
    "The doctype switches the browser into standards mode, and the html element carries language and direction for the whole page.",
    ["<!DOCTYPE html> is not a tag — it is a declaration that tells the browser to render in standards mode using modern HTML rules. The <html> element is the document root; its lang and dir attributes describe the language and text direction of everything inside.",
     "Without a doctype, browsers fall back to quirks mode and lay pages out with 1990s bugs. Correct lang helps screen readers, search engines and translation tools; dir=\"rtl\" makes right-to-left languages display properly.",
     "Put the doctype as the very first line, before anything else. Set lang to the main language code (en, bn, ar) and add dir=\"rtl\" only for right-to-left languages. You can override lang on individual elements that switch language.",
     `<!DOCTYPE html>
<html lang="bn">
  <head>
    <meta charset="UTF-8" />
    <title>আমার পেজ</title>
  </head>
  <body>
    <p>এই পেজটি বাংলায়।</p>
    <p lang="en">This sentence is in English.</p>
  </body>
</html>`],
    ["Make a page in your own language: set the correct lang code and add one sentence in a second language with its own lang attribute.",
     `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="UTF-8" /><title>Languages</title></head>
  <body>
    <!-- your sentences here -->
  </body>
</html>`],
    [[["Doctype", ["First line of the file", "Triggers standards mode", "No closing tag — it is a declaration"]],
      ["Root element", ["lang = main language code", "dir=\"rtl\" for right-to-left text", "Override lang on inner elements when language changes"]]],
     `<!DOCTYPE html>
<html lang="en" dir="ltr">
  ...
</html>`],
    [techQ("What happens if the doctype is missing?", "The browser may render in quirks mode with old layout bugs", "The page will not load at all", "CSS stops working completely", "The title disappears", "No doctype means quirks mode — unpredictable legacy layout."),
     techQ("Where must <!DOCTYPE html> appear?", "As the very first line of the file", "Inside the head", "At the end of the body", "Anywhere, order does not matter", "It must come before the html element, first in the file."),
     techQ("Which attribute declares the page language?", "lang", "language", "locale", "charset", "The lang attribute on <html> declares the content language."),
     techQ("When do you add dir=\"rtl\"?", "For right-to-left languages like Arabic or Hebrew", "For mobile layouts", "To right-align all text with CSS", "For pages with many images", "dir sets text direction; rtl is for right-to-left scripts."),
     techQ("Is <!DOCTYPE html> an HTML element?", "No, it is a declaration, not an element", "Yes, it is the root element", "Yes, it replaces <html>", "Only in HTML5", "The doctype is a declaration that selects standards mode.")]),

  techTopic("head-element-and-metadata", "The Head Element & Metadata", "Document Foundations", 3, 12,
    "Charset, viewport, title, description and linked resources — the head controls how browsers and search engines understand your page.",
    ["The head contains metadata: the character encoding, the viewport for mobile scaling, the page title shown in tabs and search results, a description for search snippets, and links to stylesheets and icons. None of it is displayed in the page body.",
     "A missing charset can garble non-English text, a missing viewport makes phones render a shrunken desktop page, and a weak title/description costs clicks in search results. The head is small but high-impact.",
     "Put <meta charset=\"UTF-8\"> first inside head, then the viewport meta, a unique descriptive title (about 50-60 characters), a meta description, and resource links. Keep the head tidy — browsers parse it before showing anything.",
     `<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Kovimera — Learn HTML step by step</title>
  <meta name="description" content="Learn HTML topic by topic with exams and cheat sheets." />
  <link rel="icon" href="/favicon.ico" />
  <link rel="stylesheet" href="/styles.css" />
</head>`],
    ["Write a head section for a bakery website: charset, viewport, title, description and a stylesheet link.",
     `<head>
  <!-- charset, viewport, title, description, stylesheet -->
</head>`],
    [[["Always include", ["<meta charset=\"UTF-8\"> first", "Viewport meta for mobile", "Unique <title> per page"]],
      ["Good to add", ["Meta description for search snippets", "Favicon link", "Stylesheet links in head, not body"]]],
     `<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Page title</title>
<meta name="description" content="Short summary." />`],
    [techQ("Why should the charset meta come first in the head?", "So the browser decodes text correctly from the start", "To make the page load faster", "Search engines require it first", "It sets the page language", "The encoding must be known before text is parsed, or characters garble."),
     techQ("What does the viewport meta do?", "Makes the page scale correctly on mobile screens", "Sets the browser window size on desktop", "Zooms images to full width", "Enables dark mode", "width=device-width matches layout width to the device screen."),
     techQ("Where does the <title> text appear?", "Browser tab and search results", "At the top of the page body", "In the footer", "Only in the source code", "The title labels the tab and is the headline in search results."),
     techQ("What is the meta description used for?", "The summary text under your link in search results", "Styling the page", "Screen reader announcements only", "Storing page keywords for ranking", "It often becomes the search snippet, so write it for humans."),
     techQ("Which of these does NOT belong in the head?", "A visible navigation menu", "A stylesheet link", "The page title", "A favicon link", "Visible content belongs in the body, never the head.")]),

  techTopic("body-and-content-flow", "Body, Elements & Content Flow", "Document Foundations", 4, 10,
    "Elements, attributes, nesting, comments and the difference between block and inline content inside the body.",
    ["Inside the body, content is built from elements. Elements can carry attributes (name=\"value\") that configure them, they nest inside each other, and they flow either as blocks that stack vertically or inline pieces that sit within a line of text. HTML comments let you leave notes that browsers ignore.",
     "Understanding nesting and flow is how you predict layout before CSS even loads, and attributes are how almost every later feature — links, images, forms — is configured. Broken nesting is the most common beginner bug.",
     "Open and close tags in mirror order: last opened, first closed. Quote attribute values, use lowercase tag names, and indent nested elements so the structure is readable. Use <!-- comments --> for notes, never for hiding secrets.",
     `<body>
  <!-- A comment: browsers ignore this -->
  <h1 class="page-title">Welcome</h1>
  <p>Text with <strong>bold words</strong> and
     a <a href="https://example.com">link</a> inline.</p>
  <div id="box">
    <p>Nested paragraph inside a div.</p>
  </div>
</body>`],
    ["Build a small profile card: a div containing a heading, a paragraph with a strong word and a link, plus an HTML comment.",
     `<body>
  <!-- profile card -->
</body>`],
    [[["Element anatomy", ["<tag attribute=\"value\">content</tag>", "Void elements have no closing tag: <br>, <img>, <hr>", "Attributes configure, content displays"]],
      ["Flow", ["Block: stacks, full width (div, p, h1)", "Inline: sits in text (a, strong, span)", "Nest in mirror order: last open, first close"]]],
     `<p class="intro">Hello <strong>world</strong></p>
<!-- note to self -->
<br />`],
    [techQ("Which is a correctly nested example?", "<p><strong>text</strong></p>", "<p><strong>text</p></strong>", "<strong><p>text</strong></p>", "<p>text<strong></p>", "Tags close in mirror order: last opened, first closed."),
     techQ("What is an attribute?", "A name=\"value\" setting inside an opening tag", "A CSS property", "A type of heading", "Text between tags", "Attributes like href or class configure an element."),
     techQ("Which element is inline by default?", "<a>", "<div>", "<p>", "<h1>", "Links flow inside text; div, p and headings are block-level."),
     techQ("How do you write an HTML comment?", "<!-- note -->", "// note", "/* note */", "# note", "HTML comments use <!-- and --> and are ignored by browsers."),
     techQ("Which of these is a void element?", "<img>", "<p>", "<a>", "<div>", "Void elements like img, br and hr have no closing tag or content.")]),

  // ---- Module 2: Text & Lists (draft) --------------------------------------
  techTopic("headings-and-paragraphs", "Headings & Paragraphs", "Text & Lists", 5, 10,
    "h1-h6 build the document outline; paragraphs and line breaks structure readable text.",
    ["Headings h1 to h6 rank sections from most to least important, and paragraphs <p> group sentences into readable blocks. Together they form the outline that readers skim and search engines and screen readers use to navigate.",
     "One clear h1 and a logical heading order make pages scannable and accessible. Skipping levels or using headings just for big text breaks that outline.",
     "Use exactly one h1 for the page topic, then h2 for sections and h3 for subsections without skipping. Wrap text in paragraphs; use <br> only for genuine line breaks like addresses or poems, and <hr> for a thematic break.",
     `<h1>Learning HTML</h1>
<p>HTML gives every page its structure.</p>
<h2>Why structure matters</h2>
<p>Readers skim headings first.</p>
<h3>For screen readers</h3>
<p>Headings become a navigable outline.</p>
<hr />
<p>Next topic: lists.</p>`],
    ["Write an article skeleton: one h1, two h2 sections each with a paragraph, and one h3 subsection.",
     `<h1>Article title</h1>
<!-- sections here -->`],
    [[["Headings", ["One h1 per page", "Never skip levels (h2 then h4)", "Headings describe sections, not font size"]],
      ["Text blocks", ["<p> for paragraphs", "<br> only for real line breaks", "<hr> = thematic break"]]],
     `<h1>Title</h1>
<h2>Section</h2>
<p>Paragraph text.</p>`],
    [techQ("How many h1 elements should a page normally have?", "One", "As many as look good", "Six, one per level", "None, use divs", "One h1 states the page topic; sections use h2 and below."),
     techQ("What is wrong with jumping from h2 straight to h4?", "It breaks the document outline for assistive technology", "The h4 will not display", "It is invalid HTML syntax", "Browsers convert it to h3", "Skipped levels confuse screen-reader navigation."),
     techQ("When is <br> the right choice?", "A genuine line break, like an address or poem", "To add space between paragraphs", "After every heading", "Instead of closing a paragraph", "Spacing is CSS work; br is for meaningful breaks."),
     techQ("What does <hr> represent?", "A thematic break between sections", "A horizontal scrollbar", "A heading rule for titles", "A table row", "hr marks a shift in topic, rendered as a line by default.")]),

  techTopic("text-formatting-and-inline", "Text Formatting & Inline Elements", "Text & Lists", 6, 10,
    "strong, em, mark, small, sub, sup and span — inline meaning inside sentences.",
    ["Inline elements add meaning inside text: <strong> for importance, <em> for emphasis, <mark> for highlighted relevance, <small> for fine print, <sub>/<sup> for subscripts and superscripts, and <span> as a neutral hook for styling.",
     "Choosing semantic inline tags over pure visual ones (<b>, <i>) means screen readers can convey importance and emphasis, and your meaning survives even without CSS.",
     "Wrap the exact words that carry the meaning. Use strong/em when the meaning matters, b/i only for visual offset with no extra importance, and span when you only need a styling or scripting hook.",
     `<p>This is <strong>important</strong> and this is <em>emphasised</em>.</p>
<p>Search found <mark>HTML</mark> in this sentence.</p>
<p>Water is H<sub>2</sub>O and 2<sup>10</sup> is 1024.</p>
<p><small>Terms apply. See details.</small></p>`],
    ["Write a product blurb using strong for the price, em for a benefit, and small for a disclaimer.",
     `<p><!-- product blurb --></p>`],
    [[["Meaning tags", ["<strong> importance", "<em> emphasis", "<mark> highlighted relevance", "<small> fine print"]],
      ["Neutral hooks", ["<span> inline styling hook", "<sub> / <sup> below / above the line", "<b>/<i> visual only, no meaning"]]],
     `<strong>Important</strong>
<em>Emphasis</em>
<span class="price">$10</span>`],
    [techQ("What does <strong> communicate?", "Importance, not just bold appearance", "A larger font size", "A heading inside text", "A link target", "Strong marks importance; browsers render it bold by default."),
     techQ("When is <em> better than <i>?", "When the words carry spoken emphasis", "When you want a bigger slant", "Inside headings only", "For foreign words always", "Em is semantic emphasis; i is a visual offset."),
     techQ("What is <span> for?", "A neutral inline hook for styling or scripting", "A paragraph break", "Bold text", "A table cell", "Span has no meaning of its own — it groups inline content."),
     techQ("Which tag highlights text as relevant, like search matches?", "<mark>", "<strong>", "<small>", "<sup>", "Mark indicates highlighted relevance in context.")]),

  techTopic("lists-ordered-unordered", "Lists: Ordered, Unordered & Description", "Text & Lists", 7, 10,
    "ul, ol, li and dl — grouping related items, steps, navigation and term definitions.",
    ["Lists group related items: <ul> for unordered bullets, <ol> for ordered steps or rankings, <li> for each item, and <dl> with <dt>/<dd> for term-and-definition pairs. Lists can nest to show hierarchy.",
     "Menus, steps, features and FAQs are all lists in disguise. Correct list markup gives screen readers item counts and positions ('item 2 of 5') for free.",
     "Put only li elements directly inside ul/ol. Nest a new list inside an li, not between items. Use ol start/reversed only when numbering truly matters, and dl for glossaries or key-value pairs.",
     `<h2>Steps</h2>
<ol>
  <li>Write the HTML</li>
  <li>Style with CSS</li>
  <li>Publish</li>
</ol>
<ul>
  <li>Fast</li>
  <li>Free
    <ul><li>No licence fees</li></ul>
  </li>
</ul>`],
    ["Make a recipe: an unordered ingredient list and an ordered steps list with one nested sub-list.",
     `<h2>Recipe</h2>
<!-- ingredients + steps -->`],
    [[["List types", ["<ul> bullets, order does not matter", "<ol> numbers, order matters", "<dl> term + definition pairs"]],
      ["Rules", ["Only <li> directly inside ul/ol", "Nest lists inside an <li>", "Navigation menus are lists of links"]]],
     `<ul><li>One</li><li>Two</li></ul>
<ol><li>First</li><li>Second</li></ol>`],
    [techQ("Which list fits a cooking recipe's steps?", "<ol>, because order matters", "<ul>, because steps are bullets", "<dl>, because steps are terms", "A table", "Ordered lists number sequential steps."),
     techQ("What may sit directly inside a <ul>?", "Only <li> elements", "Paragraphs and headings", "Any inline element", "Only links", "List items are the only direct children allowed."),
     techQ("Where does a nested list go?", "Inside an <li> of the parent list", "Between two <li> elements", "After the closing </ul>", "Inside the <ul> tag itself", "Nesting inside an li keeps the hierarchy valid."),
     techQ("What is <dl> designed for?", "Term and definition pairs", "Download links", "Decorative lists", "Data tables", "Description lists pair dt terms with dd definitions.")]),

  techTopic("quotations-and-code-text", "Quotations, Code & Preformatted Text", "Text & Lists", 8, 9,
    "blockquote, q, cite, code, pre, kbd and time — quoting people and showing code honestly.",
    ["<blockquote> quotes a block from another source, <q> quotes inline (browsers add quote marks), <cite> names the work cited, <code> marks code fragments, <pre> preserves whitespace, <kbd> shows keyboard input, and <time> makes dates machine-readable.",
     "These elements keep attribution and meaning attached to content. Time with a datetime attribute lets search engines and calendars read exact dates; pre+code is how every tutorial shows examples.",
     "Use blockquote for longer quotes with a footer/cite for attribution, q for short inline quotes, and pre wrapping code for multi-line samples. Escape < as &lt; when showing tags as text.",
     `<blockquote>
  <p>The web is for everyone.</p>
  <footer>— <cite>Tim Berners-Lee</cite></footer>
</blockquote>
<p>Press <kbd>Ctrl</kbd> + <kbd>S</kbd> to save.</p>
<pre><code>&lt;p&gt;Hello&lt;/p&gt;</code></pre>
<p>Published <time datetime="2026-12-30">30 December 2026</time>.</p>`],
    ["Quote a favourite line with attribution, show a one-line code sample, and add a machine-readable date.",
     `<!-- quote, code, time -->`],
    [[["Quoting", ["<blockquote> block quote", "<q> inline quote, marks added", "<cite> title of the work cited"]],
      ["Code & dates", ["<code> inline code", "<pre> keeps whitespace", "<time datetime=\"...\"> machine-readable date", "Escape < as &lt; in samples"]]],
     `<blockquote><p>Quote</p></blockquote>
<pre><code>code sample</code></pre>`],
    [techQ("Which element quotes a short phrase inside a sentence?", "<q>", "<blockquote>", "<cite>", "<pre>", "q is the inline quotation element."),
     techQ("Why wrap code samples in <pre> as well as <code>?", "pre preserves line breaks and indentation", "It adds syntax colours", "code alone is invalid", "It makes text smaller", "Preformatted text keeps whitespace exactly as written."),
     techQ("What does the datetime attribute on <time> provide?", "A machine-readable date value", "A timezone conversion", "A countdown timer", "The current time automatically", "datetime gives tools an unambiguous date to parse."),
     techQ("How do you show the literal text <p> inside a code sample?", "Escape it as &lt;p&gt;", "Put it in a comment", "Use capital letters <P>", "Wrap it in quotes", "Escaped entities display as text instead of parsing as tags.")]),

  // ---- Module 3: Links, Images & Media (draft) ------------------------------
  techTopic("links-and-anchors", "Links & Anchors", "Links, Images & Media", 9, 12,
    "href, absolute vs relative URLs, fragment links, target, rel and downloadable files.",
    ["The <a> element creates hyperlinks with href. URLs can be absolute (full address), relative to the current page, root-relative (/path), or fragments (#section) that jump within a page. target and rel control new tabs and security; download suggests saving a file.",
     "Links are the web's defining feature. Descriptive link text, safe new-tab behaviour and correct relative paths are the difference between a site that works and one full of dead ends.",
     "Write link text that makes sense alone ('Read the HTML guide', not 'click here'). For target=\"_blank\" always add rel=\"noopener\". Use id attributes as fragment targets, and mailto:/tel: for email and phone links.",
     `<a href="https://example.com">Absolute link</a>
<a href="/about">Root-relative link</a>
<a href="guide.html">Relative link</a>
<a href="#pricing">Jump to pricing</a>
<a href="https://example.com" target="_blank" rel="noopener">New tab, safely</a>
<a href="mailto:hello@example.com">Email us</a>
<section id="pricing">...</section>`],
    ["Build a small nav: home, a fragment link to a section below, an external link in a new tab, and an email link.",
     `<nav><!-- links here --></nav>`],
    [[["URL kinds", ["Absolute: https://example.com/page", "Root-relative: /about", "Relative: guide.html, ../up.html", "Fragment: #section-id"]],
      ["Safety & clarity", ["target=\"_blank\" + rel=\"noopener\"", "Descriptive link text, never 'click here'", "mailto: and tel: for contact links"]]],
     `<a href="/about">About</a>
<a href="#top">Back to top</a>`],
    [techQ("What does href=\"#pricing\" do?", "Jumps to the element with id=\"pricing\" on the page", "Opens a page named pricing", "Downloads a price list", "Links to another website", "Fragment links target ids within the same page."),
     techQ("Why add rel=\"noopener\" with target=\"_blank\"?", "It stops the new page from controlling your tab", "It makes the link open faster", "It is required for styling", "It hides the URL", "Noopener prevents tab-nabbing via window.opener."),
     techQ("Which link text is best for accessibility?", "Read the HTML guide", "Click here", "Here", "Link", "Descriptive text makes sense out of context, e.g. in a links list."),
     techQ("What kind of URL is /about?", "Root-relative", "Absolute", "Fragment", "Protocol-relative", "A leading slash means relative to the site root.")]),

  techTopic("images-and-alt-text", "Images & Alt Text", "Links, Images & Media", 10, 12,
    "img src, meaningful alt text, dimensions, lazy loading and responsive srcset basics.",
    ["<img> embeds an image with src and alt. Alt text describes the image for people who cannot see it and shows if the image fails. width/height reserve space to prevent layout shift, loading=\"lazy\" defers off-screen images, and srcset lets browsers pick a size.",
     "Images without alt text are invisible to screen-reader users and search engines. Reserved dimensions stop pages jumping around while loading — a core quality signal.",
     "Write alt that conveys the image's purpose, or alt=\"\" for purely decorative images. Always set width and height (or aspect ratio), lazy-load below-the-fold images, and offer srcset sizes for large photos.",
     `<img src="team.jpg" alt="Our team celebrating the launch"
     width="800" height="450" loading="lazy" />
<img src="divider.svg" alt="" />
<img src="photo-800.jpg"
     srcset="photo-400.jpg 400w, photo-800.jpg 800w, photo-1600.jpg 1600w"
     sizes="(max-width: 600px) 400px, 800px"
     alt="Mountain sunrise over the valley" />`],
    ["Add three images: one informative with alt text, one decorative, and one lazy-loaded with dimensions.",
     `<!-- three images -->`],
    [[["Alt text", ["Describe purpose, not 'image of...'", "Decorative image: alt=\"\"", "Never omit the alt attribute"]],
      ["Performance", ["width + height prevent layout shift", "loading=\"lazy\" below the fold", "srcset + sizes for responsive photos"]]],
     `<img src="cat.jpg" alt="A cat asleep on a keyboard"
     width="640" height="420" loading="lazy" />`],
    [techQ("What alt text should a purely decorative image have?", "Empty: alt=\"\"", "The file name", "The word 'decorative'", "No alt attribute at all", "Empty alt tells assistive tech to skip it."),
     techQ("Why set width and height on images?", "To reserve space and prevent layout shift", "To force the image bigger", "For SEO keywords", "Browsers require them to display images", "Reserved aspect ratio stops content jumping while loading."),
     techQ("What does loading=\"lazy\" do?", "Defers loading until the image nears the viewport", "Blurs the image until clicked", "Loads a smaller file", "Disables caching", "Lazy images load only when almost visible, saving data."),
     techQ("What does srcset let the browser do?", "Choose an image size that fits the screen", "Animate between images", "Crop images automatically", "Add captions", "The browser picks the best candidate for size and density.")]),

  techTopic("audio-and-video", "Audio & Video", "Links, Images & Media", 11, 12,
    "Native audio/video players, sources, posters, captions tracks and autoplay rules.",
    ["<audio> and <video> embed media with built-in controls. Multiple <source> children offer format fallbacks, poster shows a preview image, and <track> adds captions/subtitles. Browsers block autoplay with sound; muted autoplay is usually allowed.",
     "Native players work everywhere with no plugins, and captions make video usable for deaf viewers, quiet rooms and search indexing. Respecting autoplay rules avoids a broken first impression.",
     "Always include controls unless you build your own accessible player. Provide WebM/MP4 sources, a poster, preload=\"metadata\", and a captions track with kind=\"captions\". Never autoplay sound.",
     `<video controls poster="cover.jpg" preload="metadata" width="720">
  <source src="lesson.webm" type="video/webm" />
  <source src="lesson.mp4" type="video/mp4" />
  <track kind="captions" src="captions-en.vtt" srclang="en" label="English" default />
  Your browser does not support video.
</video>
<audio controls src="podcast.mp3"></audio>`],
    ["Embed a video with controls, a poster, two sources and an English captions track.",
     `<video controls><!-- sources + track --></video>`],
    [[["Player basics", ["controls shows the native player", "<source> children = format fallbacks", "poster = preview image"]],
      ["Accessibility & rules", ["<track kind=\"captions\"> for subtitles", "Autoplay with sound is blocked", "preload=\"metadata\" saves data"]]],
     `<video controls poster="cover.jpg">
  <source src="clip.mp4" type="video/mp4" />
</video>`],
    [techQ("Why provide multiple <source> elements?", "Format fallbacks so every browser can play one", "To play videos in sequence", "For higher resolution only", "To add captions", "The browser uses the first format it supports."),
     techQ("What does the poster attribute do?", "Shows a preview image before playback", "Adds a watermark", "Sets the video title", "Loops the video", "Poster is the still image shown until play is pressed."),
     techQ("Which autoplay is generally allowed?", "Muted autoplay", "Autoplay with sound", "Autoplay only on desktop", "No autoplay is ever allowed", "Browsers block sound autoplay; muted usually works."),
     techQ("What adds captions to a video?", "<track kind=\"captions\"> with a WebVTT file", "The alt attribute", "A <caption> element", "The title attribute", "Track elements load timed text like captions.")]),

  techTopic("responsive-images-and-figures", "Responsive Images & Figures", "Links, Images & Media", 12, 10,
    "picture for art direction, figure/figcaption for captioned media, and image formats.",
    ["<picture> with <source media> swaps different images at different sizes (art direction), while srcset serves the same image at different resolutions. <figure> groups media with a <figcaption> caption. Modern formats like WebP/AVIF shrink files dramatically.",
     "Phones should not download desktop-sized hero images, and captions tied to figures stay meaningful for assistive technology. Format choice is often the biggest page-weight win available.",
     "Use picture when the crop itself must change, srcset when only resolution changes. Wrap captioned images, charts and code in figure, and serve WebP/AVIF with a JPEG fallback via source type.",
     `<picture>
  <source media="(max-width: 600px)" srcset="hero-mobile.webp" type="image/webp" />
  <source srcset="hero-desktop.webp" type="image/webp" />
  <img src="hero-desktop.jpg" alt="Sunrise over the harbour" />
</picture>
<figure>
  <img src="chart.png" alt="Bar chart: signups doubled in June" />
  <figcaption>Signups by month, 2026.</figcaption>
</figure>`],
    ["Create a figure with a captioned image, then a picture element that serves a mobile crop under 600px.",
     `<!-- figure + picture -->`],
    [[["Choosing the tool", ["srcset: same image, many sizes", "<picture>: different crop per screen", "WebP/AVIF first, JPEG fallback"]],
      ["Captions", ["<figure> groups media + caption", "<figcaption> is the caption", "Alt text still describes the image itself"]]],
     `<figure>
  <img src="a.jpg" alt="Description" />
  <figcaption>Caption text</figcaption>
</figure>`],
    [techQ("When do you need <picture> instead of srcset?", "When a different crop/image should show at different sizes", "For every image", "Only for logos", "When the image is decorative", "Picture is art direction; srcset is resolution switching."),
     techQ("What belongs inside <figure>?", "Media plus an optional figcaption", "Only tables", "Navigation links", "Form fields", "Figure groups self-contained content with its caption."),
     techQ("Why serve WebP or AVIF?", "Much smaller files at similar quality", "They animate by default", "They need no alt text", "Older browsers require them", "Modern formats cut image weight significantly."),
     techQ("Does a figcaption replace alt text?", "No, alt still describes the image", "Yes, always", "Only for charts", "Only if the caption is long", "Caption and alt serve different purposes; keep both.")]),

  // ---- Module 4: Tables (draft) ---------------------------------------------
  techTopic("tables-structure", "Tables: Rows, Cells & Headers", "Tables", 13, 12,
    "table, tr, th, td, caption, thead/tbody/tfoot — presenting real tabular data.",
    ["Tables present data that belongs in rows and columns: <table> wraps rows <tr>, header cells <th>, data cells <td>, an optional <caption> title, and thead/tbody/tfoot sections. Tables are for data, never for page layout.",
     "Correct table markup lets screen readers announce row and column headers for every cell. Layout tables destroy that meaning and break on mobile.",
     "Start with a caption describing the table, use th for headers (not bold td), group rows into thead/tbody, and keep tables simple enough to scan. Style with CSS, not presentational attributes.",
     `<table>
  <caption>Monthly signups</caption>
  <thead>
    <tr><th>Month</th><th>Signups</th></tr>
  </thead>
  <tbody>
    <tr><td>May</td><td>1,240</td></tr>
    <tr><td>June</td><td>2,480</td></tr>
  </tbody>
</table>`],
    ["Build a marks table for three students and two subjects, with a caption and header row.",
     `<table>
  <caption>Marks</caption>
  <!-- head + body -->
</table>`],
    [[["Anatomy", ["<caption> table title, first child", "<th> header cell, <td> data cell", "<tr> one row"]],
      ["Sections", ["<thead> header rows", "<tbody> data rows", "<tfoot> totals/footer rows", "Never use tables for layout"]]],
     `<table>
  <caption>Title</caption>
  <tr><th>Name</th><th>Score</th></tr>
  <tr><td>Ana</td><td>92</td></tr>
</table>`],
    [techQ("What is the difference between th and td?", "th is a header cell, td is a data cell", "th is taller than td", "td is only for numbers", "They are identical", "Header cells label rows/columns for assistive tech."),
     techQ("Where does <caption> go?", "As the first child of the table", "After the table", "Inside the last row", "In the head element", "Caption titles the table and comes first."),
     techQ("Why must tables not be used for page layout?", "They give false data meaning and break responsiveness", "They load too slowly", "CSS cannot style tables", "Browsers block layout tables", "Layout is CSS work; tables mean tabular data."),
     techQ("Which section holds the main data rows?", "<tbody>", "<thead>", "<tfoot>", "<caption>", "Tbody groups the body rows of the table.")]),

  techTopic("tables-spanning-and-accessibility", "Table Spanning & Accessibility", "Tables", 14, 10,
    "colspan, rowspan, scope and headers — complex tables that stay understandable.",
    ["colspan and rowspan let a cell span multiple columns or rows. The scope attribute on th declares whether it heads a column, row, or group, and headers/id wiring handles truly complex tables. Simple tables with clear th cells need little extra.",
     "A merged header without scope leaves screen-reader users guessing which data belongs where. A few attributes keep complex data navigable cell by cell.",
     "Add scope=\"col\" to column headers and scope=\"row\" to row headers. Use colspan/rowspan sparingly for genuine groupings, and test by reading the table row by row aloud.",
     `<table>
  <caption>Scores by subject</caption>
  <tr>
    <th scope="col">Student</th>
    <th scope="col" colspan="2">Subjects</th>
  </tr>
  <tr>
    <th scope="row">Ana</th>
    <td>Math 92</td><td>English 88</td>
  </tr>
</table>`],
    ["Make a timetable where one cell spans two columns (lunch break) and row headers use scope=\"row\".",
     `<table>
  <caption>Timetable</caption>
  <!-- rows with spanning -->
</table>`],
    [[["Spanning", ["colspan = across columns", "rowspan = down rows", "Span only real groupings"]],
      ["Accessibility", ["scope=\"col\" / scope=\"row\" on th", "Caption describes the table", "Keep tables as simple as possible"]]],
     `<th scope="col" colspan="2">Group</th>
<th scope="row">Row label</th>`],
    [techQ("What does colspan=\"3\" do?", "Makes the cell span three columns", "Adds three columns to the table", "Repeats the cell three times", "Sets column width to 3px", "Colspan stretches one cell across columns."),
     techQ("What does scope=\"row\" declare?", "This header labels its row", "The row is a header row", "The cell spans the row", "Screen readers skip the row", "Scope tells assistive tech what the header heads."),
     techQ("Which attribute spans a cell vertically?", "rowspan", "colspan", "scope", "headers", "Rowspan stretches a cell down multiple rows."),
     techQ("Best first step for an accessible complex table?", "Simplify it and use clear th headers with scope", "Add more merged cells", "Replace it with an image", "Hide it from screen readers", "Simple structure plus scope solves most cases.")]),

  // ---- Module 5: Forms (draft) ----------------------------------------------
  techTopic("forms-and-inputs", "Forms & Inputs", "Forms", 15, 14,
    "form, input, button, name/value and how submissions actually travel to a server.",
    ["A <form> collects user input and submits it. Controls like <input>, <textarea> and <select> each need a name — that name becomes the key sent to the server. method (GET/POST) and action decide how and where data travels; a submit button sends it.",
     "Forms are how users sign up, search, buy and message. Understanding name/value pairs and GET vs POST is foundational for every backend you will build.",
     "Use POST for anything that changes data or contains secrets, GET for searches that should be shareable in the URL. Give every control a name, and use a real <button type=\"submit\"> so Enter key submission works.",
     `<form action="/signup" method="post">
  <label for="name">Name</label>
  <input id="name" name="name" type="text" autocomplete="name" />
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" />
  <button type="submit">Create account</button>
</form>`],
    ["Build a contact form with name, email and message fields that POSTs to /contact.",
     `<form action="/contact" method="post">
  <!-- fields + submit -->
</form>`],
    [[["Submission", ["name becomes the data key", "GET = in URL, for searches", "POST = in body, for changes/secrets"]],
      ["Controls", ["<input> single-line fields", "<textarea> multi-line text", "<select> dropdown choices", "<button type=\"submit\"> sends"]]],
     `<form action="/search" method="get">
  <input name="q" type="search" />
  <button type="submit">Search</button>
</form>`],
    [techQ("Why does every form control need a name?", "The name is the key sent to the server with its value", "For CSS styling", "To show a label", "Browsers hide unnamed controls", "Submitted data is name=value pairs."),
     techQ("When should a form use POST?", "When it changes data or contains secrets", "For search boxes", "When the form is short", "Always, GET is deprecated", "POST keeps data out of the URL and suits mutations."),
     techQ("What does action=\"/signup\" mean?", "Data is sent to the /signup URL", "The form validates at /signup", "A page named signup opens first", "Nothing, it is decorative", "Action is the submission destination."),
     techQ("Which element is best for multi-line text?", "<textarea>", "<input type=\"text\">", "<select>", "<p contenteditable>", "Textarea is built for longer text input.")]),

  techTopic("input-types-and-attributes", "Input Types & Attributes", "Forms", 16, 14,
    "email, password, number, date, checkbox, radio, file — choosing the right control and keyboard.",
    ["The type attribute transforms an input: email, password, tel, number, date, checkbox, radio, range, color and file each bring their own UI, keyboard and built-in checks. Attributes like placeholder, autocomplete, min/max, step and multiple refine behaviour.",
     "The right type gives mobile users the right keyboard and free validation hints. Radio groups (same name) enforce one choice; checkboxes allow many.",
     "Match type to data: email for emails, tel for phones, date for dates. Add autocomplete tokens (name, email, current-password) so browsers can autofill, and use placeholder as a hint, never as the label.",
     `<input type="email" name="email" autocomplete="email" placeholder="you@example.com" />
<input type="password" name="password" autocomplete="current-password" />
<input type="number" name="age" min="0" max="120" />
<input type="date" name="dob" />
<label><input type="radio" name="plan" value="free" /> Free</label>
<label><input type="radio" name="plan" value="pro" /> Pro</label>
<label><input type="checkbox" name="news" /> Email me updates</label>`],
    ["Build a checkout mini-form: email, phone, quantity number, delivery date, and two radio payment options.",
     `<form method="post" action="/checkout">
  <!-- typed inputs -->
</form>`],
    [[["Pick the type", ["email / tel / url bring keyboards + checks", "date / time / number / range", "file for uploads, accept filters types"]],
      ["Choice controls", ["Radio: same name = one choice", "Checkbox: independent toggles", "autocomplete helps browsers autofill"]]],
     `<input type="email" autocomplete="email" />
<input type="number" min="1" max="10" />`],
    [techQ("How do radio buttons enforce a single choice?", "They share the same name", "They share the same id", "They are inside one label", "JavaScript is required", "Same-name radios form one group; selecting one clears others."),
     techQ("What does type=\"email\" give you for free?", "Email keyboard on mobile and basic format checking", "Automatic account creation", "Spam filtering", "Encrypted sending", "The browser validates shape and shows the right keyboard."),
     techQ("What is placeholder for?", "A short hint inside the empty field", "The field's label", "The submitted value", "Validation messages", "Placeholders vanish on typing; labels must stay visible."),
     techQ("Why add autocomplete=\"email\"?", "So browsers can autofill the user's email", "To validate the email", "To send a confirmation", "For styling hooks", "Autocomplete tokens enable accurate autofill.")]),

  techTopic("labels-and-form-accessibility", "Labels, Fieldsets & Form Accessibility", "Forms", 17, 12,
    "label for/id, fieldset/legend, describedby hints and error messages everyone can use.",
    ["Every control needs a visible <label> connected by for/id (or by wrapping). <fieldset> with <legend> groups related controls like radio sets. Hints and errors connect with aria-describedby, and errors should be text, not colour alone.",
     "Labels enlarge the click target, announce the field to screen readers, and are legally expected in accessible products. Unlabelled forms are the most common accessibility failure on the web.",
     "Pair each input id with a label for. Group radios/checkboxes in fieldset+legend. Put format hints in text linked via aria-describedby, and describe errors in words next to the field.",
     `<fieldset>
  <legend>Delivery speed</legend>
  <label><input type="radio" name="speed" value="std" /> Standard</label>
  <label><input type="radio" name="speed" value="fast" /> Express</label>
</fieldset>
<label for="pw">Password</label>
<input id="pw" name="password" type="password" aria-describedby="pw-hint" />
<p id="pw-hint">At least 8 characters.</p>`],
    ["Label every field of a signup form, group two radio options in a fieldset, and add a describedby hint.",
     `<form method="post" action="/signup">
  <!-- labelled fields -->
</form>`],
    [[["Labels", ["<label for=\"id\"> matches input id", "Or wrap the input in the label", "Clicking the label focuses the field"]],
      ["Grouping & hints", ["<fieldset> + <legend> for radio groups", "aria-describedby links hints/errors", "Errors in text, never colour alone"]]],
     `<label for="email">Email</label>
<input id="email" type="email" />`],
    [techQ("How does a label connect to its input?", "The label's for matches the input's id", "They share a class", "The label comes after the input", "By the name attribute", "for/id pairing is the explicit connection (wrapping also works)."),
     techQ("What groups a set of radio buttons with a caption?", "<fieldset> with <legend>", "<div> with <p>", "<section> with <h2>", "<form> with <title>", "Fieldset/legend announces the group question."),
     techQ("Why is a placeholder not a label?", "It disappears while typing and is often low contrast", "It cannot be styled", "Screen readers read it twice", "It blocks submission", "Labels must remain visible and programmatically linked."),
     techQ("How should form errors be communicated?", "In text near the field, linked for assistive tech", "Red border only", "A popup alert only", "By clearing the form", "Text errors work for everyone; colour alone does not.")]),

  techTopic("form-validation-and-submission", "Validation & Submission", "Forms", 18, 12,
    "required, pattern, minlength, novalidate — browser checks plus why the server must re-check.",
    ["HTML validation attributes — required, type checks, minlength/maxlength, min/max, pattern — make the browser block bad submissions with helpful messages. novalidate turns that off when you handle validation yourself. Client checks are UX; the server must always validate again.",
     "Instant feedback stops most mistakes before a round trip, but anyone can bypass the browser with curl. Trusting client validation alone is how bad data and attacks get in.",
     "Mark truly required fields, set sensible lengths and ranges, and use pattern sparingly with a title explaining the format. Then repeat every check on the server and return clear errors.",
     `<form action="/register" method="post">
  <label for="user">Username</label>
  <input id="user" name="username" required minlength="3" maxlength="24"
         pattern="[a-z0-9_]+" title="Lowercase letters, numbers or underscore" />
  <label for="age">Age</label>
  <input id="age" name="age" type="number" min="13" max="120" required />
  <button type="submit">Register</button>
</form>`],
    ["Add validation to a registration form: required username with pattern, age range, and a required email.",
     `<form method="post" action="/register">
  <!-- validated fields -->
</form>`],
    [[["Built-in checks", ["required blocks empty fields", "minlength / maxlength for text", "min / max for numbers and dates", "pattern + title for formats"]],
      ["The golden rule", ["Client validation = user experience", "Server validation = security", "novalidate disables browser checks"]]],
     `<input required minlength="3" />
<input type="number" min="1" max="10" />`],
    [techQ("Why must the server validate again?", "Client checks can be bypassed by anyone", "Browsers validate incorrectly", "HTML validation is only for mobile", "To make forms slower", "Requests can skip the browser entirely; server checks are the real gate."),
     techQ("What does required do?", "Blocks submission while the field is empty", "Makes the label bold", "Encrypts the value", "Autofills the field", "Required fields must have a value before submit."),
     techQ("What does novalidate on a form do?", "Disables the browser's built-in validation", "Deletes invalid data", "Validates twice", "Hides error messages only", "Use it when your own code handles validation."),
     techQ("What should accompany a pattern attribute?", "A title explaining the expected format", "A placeholder only", "A hidden input", "Nothing", "Users need to know the format the pattern expects.")]),

  // ---- Module 6: Semantic & Accessibility (draft) ----------------------------
  techTopic("semantic-elements", "Semantic Elements", "Semantic HTML & Accessibility", 19, 12,
    "header, nav, main, article, section, aside, footer — meaning instead of div soup.",
    ["Semantic elements name the role of content: header, nav, main, article, section, aside and footer. They replace anonymous divs so browsers, search engines and assistive technology understand the page layout without guessing from class names.",
     "Landmarks let screen-reader users jump straight to navigation or main content. Semantic structure also improves SEO understanding and makes code self-documenting for your team.",
     "Use one main per page, nav for major link groups, article for self-contained pieces (posts, cards), section for thematic groups with headings, aside for related side content, and div only when nothing semantic fits.",
     `<body>
  <header><nav>...</nav></header>
  <main>
    <article>
      <h1>Post title</h1>
      <p>Post body...</p>
    </article>
    <aside>Related links</aside>
  </main>
  <footer>Copyright 2026</footer>
</body>`],
    ["Rebuild a blog page skeleton with header/nav, main with two articles, an aside and a footer — no divs.",
     `<body>
  <!-- semantic skeleton -->
</body>`],
    [[["Landmarks", ["<header> / <footer> page or section ends", "<nav> major navigation", "<main> the unique page content, once"]],
      ["Content pieces", ["<article> self-contained piece", "<section> thematic group with heading", "<aside> related side content", "<div> only when nothing fits"]]],
     `<main>
  <article><h1>Title</h1></article>
</main>`],
    [techQ("How many <main> elements should a page have?", "One visible main", "One per section", "At least two", "None, use div", "Main holds the unique content, once per page."),
     techQ("Which element fits a blog post card that could stand alone?", "<article>", "<aside>", "<nav>", "<span>", "Article is for self-contained, distributable content."),
     techQ("What is <aside> for?", "Content related to, but separate from, the main flow", "Hidden content", "The page footer", "Advertisements only", "Asides hold sidebars, pull quotes and related links."),
     techQ("Why prefer semantic tags over divs with classes?", "Meaning is built in for browsers and assistive tech", "They load faster", "Divs are deprecated", "CSS cannot style divs", "Semantics communicate structure without guessing class names.")]),

  techTopic("landmarks-and-navigation", "Landmarks, Skip Links & Keyboard Flow", "Semantic HTML & Accessibility", 20, 11,
    "Landmark regions, skip-to-content links, focus order and visible focus.",
    ["Landmarks (banner, navigation, main, contentinfo, search, complementary) come free from semantic elements. A skip link lets keyboard users jump past repeated navigation. Focus order should follow visual order, and the focus indicator must stay visible.",
     "Keyboard and screen-reader users navigate by landmarks and Tab. Without a skip link they must tab through every menu item on every page — a daily tax on your most determined users.",
     "Make the first focusable element a skip link to #main that appears on focus. Keep DOM order logical, never use positive tabindex, and style :focus-visible instead of removing outlines.",
     `<a class="skip-link" href="#main">Skip to content</a>
<header>
  <nav aria-label="Primary">...</nav>
</header>
<main id="main" tabindex="-1">
  <h1>Page title</h1>
</main>`],
    ["Add a skip link, label two navs differently with aria-label, and give main an id target.",
     `<!-- skip link + labelled navs + main -->`],
    [[["Landmarks", ["header=banner, nav=navigation", "main, footer=contentinfo", "Label repeated landmarks: aria-label"]],
      ["Keyboard", ["Skip link first, jumps to #main", "DOM order = focus order", "Never remove focus outlines", "Avoid positive tabindex"]]],
     `<a href="#main">Skip to content</a>
<main id="main">...</main>`],
    [techQ("What does a skip link do?", "Lets keyboard users jump past repeated navigation", "Skips the login page", "Hides the menu on mobile", "Speeds up loading", "It moves focus straight to the main content."),
     techQ("Why label two nav elements with aria-label?", "So users can tell the landmarks apart", "For CSS targeting", "Search engines require it", "To hide one from screen readers", "Distinct names make landmark navigation useful."),
     techQ("What is wrong with tabindex=\"5\"?", "Positive values scramble the natural focus order", "It disables focus", "It only works on links", "It hides the element", "Positive tabindex creates a confusing jump order."),
     techQ("Removing focus outlines with outline:none is…", "An accessibility failure unless replaced visibly", "Good clean design", "Required for buttons", "Fine if hover styles exist", "Keyboard users must see where focus is.")]),

  techTopic("aria-and-accessibility-basics", "ARIA & Accessibility Basics", "Semantic HTML & Accessibility", 21, 12,
    "Roles, aria-label, aria-expanded, live regions — and the first rule: native HTML first.",
    ["ARIA attributes add accessibility information HTML cannot express: roles, aria-label names, aria-expanded states, aria-hidden, and live regions that announce updates. The first rule of ARIA is: if a native element does the job, use it instead.",
     "A div with role=\"button\" still lacks keyboard behaviour that a real button has free. ARIA fixes gaps in custom widgets; misused ARIA makes things worse than plain HTML.",
     "Reach for button, a, input and details/summary first. Add aria-label only when visible text cannot name a control, keep aria-expanded in sync with open state, and use aria-live=\"polite\" for status updates.",
     `<button aria-expanded="false" aria-controls="menu">Menu</button>
<ul id="menu" hidden>...</ul>
<button aria-label="Close dialog">×</button>
<div aria-live="polite" id="status"></div>
<details>
  <summary>More info</summary>
  <p>Native disclosure, no ARIA needed.</p>
</details>`],
    ["Make an icon-only close button accessible, and a disclosure using details/summary instead of a div.",
     `<!-- close button + details -->`],
    [[["First rule", ["Native element beats ARIA role", "button = focus + Enter/Space free", "details/summary = built-in disclosure"]],
      ["Useful ARIA", ["aria-label names icon controls", "aria-expanded mirrors open state", "aria-live announces updates", "aria-hidden hides decoration only"]]],
     `<button aria-label="Search">🔍</button>
<div aria-live="polite"></div>`],
    [techQ("What is the first rule of ARIA?", "Use native HTML elements when they exist", "Add ARIA to everything", "Roles replace labels", "Hide decorative content", "Native semantics beat bolted-on roles."),
     techQ("Why is <div role=\"button\"> worse than <button>?", "It lacks built-in keyboard focus and activation", "It cannot be styled", "It is invalid HTML", "Screen readers ignore it fully", "You must rebuild focus, Enter and Space handling yourself."),
     techQ("When is aria-label appropriate?", "Naming a control with no visible text, like an icon button", "Replacing visible labels", "On every paragraph", "For SEO keywords", "It provides the accessible name when text cannot."),
     techQ("What does aria-live=\"polite\" do?", "Announces content changes to screen readers", "Refreshes the page politely", "Makes text editable", "Delays animations", "Live regions speak updates without moving focus.")]),

  // ---- Module 7: Meta, SEO & Embedding (draft) -------------------------------
  techTopic("meta-seo-and-social", "Meta Tags, SEO & Social Sharing", "Meta, SEO & Embedding", 22, 12,
    "Titles, descriptions, canonical URLs, Open Graph and Twitter cards that earn clicks.",
    ["Search and social previews are built from your head: title, meta description, canonical link (the official URL), robots directives, and Open Graph tags (og:title, og:description, og:image) that control how links unfurl when shared.",
     "A great page with a missing og:image shares as a grey box and gets ignored. Canonical tags stop duplicate URLs splitting your search ranking.",
     "Give every page a unique title and description, an absolute canonical URL, and og tags with a 1200x630 image. Use semantic headings and alt text — SEO starts with honest structure.",
     `<title>HTML Guide — Kovimera</title>
<meta name="description" content="Learn HTML topic by topic." />
<link rel="canonical" href="https://example.com/html-guide" />
<meta property="og:title" content="HTML Guide" />
<meta property="og:description" content="Learn HTML topic by topic." />
<meta property="og:image" content="https://example.com/og.jpg" />
<meta property="og:type" content="article" />`],
    ["Write full sharing meta for a blog post: title, description, canonical and Open Graph tags.",
     `<head>
  <!-- SEO + social meta -->
</head>`],
    [[["Search basics", ["Unique title + description per page", "Canonical = official URL", "Headings + alt text support ranking"]],
      ["Social cards", ["og:title / og:description", "og:image 1200x630, absolute URL", "og:type website or article"]]],
     `<meta property="og:title" content="Title" />
<meta property="og:image" content="https://example.com/og.jpg" />`],
    [techQ("What does a canonical link declare?", "The official URL for this content", "The fastest mirror", "The author's homepage", "A backup page", "Canonicals consolidate duplicate URLs for search engines."),
     techQ("Which tag controls the image shown when a link is shared?", "og:image", "meta description", "favicon", "og:type", "Open Graph image is the share preview picture."),
     techQ("Why must og:image be an absolute URL?", "Social crawlers fetch it outside your page context", "Relative URLs are invalid HTML", "It loads faster", "For copyright reasons", "Crawlers need the full address to fetch the image."),
     techQ("What size is recommended for og:image?", "1200 x 630 pixels", "100 x 100 pixels", "1920 x 1080 always", "Any size under 10px", "1200x630 renders well across social platforms.")]),

  techTopic("iframes-and-embeds", "Iframes & Safe Embedding", "Meta, SEO & Embedding", 23, 11,
    "Embedding maps, videos and widgets with sandbox, allow, loading and referrerpolicy.",
    ["<iframe> embeds another page inside yours — maps, videos, payment widgets. Attributes control safety: sandbox restricts the embedded page's powers, allow grants specific features, loading=\"lazy\" defers it, and title describes it for assistive technology.",
     "An unrestricted iframe can run scripts, open popups and track users. Sandbox plus a descriptive title keeps embeds useful without handing over your page.",
     "Always give iframes a title. Add sandbox with only the permissions needed (allow-scripts, allow-same-origin carefully), lazy-load below-fold embeds, and prefer official embed URLs over scraping.",
     `<iframe
  src="https://www.youtube-nocookie.com/embed/VIDEO_ID"
  title="HTML lesson video"
  loading="lazy"
  allow="accelerometer; encrypted-media; picture-in-picture"
  allowfullscreen></iframe>
<iframe src="/widget" title="Booking widget"
  sandbox="allow-scripts allow-forms"></iframe>`],
    ["Embed a map or video iframe with a title, lazy loading, and a sandboxed widget iframe.",
     `<!-- two iframes -->`],
    [[["Every iframe", ["title describing the embed", "loading=\"lazy\" below the fold", "Official embed URLs"]],
      ["Sandbox", ["sandbox = maximum restriction", "Add back only needed allow-* tokens", "allow-scripts + allow-same-origin together can escape sandbox"]]],
     `<iframe src="https://example.com/embed"
  title="Embedded content" loading="lazy"></iframe>`],
    [techQ("Why does every iframe need a title?", "Screen readers announce it so users know what is embedded", "For SEO ranking", "Browsers block untitled iframes", "To show a tooltip", "The title names the embedded content accessibly."),
     techQ("What does the sandbox attribute do?", "Restricts what the embedded page can do", "Makes the iframe invisible", "Speeds up loading", "Adds a border", "Sandboxed frames lose scripts, forms and popups unless allowed."),
     techQ("Which sandbox combination is dangerous?", "allow-scripts together with allow-same-origin", "allow-forms alone", "An empty sandbox", "allow-popups alone", "Together they let the frame remove its own sandbox."),
     techQ("Why lazy-load iframes?", "They are heavy; defer until near the viewport", "To hide them from bots", "Iframes cannot load eagerly", "For animation effects", "Embeds often outweigh the page itself.")]),

  techTopic("favicons-and-web-app-basics", "Favicons, Manifest & Theme Colour", "Meta, SEO & Embedding", 24, 9,
    "Icons for tabs and home screens, the web app manifest, and theme-color.",
    ["Favicons identify your site in tabs, bookmarks and home screens. Modern setups use an SVG icon plus PNG fallbacks and an apple-touch-icon. A manifest.json describes an installable web app (name, icons, colours), linked with rel=\"manifest\"; theme-color tints browser chrome.",
     "A missing favicon looks unfinished in every tab, and installable apps need manifest icons at 192px and 512px. Small files, large polish.",
     "Provide favicon.ico or SVG, a 180px apple-touch-icon, manifest with 192/512 icons (one maskable), and a theme-color matching your brand. Keep icon artwork simple at tiny sizes.",
     `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="icon" href="/favicon.ico" sizes="32x32" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/manifest.json" />
<meta name="theme-color" content="#0b1f3a" />`],
    ["Write the icon and manifest links for a site with an SVG favicon and navy theme colour.",
     `<head>
  <!-- icons + manifest + theme -->
</head>`],
    [[["Icons", ["SVG favicon + ICO fallback", "apple-touch-icon 180px", "Simple artwork reads at 16px"]],
      ["Installable app", ["manifest.json: name, icons, colours", "192px + 512px icons, one maskable", "theme-color tints browser UI"]]],
     `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<meta name="theme-color" content="#0b1f3a" />`],
    [techQ("What does theme-color do?", "Tints the browser chrome to match your brand", "Sets the page background", "Enables dark mode", "Colours the favicon", "Mobile browsers colour their UI bar with it."),
     techQ("Which file describes an installable web app?", "manifest.json linked with rel=\"manifest\"", "robots.txt", "sitemap.xml", "favicon.ico", "The manifest carries name, icons and display settings."),
     techQ("Why include a maskable icon?", "So Android can crop it into shapes without cutting the logo", "For print quality", "To animate the icon", "For older browsers", "Maskable icons keep safe padding for adaptive shapes."),
     techQ("Best favicon format for modern browsers?", "SVG, with ICO/PNG fallback", "BMP", "TIFF", "PDF", "SVG scales crisply; fallbacks cover older browsers.")]),

  // ---- Module 8: Interactive & Best Practices (draft) ------------------------
  techTopic("canvas-basics", "Canvas Basics", "Interactive HTML & Best Practices", 25, 12,
    "The canvas element: a bitmap you draw on with JavaScript — charts, games and effects.",
    ["<canvas> is a drawable bitmap surface. HTML provides the element with width/height; JavaScript gets a 2D context and draws shapes, text and images pixel by pixel. Fallback content inside the element serves browsers without canvas support.",
     "Charts, games, image editors and effects need free-form drawing that DOM elements cannot do efficiently. Canvas is the standard escape hatch — with accessibility duties attached.",
     "Set width/height attributes (not just CSS) to define the drawing surface, draw via getContext('2d'), and provide fallback text plus an accessible description, since canvas pixels are invisible to screen readers.",
     `<canvas id="chart" width="400" height="200">
  Bar chart showing signups doubling in June.
</canvas>
<script>
  const ctx = document.getElementById('chart').getContext('2d');
  ctx.fillStyle = '#0ea5a4';
  ctx.fillRect(20, 60, 60, 120);
  ctx.fillRect(110, 20, 60, 160);
</script>`],
    ["Create a 300x150 canvas with fallback text and draw two rectangles of different heights.",
     `<canvas id="c" width="300" height="150">Fallback text</canvas>`],
    [[["Setup", ["width/height attributes = drawing surface", "CSS size can differ — watch distortion", "Fallback content inside the element"]],
      ["Drawing", ["getContext('2d') then fillRect, arc, fillText", "Pixels are not accessible — describe the result", "Redraw on resize for crispness"]]],
     `<canvas width="400" height="200"></canvas>`],
    [techQ("What defines a canvas drawing surface size?", "Its width and height attributes", "CSS alone", "The parent element", "The browser window", "Attributes set the bitmap; CSS only stretches it."),
     techQ("Why does canvas need fallback content?", "Pixels are invisible to screen readers and old browsers", "For SEO keywords", "To enable printing", "Canvas requires text to render", "Fallback describes the graphic accessibly."),
     techQ("How do you start drawing in 2D?", "canvas.getContext('2d')", "canvas.draw()", "new Canvas2D()", "ctx = canvas.context", "The 2D context provides all drawing methods."),
     techQ("Canvas vs SVG for a data chart with labels?", "SVG keeps text selectable and accessible; canvas suits many pixels", "Canvas is always better", "SVG cannot draw charts", "They are identical", "DOM-based SVG exposes structure; canvas is a bitmap.")]),

  techTopic("svg-basics", "Inline SVG Basics", "Interactive HTML & Best Practices", 26, 12,
    "Vector graphics in markup: paths, shapes, viewBox scaling and accessible icons.",
    ["Inline <svg> embeds vector graphics directly in HTML: shapes like circle, rect and path drawn from coordinates, scaled by viewBox to any size without blur. SVG can be styled with CSS, scripted, and given titles for accessibility.",
     "Icons and logos as SVG stay sharp on every screen and weigh almost nothing. Inline SVG inherits currentColor, so one icon file fits every theme.",
     "Set a viewBox (for example 0 0 24 24) and let CSS control display size. Use fill=\"currentColor\" for themeable icons, add role=\"img\" with a title for meaningful graphics, and aria-hidden for decorative ones.",
     `<svg viewBox="0 0 24 24" width="24" height="24" role="img" aria-label="Checkmark">
  <path d="M4 12l5 5L20 6" fill="none" stroke="currentColor"
        stroke-width="2" stroke-linecap="round" />
</svg>
<svg viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="50" cy="50" r="40" fill="#2dd4bf" />
</svg>`],
    ["Draw a simple SVG icon (circle plus a path) that uses currentColor and has an accessible label.",
     `<svg viewBox="0 0 24 24"><!-- icon --></svg>`],
    [[["Scaling", ["viewBox = coordinate system", "CSS controls display size", "Vector = sharp at any size"]],
      ["Icons", ["fill/stroke currentColor for theming", "Meaningful: role=\"img\" + label", "Decorative: aria-hidden=\"true\""]]],
     `<svg viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="10" />
</svg>`],
    [techQ("What does viewBox do?", "Defines the coordinate system that scales to the display size", "Adds a border box", "Crops the page", "Sets the file size", "ViewBox maps internal units to rendered pixels."),
     techQ("Why use fill=\"currentColor\" on icons?", "The icon inherits the surrounding text colour", "It animates the icon", "It reduces file size to zero", "Browsers require it", "One icon adapts to every theme automatically."),
     techQ("How do you hide a decorative SVG from screen readers?", "aria-hidden=\"true\"", "display:none on the path", "Remove the viewBox", "Set width to 0", "Aria-hidden removes it from the accessibility tree."),
     techQ("SVG is best described as…", "Vector shapes described in markup", "A compressed photo format", "A video codec", "A font format only", "SVG is XML-style markup for vector graphics.")]),

  techTopic("web-storage-and-apis", "Web Storage & HTML APIs", "Interactive HTML & Best Practices", 27, 12,
    "localStorage, sessionStorage, geolocation, drag-and-drop and other browser APIs reached from HTML.",
    ["Modern browsers expose APIs pages can use: localStorage/sessionStorage persist key-value data, the Geolocation API asks permission for position, drag-and-drop and file APIs handle uploads, and details/dialog/notification APIs build native-feeling UI.",
     "Storage powers themes, drafts and offline preferences without a server. Permission-based APIs like geolocation must be requested thoughtfully — users deny prompts they do not understand.",
     "Store strings only (JSON.stringify objects), keep secrets out of localStorage (any script on the page can read it), and always handle denial/errors for permission APIs. Feature-detect before use.",
     `<script>
  localStorage.setItem('theme', 'dark');
  const theme = localStorage.getItem('theme');
  sessionStorage.setItem('draft', JSON.stringify({ title: 'Hello' }));
  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => console.log(pos.coords.latitude),
      () => console.log('Location denied'));
  }
</script>`],
    ["Save a theme preference in localStorage, read it back, and store a draft object as JSON in sessionStorage.",
     `<script>
  // storage practice
</script>`],
    [[["Storage", ["localStorage persists across visits", "sessionStorage clears with the tab", "Strings only — JSON for objects", "Never store secrets or tokens carelessly"]],
      ["Permission APIs", ["Geolocation, notifications, camera ask first", "Always handle denial", "Feature-detect: if ('geolocation' in navigator)"]]],
     `localStorage.setItem('theme', 'dark');
const theme = localStorage.getItem('theme');`],
    [techQ("How do localStorage and sessionStorage differ?", "Local persists; session clears when the tab closes", "Local is encrypted", "Session stores more data", "Local is per-tab", "Lifetime is the key difference."),
     techQ("What type of values can web storage hold?", "Strings only — serialise objects with JSON", "Any JavaScript value", "Only numbers", "Files and blobs", "Storage is a string key-value store."),
     techQ("Why keep secrets out of localStorage?", "Any script running on the page can read it", "It is too slow", "It deletes data hourly", "Browsers encrypt it badly", "XSS or a rogue script exposes stored secrets."),
     techQ("What must you handle with the Geolocation API?", "The user denying permission", "Automatic approval", "GPS hardware errors only", "Nothing, it always works", "Denial is common; design a fallback path.")]),

  techTopic("html-best-practices", "Best Practices: Performance & Security", "Interactive HTML & Best Practices", 28, 14,
    "Valid, semantic, fast and safe HTML: resource hints, script loading, escaping and content security.",
    ["Professional HTML is valid, semantic and lean: scripts deferred so they do not block rendering, images sized and lazy, resource hints (preconnect, preload) for critical assets, and user content always escaped so it cannot inject markup. Inline event handlers and javascript: URLs are avoided.",
     "Performance and security start in the markup. One unescaped comment field is an XSS hole; one render-blocking script delays every visitor. Habits formed here protect every project after.",
     "Put scripts at the end or use defer, preconnect to font/API origins, and never insert untrusted strings as HTML — use textContent. Validate your markup, keep heading order clean, and test with keyboard only.",
     `<head>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="stylesheet" href="/styles.css" />
  <script src="/app.js" defer></script>
</head>
<body>
  <img src="hero.jpg" alt="Team at work" width="1200" height="630" />
  <p id="comment"></p>
  <script>
    // Safe: user text as text, never as HTML
    document.getElementById('comment').textContent = userInput;
  </script>
</body>`],
    ["Audit a page: move scripts to defer, add preconnect, size the hero image, and render a user comment with textContent.",
     `<!-- audited page skeleton -->`],
    [[["Performance", ["defer scripts, never block rendering", "Size + lazy-load images", "preconnect/preload critical origins"]],
      ["Security", ["Escape user content; textContent over innerHTML", "No inline handlers or javascript: URLs", "Validate markup; test keyboard-only"]]],
     `<script src="/app.js" defer></script>
<link rel="preconnect" href="https://api.example.com" />`],
    [techQ("What does the defer attribute do?", "Downloads the script in parallel and runs it after parsing", "Blocks rendering until loaded", "Runs the script twice", "Defers it to the next page", "Defer keeps parsing unblocked and preserves order."),
     techQ("Why is innerHTML with user input dangerous?", "It can inject markup and scripts — XSS", "It is slower than textContent", "It breaks CSS", "It deletes the element", "Unescaped input becomes live HTML; use textContent."),
     techQ("What does rel=\"preconnect\" help with?", "Opening connections to important origins early", "Preloading every image", "Caching HTML", "Blocking trackers", "Early DNS/TLS setup speeds critical resources."),
     techQ("Which is a professional HTML habit?", "Valid semantic markup tested with a keyboard", "Divs for everything", "Inline styles everywhere", "Tables for layout", "Semantics plus keyboard testing catches most issues.")]),
];

// Phase 5 flow: Video -> Practice -> Exam -> Cheat Sheet -> Revision.
// First-module topics ship with one code task + one Bug Lab task each, and
// exam questions carry a topicTag + video timestamp for fail feedback.
// checkContains stays server-side; learner payloads strip it.
const HTML_PRACTICE_SEED = {
  "html-document-structure": [
    { id: "pt_doc_code", type: "code", title: "Build the skeleton",
      prompt: "Write a complete HTML document: doctype, html with lang, head with title, and a body with an h1.",
      starterCode: "<!-- start here -->",
      checkContains: ["<!doctype html", "<html", "lang=", "<head", "<title", "<body", "<h1"],
      hint: "Order matters: doctype, html, head (title inside), then body with your heading." },
    { id: "pt_doc_bug", type: "bug", title: "Bug Lab: broken skeleton",
      prompt: "Fix this page: the title is in the body, the heading is in the head, and a closing tag is missing.",
      starterCode: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<h1>Welcome</h1>\n</head>\n<body>\n<title>My Page</title>\n<p>Hello</p>\n</body>",
      checkContains: ["<head", "<title", "</title>", "<body", "<h1", "</html>"],
      hint: "Title belongs in head, visible heading in body, and close the html element." },
  ],
  "doctype-and-root-element": [
    { id: "pt_doctype_code", type: "code", title: "Declare it right",
      prompt: "Start a Bangla page: doctype first, html lang=\"bn\", head with charset and title, body with a paragraph.",
      starterCode: "<!-- start here -->",
      checkContains: ["<!doctype html", "lang=\"bn\"", "charset", "<title", "<p"],
      hint: "Doctype is line one; lang goes on the html element." },
    { id: "pt_doctype_bug", type: "bug", title: "Bug Lab: quirks mode",
      prompt: "This page renders in quirks mode and screen readers use the wrong language. Fix both.",
      starterCode: "<html>\n<head><title>Page</title></head>\n<body><p>Hello</p></body>\n</html>",
      checkContains: ["<!doctype html", "lang="],
      hint: "Add the doctype before html and a lang attribute on html." },
  ],
  "head-element-and-metadata": [
    { id: "pt_head_code", type: "code", title: "A proper head",
      prompt: "Write a head with charset first, viewport, title, meta description and a stylesheet link.",
      starterCode: "<head>\n  <!-- metadata here -->\n</head>",
      checkContains: ["charset", "viewport", "<title", "description", "stylesheet"],
      hint: "Charset first, then viewport, title, description, stylesheet." },
    { id: "pt_head_bug", type: "bug", title: "Bug Lab: tiny on phones",
      prompt: "This page shrinks on phones and Bangla text garbles. Add the two missing meta tags.",
      starterCode: "<head>\n<title>আমার সাইট</title>\n</head>",
      checkContains: ["charset=\"utf-8\"", "viewport", "width=device-width"],
      hint: "You need charset UTF-8 and the viewport meta." },
  ],
  "body-and-content-flow": [
    { id: "pt_flow_code", type: "code", title: "Block and inline",
      prompt: "Write a div containing a heading and a paragraph with a strong word and a link inside it.",
      starterCode: "<body>\n  <!-- content here -->\n</body>",
      checkContains: ["<div", "<h1", "<p", "<strong", "<a href"],
      hint: "Div and p are blocks; strong and a flow inline inside the paragraph." },
    { id: "pt_flow_bug", type: "bug", title: "Bug Lab: crossed tags",
      prompt: "Fix the nesting: tags must close in mirror order (last opened, first closed).",
      starterCode: "<p><strong>Important text</p></strong>",
      checkContains: ["<p><strong>", "</strong></p>"],
      hint: "Strong opened inside p, so strong must close before p." },
  ],
};
const HTML_QUESTION_TAGS = {
  "html-document-structure": [["HTML basics", 15], ["Document body", 60], ["Root element", 45], ["Head metadata", 90], ["Language attribute", 120], ["Elements and tags", 30]],
  "doctype-and-root-element": [["Quirks mode", 20], ["Doctype placement", 10], ["Language attribute", 50], ["Text direction", 80], ["Doctype declaration", 15]],
  "head-element-and-metadata": [["Charset", 20], ["Viewport", 55], ["Page title", 80], ["Meta description", 110], ["Head vs body", 40]],
  "body-and-content-flow": [["Nesting", 25], ["Attributes", 60], ["Block vs inline", 90], ["Comments", 120], ["Void elements", 140]],
};
for (const topic of HTML_SEED_TOPICS) {
  if (HTML_PRACTICE_SEED[topic.slug]) topic.practiceTasks = HTML_PRACTICE_SEED[topic.slug];
  const tags = HTML_QUESTION_TAGS[topic.slug];
  topic.exam.questions.forEach((question, i) => {
    const tag = tags && tags[i];
    question.topicTag = tag ? tag[0] : topic.moduleTitle;
    question.videoTimestampSec = tag ? tag[1] : 0;
  });
}

const HTML_SEED_PROJECTS = [
  { id: "tp_html_mini_foundations", trackSlug: "html", moduleTitle: "Document Foundations",
    kind: "mini", title: "Mini Project: Personal Profile Page",
    brief: "Build a one-page profile site with a correct document skeleton: doctype, lang, full head metadata, headings, paragraphs, a list and a link.",
    requirements: ["Valid HTML document structure with doctype and lang", "Head with charset, viewport, title and description", "One h1, section headings and paragraphs", "A list and at least one working link"],
    status: "published", createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z", createdBy: "seed", updatedBy: "seed" },
  { id: "tp_html_final", trackSlug: "html", moduleTitle: null,
    kind: "final", title: "Final Project: Multi-Page HTML Website",
    brief: "Build and deploy a complete multi-page website in pure HTML: home, about and contact pages with navigation, images with alt text, a data table and an accessible form.",
    requirements: ["At least 3 linked pages with shared navigation", "Semantic landmarks (header, nav, main, footer)", "Images with alt text and dimensions", "One accessible form with labels and validation", "Live URL and GitHub repository"],
    status: "published", createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z", createdBy: "seed", updatedBy: "seed" },
];


// CSS track seed (added 2027-01-02): draft topics only. The lesson-pack
// import (videos/captions/exam/cheat sheet) publishes them by slug, exactly
// like HTML. ensureCssTrack() below adds these to an existing database on
// boot without touching HTML topics, progress or enrollments.
const CSS_SEED_TRACK = {
  id: "track_css", slug: "css", name: "CSS", order: 2,
  description: "Style every web page: selectors, the box model, flexbox and grid layout, responsive design, variables, animation, modern CSS and accessibility — topic by topic, with an exam and a cheat sheet for each.",
  createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z",
};
const CSS_SEED_TOPICS = [
  [1, "Selectors & Syntax", "css-selectors-and-syntax", "CSS Foundations"],
  [2, "Colors, Units & Values", "css-colors-units-and-values", "CSS Foundations"],
  [3, "Box Model: Margin, Border, Padding", "css-box-model-margin-border-padding", "CSS Foundations"],
  [4, "Specificity, Cascade & Inheritance", "css-specificity-cascade-and-inheritance", "CSS Foundations"],
  [5, "Display: Block, Inline, Inline-Block", "css-display-block-inline-inline-block", "Layout"],
  [6, "Positioning: Static to Sticky", "css-positioning-static-to-sticky", "Layout"],
  [7, "Flexbox Layout", "css-flexbox-layout", "Layout"],
  [8, "CSS Grid Layout", "css-grid-layout", "Layout"],
  [9, "Typography & Web Fonts", "css-typography-and-web-fonts", "Styling Text & Surfaces"],
  [10, "Backgrounds & Gradients", "css-backgrounds-and-gradients", "Styling Text & Surfaces"],
  [11, "Borders, Radius & Shadows", "css-borders-radius-and-shadows", "Styling Text & Surfaces"],
  [12, "Overflow & Scrolling", "css-overflow-and-scrolling", "Styling Text & Surfaces"],
  [13, "Responsive Design & Media Queries", "css-responsive-design-and-media-queries", "Responsive Design"],
  [14, "Mobile-First Design", "css-mobile-first-design", "Responsive Design"],
  [15, "CSS Variables (Custom Properties)", "css-variables-custom-properties", "Variables, Motion & States"],
  [16, "Transitions", "css-transitions", "Variables, Motion & States"],
  [17, "Transforms: 2D & 3D", "css-transforms-2d-and-3d", "Variables, Motion & States"],
  [18, "Animations & Keyframes", "css-animations-and-keyframes", "Variables, Motion & States"],
  [19, "Pseudo-classes & Pseudo-elements", "css-pseudo-classes-and-pseudo-elements", "Variables, Motion & States"],
  [20, "Forms & Inputs Styling", "css-forms-and-inputs-styling", "Variables, Motion & States"],
  [21, "Tables & Lists Styling", "css-tables-and-lists-styling", "Components & Architecture"],
  [22, "Images, Object-fit & Aspect Ratio", "css-images-object-fit-and-aspect-ratio", "Components & Architecture"],
  [23, "CSS Architecture: BEM & Naming", "css-architecture-bem-and-naming", "Components & Architecture"],
  [24, "Preprocessors: Sass Basics", "css-preprocessors-sass-basics", "Components & Architecture"],
  [25, "Modern CSS: :has, Container Queries", "css-modern-css-has-container-queries", "Modern & Accessible CSS"],
  [26, "Dark Mode & prefers-color-scheme", "css-dark-mode-and-prefers-color-scheme", "Modern & Accessible CSS"],
  [27, "Accessibility: Focus & Contrast", "css-accessibility-focus-and-contrast", "Modern & Accessible CSS"],
  [28, "Print Styles", "css-print-styles", "Print, Performance & Project"],
  [29, "CSS Performance & Best Practices", "css-performance-and-best-practices", "Print, Performance & Project"],
  [30, "Build a Landing Page with CSS", "css-build-a-landing-page-with-css", "Print, Performance & Project"],
].map(([order, title, slug, moduleTitle]) => ({
  id: `tt_${slug}`, trackSlug: "css", slug, title, moduleTitle, order,
  summary: "", minutes: 5, status: "draft",
  lesson: { what: "", why: "", how: "", codeExample: "" },
  practice: null, practiceTasks: [],
  videoUrl: "", videoDurationSec: 0,
  videos: { enMan: "", enWoman: "", bnMan: "", bnWoman: "" },
  captions: { en: "", bn: "" }, scripts: { en: "", bn: "" },
  exam: { passMark: 70, durationSec: 300, questions: [] },
  cheatSheet: { sections: [], code: "" },
  createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z",
  createdBy: "seed", updatedBy: "seed",
}));


// JavaScript track seed (added 2027-01-02): draft topics only. The lesson-pack
// import (videos/captions/exam/cheat sheet) publishes them by slug, exactly
// like HTML/CSS. ensureJsTrack() below adds these to an existing database on
// boot without touching HTML/CSS topics, progress or enrollments.
const JS_SEED_TRACK = {
  id: "track_javascript", slug: "javascript", name: "JavaScript", order: 3,
  description: "Make web pages react: variables, functions, arrays and objects, the DOM, events, promises, async/await, fetch and modern JavaScript — topic by topic, with an exam and a cheat sheet for each.",
  createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z",
};
const JS_SEED_TOPICS = [
  [1, "JavaScript Basics & Setup", "javascript-basics-and-setup", "JavaScript Foundations"],
  [2, "Variables: let, const, var", "javascript-variables-let-const-var", "JavaScript Foundations"],
  [3, "Data Types & Type Conversion", "javascript-data-types-and-type-conversion", "JavaScript Foundations"],
  [4, "JavaScript: Operators & Expressions", "javascript-operators-and-expressions", "JavaScript Foundations"],
  [5, "Conditions & Ternary", "javascript-conditions-and-ternary", "JavaScript Foundations"],
  [6, "Loops & Iteration", "javascript-loops-and-iteration", "JavaScript Foundations"],
  [7, "Functions & Arrow Functions", "javascript-functions-and-arrow-functions", "Functions & Data"],
  [8, "Scope, Hoisting & Closures", "javascript-scope-hoisting-and-closures", "Functions & Data"],
  [9, "JavaScript: Strings & String Methods", "javascript-strings-and-string-methods", "Functions & Data"],
  [10, "Numbers & Math", "javascript-numbers-and-math", "Functions & Data"],
  [11, "Arrays & Array Methods", "javascript-arrays-and-array-methods", "Functions & Data"],
  [12, "Objects & Object Methods", "javascript-objects-and-object-methods", "Functions & Data"],
  [13, "Destructuring & Spread/Rest", "javascript-destructuring-and-spread-rest", "Functions & Data"],
  [14, "Template Literals", "javascript-template-literals", "Functions & Data"],
  [15, "DOM Selection & Manipulation", "javascript-dom-selection-and-manipulation", "DOM & Browser"],
  [16, "Events & Event Delegation", "javascript-events-and-event-delegation", "DOM & Browser"],
  [17, "Forms & Validation with JavaScript", "javascript-forms-and-validation-with-javascript", "DOM & Browser"],
  [18, "Timers: setTimeout & setInterval", "javascript-timers-settimeout-and-setinterval", "Async JavaScript"],
  [19, "Callbacks & Higher-Order Functions", "javascript-callbacks-and-higher-order-functions", "Async JavaScript"],
  [20, "Promises", "javascript-promises", "Async JavaScript"],
  [21, "Async/Await", "javascript-async-await", "Async JavaScript"],
  [22, "Fetch API & JSON", "javascript-fetch-api-and-json", "Async JavaScript"],
  [23, "Error Handling: try/catch", "javascript-error-handling-try-catch", "Async JavaScript"],
  [24, "LocalStorage & SessionStorage", "javascript-localstorage-and-sessionstorage", "Browser Tools & Modern JavaScript"],
  [25, "Dates & Time", "javascript-dates-and-time", "Browser Tools & Modern JavaScript"],
  [26, "Debugging & DevTools", "javascript-debugging-and-devtools", "Browser Tools & Modern JavaScript"],
  [27, "ES6+ Features Roundup", "javascript-es6-features-roundup", "Browser Tools & Modern JavaScript"],
  [28, "Modules: import/export", "javascript-modules-import-export", "Browser Tools & Modern JavaScript"],
  [29, "Classes & OOP in JavaScript", "javascript-classes-and-oop-in-javascript", "Advanced JavaScript"],
  [30, "JavaScript: Regular Expressions", "javascript-regular-expressions", "Advanced JavaScript"],
  [31, "Design Patterns in JavaScript", "javascript-design-patterns-in-javascript", "Advanced JavaScript"],
  [32, "Functional Programming Basics", "javascript-functional-programming-basics", "Advanced JavaScript"],
  [33, "Testing JavaScript", "javascript-testing-javascript", "Advanced JavaScript"],
  [34, "Build Interactive Projects", "javascript-build-interactive-projects", "Projects & Interview"],
  [35, "JavaScript Interview Topics", "javascript-interview-topics", "Projects & Interview"],
].map(([order, title, slug, moduleTitle]) => ({
  id: `tt_${slug}`, trackSlug: "javascript", slug, title, moduleTitle, order,
  summary: "", minutes: 5, status: "draft",
  lesson: { what: "", why: "", how: "", codeExample: "" },
  practice: null, practiceTasks: [],
  videoUrl: "", videoDurationSec: 0,
  videos: { enMan: "", enWoman: "", bnMan: "", bnWoman: "" },
  captions: { en: "", bn: "" }, scripts: { en: "", bn: "" },
  exam: { passMark: 70, durationSec: 300, questions: [] },
  cheatSheet: { sections: [], code: "" },
  createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z",
  createdBy: "seed", updatedBy: "seed",
}));

// ----------------------------------------------------------------------------
// 3. SEED DATA — fresh demo content. Used in demo mode, and inserted into
//    MongoDB on first boot when the users collection is empty.
// ----------------------------------------------------------------------------
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const daysAgo = (d) => hoursAgo(d * 24);
const hoursFromNow = (h) => new Date(Date.now() + h * 3600e3).toISOString();

function seedData() {
  const hash = (pw) => bcrypt.hashSync(pw, 10);
  // Fake seed users (Sofia, Liam, ...) exist for content, not for logging in.
  // Locally they keep their known demo passwords; in production each gets a
  // random unusable password so the published seed passwords never work live.
  // Only the demo learner and the admin (credentials from env, above) can
  // sign in on a production deploy.
  const seedPassword = (known) =>
    IS_PRODUCTION ? `${randomUUID()}-${randomUUID()}` : known;
  // Fixed verified dates + project ids: demo data must look identical on
  // every load/restart (review fix), never drift with the clock.
  const skill = (name, score, conceptSlug) => ({
    name, score, conceptSlug, verified: true,
    verifiedAt: "2026-12-18T10:00:00.000Z",
  });
  const project = (title, desc, tags, link = "") => ({
    id: `proj_${title.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    title, desc, tags, link,
  });

  const users = [
    {
      id: "u_maya", name: "Maya Chen", username: "maya", email: CONFIG.demoEmail,
      passwordHash: hash(CONFIG.demoPassword), role: "learner",
      headline: "Learning full-stack web, one concept at a time",
      targetRole: "Aspiring Full-Stack Developer",
      bio: "Former barista turned builder. I learn in public: one concept, one small project, every day. Currently connecting my frontend to real APIs.",
      location: "Toronto, Canada", avatarColor: "#0ea5a4", verified: true,
      xp: 860, streak: 12, joinedAt: "2026-10-27T09:00:00.000Z",
      following: ["u_sofia", "u_kenji", "u_priya", "u_aisha"],
      savedPostIds: ["p_api_guide"],
      progress: {
        "how-computers-work": 100, "how-the-internet-works": 100,
        "files-folders-and-terminal": 100, "how-websites-are-built": 100,
        "developer-tools": 100, "thinking-like-a-programmer": 100,
        "html-structure": 100, "css-layout": 100, "javascript-basics": 100,
        "responsive-design": 100, "git-and-github": 100, "accessibility-basics": 100,
      },
      verifiedSkills: [
        skill("HTML Semantics", 96, "html-structure"),
        skill("CSS Layout", 92, "css-layout"),
        skill("JavaScript Basics", 90, "javascript-basics"),
        skill("Git & GitHub", 94, "git-and-github"),
      ],
      projects: [
        project("Neighbourhood Bakery Site", "Responsive multi-page site with menu, gallery and an accessible order form.", ["HTML", "CSS"], ""),
        project("Study Timer", "Pomodoro timer with streak tracking, built with vanilla JavaScript.", ["JavaScript", "CSS"], ""),
        project("Portfolio v1", "My learning journal and project gallery, deployed and shared for feedback.", ["HTML", "CSS", "JavaScript"], ""),
      ],
    },
    {
      id: "u_admin", name: "Kovimera Admin", username: "admin", email: CONFIG.adminEmail,
      passwordHash: hash(CONFIG.adminPassword), role: "admin",
      headline: "Keeping the community safe and kind", targetRole: "Community Admin",
      bio: "Official admin account.", location: "Remote", avatarColor: "#0b1f3a",
      verified: true, xp: 500, streak: 30, joinedAt: daysAgo(120),
      following: [], savedPostIds: [], progress: {}, verifiedSkills: [], projects: [],
    },
    {
      id: "u_sofia", name: "Sofia Ramirez", username: "sofia", email: "sofia@kovimera.app",
      passwordHash: hash(seedPassword("sofia1234")), role: "mentor",
      headline: "Senior frontend engineer · mentor", targetRole: "Frontend Lead",
      bio: "Ten years building web products. I review projects and answer CSS/React questions every weekday.",
      location: "Madrid, Spain", avatarColor: "#e11d63", verified: true,
      xp: 3200, streak: 21, joinedAt: daysAgo(210),
      following: ["u_maya", "u_kenji"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("React Components", 98, "react-components"), skill("CSS Layout", 97, "css-layout")],
      projects: [project("Design System Kit", "Accessible component library used by three product teams.", ["React", "TypeScript"], "")],
    },
    {
      id: "u_liam", name: "Liam O'Connor", username: "liam", email: "liam@kovimera.app",
      passwordHash: hash(seedPassword("liam1234")), role: "learner",
      headline: "Backend-curious, frontend-first", targetRole: "Full-Stack Developer",
      bio: "Learning APIs and databases after two years of HTML/CSS freelancing.",
      location: "Dublin, Ireland", avatarColor: "#2563eb", verified: true,
      xp: 1420, streak: 9, joinedAt: daysAgo(95),
      following: ["u_maya", "u_sofia"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("JavaScript Basics", 93, "javascript-basics")],
      projects: [project("Pub Quiz API", "Express API serving quiz questions with categories.", ["Node", "Express"], "")],
    },
    {
      id: "u_aisha", name: "Aisha Bello", username: "aisha", email: "aisha@kovimera.app",
      passwordHash: hash(seedPassword("aisha1234")), role: "learner",
      headline: "Data-minded developer in training", targetRole: "Backend Developer",
      bio: "I love clean data models. Currently deep in MongoDB and API design.",
      location: "Lagos, Nigeria", avatarColor: "#d97706", verified: true,
      xp: 1680, streak: 15, joinedAt: daysAgo(88),
      following: ["u_maya", "u_priya"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("Databases & MongoDB", 95, "databases-and-mongodb")],
      projects: [project("Market Price Tracker", "Tracks local market prices with charts and daily summaries.", ["MongoDB", "Express"], "")],
    },
    {
      id: "u_kenji", name: "Kenji Tanaka", username: "kenji", email: "kenji@kovimera.app",
      passwordHash: hash(seedPassword("kenji1234")), role: "learner",
      headline: "React enthusiast · UI detail nerd", targetRole: "Frontend Developer",
      bio: "Turning Figma files into pixel-perfect, accessible interfaces.",
      location: "Osaka, Japan", avatarColor: "#7c3aed", verified: true,
      xp: 1950, streak: 18, joinedAt: daysAgo(110),
      following: ["u_sofia", "u_maya"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("React Components", 94, "react-components"), skill("Responsive Design", 91, "responsive-design")],
      projects: [project("Kanji Flashcards", "Spaced-repetition flashcards with streaks and stats.", ["React", "TypeScript"], "")],
    },
    {
      id: "u_priya", name: "Priya Nair", username: "priya", email: "priya@kovimera.app",
      passwordHash: hash(seedPassword("priya1234")), role: "learner",
      headline: "From QA to full-stack", targetRole: "Full-Stack Developer",
      bio: "Testing background, now building the features I used to break.",
      location: "Bengaluru, India", avatarColor: "#059669", verified: true,
      xp: 1210, streak: 7, joinedAt: daysAgo(72),
      following: ["u_aisha", "u_maya"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("Testing & Debugging", 96, "testing-and-debugging")],
      projects: [project("Bug Diary", "A tiny app to log, tag and revisit bugs with lessons learned.", ["React", "Node"], "")],
    },
    {
      id: "u_diego", name: "Diego Alvarez", username: "diego", email: "diego@kovimera.app",
      passwordHash: hash(seedPassword("diego1234")), role: "learner",
      headline: "Weekend builder, weekday analyst", targetRole: "Web Developer",
      bio: "Building small tools for my community football league.",
      location: "Mexico City, Mexico", avatarColor: "#dc2626", verified: false,
      xp: 640, streak: 5, joinedAt: daysAgo(40),
      following: ["u_liam"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("HTML Semantics", 88, "html-structure")],
      projects: [project("League Fixtures Page", "Fixtures and standings for a local football league.", ["HTML", "CSS"], "")],
    },
    {
      id: "u_emma", name: "Emma Johansson", username: "emma", email: "emma@kovimera.app",
      passwordHash: hash(seedPassword("emma1234")), role: "learner",
      headline: "Accessibility advocate learning to code", targetRole: "Frontend Developer",
      bio: "If it does not work with a keyboard, it does not work. Learning React now.",
      location: "Stockholm, Sweden", avatarColor: "#0891b2", verified: true,
      xp: 980, streak: 11, joinedAt: daysAgo(58),
      following: ["u_sofia", "u_emma"].filter((x) => x !== "u_emma").concat("u_maya"),
      savedPostIds: [], progress: {},
      verifiedSkills: [skill("Accessibility Basics", 97, "accessibility-basics")],
      projects: [project("Contrast Checker", "Checks colour pairs against WCAG ratios with live preview.", ["JavaScript", "CSS"], "")],
    },
    {
      id: "u_david", name: "David Osei", username: "david", email: "david@kovimera.app",
      passwordHash: hash(seedPassword("david1234")), role: "mentor",
      headline: "Backend engineer · API & database mentor", targetRole: "Staff Backend Engineer",
      bio: "I help learners design APIs and data models that survive real users. Ask me about Express, MongoDB, SQL and deployment.",
      location: "Accra, Ghana", avatarColor: "#0f766e", verified: true,
      xp: 4100, streak: 26, joinedAt: daysAgo(300),
      following: ["u_maya", "u_aisha"], savedPostIds: [], progress: {},
      verifiedSkills: [skill("Express Servers", 98, "express-servers"), skill("REST API Design", 97, "rest-api-design")],
      projects: [project("Payments Sandbox Kit", "Test harness for webhook-driven payment flows.", ["Node", "Express"], "")],
    },
    {
      id: "u_nora", name: "Nora Patel", username: "nora", email: "nora@kovimera.app",
      passwordHash: hash(seedPassword("nora1234")), role: "learner", track: TRACK_PYTHON,
      headline: "Python & data beginner, spreadsheet escapee", targetRole: "Data Analyst",
      bio: "Five years in spreadsheets, now learning Python to automate the boring parts and analyse properly.",
      location: "London, UK", avatarColor: "#db2777", verified: true,
      xp: 720, streak: 8, joinedAt: daysAgo(45),
      following: ["u_maya", "u_lucas"], savedPostIds: [], progress: {
        "python-first-steps": 100, "python-variables-and-types": 100,
        "python-conditions-and-loops": 90,
      },
      verifiedSkills: [skill("Python First Steps", 95, "python-first-steps")],
      projects: [project("Expense CSV Cleaner", "Turns messy bank exports into tidy monthly summaries.", ["Python", "CSV"], "")],
    },
    {
      id: "u_lucas", name: "Lucas Silva", username: "lucas", email: "lucas@kovimera.app",
      passwordHash: hash(seedPassword("lucas1234")), role: "learner", track: TRACK_PYTHON,
      headline: "Learning Python for automation", targetRole: "Automation Engineer",
      bio: "I automate repetitive office tasks with Python scripts. Currently on functions and dictionaries.",
      location: "São Paulo, Brazil", avatarColor: "#65a30d", verified: false,
      xp: 540, streak: 6, joinedAt: daysAgo(33),
      following: ["u_nora"], savedPostIds: [], progress: {
        "python-first-steps": 100, "python-variables-and-types": 85,
      },
      verifiedSkills: [],
      projects: [project("File Renamer", "Batch-renames photos by date with a preview mode.", ["Python"], "")],
    },
  ];

  const post = (id, authorId, type, title, body, tags, link, helpfulBy, inspiringBy, createdAt, groupSlug = null) =>
    ({ id, authorId, type, title, body, tags, link, helpfulBy, inspiringBy, createdAt, groupSlug });

  const posts = [
    post("p_maya_api", "u_maya", "progress", "Finished Level 1 — APIs, here I come",
      "Twelve concepts done: HTML, CSS layout, JavaScript, Git. My bakery site is live and my portfolio finally looks like me. Next up: What Is an API? Any tips before I start Level 2?",
      ["progress", "level-1", "javascript"], "", ["u_sofia", "u_priya", "u_aisha"], ["u_kenji", "u_emma", "u_liam"], hoursAgo(3)),
    post("p_api_guide", "u_sofia", "project", "I made a visual guide to HTTP status codes",
      "200, 201, 400, 401, 403, 404, 500 — with a one-line 'what to do next' for each. My mentees kept mixing up 401 and 403, so: 401 = who are you? 403 = I know you, but no. Feedback welcome!",
      ["api", "backend", "guide"], "", ["u_maya", "u_liam", "u_aisha", "u_priya"], ["u_kenji", "u_diego"], hoursAgo(7)),
    post("p_kenji_flash", "u_kenji", "project", "Kanji Flashcards v2 is live",
      "Rebuilt with React components and proper state: streaks, spaced repetition, and a stats page. Biggest lesson: lift state up early instead of passing callbacks through five layers.",
      ["react", "project", "typescript"], "", ["u_maya", "u_sofia"], ["u_emma", "u_priya", "u_aisha"], hoursAgo(12)),
    post("p_liam_question", "u_liam", "question", "When should I use PATCH instead of PUT?",
      "Building my quiz API. Updating just a question's category feels like PATCH, replacing the whole question feels like PUT. Is that the right mental model, or do teams just use PATCH for everything?",
      ["api", "rest", "question"], "", ["u_aisha"], ["u_maya"], hoursAgo(20)),
    post("p_aisha_mongo", "u_aisha", "progress", "Indexed my first collection — 40x faster queries",
      "Market Price Tracker was scanning 80k documents per search. One index on { item: 1, date: -1 } and responses dropped from 900ms to 22ms. Databases concept finally clicked in real life.",
      ["mongodb", "database", "progress"], "", ["u_priya", "u_liam", "u_maya"], ["u_sofia"], hoursAgo(28)),
    post("p_emma_a11y", "u_emma", "project", "Contrast checker with live preview",
      "Pick two colours, get the WCAG ratio, see real text samples at normal and large sizes, and get the nearest passing shade suggested. Built after failing my own portfolio audit.",
      ["accessibility", "css", "project"], "", ["u_sofia", "u_maya", "u_kenji"], ["u_aisha", "u_diego"], hoursAgo(36)),
    post("p_priya_testing", "u_priya", "question", "How many tests is enough for a side project?",
      "QA brain says 'all of them', shipping brain says 'the critical flows'. Right now I smoke-test register → login → create → delete before every deploy. What does your minimum set look like?",
      ["testing", "question", "career"], "", ["u_liam"], ["u_emma"], hoursAgo(50)),
    post("p_diego_league", "u_diego", "project", "Fixtures page for our football league",
      "First real users: 60 players checking fixtures on their phones every weekend. Mobile-first CSS paid off immediately. Next: a tiny admin form so captains can update scores themselves.",
      ["html", "css", "project"], "", ["u_maya", "u_liam"], ["u_kenji", "u_priya"], hoursAgo(70)),
    post("p_group_level0", "u_diego", "progress", "Week 1 in Level 0 — terminal finally makes sense",
      "cd, ls, mkdir, node. I stopped fearing the black window. If you are stuck on Files, Folders & the Terminal, ask me — explaining it is how I am locking it in.",
      ["level-0", "terminal"], "", ["u_maya", "u_emma"], ["u_nora"], hoursAgo(9), "level-0-beginners"),
    post("p_group_frontend", "u_kenji", "project", "Card layout pattern I reuse everywhere",
      "Grid for the gallery, Flexbox inside each card, gap instead of margins. Sharing the pattern that ended my layout struggles — feedback welcome, especially on the mobile breakpoint.",
      ["css", "layout", "react"], "", ["u_maya", "u_sofia", "u_emma"], ["u_liam"], hoursAgo(15), "frontend-builders"),
    post("p_group_backend", "u_liam", "question", "Review my quiz API routes?",
      "GET /api/quizzes, POST /api/quizzes, PATCH /api/quizzes/:id, POST /api/quizzes/:id/answers. Sofia suggested posting here so everyone learns. What would you change?",
      ["api", "rest", "express"], "", ["u_david", "u_aisha"], ["u_priya"], hoursAgo(18), "backend-and-apis"),
    post("p_group_backend2", "u_david", "progress", "Mentor tip: design the error shape first",
      "Before writing routes, decide your error JSON ({ error: '...' }) and status codes. Every client you ever build will thank you. Full reasoning in the REST API Design concept.",
      ["api", "backend", "mentor-tip"], "", ["u_aisha", "u_liam", "u_priya"], ["u_maya"], hoursAgo(40), "backend-and-apis"),
    post("p_group_python", "u_nora", "project", "CSV cleaner: 2 hours of spreadsheet work → 4 seconds",
      "Read the bank export with csv.DictReader, converted amounts to float, grouped by category with a dictionary. The Files, CSV & Data Thinking concept is basically my project diary now.",
      ["python", "csv", "data"], "", ["u_lucas", "u_maya"], ["u_priya"], hoursAgo(11), "python-starters"),
    post("p_group_python2", "u_lucas", "question", "Lists vs dictionaries — when do you switch?",
      "I keep storing learner records as parallel lists (names[], scores[]) and it feels fragile. Is a list of dictionaries always the answer, or are there cases where parallel lists win?",
      ["python", "question"], "", ["u_nora"], ["u_maya"], hoursAgo(22), "python-starters"),
  ];

  const comment = (id, postId, authorId, body, createdAt) => ({ id, postId, authorId, body, createdAt });
  const comments = [
    comment("c1", "p_maya_api", "u_sofia", "Huge milestone, Maya! Tip: keep the Network tab open while you learn APIs — seeing real requests makes it click.", hoursAgo(2)),
    comment("c2", "p_maya_api", "u_aisha", "Level 2 is where it gets fun. Your streak is inspiring, keep going!", hoursAgo(2)),
    comment("c3", "p_api_guide", "u_maya", "The 401 vs 403 line finally fixed it in my head. Saved!", hoursAgo(6)),
    comment("c4", "p_liam_question", "u_aisha", "Your mental model is right. In practice many APIs accept partial PATCH and skip PUT entirely — document whichever you choose.", hoursAgo(18)),
    comment("c5", "p_kenji_flash", "u_emma", "The keyboard navigation in v2 is lovely. State lifting done right.", hoursAgo(10)),
    comment("c6", "p_aisha_mongo", "u_priya", "900ms to 22ms is a great story for interviews. Write it up!", hoursAgo(26)),
  ];

  const notif = (id, userId, actorId, type, text, read, createdAt) =>
    ({ id, userId, actorId, type, text, read, createdAt });
  const notifications = [
    notif("n1", "u_maya", "u_sofia", "comment", "Sofia Ramirez commented on your post", false, hoursAgo(2)),
    notif("n2", "u_maya", "u_aisha", "comment", "Aisha Bello commented on your post", false, hoursAgo(2)),
    notif("n3", "u_maya", "u_kenji", "reaction", "Kenji Tanaka found your post inspiring", false, hoursAgo(3)),
    notif("n4", "u_maya", "u_emma", "follow", "Emma Johansson started following you", true, hoursAgo(30)),
    notif("n5", "u_maya", null, "streak", "12-day streak! Complete What Is an API? to keep it alive", false, hoursAgo(5)),
    notif("n6", "u_maya", "u_sofia", "mentor", "Sofia Ramirez verified your CSS Layout skill", true, daysAgo(3)),
  ];

  // ---- Phase 2 seed: stories, groups, messages, mistakes, mentor requests --
  const story = (id, authorId, text, bg, createdAt) => ({
    id, authorId, text, bg, createdAt,
    expiresAt: new Date(new Date(createdAt).getTime() + 24 * 3600e3).toISOString(),
    seenBy: [],
  });
  const stories = [
    story("s_sofia", "u_sofia", "Mentor office hours today: bring one CSS layout you are stuck on and we will fix it live. 💬",
      "linear-gradient(135deg,#e11d63,#7c3aed)", hoursAgo(1)),
    story("s_maya", "u_maya", "Level 1 complete! 🎉 Starting APIs today — wish me luck, Level 2 crew.",
      "linear-gradient(135deg,#0ea5a4,#155e8a)", hoursAgo(2)),
    story("s_kenji", "u_kenji", "Kanji Flashcards v2 shipped. Spaced repetition really works — my retention doubled.",
      "linear-gradient(135deg,#7c3aed,#2563eb)", hoursAgo(4)),
    story("s_aisha", "u_aisha", "Indexed a collection, queries went 900ms → 22ms. Databases are magic when you measure. ⚡",
      "linear-gradient(135deg,#d97706,#dc2626)", hoursAgo(6)),
    story("s_nora", "u_nora", "Cleaned my first messy CSV with Python today. Spreadsheet me is jealous. 🐍",
      "linear-gradient(135deg,#db2777,#d97706)", hoursAgo(8)),
    story("s_emma", "u_emma", "Reminder: tab through your page today. If you cannot see focus, neither can your users.",
      "linear-gradient(135deg,#0891b2,#059669)", hoursAgo(10)),
  ];
  // Maya has already seen Sofia's story, so the seen state is visible in demo.
  stories[0].seenBy = ["u_maya"];

  const group = (id, slug, name, description, emoji, track, level, memberIds, createdBy, createdAt) =>
    ({ id, slug, name, description, emoji, track, level, memberIds, createdBy, createdAt });
  const groups = [
    group("g_level0", "level-0-beginners", "Level 0 Beginners",
      "Just starting? Ask anything here — no question is too basic. Share your first wins and find study buddies at your pace.",
      "🌱", TRACK_WEB, 0,
      ["u_maya", "u_diego", "u_emma", "u_nora", "u_lucas", "u_sofia"], "u_sofia", daysAgo(60)),
    group("g_frontend", "frontend-builders", "Frontend Builders",
      "HTML, CSS, JavaScript and React builders sharing layouts, components and feedback on live projects.",
      "🎨", TRACK_WEB, 1,
      ["u_maya", "u_kenji", "u_emma", "u_sofia", "u_liam", "u_diego"], "u_kenji", daysAgo(55)),
    group("g_backend", "backend-and-apis", "Backend & APIs",
      "Express, databases, auth and deployment. Post your API designs for review before you build them.",
      "🛠️", TRACK_WEB, 3,
      ["u_aisha", "u_liam", "u_priya", "u_david", "u_sofia"], "u_david", daysAgo(50)),
    group("g_python", "python-starters", "Python Starters",
      "Python & Data track crew: scripts, CSVs, automation wins and gentle code reviews for beginners.",
      "🐍", TRACK_PYTHON, 0,
      ["u_nora", "u_lucas", "u_maya", "u_priya"], "u_nora", daysAgo(30)),
  ];

  const message = (id, fromId, toId, text, read, createdAt) =>
    ({ id, fromId, toId, text, read, createdAt });
  const messages = [
    message("m1", "u_sofia", "u_maya", "Hi Maya! Saw you finished Level 1 — congratulations. 🎉", true, hoursAgo(26)),
    message("m2", "u_maya", "u_sofia", "Thank you! Your status-code guide saved me twice already.", true, hoursAgo(25)),
    message("m3", "u_sofia", "u_maya", "When you start What Is an API?, keep the Network tab open and tell me what surprises you.", true, hoursAgo(25)),
    message("m4", "u_sofia", "u_maya", "Also: I endorsed your CSS Layout skill on your profile. Recruiters notice verified work like that.", false, hoursAgo(3)),
    message("m5", "u_kenji", "u_maya", "Your bakery site layout is so clean. How did you do the menu grid?", true, hoursAgo(30)),
    message("m6", "u_maya", "u_kenji", "CSS Grid with auto-fit + minmax — the CSS Layout concept walks through it. Want my notes?", true, hoursAgo(29)),
    message("m7", "u_kenji", "u_maya", "Yes please! And I can review your first API project when you build it.", false, hoursAgo(5)),
    message("m8", "u_aisha", "u_maya", "Study buddy check-in: I am revising databases this week, you are on APIs. Swap quiz questions on Friday?", true, hoursAgo(50)),
    message("m9", "u_maya", "u_aisha", "Deal. I will bring three API questions, you bring three MongoDB ones.", true, hoursAgo(49)),
    message("m10", "u_liam", "u_sofia", "Sofia, could you review my quiz API routes when you have a moment?", true, hoursAgo(20)),
    message("m11", "u_sofia", "u_liam", "Of course — post them in Backend & APIs and tag me, so everyone learns from the review.", true, hoursAgo(19)),
    message("m12", "u_nora", "u_lucas", "Your file renamer idea is great. Have you tried pathlib yet?", true, hoursAgo(12)),
    message("m13", "u_lucas", "u_nora", "Not yet — that is my weekend project. Your CSV cleaner inspired me!", false, hoursAgo(11)),
  ];

  const mistake = (id, userId, conceptSlug, conceptTitle, question, chosen, correctAnswer, explanation, mastered, manual, createdAt) =>
    ({ id, userId, conceptSlug, conceptTitle, question, chosen, correctAnswer, explanation, mastered, manual, createdAt });
  const mistakes = [
    mistake("mk1", "u_maya", "css-layout", "CSS Layout: Flexbox & Grid",
      "A navbar with logo left and links right is a job for…",
      "Grid only", "Flexbox with justify-content: space-between",
      "One row, distributed ends — classic Flexbox. Grid shines when rows and columns both matter.",
      false, false, daysAgo(4)),
    mistake("mk2", "u_maya", "javascript-basics", "JavaScript Basics",
      "Why use === instead of ==?",
      "It is faster only", "It avoids surprising type coercion",
      "=== compares value and type; == converts types first, so 0 == '' is true. Prefer === always.",
      false, false, daysAgo(6)),
    mistake("mk3", "u_maya", null, "My note",
      "Remember: check the Network tab first",
      "", "",
      "When an API call fails, look at the Network tab status code before touching code. 401 = log in, 403 = no permission, 500 = server bug.",
      true, true, daysAgo(2)),
  ];

  const mentorRequests = [
    {
      id: "mr_priya", userId: "u_priya", status: "pending", createdAt: daysAgo(1),
      message: "I come from QA and now build full-stack features. I would love to mentor beginners on testing habits and debugging calmly — the skills that helped me most.",
    },
  ];

  // ---- Per-user Phase 2 fields (defaults + seeded demo state) ---------------
  // Deterministic pseudo-random activity so the graph looks real in demo mode
  // and is stable between restarts.
  const seededActivity = (seedText, density) => {
    let seed = 0;
    for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const activity = {};
    for (let d = 83; d >= 0; d -= 1) {
      const date = new Date(Date.now() - d * 86400e3).toISOString().slice(0, 10);
      const r = rand();
      const count = r < 1 - density ? 0 : 1 + Math.floor(rand() * 5);
      if (count > 0) activity[date] = count;
    }
    return activity;
  };
  const endorsement = (id, mentor, text, createdAt) => ({
    id, mentorId: mentor.id, mentorName: mentor.name, mentorUsername: mentor.username, text, createdAt,
  });
  const byUsernameSeed = (name) => users.find((u) => u.username === name);
  for (const u of users) {
    u.track = u.track || TRACK_WEB;
    u.endorsements = [];
    u.revisions = [];
    u.missions = {};
    u.challengeJoined = false;
    u.reelQuizDone = [];
    u.assessmentCooldowns = {};
    u.activity = u.role === "admin" ? {} : seededActivity(u.username, u.username === "maya" ? 0.72 : 0.5);
    // Phase 4: weekly XP log derived from seeded activity so the demo
    // leaderboard looks real (activity count x ~15 XP per action).
    u.xpLog = Object.fromEntries(Object.entries(u.activity).map(([d, c]) => [d, c * 15]));
    u.pushSubscriptions = [];
  }
  // Challenge participants (Maya has not joined yet, so she can try joining).
  for (const name of ["sofia", "kenji", "aisha", "priya", "nora", "david"]) {
    byUsernameSeed(name).challengeJoined = true;
  }
  // Endorsements on profiles (mentor-written, recruiter-visible).
  byUsernameSeed("maya").endorsements = [
    endorsement("e_maya_1", byUsernameSeed("sofia"),
      "Maya's CSS layout work is genuinely job-ready: semantic markup, responsive grids, and she explains her choices clearly. A fast, careful learner.",
      daysAgo(3)),
    endorsement("e_maya_2", byUsernameSeed("david"),
      "Reviewed Maya's study-timer code — clean functions, honest error handling, and she acted on every review comment. Strong hire signal.",
      daysAgo(1)),
  ];
  byUsernameSeed("kenji").endorsements = [
    endorsement("e_kenji_1", byUsernameSeed("sofia"),
      "Kenji's component work is meticulous: accessible, well-tested, and beautifully organised. Frontend teams would be lucky to have him.",
      daysAgo(5)),
  ];
  byUsernameSeed("aisha").endorsements = [
    endorsement("e_aisha_1", byUsernameSeed("david"),
      "Aisha designs data models like an experienced backend engineer — indexes, query patterns, the lot. Her market tracker proves it.",
      daysAgo(2)),
  ];
  // Maya's spaced-revision queue: some already due so the page is never empty
  // in demo, plus upcoming reviews. Stage = which review this is (1..4).
  const revision = (slug, stage, dueAt) => ({ slug, stage, dueAt, lastReviewedAt: null });
  byUsernameSeed("maya").revisions = [
    revision("git-and-github", 3, daysAgo(1)),
    revision("javascript-basics", 1, hoursAgo(5)),
    revision("html-structure", 2, hoursAgo(2)),
    revision("css-layout", 2, new Date(Date.now() + 2 * 86400e3).toISOString()),
    revision("accessibility-basics", 1, new Date(Date.now() + 4 * 86400e3).toISOString()),
  ];
  byUsernameSeed("nora").revisions = [
    revision("python-variables-and-types", 1, hoursAgo(3)),
    revision("python-first-steps", 2, new Date(Date.now() + 1 * 86400e3).toISOString()),
  ];

  // ---- Phase 3 seed: reels, live sessions, mentor chat, interview, certs --
  // Reels are text/code cards (no invented video links); learners can attach
  // a real YouTube URL when they create their own reel.
  const reel = (id, authorId, title, body, code, conceptSlug, bg, quizObj, likedBy, savedBy, createdAt) => ({
    id, authorId, title, body, code, conceptSlug,
    youtubeUrl: "", youtubeId: "", bg, quiz: quizObj, likedBy, savedBy, createdAt,
  });
  const reels = [
    reel("r_flex_center", "u_sofia", "Centre anything with Flexbox in 3 lines",
      "The layout question I get every week. Parent becomes flex, then justify + align do the rest — no margins, no absolute positioning hacks.",
      ".parent {\n  display: flex;\n  justify-content: center;\n  align-items: center;\n}",
      "css-layout", "linear-gradient(135deg,#e11d63,#7c3aed)",
      { question: "Which property centres items along the main axis (row direction)?",
        options: ["align-items", "justify-content", "gap", "flex-wrap"], answer: 1,
        explanation: "justify-content works on the main axis; align-items handles the cross axis." },
      ["u_maya", "u_kenji", "u_emma"], ["u_maya"], hoursAgo(2)),
    reel("r_status_codes", "u_david", "401 vs 403 — never mix them up again",
      "401 asks 'who are you?' (log in first). 403 says 'I know you, but no' (permission). Returning the right one saves your frontend hours of guessing.",
      "401 -> not authenticated: log in\n403 -> authenticated, not allowed\n404 -> not found (or hidden on purpose)",
      "what-is-an-api", "linear-gradient(135deg,#0f766e,#155e8a)",
      { question: "A logged-in learner tries to open the admin panel and is refused. Correct status?",
        options: ["401", "403", "404 only", "500"], answer: 1,
        explanation: "Identity is known, permission is missing — that is 403 Forbidden." },
      ["u_maya", "u_liam", "u_aisha", "u_priya"], ["u_liam"], hoursAgo(5)),
    reel("r_map_filter", "u_kenji", "map + filter: the two array methods you will use daily",
      "Transform with map, keep what matches with filter. Chain them and most list UIs write themselves — no manual loops, no mutation bugs.",
      "const titles = posts\n  .filter((p) => p.type === 'project')\n  .map((p) => p.title);",
      "javascript-basics", "linear-gradient(135deg,#7c3aed,#2563eb)",
      { question: "What does [1,2,3,4].filter(n => n % 2 === 0) return?",
        options: ["[1,3]", "[2,4]", "4", "[true,false,true,false]"], answer: 1,
        explanation: "filter keeps items where the test is true — the even numbers." },
      ["u_maya", "u_emma"], [], hoursAgo(9)),
    reel("r_index", "u_aisha", "One index took my query from 900ms to 22ms",
      "My tracker was scanning 80k documents per search. Indexing the fields I filter and sort by turned a full scan into a direct lookup. Measure, index, measure again.",
      "db.prices.createIndex({ item: 1, date: -1 });\n// filter by item, newest first — now instant",
      "databases-and-mongodb", "linear-gradient(135deg,#d97706,#dc2626)",
      { question: "Why not index every column just in case?",
        options: ["Indexes are illegal", "Each index slows writes and uses storage", "Indexes break queries", "Only one index is allowed"], answer: 1,
        explanation: "Indexes trade write cost and storage for read speed — index hot paths, not everything." },
      ["u_priya", "u_liam", "u_maya"], ["u_maya", "u_priya"], hoursAgo(14)),
    reel("r_git_rescue", "u_priya", "Committed to the wrong branch? Breathe.",
      "Git almost never loses work. Check git status, look at git log, and remember: small frequent commits make every rescue boring. QA taught me: the best bug is the one you can reproduce.",
      "git status        # where am I?\ngit log --oneline # what happened?\ngit stash         # park work safely",
      "git-and-github", "linear-gradient(135deg,#059669,#0ea5a4)",
      { question: "Safest first move when Git confuses you?",
        options: ["Delete the folder", "git status to see the current state", "Force push", "Reinstall Git"], answer: 1,
        explanation: "Read the state before changing it — status and log explain most confusion." },
      ["u_diego", "u_nora"], [], hoursAgo(20)),
    reel("r_a11y_tab", "u_emma", "The 10-second accessibility test",
      "Click your page, then press Tab repeatedly. Can you reach every button? Can you SEE where focus is? If not, keyboard users are locked out — fix the outline, keep native buttons.",
      "/* Never do this without a replacement: */\n:focus { outline: none; }\n/* Do this instead: */\n:focus-visible { outline: 3px solid #2dd4bf; }",
      "accessibility-basics", "linear-gradient(135deg,#0891b2,#059669)",
      { question: "Removing focus outlines without replacement mainly harms…",
        options: ["Search engines", "Keyboard users who cannot see where they are", "Load speed", "Nobody"], answer: 1,
        explanation: "Visible focus is the keyboard user's cursor." },
      ["u_sofia", "u_maya", "u_kenji"], ["u_emma"], hoursAgo(27)),
    reel("r_python_dict", "u_nora", "List of dictionaries = a table in Python",
      "The moment data clicked for me: each row is a dict, the table is a list. That is also exactly the shape JSON APIs return, so the skill transfers everywhere.",
      "learners = [\n  {\"name\": \"Maya\", \"xp\": 860},\n  {\"name\": \"Kenji\", \"xp\": 1950},\n]\nnames = [l[\"name\"] for l in learners]",
      "python-lists-and-dictionaries", "linear-gradient(135deg,#db2777,#d97706)",
      { question: "user.get('email', 'unknown') returns what if the key is missing?",
        options: ["KeyError", "'unknown'", "None always", "The whole dict"], answer: 1,
        explanation: ".get with a default avoids KeyError crashes on missing keys." },
      ["u_lucas", "u_maya"], [], hoursAgo(34)),
    reel("r_cache", "u_david", "Cache like you mean it: static forever, private never",
      "Hashed assets can cache for a year because the URL changes with content. Account pages must never enter a shared cache. Freshness class first, TTL second.",
      "# app.a1b2c3.js\nCache-Control: public, max-age=31536000, immutable\n# /account\nCache-Control: private, no-store",
      "caching-and-cdn", "linear-gradient(135deg,#0b1f3a,#155e8a)",
      { question: "Why is a year-long cache safe for hashed asset files?",
        options: ["Browsers ignore it", "New content gets a new URL, so stale copies are never requested", "It encrypts the file", "CDNs require it"], answer: 1,
        explanation: "Content-addressed URLs make stale copies unreachable." },
      ["u_aisha", "u_sofia"], ["u_aisha"], hoursAgo(42)),
  ];
  const reelComments = [
    { id: "rc1", reelId: "r_flex_center", authorId: "u_maya", body: "The justify vs align distinction finally stuck. Saving this one!", createdAt: hoursAgo(1) },
    { id: "rc2", reelId: "r_status_codes", authorId: "u_liam", body: "Used this in my quiz API today — 403 for other people's quizzes, 401 when logged out.", createdAt: hoursAgo(4) },
    { id: "rc3", reelId: "r_index", authorId: "u_david", body: "Measure → index → measure again. That loop is the whole job. Great reel, Aisha.", createdAt: hoursAgo(12) },
  ];

  const liveSession = (id, title, topic, description, hostId, startsAt, status, participantIds, room) => ({
    id, title, topic, description, hostId, startsAt, status, participantIds,
    jitsiRoom: room, jitsiUrl: `https://meet.jit.si/${room}`,
    createdAt: hoursAgo(30), endedAt: status === "ended" ? hoursAgo(49) : null,
  });
  const liveSessions = [
    liveSession("live_sofia_css", "CSS Layout Clinic — bring your stuck layouts",
      "CSS", "Live screen-share clinic: Flexbox and Grid problems fixed together. Bring one layout you are stuck on; beginners very welcome.",
      "u_sofia", hoursAgo(0.5), "live",
      ["u_sofia", "u_maya", "u_kenji", "u_emma", "u_diego"],
      "kovimera-css-layout-clinic-demo"),
    liveSession("live_david_api", "Design Your First API — live review session",
      "Backend", "Post your endpoint designs and we review resources, status codes and error shapes together before you build them.",
      "u_david", hoursFromNow(26), "upcoming",
      ["u_david", "u_liam", "u_aisha"],
      "kovimera-design-your-first-api-demo"),
    liveSession("live_nora_python", "Python CSV Party — clean real data together",
      "Python", "Bring a messy CSV (or use ours) and we clean, group and summarise it live with dictionaries and the csv module.",
      "u_nora", hoursFromNow(50), "upcoming",
      ["u_nora", "u_lucas", "u_maya"],
      "kovimera-python-csv-party-demo"),
    liveSession("live_priya_testing", "Testing Habits That Actually Stick",
      "Testing", "Smoke tests, edge cases and calm debugging — recording notes are in the Backend & APIs group.",
      "u_priya", hoursAgo(50), "ended",
      ["u_priya", "u_maya", "u_liam", "u_aisha"],
      "kovimera-testing-habits-demo"),
  ];
  const liveMessages = [
    { id: "lm1", sessionId: "live_sofia_css", authorId: "u_sofia", body: "Welcome everyone! Drop your stuck layout in chat and I will share my screen. 🎨", createdAt: hoursAgo(0.45) },
    { id: "lm2", sessionId: "live_sofia_css", authorId: "u_maya", body: "My bakery menu grid overflows on small phones — auto-fit minmax question!", createdAt: hoursAgo(0.4) },
    { id: "lm3", sessionId: "live_sofia_css", authorId: "u_kenji", body: "Same issue last week. minmax(180px, 1fr) with a smaller minimum fixed mine.", createdAt: hoursAgo(0.35) },
    { id: "lm4", sessionId: "live_sofia_css", authorId: "u_sofia", body: "Exactly — let us look at Maya's grid together, then Emma's focus-order question.", createdAt: hoursAgo(0.3) },
  ];

  const mentorChats = [
    {
      id: "mc_maya_api", userId: "u_maya",
      title: "Why does my fetch return undefined?",
      conceptSlug: "fetch-and-json", hintLevel: 1,
      messages: [
        { role: "user", text: "Why does my fetch return undefined when I log the posts?", createdAt: hoursAgo(6) },
        { role: "mentor", text: "Good question to slow down on. Before I hint: when your code runs, what do you think fetch() itself hands back immediately — the data, or something that represents data arriving later? And where exactly is your console.log sitting relative to the await?", createdAt: hoursAgo(6) },
      ],
      createdAt: hoursAgo(6), updatedAt: hoursAgo(6),
    },
  ];

  const interviewSessions = [
    {
      id: "is_maya_1", userId: "u_maya", topic: "JavaScript", level: 1,
      status: "completed",
      questionIds: ["iq_js_1", "iq_js_2", "iq_js_3"],
      answers: [
        { questionId: "iq_js_1", answer: "const cannot be reassigned, let is block scoped and can change, var is old function scoped.", selfRating: 4, answeredAt: daysAgo(1) },
        { questionId: "iq_js_2", answer: "=== checks type too, == converts. I always use ===.", selfRating: 5, answeredAt: daysAgo(1) },
        { questionId: "iq_js_3", answer: "A closure remembers variables from where the function was made, like a counter keeping its count private.", selfRating: 3, answeredAt: daysAgo(1) },
      ],
      score: 80, createdAt: daysAgo(1), completedAt: daysAgo(1),
    },
  ];

  const assessments = [];
  // Maya's demo certificate so the public verify page works out of the box.
  const mayaCss = byUsernameSeed("maya").verifiedSkills.find((s) => s.name === "CSS Layout");
  if (mayaCss) {
    mayaCss.certificateCode = "KV-DEMO-CSS-2026";
    mayaCss.verifiedAt = "2026-12-18T10:00:00.000Z";
  }
  const certificates = [
    {
      id: "cert_maya_css", code: "KV-DEMO-CSS-2026", userId: "u_maya",
      skillName: "CSS Layout", score: 92, level: 1, issuedAt: "2026-12-18T10:00:00.000Z",
      projectTitle: "Neighbourhood Bakery Site", projectLiveUrl: "", projectGithubUrl: "",
    },
  ];

  // Phase 5 user fields (additive): tech progress, revisions, device sessions.
  for (const u of users) {
    u.techProgress = u.techProgress || {};
    u.enrollments = u.enrollments || [];
    u.techRevisions = u.techRevisions || [];
    u.sessions = u.sessions || [];
  }
  return {
    users, posts, comments, notifications, stories, groups, messages,
    mistakes, mentorRequests,
    reels, reelComments, liveSessions, liveMessages, mentorChats,
    interviewSessions, assessments, certificates,
    // Deep copies so demo-mode panel edits never mutate the seed constants.
    techTracks: JSON.parse(JSON.stringify([HTML_SEED_TRACK, CSS_SEED_TRACK, JS_SEED_TRACK])),
    techTopics: JSON.parse(JSON.stringify([...HTML_SEED_TOPICS, ...CSS_SEED_TOPICS, ...JS_SEED_TOPICS])),
    techProjects: JSON.parse(JSON.stringify(HTML_SEED_PROJECTS)),
    techProjectSubmissions: [], techDoubts: [],
    techExamAttempts: [], auditLog: [],
    // Review 2: mentor session bookings (start empty; mentors use the
    // default Mon-Fri 18:00-21:00 Asia/Dhaka availability until they set
    // their own via PUT /api/mentors/me/availability).
    bookings: [],
  };
}

// ----------------------------------------------------------------------------
// 4. DATA LAYER — one in-memory store; MongoDB write-through when configured.
//    Routes only ever touch `db`, so demo and mongo modes behave identically.
//    Collections mirror the in-memory shapes (document _id === record id).
// ----------------------------------------------------------------------------
const COLLECTIONS = ["users", "posts", "comments", "notifications",
  "stories", "groups", "messages", "mistakes", "mentorRequests",
  "reels", "reelComments", "liveSessions", "liveMessages", "mentorChats",
  "interviewSessions", "assessments", "certificates",
  "techTracks", "techTopics", "techProjects", "techProjectSubmissions",
  "techDoubts", "techExamAttempts", "auditLog", "bookings"];
let db = Object.fromEntries(COLLECTIONS.map((name) => [name, []]));
let mongoCollections = null;

async function persist(collection, doc) {
  if (!mongoCollections) return;
  try {
    await mongoCollections[collection].replaceOne(
      { _id: doc.id }, { ...doc, _id: doc.id }, { upsert: true });
  } catch (err) { console.error(`[mongo] persist ${collection}/${doc.id} failed:`, err.message); }
}
async function removeDoc(collection, id) {
  if (!mongoCollections) return;
  try { await mongoCollections[collection].deleteOne({ _id: id }); }
  catch (err) { console.error(`[mongo] delete ${collection}/${id} failed:`, err.message); }
}


// Idempotent CSS upgrade for an existing MongoDB: add the CSS track and any
// missing CSS draft topics (by slug) once; never overwrite panel edits,
// HTML topics, progress or enrollments. Safe on every boot.
async function ensureCssTrack() {
  if (!db.techTracks.some((t) => t.slug === "css")) {
    const track = JSON.parse(JSON.stringify(CSS_SEED_TRACK));
    db.techTracks.push(track);
    await persist("techTracks", track);
    console.log(`[${CONFIG.name}] CSS technology track added.`);
  }
  let added = 0;
  for (const seedTopic of CSS_SEED_TOPICS) {
    if (!db.techTopics.some((t) => t.slug === seedTopic.slug)) {
      const topic = JSON.parse(JSON.stringify(seedTopic));
      db.techTopics.push(topic);
      await persist("techTopics", topic);
      added += 1;
    }
  }
  if (added) console.log(`[${CONFIG.name}] CSS draft topics added: ${added}.`);
}


// Idempotent JavaScript upgrade for an existing MongoDB: add the JavaScript
// track and any missing draft topics (by slug) once; never overwrite panel
// edits, HTML/CSS topics, progress or enrollments. Safe on every boot.
async function ensureJsTrack() {
  if (!db.techTracks.some((t) => t.slug === "javascript")) {
    const track = JSON.parse(JSON.stringify(JS_SEED_TRACK));
    db.techTracks.push(track);
    await persist("techTracks", track);
    console.log(`[${CONFIG.name}] JavaScript technology track added.`);
  }
  let added = 0;
  for (const seedTopic of JS_SEED_TOPICS) {
    if (!db.techTopics.some((t) => t.slug === seedTopic.slug)) {
      const topic = JSON.parse(JSON.stringify(seedTopic));
      db.techTopics.push(topic);
      await persist("techTopics", topic);
      added += 1;
    }
  }
  if (added) console.log(`[${CONFIG.name}] JavaScript draft topics added: ${added}.`);
}

async function initData() {
  if (!MONGODB_URI) {
    db = seedData();
    console.log("============================================================");
    console.log(`  ${CONFIG.name} DEMO MODE — no MONGODB_URI set.`);
    console.log("  Using in-memory seed data (resets on restart).");
    if (IS_PRODUCTION) {
      console.log("  WARNING: production is running WITHOUT a database.");
      console.log("  All data (accounts, posts, progress) lives in memory and");
      console.log("  RESETS on every restart/redeploy/sleep-wake. Set");
      console.log("  MONGODB_URI (e.g. a free MongoDB Atlas cluster) for a");
      console.log("  real launch — see README deploy notes.");
      // Never print credentials to production logs.
      console.log(`  Demo account:  ${CONFIG.demoEmail} (password from env)`);
      console.log(`  Admin account: ${CONFIG.adminEmail} (password from env)`);
    } else {
      console.log(`  Demo login:  ${CONFIG.demoEmail} / ${CONFIG.demoPassword}`);
      console.log(`  Admin login: ${CONFIG.adminEmail} / ${CONFIG.adminPassword}`);
    }
    console.log("============================================================");
    return;
  }
  const { MongoClient } = await import("mongodb");
  // Fail clearly (within ~10s) instead of hanging if the URI/cluster is wrong.
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const database = client.db(); // database name from the connection string
  mongoCollections = Object.fromEntries(
    COLLECTIONS.map((name) => [name, database.collection(name)]));
  const load = async (name) =>
    (await mongoCollections[name].find({}).toArray()).map(({ _id, ...rest }) => rest);
  db.users = await load("users");
  if (db.users.length === 0) {
    db = seedData();
    for (const name of Object.keys(mongoCollections)) {
      if (db[name].length) {
        await mongoCollections[name].insertMany(db[name].map((d) => ({ ...d, _id: d.id })));
      }
    }
    console.log(`[${CONFIG.name}] MongoDB connected — empty database seeded with demo content.`);
  } else {
    for (const name of COLLECTIONS) {
      if (name !== "users") db[name] = await load(name);
    }
    // Phase 1 → 2 → 3 upgrade: an existing database has users but none of a
    // newer phase's collections. Seed just those (ids reference the seed
    // users, which earlier-phase databases already contain) and backfill
    // user fields. Each phase upgrades independently, so a Phase 1 database
    // gains Phase 2 + 3 content in one boot, a Phase 2 database gains 3.
    const phase2Collections = ["stories", "groups", "messages", "mistakes", "mentorRequests"];
    const phase3Collections = ["reels", "reelComments", "liveSessions", "liveMessages",
      "mentorChats", "interviewSessions", "assessments", "certificates"];
    const seed = seedData();
    const seedById = new Map(seed.users.map((u) => [u.id, u]));
    let upgraded = false;
    for (const [phase, names] of [[2, phase2Collections], [3, phase3Collections]]) {
      if (names.every((name) => db[name].length === 0)) {
        for (const name of names) {
          db[name] = seed[name];
          if (db[name].length) {
            await mongoCollections[name].insertMany(db[name].map((d) => ({ ...d, _id: d.id })));
          }
        }
        upgraded = true;
        console.log(`[${CONFIG.name}] MongoDB upgraded to Phase ${phase} collections.`);
      }
    }
    // Phase 5 upgrade: seed technology content ONCE, only when both content
    // collections are empty. After that the panel owns the content — reboots
    // never overwrite admin/moderator edits.
    if (db.techTracks.length === 0 && db.techTopics.length === 0) {
      db.techTracks = seed.techTracks;
      db.techTopics = seed.techTopics;
      if (db.techProjects.length === 0) db.techProjects = seed.techProjects;
      for (const name of ["techTracks", "techTopics", "techProjects"]) {
        if (db[name].length) {
          await mongoCollections[name].insertMany(db[name].map((d) => ({ ...d, _id: d.id })));
        }
      }
      console.log(`[${CONFIG.name}] MongoDB upgraded to Phase 5 technology content.`);
    }
    await ensureCssTrack();
    await ensureJsTrack();
    // Backfill fields newer phases rely on (only fills what is missing,
    // never overwrites real user data). The demo certificate code is also
    // attached to Maya's seeded CSS Layout skill when Phase 3 was just
    // seeded, so the public verify page works after an upgrade too.
    for (const u of db.users) {
      const seeded = seedById.get(u.id);
      let changed = false;
      const fill = (key, value) => {
        if (u[key] === undefined || u[key] === null) { u[key] = value; changed = true; }
      };
      fill("track", seeded ? seeded.track : TRACK_WEB);
      fill("endorsements", seeded ? seeded.endorsements : []);
      fill("revisions", seeded ? seeded.revisions : []);
      fill("missions", {});
      fill("activity", seeded ? seeded.activity : {});
      fill("challengeJoined", seeded ? seeded.challengeJoined : false);
      fill("reelQuizDone", []);
      fill("assessmentCooldowns", {});
      // Phase 4 backfill (additive only): weekly XP log estimated from the
      // existing activity graph; push subscriptions start empty.
      if (!u.xpLog) {
        u.xpLog = Object.fromEntries(
          Object.entries(u.activity || {}).map(([d, c]) => [d, (Number(c) || 0) * 15]));
        changed = true;
      }
      fill("pushSubscriptions", []);
      // Phase 5 backfill (additive only).
      fill("techProgress", {});
      fill("enrollments", []);
      fill("techRevisions", []);
      fill("sessions", []);
      if (upgraded && seeded) {
        for (const seededSkill of seeded.verifiedSkills || []) {
          const mine = (u.verifiedSkills || []).find((s) => s.name === seededSkill.name);
          if (mine && seededSkill.certificateCode && !mine.certificateCode) {
            mine.certificateCode = seededSkill.certificateCode;
            mine.verifiedAt = mine.verifiedAt || seededSkill.verifiedAt;
            changed = true;
          }
        }
      }
      if (changed) await persist("users", u);
    }
    console.log(`[${CONFIG.name}] MongoDB connected — loaded ${db.users.length} users, ${db.posts.length} posts.`);
  }
  if (IS_PRODUCTION) await hardenSeedCredentials();
}

// Production-only, runs after Mongo load/seed:
// - If DEMO_PASSWORD / ADMIN_PASSWORD are set in env, make them authoritative
//   for the seeded demo/admin accounts (so rotating them on the host and
//   restarting actually works, even on a database seeded earlier).
// - Fake seed users still holding a known published seed password (database
//   seeded before this hardening existed) get a random unusable password.
// Real registered users are never touched.
async function hardenSeedCredentials() {
  const knownSeedPasswords = {
    u_sofia: "sofia1234", u_liam: "liam1234", u_aisha: "aisha1234",
    u_kenji: "kenji1234", u_priya: "priya1234", u_diego: "diego1234",
    u_emma: "emma1234", u_david: "david1234", u_nora: "nora1234",
    u_lucas: "lucas1234",
  };
  const syncFromEnv = async (id, email, password, envKey) => {
    if (!(process.env[envKey] || "").trim()) return;
    const user = db.users.find((u) => u.id === id);
    if (!user) return;
    if (user.email !== email || !(await bcrypt.compare(password, user.passwordHash))) {
      user.email = email;
      user.passwordHash = await bcrypt.hash(password, 10);
      await persist("users", user);
      console.log(`[${CONFIG.name}] ${id} credentials synced from ${envKey} env.`);
    }
  };
  await syncFromEnv("u_maya", CONFIG.demoEmail, CONFIG.demoPassword, "DEMO_PASSWORD");
  await syncFromEnv("u_admin", CONFIG.adminEmail, CONFIG.adminPassword, "ADMIN_PASSWORD");
  for (const [id, known] of Object.entries(knownSeedPasswords)) {
    const user = db.users.find((u) => u.id === id);
    if (user && (await bcrypt.compare(known, user.passwordHash))) {
      user.passwordHash = await bcrypt.hash(`${randomUUID()}-${randomUUID()}`, 10);
      await persist("users", user);
      console.log(`[${CONFIG.name}] Randomized known seed password for ${id}.`);
    }
  }
}

// ----------------------------------------------------------------------------
// 5. HELPERS, SERIALIZERS & AUTH
// ----------------------------------------------------------------------------
const app = express();
// Render (and most PaaS hosts) sit behind one proxy hop: trust it so req.ip
// is the real client IP (rate limiting) and req.protocol is https.
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Security headers on every response (no extra dependency needed). This is
// an API: nothing here should be framed or load subresources. The cheat-sheet
// PDF route relaxes framing for the trusted client origin only.
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  if (IS_PRODUCTION || req.secure) {
    res.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  // Sensitive responses must never be cached by browsers or proxies.
  if (req.path.startsWith("/api/auth") || req.path.startsWith("/api/cheatsheets") ||
      req.path.includes("/exam/") || req.path.includes("/cheatsheet") ||
      req.path.startsWith("/api/tech-revision") ||
      req.path.startsWith("/api/admin")) {
    res.set("Cache-Control", "no-store");
  }
  next();
});

// Allowed browser origins: the production client by default, plus any
// CLIENT_URL entries (comma-separated), plus localhost on any port (dev).
const DEFAULT_CLIENT_ORIGIN = "https://kovimera.craftdev.workers.dev";
const clientOrigins = [DEFAULT_CLIENT_ORIGIN, ...(process.env.CLIENT_URL || "").split(",")]
  .map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true); // curl / same-origin
    let host = "";
    try { host = new URL(origin).hostname; } catch { /* fall through */ }
    if (host === "localhost" || host === "127.0.0.1" || clientOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Origin not allowed by CORS"));
  },
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ limit: "1mb", extended: true }));

// In-memory per-IP rate limit for auth endpoints (login/register/demo):
// 30 attempts per 15 minutes, then 429 JSON. Enough for real users and the
// one-click demo, stops password guessing. Resets on restart (fine for a
// single free-tier instance; move to Redis if this ever scales out).
const AUTH_RATE_LIMIT = { windowMs: 15 * 60 * 1000, max: 30 };
const authAttempts = new Map(); // ip -> { count, resetAt }
function authRateLimit(req, res, next) {
  const now = Date.now();
  if (authAttempts.size > 1000) {
    for (const [ip, entry] of authAttempts) {
      if (entry.resetAt <= now) authAttempts.delete(ip);
    }
  }
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  let entry = authAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + AUTH_RATE_LIMIT.windowMs };
    authAttempts.set(ip, entry);
  }
  entry.count += 1;
  res.set({
    "RateLimit-Limit": String(AUTH_RATE_LIMIT.max),
    "RateLimit-Remaining": String(Math.max(0, AUTH_RATE_LIMIT.max - entry.count)),
    "RateLimit-Reset": String(Math.ceil((entry.resetAt - now) / 1000)),
  });
  if (entry.count > AUTH_RATE_LIMIT.max) {
    res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
    return res.status(429).json({
      error: "Too many attempts. Please wait a few minutes and try again.",
    });
  }
  next();
}

const levelFromXp = (xp) => Math.floor((xp || 0) / 300) + 1;
const byId = (list, id) => list.find((x) => x.id === id);
const userByUsername = (username) =>
  db.users.find((u) => u.username === String(username || "").toLowerCase());
const followersOf = (userId) => db.users.filter((u) => (u.following || []).includes(userId)).length;

function publicUser(u, viewer = null) {
  if (!u) return null;
  return {
    id: u.id, name: u.name, username: u.username, email: u.email, role: u.role,
    headline: u.headline || "", targetRole: u.targetRole || "", bio: u.bio || "",
    location: u.location || "", avatarColor: u.avatarColor || "#0ea5a4",
    verified: Boolean(u.verified), level: levelFromXp(u.xp), xp: u.xp || 0,
    streak: u.streak || 0, joinedAt: u.joinedAt, track: u.track || TRACK_WEB,
    endorsements: u.endorsements || [],
    following: viewer ? (viewer.following || []).includes(u.id) : false,
    ...((!viewer || viewer.id === u.id) && u.videoPreferences
      ? { videoPreferences: u.videoPreferences } : {}),
  };
}
function authorSummary(u, viewer = null) {
  if (!u) return { id: null, name: "Former learner", username: "", avatarColor: "#64748b", verified: false, level: 1, headline: "", role: "learner", following: false };
  return {
    id: u.id, name: u.name, username: u.username, avatarColor: u.avatarColor || "#0ea5a4",
    verified: Boolean(u.verified), level: levelFromXp(u.xp), headline: u.headline || "",
    role: u.role || "learner",
    following: viewer ? (viewer.following || []).includes(u.id) : false,
  };
}
// Compact user shape used by stories / conversations / study buddies.
function miniUser(u, viewer = null) {
  if (!u) return { id: null, username: "", name: "Former learner", avatarColor: "#64748b", level: 1, role: "learner", following: false };
  return {
    id: u.id, username: u.username, name: u.name,
    avatarColor: u.avatarColor || "#0ea5a4", level: levelFromXp(u.xp),
    role: u.role || "learner",
    following: viewer ? (viewer.following || []).includes(u.id) : false,
  };
}
function publicPost(p, viewer) {
  const myReactions = [];
  if (viewer) {
    if ((p.helpfulBy || []).includes(viewer.id)) myReactions.push("helpful");
    if ((p.inspiringBy || []).includes(viewer.id)) myReactions.push("inspiring");
  }
  return {
    id: p.id, type: p.type, title: p.title, body: p.body, tags: p.tags || [],
    link: p.link || "", author: authorSummary(byId(db.users, p.authorId), viewer),
    group: p.groupSlug
      ? { slug: p.groupSlug, name: (db.groups.find((g) => g.slug === p.groupSlug) || {}).name || p.groupSlug }
      : null,
    reactions: { helpful: (p.helpfulBy || []).length, inspiring: (p.inspiringBy || []).length },
    myReactions,
    saved: viewer ? (viewer.savedPostIds || []).includes(p.id) : false,
    commentCount: db.comments.filter((c) => c.postId === p.id).length,
    createdAt: p.createdAt,
  };
}
function publicComment(c, viewer = null) {
  return { id: c.id, postId: c.postId, body: c.body, author: authorSummary(byId(db.users, c.authorId), viewer), createdAt: c.createdAt };
}

async function notify(userId, actor, type, text) {
  if (!userId || (actor && actor.id === userId)) return;
  const n = {
    id: `n_${randomUUID()}`, userId, actorId: actor ? actor.id : null,
    type, text, read: false, createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(n);
  await persist("notifications", n);
}

// Review 2: staff = admin or moderator (post/comment moderation).
const isStaff = (u) => Boolean(u) && ["admin", "moderator"].includes(u.role);

// Review 2: delete a post with its comments and every saved reference.
// Shared by DELETE /api/posts/:id (owner/staff) and the admin route.
async function deletePostCascade(post) {
  const removedComments = db.comments.filter((c) => c.postId === post.id);
  db.posts = db.posts.filter((p) => p.id !== post.id);
  db.comments = db.comments.filter((c) => c.postId !== post.id);
  for (const u of db.users) {
    if ((u.savedPostIds || []).includes(post.id)) {
      u.savedPostIds = u.savedPostIds.filter((id) => id !== post.id);
      await persist("users", u);
    }
  }
  await removeDoc("posts", post.id);
  for (const c of removedComments) await removeDoc("comments", c.id);
  return removedComments.length;
}

const signToken = (u, sid = null) =>
  jwt.sign({ sub: u.id, role: u.role, ...(sid ? { sid } : {}) },
    JWT_SECRET, { expiresIn: "7d" });

// Phase 5 device sessions: each login creates a session record on the user;
// the JWT carries its id (sid). Normal accounts keep at most
// SESSION_DEVICE_LIMIT active devices — a new login beyond the limit revokes
// the oldest session. The shared demo account is exempt so visitors never
// lock each other out. Old tokens without sid stay valid (backward compat).
function createSession(user, req) {
  user.sessions = Array.isArray(user.sessions) ? user.sessions : [];
  const deviceId = clean(req.body?.deviceId, 128);
  const deviceName = clean(req.body?.deviceName, 80) || "Web browser";
  const now = new Date().toISOString();
  const ip = req.ip || req.socket?.remoteAddress || "";
  let session = deviceId
    ? user.sessions.find((s) => s.deviceId && s.deviceId === deviceId)
    : null;
  if (session) {
    session.deviceName = deviceName;
    session.lastSeenAt = now;
    session.ip = ip;
    // Most-recently-used order: move to the end.
    user.sessions = user.sessions.filter((s) => s.id !== session.id);
    user.sessions.push(session);
  } else {
    session = {
      id: `ses_${randomUUID()}`, deviceId, deviceName,
      createdAt: now, lastSeenAt: now, ip,
    };
    user.sessions.push(session);
  }
  if (user.id !== "u_maya") {
    while (user.sessions.length > SESSION_DEVICE_LIMIT) user.sessions.shift();
  }
  return session;
}
async function issueAuth(req, res, user, status = 200) {
  const session = createSession(user, req);
  await persist("users", user);
  res.set("Cache-Control", "no-store");
  res.status(status).json({
    token: signToken(user, session.id),
    user: publicUser(user),
    sessionId: session.id,
  });
}

function readViewer(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  req.sessionId = null;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = byId(db.users, payload.sub) || null;
    if (!user) return null;
    if (payload.sid) {
      const session = (user.sessions || []).find((s) => s.id === payload.sid);
      if (!session) return null; // revoked / device limit / logged out
      req.sessionId = payload.sid;
      const last = new Date(session.lastSeenAt || 0).getTime();
      if (Date.now() - last > 5 * 60 * 1000) {
        session.lastSeenAt = new Date().toISOString();
      }
    }
    return user;
  } catch { return null; }
}
function optionalAuth(req, _res, next) { req.user = readViewer(req); next(); }
function requireAuth(req, res, next) {
  req.user = readViewer(req);
  if (!req.user) return res.status(401).json({ error: "Please log in to continue" });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}
// Content panel staff: admins and moderators manage learning content.
// Roles, users, security and the audit log stay admin-only.
function requireContentStaff(req, res, next) {
  if (!req.user || !["admin", "moderator"].includes(req.user.role)) {
    return res.status(403).json({ error: "Admin or moderator access required" });
  }
  next();
}

// Small validation helpers — every failure is JSON { error }.
const clean = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isUsername = (v) => /^[a-z0-9_]{3,24}$/.test(v);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Progress: sequential by concept order WITHIN each track; the first
// incomplete concept of each track is "current", later ones are "locked".
// currentSlug prefers the Full-Stack Web track (Phase 1 behaviour).
function progressFor(user) {
  const done = user ? (user.progress || {}) : {};
  const statusBySlug = {};
  const currentByTrack = {};
  for (const track of TRACKS) {
    let currentFound = false;
    for (const c of ORDERED_CONCEPTS.filter((x) => x.track === track)) {
      if (done[c.slug] !== undefined) statusBySlug[c.slug] = "done";
      else if (isStaff(user)) {
        if (!currentFound) { currentFound = true; currentByTrack[track] = c.slug; }
        statusBySlug[c.slug] = "current";
      }
      else if (!currentFound) {
        currentFound = true;
        currentByTrack[track] = c.slug;
        statusBySlug[c.slug] = "current";
      } else statusBySlug[c.slug] = "locked";
    }
  }
  const currentSlug = currentByTrack[TRACK_WEB] || currentByTrack[TRACK_PYTHON] || null;
  const doneCount = ORDERED_CONCEPTS.filter((c) => statusBySlug[c.slug] === "done").length;
  return { statusBySlug, currentSlug, currentByTrack, doneCount };
}
function nextConceptInTrack(conceptObj) {
  const inTrack = ORDERED_CONCEPTS.filter((c) => c.track === conceptObj.track);
  const idx = inTrack.findIndex((c) => c.slug === conceptObj.slug);
  return inTrack[idx + 1] || null;
}
function progressSummary(user) {
  const { doneCount, currentSlug } = progressFor(user);
  const total = ORDERED_CONCEPTS.length;
  return {
    progress: { done: doneCount, total, percent: Math.round((doneCount / total) * 100) },
    streak: user ? user.streak || 0 : 0,
    xp: user ? user.xp || 0 : 0,
    level: user ? levelFromXp(user.xp) : 1,
    nextSlug: currentSlug,
  };
}

// ---- Two-slot active learning rule -------------------------------------------
// A learner may have at most 2 ACTIVE selections in total, counting courses
// (Learn/Concept Map tracks) and technologies (Tech Tracks) together:
// 2 courses, 2 technologies, or 1 course + 1 technology all fill both slots.
// A selection frees its slot only when finished (course: every concept done;
// technology: every published topic passed). There is no drop/abandon —
// only an admin reset. Progress made before this rule existed counts as an
// implicit (grandfathered) active selection, so existing learners keep
// access even above 2, but cannot start anything new until active < 2.
const MAX_ACTIVE_SELECTIONS = 2;
const courseKeyOf = (track) =>
  String(track || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
function courseSelection(user, track) {
  const concepts = ORDERED_CONCEPTS.filter((c) => c.track === track);
  const done = concepts.filter((c) => user && (user.progress || {})[c.slug] !== undefined).length;
  return {
    kind: "course", key: courseKeyOf(track), title: track,
    total: concepts.length, done,
    started: done > 0,
    completed: concepts.length > 0 && done >= concepts.length,
  };
}
function techSelection(user, track) {
  const published = topicsOfTrack(track.slug, { publishedOnly: true });
  const passed = published.filter((t) => {
    const e = user ? techProgressEntry(user, t.slug) : null;
    return e && e.examPassed;
  }).length;
  const started = published.some((t) => {
    const e = user ? techProgressEntry(user, t.slug) : null;
    return e && (e.examPassed || e.videoCompleted || (e.watchedPercent || 0) > 0 ||
      (e.attempts || 0) > 0 || Object.values(e.practiceDone || {}).some(Boolean));
  });
  return {
    kind: "technology", key: track.slug, title: track.name,
    total: published.length, done: passed,
    started, completed: published.length > 0 && passed >= published.length,
  };
}
function allSelections(user) {
  const explicit = new Map(
    (user && Array.isArray(user.enrollments) ? user.enrollments : [])
      .map((e) => [`${e.kind}:${e.key}`, e]));
  const catalog = [
    ...TRACKS.map((t) => courseSelection(user, t)),
    ...techTracksSorted().map((t) => techSelection(user, t)),
  ];
  return catalog.map((sel) => {
    const enrolled = explicit.get(`${sel.kind}:${sel.key}`) || null;
    const implicit = !enrolled && sel.started;
    const active = Boolean(enrolled || implicit) && !sel.completed;
    return {
      ...sel,
      enrolled: Boolean(enrolled),
      implicit,
      grandfathered: implicit,
      active,
      status: sel.completed ? "completed" : active ? "active" : "available",
      startedAt: enrolled ? enrolled.startedAt || null : null,
      completedAt: enrolled ? enrolled.completedAt || null : null,
      percent: sel.total ? Math.round((sel.done / sel.total) * 100) : 0,
    };
  });
}
function enrollmentPayload(user) {
  if (!user) return null;
  const selections = allSelections(user);
  const active = selections.filter((x) => x.active);
  const unlimited = isStaff(user);
  return {
    maxActive: MAX_ACTIVE_SELECTIONS,
    unlimited,
    activeCount: active.length,
    slotsFree: unlimited ? 99 : Math.max(0, MAX_ACTIVE_SELECTIONS - active.length),
    full: !unlimited && active.length >= MAX_ACTIVE_SELECTIONS,
    active,
    completed: selections.filter((x) => x.completed),
    selections,
    rule: unlimited
      ? "Staff account — no learning locks. Open any course or technology."
      : "You can learn at most 2 things at a time. Courses and technologies count together — 1 course + 1 technology also fills both slots. Finish one to free a slot.",
  };
}
function selectionFor(user, kind, key) {
  return allSelections(user).find((x) => x.kind === kind && x.key === key) || null;
}
function canAccessSelection(user, kind, key) {
  if (!user) return false;
  if (isStaff(user)) return true;
  const sel = selectionFor(user, kind, key);
  return Boolean(sel && (sel.active || sel.completed));
}
function enrollmentRequired(res, user, kind, key, title) {
  const payload = enrollmentPayload(user);
  res.status(403).json({
    error: payload && payload.full
      ? `Your 2 learning slots are full. Finish one active course or technology before starting ${title}.`
      : `Start ${title} first — tap Start to use one of your 2 learning slots.`,
    code: "ENROLLMENT_REQUIRED",
    kind, key, enrollments: payload,
  });
  return false;
}
function requireSelectionAccess(req, res, kind, key, title) {
  if (canAccessSelection(req.user, kind, key)) return true;
  return enrollmentRequired(res, req.user, kind, key, title);
}

// ---- Phase 2 helpers ---------------------------------------------------------
const dateKey = (d = new Date()) => d.toISOString().slice(0, 10);
const slugify = (text) =>
  String(text || "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "group";

// Activity graph: counts per day, stored as { "YYYY-MM-DD": count } on the user.
function recordActivity(user, amount = 1) {
  if (!user) return;
  user.activity = user.activity || {};
  const key = dateKey();
  user.activity[key] = (user.activity[key] || 0) + amount;
}
// Phase 4: every XP award goes through here so the weekly leaderboard has
// a per-day log. Backward compatible: old users simply start logging now.
function awardXp(user, amount) {
  if (!user || !amount) return;
  user.xp = (user.xp || 0) + amount;
  user.xpLog = user.xpLog || {};
  const key = dateKey();
  user.xpLog[key] = (user.xpLog[key] || 0) + amount;
}
function activityArray(user, days = 84) {
  const stored = (user && user.activity) || {};
  const out = [];
  for (let d = days - 1; d >= 0; d -= 1) {
    const date = dateKey(new Date(Date.now() - d * 86400e3));
    out.push({ date, count: stored[date] || 0 });
  }
  return out;
}

// Daily mission: per user per day { done: { taskId: true } }; XP awarded once.
function missionFor(user) {
  user.missions = user.missions || {};
  const date = dateKey();
  if (!user.missions[date]) user.missions[date] = { done: {} };
  const done = user.missions[date].done || {};
  const tasks = MISSION_TASKS.map((t) => ({ ...t, done: Boolean(done[t.id]) }));
  return {
    date, tasks,
    earnedXp: tasks.filter((t) => t.done).reduce((sum, t) => sum + t.xp, 0),
    totalXp: tasks.reduce((sum, t) => sum + t.xp, 0),
    completedCount: tasks.filter((t) => t.done).length,
  };
}
// Mark a mission task done (idempotent); awards its XP the first time only.
// Returns true when this call newly completed the task. Caller persists user.
function markMission(user, taskId) {
  const task = MISSION_TASKS.find((t) => t.id === taskId);
  if (!user || !task) return false;
  user.missions = user.missions || {};
  const date = dateKey();
  if (!user.missions[date]) user.missions[date] = { done: {} };
  if (user.missions[date].done[taskId]) return false;
  user.missions[date].done[taskId] = true;
  awardXp(user, task.xp);
  return true;
}

// Spaced revision: completing a concept schedules stage 1 (+1d); correct
// answers advance 1→2→3→4 (+1/+3/+7/+30d), wrong answers retry tomorrow.
function scheduleRevision(user, slug) {
  user.revisions = user.revisions || [];
  if (user.revisions.some((r) => r.slug === slug)) return;
  user.revisions.push({
    slug, stage: 1,
    dueAt: new Date(Date.now() + REVISION_INTERVALS[0] * 86400e3).toISOString(),
    lastReviewedAt: null,
  });
}
function revisionQuizFor(conceptObj, stage) {
  const items = (conceptObj.lesson && conceptObj.lesson.quiz) || [];
  if (!items.length) return null;
  return items[(Math.max(1, stage) - 1) % items.length];
}
function dueRevisions(user) {
  const now = Date.now();
  return (user.revisions || [])
    .filter((r) => CONCEPT_BY_SLUG.has(r.slug) && new Date(r.dueAt).getTime() <= now)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

function publicStory(storyObj, viewer) {
  return {
    id: storyObj.id,
    author: miniUser(byId(db.users, storyObj.authorId), viewer),
    text: storyObj.text, bg: storyObj.bg,
    createdAt: storyObj.createdAt, expiresAt: storyObj.expiresAt,
    seen: viewer ? (storyObj.seenBy || []).includes(viewer.id) : false,
    mine: viewer ? storyObj.authorId === viewer.id : false,
  };
}
function publicGroup(g, viewer) {
  return {
    id: g.id, slug: g.slug, name: g.name, description: g.description || "",
    emoji: g.emoji || "💬", track: g.track || TRACK_WEB,
    level: g.level === undefined ? null : g.level,
    memberCount: (g.memberIds || []).length,
    joined: viewer ? (g.memberIds || []).includes(viewer.id) : false,
    postCount: db.posts.filter((p) => p.groupSlug === g.slug).length,
    createdAt: g.createdAt,
  };
}
function publicMistake(m) {
  return {
    id: m.id, conceptSlug: m.conceptSlug || null, conceptTitle: m.conceptTitle || "",
    question: m.question, chosen: m.chosen || "", correctAnswer: m.correctAnswer || "",
    explanation: m.explanation || "", mastered: Boolean(m.mastered),
    manual: Boolean(m.manual), createdAt: m.createdAt,
  };
}
function publicMentorRequest(r, viewer = null) {
  return {
    id: r.id, user: publicUser(byId(db.users, r.userId), viewer),
    message: r.message || "", status: r.status, createdAt: r.createdAt,
  };
}
function challengePayload(viewer) {
  // Ends at the end of the current week (Sunday 23:59 UTC); on Sunday itself
  // it rolls to next Sunday so there is always time left to join.
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59));
  let daysUntilSunday = (7 - now.getUTCDay()) % 7;
  if (daysUntilSunday === 0) daysUntilSunday = 7;
  end.setUTCDate(end.getUTCDate() + daysUntilSunday);
  return {
    id: CHALLENGE.id, title: CHALLENGE.title,
    description: CHALLENGE.description, desc: CHALLENGE.description,
    endsAt: end.toISOString(),
    participants: db.users.filter((u) => u.challengeJoined).length,
    joined: viewer ? Boolean(viewer.challengeJoined) : false,
    xp: CHALLENGE.xp,
  };
}

// ---- Phase 3 helpers ---------------------------------------------------------
const shuffle = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const REEL_GRADIENTS = [
  "linear-gradient(135deg,#0ea5a4,#155e8a)",
  "linear-gradient(135deg,#e11d63,#7c3aed)",
  "linear-gradient(135deg,#d97706,#dc2626)",
  "linear-gradient(135deg,#059669,#0ea5a4)",
  "linear-gradient(135deg,#2563eb,#7c3aed)",
  "linear-gradient(135deg,#0b1f3a,#155e8a)",
];

// Accept only real YouTube URLs (watch / shorts / embed / live / youtu.be)
// and extract the video id; anything else is rejected by the caller.
function parseYouTubeUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let id = "";
  if (host === "youtu.be") {
    id = url.pathname.split("/").filter(Boolean)[0] || "";
  } else if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
    else {
      const parts = url.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live", "v"].includes(parts[0])) id = parts[1] || "";
    }
  } else return null;
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
  return id;
}

function publicReel(r, viewer) {
  const conceptObj = r.conceptSlug ? CONCEPT_BY_SLUG.get(r.conceptSlug) : null;
  return {
    id: r.id, title: r.title, body: r.body, code: r.code || "",
    conceptSlug: r.conceptSlug || null,
    conceptTitle: conceptObj ? conceptObj.title : null,
    youtubeUrl: r.youtubeUrl || "", youtubeId: r.youtubeId || "",
    bg: r.bg || REEL_GRADIENTS[0],
    author: miniUser(byId(db.users, r.authorId), viewer),
    likeCount: (r.likedBy || []).length,
    liked: viewer ? (r.likedBy || []).includes(viewer.id) : false,
    saveCount: (r.savedBy || []).length,
    saved: viewer ? (r.savedBy || []).includes(viewer.id) : false,
    commentCount: db.reelComments.filter((c) => c.reelId === r.id).length,
    // Correct answer + explanation stay server-side until the quiz is tried.
    quiz: r.quiz ? { question: r.quiz.question, options: r.quiz.options } : null,
    quizDone: viewer ? (viewer.reelQuizDone || []).includes(r.id) : false,
    createdAt: r.createdAt,
  };
}
function publicReelComment(c, viewer = null) {
  return {
    id: c.id, body: c.body,
    author: miniUser(byId(db.users, c.authorId), viewer),
    createdAt: c.createdAt,
  };
}

function publicLiveSession(s, viewer) {
  const participants = (s.participantIds || [])
    .map((id) => byId(db.users, id)).filter(Boolean)
    .map((u) => miniUser(u, viewer));
  return {
    id: s.id, title: s.title, topic: s.topic || "",
    description: s.description || "",
    host: miniUser(byId(db.users, s.hostId), viewer),
    startsAt: s.startsAt, status: s.status,
    participantCount: participants.length, participants,
    joined: viewer ? (s.participantIds || []).includes(viewer.id) : false,
    isHost: viewer ? s.hostId === viewer.id : false,
    jitsiUrl: s.jitsiUrl,
  };
}
function publicLiveMessage(m, viewer = null) {
  return {
    id: m.id, body: m.body,
    author: miniUser(byId(db.users, m.authorId), viewer),
    createdAt: m.createdAt,
  };
}

// -- AI mentor (hint mode) -----------------------------------------------------
// The mentor never hands over the final answer in chat: stage 0 asks a
// guiding question, stage 1 gives a stronger clue, stage 2+ walks through
// the approach — and only then may the learner reveal the model answer.
const MENTOR_STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "how", "what", "why", "when", "where",
  "which", "does", "do", "did", "can", "could", "should", "would", "my",
  "me", "i", "in", "on", "of", "to", "for", "and", "or", "with", "this",
  "that", "it", "its", "be", "am", "was", "were", "have", "has", "get",
  "got", "not", "no", "yes", "help", "please", "explain", "understand",
  "work", "works", "working", "use", "using", "used", "make", "made",
]);
const stemWord = (w) => w.replace(/(ing|edly|edly|ed|es|s)$/, "");
function matchConceptForMessage(message) {
  const words = String(message || "").toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ").split(/[\s-]+/)
    .filter((w) => w.length > 1 && !MENTOR_STOPWORDS.has(w))
    .map(stemWord);
  if (!words.length) return null;
  let best = null;
  let bestScore = 0;
  for (const c of ORDERED_CONCEPTS) {
    const titleWords = c.title.toLowerCase().replace(/[^a-z0-9\s-]/g, " ")
      .split(/[\s-]+/).filter(Boolean).map(stemWord);
    const slugWords = c.slug.split("-").map(stemWord);
    const topicWords = c.topic.toLowerCase().split(/\s+/).map(stemWord);
    const summaryWords = new Set(c.summary.toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ").split(/[\s-]+/).filter(Boolean).map(stemWord));
    let score = 0;
    for (const w of words) {
      if (titleWords.includes(w)) score += 3;
      if (slugWords.includes(w)) score += 2;
      if (topicWords.includes(w)) score += 2;
      if (summaryWords.has(w)) score += 1;
    }
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return bestScore >= 2 ? best : null;
}

function guidedMentorReply(conceptObj, stage, message) {
  if (!conceptObj) {
    if (stage === 0) {
      return "Let us think it through together before I hint. What have you tried so far, and what exactly did you expect to happen versus what actually happened? Naming the gap between those two usually points at the cause.";
    }
    if (stage === 1) {
      return "Stronger clue: break the problem into input → steps → output. Which of those three is misbehaving? Test the smallest piece in isolation — log the input, run one step, check the output — and tell me where reality first disagrees with your expectation.";
    }
    return "Let us walk the approach: (1) reproduce the problem with the smallest example, (2) read the first error or wrong value literally, (3) change one thing at a time and retest. Try that sequence on your case — and if you want, you can now reveal a model walkthrough below.";
  }
  const flowLabels = (conceptObj.lesson.flow || []).map((f) => f.label);
  if (stage === 0) {
    return `This connects to "${conceptObj.title}". Before I hint: in your own words, what do you think happens first here — and what is the input and the output? A rough guess is perfect; we will sharpen it together.`;
  }
  if (stage === 1) {
    const firstSteps = flowLabels.slice(0, 2).join(" → ");
    return `Stronger clue from "${conceptObj.title}": think of it as a sequence — ${firstSteps} → … . Which of those steps is your question really about? ${conceptObj.lesson.why.split(". ")[0]}. Try applying that to your case and tell me what you get.`;
  }
  const sequence = flowLabels.join(" → ");
  return `Let us walk the approach for "${conceptObj.title}": ${sequence}. Work through those steps in order on your exact case, checking each one before moving on. You have earned the full model answer now — reveal it below whenever you are ready, then try explaining it back in your own words.`;
}

function mentorRevealAnswer(conceptObj, chat) {
  if (!conceptObj) {
    const lastQuestion = [...(chat.messages || [])].reverse()
      .find((m) => m.role === "user");
    return [
      "Model walkthrough:",
      "1) Reproduce the problem with the smallest possible example.",
      "2) Read the first error or wrong value literally — it usually names the broken step.",
      "3) Split the work into input → steps → output and test each piece alone (log values at each boundary).",
      "4) Change one thing, retest, repeat. When it works, explain why in one sentence — that sentence is the lesson.",
      lastQuestion ? `Applied to your question ("${lastQuestion.text.slice(0, 140)}"), start by isolating the smallest input that still shows the problem.` : "",
    ].filter(Boolean).join("\n");
  }
  const flowText = (conceptObj.lesson.flow || [])
    .map((f) => `${f.label} (${f.sub})`).join(" → ");
  return [
    `${conceptObj.title} — model answer`,
    "",
    conceptObj.lesson.what,
    "",
    `How it works: ${conceptObj.lesson.how}`,
    "",
    `Flow: ${flowText}`,
    "",
    `Example:\n${conceptObj.lesson.code.code}`,
  ].join("\n");
}

// Gemini call for hint-mode replies. Returns null on ANY problem so the
// caller falls back to the guided reply; the key never leaves this header.
async function geminiMentorReply({ conceptObj, stage, chat, message }) {
  const stageRule = stage === 0
    ? "This is hint 1 of 3. Ask ONE guiding question that helps the learner think. Do NOT give the answer, do NOT explain the solution, do NOT include code that solves it."
    : stage === 1
      ? "This is hint 2 of 3. Give a stronger clue pointing at the key idea or first step, but still do NOT give the final answer or complete solution."
      : "This is hint 3. Walk through the approach step by step, but stop just short of the final answer — the learner can reveal the model answer separately.";
  const context = conceptObj
    ? `Relevant concept: "${conceptObj.title}". What: ${conceptObj.lesson.what} Why: ${conceptObj.lesson.why} How: ${conceptObj.lesson.how}`
    : "No specific concept matched; use general Socratic tutoring.";
  const history = (chat.messages || []).slice(-8)
    .map((m) => `${m.role === "user" ? "Learner" : "Mentor"}: ${m.text}`).join("\n");
  const prompt = [
    "You are the Kovimera AI mentor, a warm Socratic tutor for programming learners.",
    "HARD RULE: hint mode only — never hand over the final answer in chat.",
    stageRule,
    context,
    history ? `Conversation so far:\n${history}` : "",
    `Learner: ${message}`,
    "Reply in at most 120 words, friendly and concrete. End with a question or a small next step for the learner to try.",
  ].filter(Boolean).join("\n\n");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.6, maxOutputTokens: 400 },
        }),
        signal: controller.signal,
      });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "").join("").trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function publicMentorChatSummary(chat) {
  return {
    id: chat.id, title: chat.title, conceptSlug: chat.conceptSlug || null,
    updatedAt: chat.updatedAt, messageCount: (chat.messages || []).length,
  };
}
function publicMentorChat(chat) {
  const hintLevel = Math.min(3, chat.hintLevel || 0);
  return {
    id: chat.id, title: chat.title, conceptSlug: chat.conceptSlug || null,
    messages: chat.messages || [],
    hintLevel, canShowAnswer: hintLevel >= 2,
  };
}

// -- Interview practice ----------------------------------------------------------
function weakTopicsFromAnswers(answers) {
  // answers: [{ questionId, selfRating }] → topics averaging ≤ 3, weakest first.
  const byTopic = new Map();
  for (const a of answers) {
    const q = INTERVIEW_BY_ID.get(a.questionId);
    if (!q) continue;
    const entry = byTopic.get(q.topic) || { topic: q.topic, total: 0, count: 0, conceptSlug: q.conceptSlug, worst: 6 };
    entry.total += a.selfRating;
    entry.count += 1;
    if (a.selfRating < entry.worst) { entry.worst = a.selfRating; entry.conceptSlug = q.conceptSlug; }
    byTopic.set(q.topic, entry);
  }
  return [...byTopic.values()]
    .map((e) => ({
      topic: e.topic,
      avgRating: Math.round((e.total / e.count) * 100) / 100,
      conceptSlug: e.conceptSlug,
    }))
    .filter((e) => e.avgRating <= 3)
    .sort((a, b) => a.avgRating - b.avgRating);
}
function interviewSessionPayload(session, { withAnswers = false } = {}) {
  const answeredIds = new Set((session.answers || []).map((a) => a.questionId));
  const payload = {
    id: session.id, topic: session.topic, level: session.level,
    status: session.status, createdAt: session.createdAt,
    completedAt: session.completedAt || null,
    score: session.score === undefined ? null : session.score,
    answeredCount: (session.answers || []).length,
    totalCount: (session.questionIds || []).length,
    weakTopics: weakTopicsFromAnswers(session.answers || []),
    questions: (session.questionIds || [])
      .map((id) => INTERVIEW_BY_ID.get(id)).filter(Boolean)
      .map((q) => ({
        id: q.id, topic: q.topic, level: q.level, question: q.question,
        conceptSlug: q.conceptSlug, answered: answeredIds.has(q.id),
      })),
  };
  if (withAnswers) {
    payload.answers = (session.answers || []).map((a) => ({
      questionId: a.questionId, answer: a.answer,
      selfRating: a.selfRating, answeredAt: a.answeredAt,
    }));
  }
  return payload;
}

// -- Assessments & certificates ---------------------------------------------------
const ASSESSMENT_LEVELS = [0, 1, 2, 3, 4, 5];
const skillNameForLevel = (level) =>
  `Level ${level} · ${(LEVEL_TITLES[level] || `Level ${level}`).split(" — ")[0]}`;
function cooldownUntilFor(user, level) {
  const stored = (user.assessmentCooldowns || {})[level];
  if (stored && new Date(stored).getTime() > Date.now()) return stored;
  // Also derive from the last failed attempt, so cooldowns survive even if
  // the user record was written by an older phase.
  const lastFailed = db.assessments
    .filter((a) => a.userId === user.id && a.level === level && a.status === "failed")
    .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)))[0];
  if (lastFailed && lastFailed.cooldownUntil &&
      new Date(lastFailed.cooldownUntil).getTime() > Date.now()) {
    return lastFailed.cooldownUntil;
  }
  return null;
}
function publicCertificate(cert) {
  return {
    id: cert.id, code: cert.code, skillName: cert.skillName,
    score: cert.score, level: cert.level, issuedAt: cert.issuedAt,
    projectTitle: cert.projectTitle || "",
    projectLiveUrl: cert.projectLiveUrl || "",
    projectGithubUrl: cert.projectGithubUrl || "",
    verifyUrl: `/verify/${cert.code}`,
  };
}
function newCertificateCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const chunk = () => Array.from({ length: 4 },
    () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  let code = `KV-${chunk()}-${chunk()}`;
  while (db.certificates.some((c) => c.code === code)) code = `KV-${chunk()}-${chunk()}`;
  return code;
}
const isHttpUrl = (v) => {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch { return false; }
};


// ---- Phase 5: Technology tracks, exams, cheat sheets, projects, doubts ------
// Content is DB-backed (techTracks/techTopics/techProjects collections) and
// edited by admins/moderators in the panel; the HTML seed only fills empty
// collections on first boot/upgrade and never overwrites panel edits.
// Learner flow per topic: Video -> Practice -> Exam -> Cheat Sheet -> Revision.
const TECH_EXAM_PASS_DEFAULT = 70;
const TECH_EXAM_COOLDOWN_MS = 15 * 60 * 1000; // learner-friendly retry wait
const TECH_EXAM_XP = 50;
const TECH_REVISION_DAYS = [1, 3, 7, 30];

function makeRateLimit({ windowMs = 15 * 60 * 1000, max = 60, message } = {}) {
  const hits = new Map(); // key -> { count, resetAt }
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 2000) {
      for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
    }
    const key = req.user ? `u:${req.user.id}` : `ip:${req.ip || req.socket?.remoteAddress || "unknown"}`;
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    res.set({
      "RateLimit-Limit": String(max),
      "RateLimit-Remaining": String(Math.max(0, max - entry.count)),
      "RateLimit-Reset": String(Math.ceil((entry.resetAt - now) / 1000)),
    });
    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({
        error: message || "Too many requests. Please wait a few minutes and try again.",
      });
    }
    next();
  };
}
const examRateLimit = makeRateLimit({ max: 60, message: "Too many exam requests. Please wait a few minutes and try again." });
const cheatSheetRateLimit = makeRateLimit({ max: 60, message: "Too many cheat-sheet requests. Please wait a few minutes and try again." });
const cheatSheetTokenRateLimit = makeRateLimit({ max: 30, message: "Too many cheat-sheet downloads requested. Please wait a few minutes and try again." });
const doubtRateLimit = makeRateLimit({ max: 30, message: "Too many doubts posted. Please wait a few minutes and try again." });
const noStore = (res) => res.set("Cache-Control", "no-store");

async function addAudit(req, user, action, topicSlug = null) {
  const entry = {
    id: `au_${randomUUID()}`,
    userId: user ? user.id : null,
    userName: user ? user.name : "",
    email: user ? user.email : "",
    action, topicSlug: topicSlug || null,
    ip: (req && (req.ip || req.socket?.remoteAddress)) || "",
    createdAt: new Date().toISOString(),
  };
  db.auditLog.push(entry);
  if (db.auditLog.length > 1000) db.auditLog.splice(0, db.auditLog.length - 1000);
  await persist("auditLog", entry);
  return entry;
}

// -- Content lookups -----------------------------------------------------------
const techTracksSorted = () =>
  [...db.techTracks].sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
const techTopicBySlug = (slug) => db.techTopics.find((t) => t.slug === slug) || null;
const topicsOfTrack = (trackSlug, { publishedOnly = false } = {}) =>
  db.techTopics
    .filter((t) => t.trackSlug === trackSlug && (!publishedOnly || t.status === "published"))
    .sort((a, b) => (a.order || 0) - (b.order || 0) || a.title.localeCompare(b.title));
// Lesson video variants: language (en/bn) x voice (man/woman). Each URL is
// either a YouTube link (unlisted upload) or a direct https .mp4/.webm file.
// Legacy single videoUrl keeps working as a fallback for older topics.
const VIDEO_VARIANT_KEYS = ["enMan", "enWoman", "bnMan", "bnWoman"];
function directVideoUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return ""; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  return /\.(mp4|webm|m4v)$/i.test(url.pathname) ? raw : "";
}
function videoVariant(url) {
  const cleanUrl = typeof url === "string" ? url.trim() : "";
  if (!cleanUrl) return { url: "", youtubeId: "", kind: "" };
  const youtubeId = parseYouTubeUrl(cleanUrl) || "";
  if (youtubeId) return { url: cleanUrl, youtubeId, kind: "youtube" };
  if (directVideoUrl(cleanUrl)) return { url: cleanUrl, youtubeId: "", kind: "file" };
  return { url: cleanUrl, youtubeId: "", kind: "invalid" };
}
function videosOf(topic) {
  const stored = topic.videos && typeof topic.videos === "object" ? topic.videos : {};
  const out = {};
  for (const key of VIDEO_VARIANT_KEYS) out[key] = videoVariant(stored[key]);
  return out;
}
const captionsOf = (topic) => ({
  en: typeof topic.captions?.en === "string" ? topic.captions.en : "",
  bn: typeof topic.captions?.bn === "string" ? topic.captions.bn : "",
});
const videoOf = (topic) => {
  const variants = videosOf(topic);
  const legacy = videoVariant(topic.videoUrl);
  const first = VIDEO_VARIANT_KEYS.map((k) => variants[k]).find((v) => v.kind && v.kind !== "invalid")
    || (legacy.kind && legacy.kind !== "invalid" ? legacy : null);
  return {
    hasVideo: Boolean(first),
    youtubeId: first && first.kind === "youtube" ? first.youtubeId : "",
    variants,
  };
};

function techProgressEntry(user, slug, create = false) {
  if (!user) return null;
  user.techProgress = user.techProgress || {};
  if (!user.techProgress[slug] && create) {
    user.techProgress[slug] = {
      watchedPercent: 0, videoCompleted: false, practiceDone: {},
      examPassed: false, bestScore: null, attempts: 0,
      cooldownUntil: null, passedAt: null, xpAwarded: false,
    };
  }
  return user.techProgress[slug] || null;
}
const practiceTasksOf = (topic) => (Array.isArray(topic.practiceTasks) ? topic.practiceTasks : []);
function practiceState(user, topic) {
  const tasks = practiceTasksOf(topic);
  const entry = user ? techProgressEntry(user, topic.slug) : null;
  const done = (entry && entry.practiceDone) || {};
  const doneCount = tasks.filter((t) => done[t.id]).length;
  return {
    practiceDone: done, practiceTotal: tasks.length,
    practiceDoneCount: doneCount,
    practiceCompleted: tasks.length === 0 || doneCount >= tasks.length,
  };
}
// Sequential unlock over PUBLISHED topics: first is current, each next
// unlocks when the previous is passed. Passed stays passed.
function techStatusFor(user, publishedTopics, index) {
  const entry = user ? techProgressEntry(user, publishedTopics[index].slug) : null;
  if (entry && entry.examPassed) return "passed";
  if (isStaff(user)) return "current";
  if (index === 0) return "current";
  const prev = user ? techProgressEntry(user, publishedTopics[index - 1].slug) : null;
  return prev && prev.examPassed ? "current" : "locked";
}
function techProgressPayload(user, topic, status) {
  const entry = user ? techProgressEntry(user, topic.slug) : null;
  const practice = practiceState(user, topic);
  const cooldownUntil = !isStaff(user) && entry && entry.cooldownUntil &&
    new Date(entry.cooldownUntil).getTime() > Date.now() ? entry.cooldownUntil : null;
  return {
    status,
    watchedPercent: entry ? entry.watchedPercent || 0 : 0,
    videoCompleted: Boolean(entry && entry.videoCompleted),
    practiceDone: practice.practiceDone,
    practiceTotal: practice.practiceTotal,
    practiceDoneCount: practice.practiceDoneCount,
    practiceCompleted: practice.practiceCompleted,
    examPassed: Boolean(entry && entry.examPassed),
    bestScore: entry && entry.bestScore !== undefined ? entry.bestScore : null,
    attempts: entry ? entry.attempts || 0 : 0,
    cooldownUntil,
    cheatSheetUnlocked: isStaff(user) || Boolean(entry && entry.examPassed),
    staffUnlimited: isStaff(user),
    passedAt: entry ? entry.passedAt || null : null,
  };
}
// Resolve a learner topic request: 404 unknown, 403 draft or locked.
function resolveLearnerTopic(req, res) {
  const trackSlug = clean(req.params.trackSlug || "html", 60).toLowerCase();
  const slug = clean(req.params.slug, 120).toLowerCase();
  const topic = techTopicBySlug(slug);
  if (!topic || topic.trackSlug !== trackSlug) {
    res.status(404).json({ error: "Topic not found" });
    return null;
  }
  if (topic.status !== "published" && !isStaff(req.user)) {
    res.status(403).json({ error: "This topic is not published yet" });
    return null;
  }
  const published = topicsOfTrack(trackSlug, { publishedOnly: true });
  const index = published.findIndex((t) => t.slug === slug);
  const entry = techProgressEntry(req.user, topic.slug);
  const status = entry && entry.examPassed ? "passed"
    : index >= 0 ? techStatusFor(req.user, published, index) : "current";
  if (status === "locked") {
    res.status(403).json({
      error: "This topic is locked. Pass the previous topic first.",
      status: "locked",
    });
    return null;
  }
  const track = db.techTracks.find((t) => t.slug === trackSlug);
  if (!requireSelectionAccess(req, res, "technology", trackSlug,
      track ? `${track.name} Track` : "this technology")) return null;
  return { topic, published, index, status, trackSlug };
}

// -- Mistakes from wrong exam/revision answers (existing notebook) ------------
async function saveTechMistakes(user, topic, wrongResults) {
  for (const r of wrongResults) {
    const exists = db.mistakes.some(
      (m) => m.userId === user.id && m.question === r.q && !m.mastered);
    if (exists) continue;
    const mistakeObj = {
      id: `mk_${randomUUID()}`, userId: user.id,
      conceptSlug: topic.slug, conceptTitle: topic.title,
      question: r.q,
      chosen: r.chosenText || "",
      correctAnswer: r.answerText || "",
      explanation: r.explain || "",
      mastered: false, manual: false, createdAt: new Date().toISOString(),
    };
    db.mistakes.unshift(mistakeObj);
    await persist("mistakes", mistakeObj);
  }
}
function weakAreasFrom(wrongResults) {
  const byTag = new Map();
  for (const r of wrongResults) {
    const tag = r.topicTag || "General";
    const entry = byTag.get(tag) || { tag, count: 0, videoTimestampSec: r.videoTimestampSec || 0 };
    entry.count += 1;
    if (!entry.videoTimestampSec && r.videoTimestampSec) entry.videoTimestampSec = r.videoTimestampSec;
    byTag.set(tag, entry);
  }
  return [...byTag.values()].sort((a, b) => b.count - a.count);
}

// -- Revision scheduling --------------------------------------------------------
function scheduleTechRevision(user, topicSlug) {
  user.techRevisions = user.techRevisions || [];
  if (user.techRevisions.some((r) => r.topicSlug === topicSlug)) return null;
  const revision = {
    topicSlug, stage: 1,
    dueAt: new Date(Date.now() + TECH_REVISION_DAYS[0] * 86400e3).toISOString(),
    lastResult: null,
  };
  user.techRevisions.push(revision);
  return revision;
}

// -- Certificate: all published topics passed AND (if a published final
// project exists) that project approved. Issued once, verify page reuses it. --
async function maybeIssueTechCertificate(user, trackSlug) {
  const track = db.techTracks.find((t) => t.slug === trackSlug);
  const skillName = `${track ? track.name : trackSlug.toUpperCase()} — Complete Track`;
  const existing = db.certificates.find(
    (c) => c.userId === user.id && c.skillName === skillName);
  if (existing) return existing;
  const published = topicsOfTrack(trackSlug, { publishedOnly: true });
  if (!published.length) return null;
  const allPassed = published.every((t) => {
    const entry = techProgressEntry(user, t.slug);
    return entry && entry.examPassed;
  });
  if (!allPassed) return null;
  const finalProject = db.techProjects.find(
    (p) => p.trackSlug === trackSlug && p.kind === "final" && p.status === "published");
  if (finalProject) {
    const approved = db.techProjectSubmissions.some(
      (s) => s.userId === user.id && s.projectId === finalProject.id && s.state === "approved");
    if (!approved) return null;
  }
  const scores = published.map((t) => techProgressEntry(user, t.slug)?.bestScore || 0);
  const score = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const certObj = {
    id: `cert_${randomUUID()}`, code: newCertificateCode(),
    userId: user.id, skillName, score, level: 1,
    issuedAt: new Date().toISOString(),
    projectTitle: finalProject ? finalProject.title : "",
    projectLiveUrl: "", projectGithubUrl: "",
  };
  db.certificates.unshift(certObj);
  await persist("certificates", certObj);
  user.verifiedSkills = user.verifiedSkills || [];
  const idx = user.verifiedSkills.findIndex((s) => s.name === skillName);
  const record = {
    name: skillName, score, conceptSlug: null, verified: true,
    verifiedAt: certObj.issuedAt, certificateCode: certObj.code,
  };
  if (idx >= 0) user.verifiedSkills[idx] = record;
  else user.verifiedSkills.push(record);
  await notify(user.id, null, "certificate",
    `You completed the ${skillName} — certificate ${certObj.code} is ready to share 🎉`);
  return certObj;
}

// -- Cheat-sheet verify code (deterministic per learner+topic) -----------------
function cheatSheetVerifyCode(user, topic) {
  const digest = createHmac("sha256", CONTENT_TOKEN_SECRET)
    .update(`cheatsheet:${user.id}:${topic.slug}`).digest("hex").toUpperCase();
  return `KV-CS-${digest.slice(0, 4)}-${digest.slice(4, 8)}`;
}

// -- Hand-rolled watermarked PDF (no dependencies) ------------------------------
const pdfEscape = (text) => String(text || "")
  .replace(/[^\x20-\x7E]/g, "-")
  .replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
function wrapPdfLine(text, maxChars) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let line = "";
  for (const word of words) {
    if (word.length > maxChars) {
      if (line) { lines.push(line); line = ""; }
      for (let i = 0; i < word.length; i += maxChars) lines.push(word.slice(i, i + maxChars));
      continue;
    }
    if (line && line.length + 1 + word.length > maxChars) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}
function buildCheatSheetPdf({ topic, user, verifyCode, dateStr }) {
  const sheet = topic.cheatSheet || { sections: [], code: "" };
  const rows = []; // { text, size, bold, gap }
  rows.push({ text: `${topic.title} - Cheat Sheet`, size: 18, bold: true, gap: 10 });
  rows.push({ text: `${CONFIG.name}  |  ${topic.moduleTitle || ""}  |  Issued to ${user.name} <${user.email}>`, size: 9, gap: 4 });
  rows.push({ text: `Verify code: ${verifyCode}   Date: ${dateStr}`, size: 9, gap: 14 });
  for (const section of sheet.sections || []) {
    rows.push({ text: section.heading || "Notes", size: 13, bold: true, gap: 6 });
    for (const item of section.items || []) {
      for (const line of wrapPdfLine(`- ${item}`, 92)) rows.push({ text: line, size: 10.5, gap: 3 });
    }
    rows.push({ text: "", size: 6, gap: 6 });
  }
  if (sheet.code) {
    rows.push({ text: "Code", size: 13, bold: true, gap: 6 });
    for (const raw of String(sheet.code).split("\n")) {
      for (const line of wrapPdfLine(raw || " ", 88)) rows.push({ text: line, size: 9.5, mono: true, gap: 2.5 });
    }
  }
  rows.push({ text: "", size: 6, gap: 10 });
  rows.push({ text: `Personal cheat sheet for ${user.name} (${user.email}). Please do not redistribute.`, size: 9, gap: 0 });

  // Paginate: A4-ish 595x842, margins 48, body from y=790 down to y=64.
  const pages = [];
  let page = [];
  let y = 790;
  for (const row of rows) {
    const height = row.size + row.gap;
    if (y - height < 64 && page.length) { pages.push(page); page = []; y = 790; }
    y -= height;
    page.push({ ...row, y });
  }
  if (page.length || !pages.length) pages.push(page);

  const watermark = `${user.name}  ${user.email}  ${dateStr}`;
  const objects = [];
  const addObject = (body) => { objects.push(body); return objects.length; }; // 1-based
  const fontRegular = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBold = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const fontMono = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  const pageObjectIds = [];
  const contentObjectIds = [];
  pages.forEach((pageRows, pageIndex) => {
    const lines = [];
    // Repeated light-gray diagonal watermark.
    lines.push("q 0.88 g");
    for (const wy of [140, 330, 520, 700]) {
      lines.push(`BT /F2 15 Tf 0.866 0.5 -0.5 0.866 60 ${wy} Tm (${pdfEscape(watermark)}) Tj ET`);
    }
    lines.push("Q");
    for (const row of pageRows) {
      if (!row.text) continue;
      const font = row.mono ? "F3" : row.bold ? "F2" : "F1";
      lines.push(`BT /${font} ${row.size} Tf 0.08 0.12 0.23 rg 48 ${row.y.toFixed(1)} Td (${pdfEscape(row.text)}) Tj ET`);
    }
    lines.push(`BT /F1 8 Tf 0.45 g 48 36 Td (${pdfEscape(`${CONFIG.name} cheat sheet - ${topic.title} - ${verifyCode} - page ${pageIndex + 1} of ${pages.length}`)}) Tj ET`);
    const stream = lines.join("\n");
    contentObjectIds.push(addObject(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`));
    pageObjectIds.push(null); // filled after Pages object id is known
  });
  const pagesId = objects.length + pageObjectIds.length + 1;
  pages.forEach((_rows, i) => {
    pageObjectIds[i] = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R /F3 ${fontMono} 0 R >> >> ` +
      `/Contents ${contentObjectIds[i]} 0 R >>`);
  });
  const pagesObjectId = addObject(
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  const catalogId = addObject(`<< /Type /Catalog /Pages ${pagesObjectId} 0 R >>`);

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

// -- Panel content sanitising/validation ----------------------------------------
const clampInt = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
function sanitizeExamQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 50).map((item) => ({
    q: clean(item?.q, 1000),
    options: (Array.isArray(item?.options) ? item.options : [])
      .slice(0, 6).map((o) => clean(o, 500)),
    answer: Number.isInteger(item?.answer) ? item.answer : -1,
    explain: clean(item?.explain, 2000),
    topicTag: clean(item?.topicTag, 80),
    videoTimestampSec: clampInt(item?.videoTimestampSec, 0, 86400, 0),
  }));
}
function sanitizePracticeTasks(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).map((item, i) => ({
    id: clean(item?.id, 80) || `pt_${randomUUID().slice(0, 8)}_${i}`,
    type: item?.type === "bug" ? "bug" : "code",
    title: clean(item?.title, 160) || "Practice task",
    prompt: clean(item?.prompt, 2000),
    starterCode: typeof item?.starterCode === "string" ? item.starterCode.slice(0, 8000) : "",
    checkContains: (Array.isArray(item?.checkContains) ? item.checkContains : [])
      .slice(0, 20).map((s) => clean(s, 200)).filter(Boolean),
    hint: clean(item?.hint, 1000),
  }));
}
function sanitizeCheatSheet(raw) {
  const sections = (Array.isArray(raw?.sections) ? raw.sections : []).slice(0, 20).map((s) => ({
    heading: clean(s?.heading, 200),
    items: (Array.isArray(s?.items) ? s.items : []).slice(0, 30)
      .map((item) => clean(item, 500)).filter(Boolean),
  }));
  return { sections, code: typeof raw?.code === "string" ? raw.code.slice(0, 8000) : "" };
}
// Merge panel input into a topic document (partial updates supported).
function applyTopicInput(topic, body) {
  if (body.trackSlug !== undefined) topic.trackSlug = clean(body.trackSlug, 60).toLowerCase();
  if (body.title !== undefined) topic.title = clean(body.title, 160);
  if (body.summary !== undefined) topic.summary = clean(body.summary, 500);
  const moduleTitle = body.moduleTitle !== undefined ? body.moduleTitle : body.module;
  if (moduleTitle !== undefined) topic.moduleTitle = clean(moduleTitle, 120);
  if (body.order !== undefined) topic.order = clampInt(body.order, 0, 10000, topic.order || 0);
  if (body.minutes !== undefined) topic.minutes = clampInt(body.minutes, 1, 600, 10);
  if (body.status !== undefined) topic.status = body.status === "published" ? "published" : "draft";
  if (body.lesson && typeof body.lesson === "object") {
    topic.lesson = topic.lesson || { what: "", why: "", how: "", codeExample: "" };
    for (const key of ["what", "why", "how"]) {
      if (body.lesson[key] !== undefined) topic.lesson[key] = clean(body.lesson[key], 5000);
    }
    if (body.lesson.codeExample !== undefined) {
      topic.lesson.codeExample = typeof body.lesson.codeExample === "string"
        ? body.lesson.codeExample.slice(0, 8000) : "";
    }
  }
  if (body.practice !== undefined) {
    topic.practice = body.practice && typeof body.practice === "object"
      ? {
          prompt: clean(body.practice.prompt, 2000),
          starterCode: typeof body.practice.starterCode === "string"
            ? body.practice.starterCode.slice(0, 8000) : "",
        }
      : null;
  }
  if (body.practiceTasks !== undefined) topic.practiceTasks = sanitizePracticeTasks(body.practiceTasks);
  if (body.videoUrl !== undefined) topic.videoUrl = clean(body.videoUrl, 500);
  // 4 lesson variants + caption text (SRT/VTT paste) + narration scripts.
  // Flat aliases (videoUrlBnWoman etc.) are accepted for simple importers.
  const flatVideo = { enMan: body.videoUrlEnMan, enWoman: body.videoUrlEnWoman,
    bnMan: body.videoUrlBnMan, bnWoman: body.videoUrlBnWoman };
  if ((body.videos && typeof body.videos === "object") ||
      Object.values(flatVideo).some((v) => v !== undefined)) {
    topic.videos = topic.videos && typeof topic.videos === "object"
      ? { ...topic.videos } : { enMan: "", enWoman: "", bnMan: "", bnWoman: "" };
    for (const key of VIDEO_VARIANT_KEYS) {
      const value = body.videos?.[key] !== undefined ? body.videos[key] : flatVideo[key];
      // Import objects may carry { url } instead of a bare string.
      const raw = value && typeof value === "object" ? value.url : value;
      if (raw !== undefined) topic.videos[key] = clean(raw, 500);
    }
  }
  if (body.captions && typeof body.captions === "object") {
    topic.captions = { ...captionsOf(topic) };
    for (const lang of ["en", "bn"]) {
      if (body.captions[lang] !== undefined) {
        topic.captions[lang] = typeof body.captions[lang] === "string"
          ? body.captions[lang].replace(/\r\n/g, "\n").slice(0, 60000) : "";
      }
    }
  }
  if (body.scripts && typeof body.scripts === "object") {
    topic.scripts = {
      en: typeof topic.scripts?.en === "string" ? topic.scripts.en : "",
      bn: typeof topic.scripts?.bn === "string" ? topic.scripts.bn : "",
    };
    for (const lang of ["en", "bn"]) {
      if (body.scripts[lang] !== undefined) {
        topic.scripts[lang] = typeof body.scripts[lang] === "string"
          ? body.scripts[lang].slice(0, 30000) : "";
      }
    }
  }
  if (body.videoDurationSec !== undefined) {
    topic.videoDurationSec = clampInt(body.videoDurationSec, 0, 86400, 0);
  }
  if (body.exam && typeof body.exam === "object") {
    topic.exam = topic.exam || { passMark: TECH_EXAM_PASS_DEFAULT, durationSec: 600, questions: [] };
    if (body.exam.passMark !== undefined) {
      topic.exam.passMark = clampInt(body.exam.passMark, 1, 100, TECH_EXAM_PASS_DEFAULT);
    }
    if (body.exam.durationSec !== undefined) {
      topic.exam.durationSec = clampInt(body.exam.durationSec, 60, 7200, 600);
    }
    if (body.exam.questions !== undefined) {
      topic.exam.questions = sanitizeExamQuestions(body.exam.questions);
    }
  }
  if (body.cheatSheet !== undefined) topic.cheatSheet = sanitizeCheatSheet(body.cheatSheet);
  return topic;
}
// Returns an error string, or null when the topic may be saved as-is.
// Drafts may be incomplete; publishing is strict.
function validateTopicForSave(topic) {
  if (!db.techTracks.some((t) => t.slug === topic.trackSlug)) {
    return `Unknown track: ${topic.trackSlug || "(empty)"}`;
  }
  if (topic.videoUrl && videoVariant(topic.videoUrl).kind === "invalid") {
    return "videoUrl must be a YouTube URL, a direct https .mp4/.webm URL, or empty";
  }
  for (const key of VIDEO_VARIANT_KEYS) {
    const variant = videosOf(topic)[key];
    if (variant.url && variant.kind === "invalid") {
      return `videos.${key} must be a YouTube URL, a direct https .mp4/.webm URL, or empty`;
    }
  }
  for (const lang of ["en", "bn"]) {
    const text = captionsOf(topic)[lang].trim();
    if (text && !text.includes("-->")) {
      return `captions.${lang} must be SRT or WebVTT text (with --> time lines), or empty`;
    }
  }
  if (topic.status !== "published") return null;
  if (!topic.title) return "A title is required to publish";
  if (!topic.lesson?.what) return "lesson.what is required to publish";
  const questions = topic.exam?.questions || [];
  if (questions.length < 3) return "At least 3 exam questions are required to publish";
  for (const [i, q] of questions.entries()) {
    if (!q.q) return `Exam question ${i + 1} needs question text`;
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6 ||
        q.options.some((o) => !o)) {
      return `Exam question ${i + 1} needs 2-6 non-empty options`;
    }
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) {
      return `Exam question ${i + 1} needs a valid answer index`;
    }
  }
  const sections = topic.cheatSheet?.sections || [];
  if (!sections.some((s) => s.heading && (s.items || []).length)) {
    return "A cheat sheet with at least one section and items is required to publish";
  }
  return null;
}
const publicPracticeTask = (task) => ({
  id: task.id, type: task.type, title: task.title, prompt: task.prompt,
  starterCode: task.starterCode || "", hint: task.hint || "",
});
const publicProject = (project, user) => {
  const mine = user
    ? db.techProjectSubmissions
        .filter((s) => s.projectId === project.id && s.userId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null
    : null;
  return {
    id: project.id, trackSlug: project.trackSlug,
    moduleTitle: project.moduleTitle || null, kind: project.kind,
    title: project.title, brief: project.brief || "",
    requirements: project.requirements || [], status: project.status,
    mySubmission: mine ? {
      id: mine.id, liveUrl: mine.liveUrl, githubUrl: mine.githubUrl,
      note: mine.note || "", state: mine.state,
      feedback: mine.feedback || "", createdAt: mine.createdAt,
      reviewedAt: mine.reviewedAt || null,
    } : null,
  };
};
const publicDoubt = (doubt, { withUser = false } = {}) => {
  const author = byId(db.users, doubt.userId);
  return {
    id: doubt.id, trackSlug: doubt.trackSlug, topicSlug: doubt.topicSlug,
    question: doubt.question, timestampSec: doubt.timestampSec || 0,
    status: doubt.status, answer: doubt.answer || "",
    answeredBy: doubt.answeredByName || "", answeredAt: doubt.answeredAt || null,
    createdAt: doubt.createdAt,
    ...(withUser ? {
      user: author ? { id: author.id, name: author.name, username: author.username, email: author.email } : null,
    } : {}),
  };
};

// ----------------------------------------------------------------------------
// 6. ROUTES
// ----------------------------------------------------------------------------
const healthHandler = (_req, res) => {
  res.json({ ok: true, mode: MODE, name: CONFIG.name, tagline: CONFIG.tagline, phase: 5, push: PUSH_ENABLED });
};
app.get("/health", healthHandler); // host health checks (Render healthCheckPath)
app.get("/api/health", healthHandler);

// ---- Auth -------------------------------------------------------------------
const AVATAR_COLORS = ["#0ea5a4", "#2563eb", "#e11d63", "#d97706", "#7c3aed", "#059669", "#dc2626", "#0891b2"];

app.post("/api/auth/register", authRateLimit, wrap(async (req, res) => {
  const name = clean(req.body?.name, 80);
  const username = clean(req.body?.username, 24).toLowerCase();
  const email = clean(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!name) return res.status(400).json({ error: "Name is required" });
  if (!isUsername(username)) return res.status(400).json({ error: "Username must be 3-24 characters: lowercase letters, numbers or underscore" });
  if (!isEmail(email)) return res.status(400).json({ error: "A valid email is required" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  if (db.users.some((u) => u.email === email)) return res.status(409).json({ error: "An account with this email already exists" });
  if (userByUsername(username)) return res.status(409).json({ error: "That username is taken" });

  const track = TRACKS.includes(clean(req.body?.track, 40)) ? clean(req.body.track, 40) : TRACK_WEB;
  const user = {
    id: `u_${randomUUID()}`, name, username, email,
    passwordHash: await bcrypt.hash(password, 10), role: "learner",
    headline: "New learner", targetRole: "", bio: "", location: "",
    avatarColor: AVATAR_COLORS[username.length % AVATAR_COLORS.length],
    verified: false, xp: 0, streak: 0, joinedAt: new Date().toISOString(),
    following: [], savedPostIds: [], progress: {}, verifiedSkills: [], projects: [],
    track, endorsements: [], revisions: [], missions: {},
    activity: { [dateKey()]: 1 }, challengeJoined: false,
    reelQuizDone: [], assessmentCooldowns: {}, xpLog: {}, pushSubscriptions: [],
    techProgress: {}, techRevisions: [], sessions: [], enrollments: [],
  };
  db.users.push(user);
  await issueAuth(req, res, user, 201);
}));

app.post("/api/auth/login", authRateLimit, wrap(async (req, res) => {
  const email = clean(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });
  const user = db.users.find((u) => u.email === email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  await issueAuth(req, res, user);
}));

app.post("/api/auth/demo", authRateLimit, wrap(async (req, res) => {
  const user = db.users.find((u) => u.email === CONFIG.demoEmail);
  if (!user) return res.status(404).json({ error: "Demo account is not available" });
  await issueAuth(req, res, user);
}));

// ---- Password reset (Review 2) ------------------------------------------------
// No SMTP is configured yet, so there is no email delivery: the raw token is
// returned as demoResetToken ONLY in demo mode (no MONGODB_URI) or when
// EXPOSE_RESET_TOKEN=true is set explicitly (local testing). In a real
// deploy (Mongo + production) the token is never exposed in the response —
// wire an email provider here and send the reset link instead. Only the
// SHA-256 hash + 1h expiry are stored on the user, never the raw token.
const hashResetToken = (token) => createHash("sha256").update(token).digest("hex");
const exposeResetToken = () =>
  process.env.EXPOSE_RESET_TOKEN === "true" || !MONGODB_URI;

app.post("/api/auth/forgot-password", authRateLimit, wrap(async (req, res) => {
  const email = clean(req.body?.email, 120).toLowerCase();
  const user = email ? db.users.find((u) => u.email === email) : null;
  let demoResetToken;
  if (user) {
    const token = randomBytes(32).toString("hex");
    user.passwordResetTokenHash = hashResetToken(token);
    user.passwordResetExpiresAt = new Date(Date.now() + 3600e3).toISOString();
    await persist("users", user);
    if (exposeResetToken()) demoResetToken = token;
  }
  // Always the same generic 200 — never reveal whether the email exists.
  res.json({
    ok: true,
    message: "If an account exists for that email, a password reset link has been sent.",
    ...(demoResetToken ? { demoResetToken } : {}),
  });
}));

app.post("/api/auth/reset-password", authRateLimit, wrap(async (req, res) => {
  const token = clean(req.body?.token, 200);
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!token) return res.status(400).json({ error: "Reset token is required" });
  if (newPassword.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  const tokenHash = hashResetToken(token);
  const user = db.users.find((u) => u.passwordResetTokenHash === tokenHash);
  if (!user || !user.passwordResetExpiresAt ||
      new Date(user.passwordResetExpiresAt).getTime() <= Date.now()) {
    return res.status(400).json({
      error: "This reset link is invalid or has expired. Request a new one.",
    });
  }
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  delete user.passwordResetTokenHash;
  delete user.passwordResetExpiresAt;
  user.sessions = []; // revoke every device session after a reset
  await persist("users", user);
  res.json({ ok: true, message: "Password updated. Please log in with your new password." });
}));

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// ---- Phase 5: Device sessions ---------------------------------------------------
app.get("/api/auth/sessions", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    sessions: (req.user.sessions || []).map((s) => ({
      id: s.id, deviceName: s.deviceName || "Web browser",
      createdAt: s.createdAt, lastSeenAt: s.lastSeenAt,
      current: Boolean(req.sessionId && s.id === req.sessionId),
    })),
    deviceLimit: SESSION_DEVICE_LIMIT,
  });
});

app.delete("/api/auth/sessions/:id", requireAuth, wrap(async (req, res) => {
  const before = (req.user.sessions || []).length;
  req.user.sessions = (req.user.sessions || []).filter((s) => s.id !== req.params.id);
  if (req.user.sessions.length === before) {
    return res.status(404).json({ error: "Session not found" });
  }
  await persist("users", req.user);
  res.json({ ok: true });
}));

app.post("/api/auth/logout", requireAuth, wrap(async (req, res) => {
  if (req.sessionId) {
    req.user.sessions = (req.user.sessions || []).filter((s) => s.id !== req.sessionId);
    await persist("users", req.user);
  }
  res.json({ ok: true });
}));

app.post("/api/auth/logout-others", requireAuth, wrap(async (req, res) => {
  req.user.sessions = (req.user.sessions || [])
    .filter((s) => req.sessionId && s.id === req.sessionId);
  await persist("users", req.user);
  res.json({ ok: true, sessions: req.user.sessions.length });
}));

// ---- Users ------------------------------------------------------------------
app.patch("/api/users/me", requireAuth, wrap(async (req, res) => {
  const fields = { name: 80, headline: 140, targetRole: 100, bio: 500, location: 80 };
  for (const [key, max] of Object.entries(fields)) {
    if (req.body?.[key] !== undefined) {
      const value = clean(req.body[key], max);
      if (key === "name" && !value) return res.status(400).json({ error: "Name cannot be empty" });
      req.user[key] = value;
    }
  }
  if (req.body?.videoPreferences && typeof req.body.videoPreferences === "object") {
    const vp = req.body.videoPreferences;
    req.user.videoPreferences = {
      language: vp.language === "en" ? "en" : "bn",
      voice: vp.voice === "man" ? "man" : "woman",
      cc: vp.cc !== false,
    };
  }
  await persist("users", req.user);
  res.json({ user: publicUser(req.user) });
}));

app.get("/api/users/:username", optionalAuth, (req, res) => {
  const user = userByUsername(req.params.username);
  if (!user) return res.status(404).json({ error: "User not found" });
  const posts = db.posts
    .filter((p) => p.authorId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => publicPost(p, req.user));
  res.json({
    user: { ...publicUser(user, req.user), activity: activityArray(user) },
    posts,
    projects: user.projects || [],
    verifiedSkills: user.verifiedSkills || [],
    endorsements: user.endorsements || [],
    stats: {
      followers: followersOf(user.id),
      following: (user.following || []).length,
      xp: user.xp || 0,
      streak: user.streak || 0,
    },
    isFollowing: req.user ? (req.user.following || []).includes(user.id) : false,
  });
});

app.post("/api/users/:username/follow", requireAuth, wrap(async (req, res) => {
  const target = userByUsername(req.params.username);
  if (!target) return res.status(404).json({ error: "User not found" });
  if (target.id === req.user.id) return res.status(400).json({ error: "You cannot follow yourself" });
  req.user.following = req.user.following || [];
  const idx = req.user.following.indexOf(target.id);
  let following;
  if (idx >= 0) { req.user.following.splice(idx, 1); following = false; }
  else {
    req.user.following.push(target.id); following = true;
    await notify(target.id, req.user, "follow", `${req.user.name} started following you`);
  }
  await persist("users", req.user);
  res.json({ following, followers: followersOf(target.id) });
}));

// ---- Feed & posts -------------------------------------------------------------
app.get("/api/feed", optionalAuth, (req, res) => {
  const posts = [...db.posts]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => publicPost(p, req.user));
  const stories = [...db.users]
    .filter((u) => u.role !== "admin" && (u.streak || 0) > 0)
    .sort((a, b) => (b.streak || 0) - (a.streak || 0))
    .slice(0, 8)
    .map((u) => ({
      user: authorSummary(u), streak: u.streak || 0,
      label: `${u.streak}-day streak`,
    }));
  const { currentSlug, statusBySlug } = progressFor(req.user);
  const current = currentSlug ? CONCEPT_BY_SLUG.get(currentSlug) : null;
  const levelConcepts = current ? ORDERED_CONCEPTS.filter((c) => c.level === current.level) : [];
  const mission = current
    ? {
        title: `Today's mission: ${current.title}`,
        desc: current.summary, xp: current.xp,
        progress: levelConcepts.filter((c) => statusBySlug[c.slug] === "done").length,
        total: levelConcepts.length, conceptSlug: current.slug,
      }
    : { title: "Curriculum complete", desc: "You finished every concept. Time to build and mentor others.", xp: 0, progress: 6, total: 6, conceptSlug: null };
  const trendingLearners = [...db.users]
    .filter((u) => u.role !== "admin")
    .sort((a, b) => (b.xp || 0) - (a.xp || 0))
    .slice(0, 5)
    .map((u) => publicUser(u, req.user));
  res.json({ posts, stories, mission, trendingLearners, challenge: challengePayload(req.user) });
});

app.post("/api/posts", requireAuth, wrap(async (req, res) => {
  const type = clean(req.body?.type, 20);
  const title = clean(req.body?.title, 140);
  const body = clean(req.body?.body, 3000);
  const link = clean(req.body?.link, 500);
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags.map((t) => clean(String(t), 30).toLowerCase()).filter(Boolean).slice(0, 6)
    : [];
  if (!["project", "progress", "question"].includes(type)) {
    return res.status(400).json({ error: "Type must be project, progress or question" });
  }
  if (!title) return res.status(400).json({ error: "Title is required" });
  if (!body) return res.status(400).json({ error: "Body is required" });
  if (link && !/^https?:\/\//i.test(link)) return res.status(400).json({ error: "Link must start with http:// or https://" });
  const groupSlug = clean(req.body?.groupSlug, 60) || null;
  let group = null;
  if (groupSlug) {
    group = db.groups.find((g) => g.slug === groupSlug);
    if (!group) return res.status(404).json({ error: "Group not found" });
    // Posting to a group auto-joins it (contract: member or auto-join).
    group.memberIds = group.memberIds || [];
    if (!group.memberIds.includes(req.user.id)) {
      group.memberIds.push(req.user.id);
      await persist("groups", group);
    }
  }
  const post = {
    id: `p_${randomUUID()}`, authorId: req.user.id, type, title, body, tags, link,
    helpfulBy: [], inspiringBy: [], createdAt: new Date().toISOString(), groupSlug,
  };
  db.posts.unshift(post);
  await persist("posts", post);
  markMission(req.user, "community");
  recordActivity(req.user);
  await persist("users", req.user);
  res.status(201).json({ post: publicPost(post, req.user) });
}));

app.get("/api/posts/:id", optionalAuth, (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  res.json({ post: publicPost(post, req.user) });
});

app.post("/api/posts/:id/react", requireAuth, wrap(async (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  const kind = clean(req.body?.kind, 20);
  if (!["helpful", "inspiring"].includes(kind)) {
    return res.status(400).json({ error: "Kind must be helpful or inspiring" });
  }
  const list = kind === "helpful" ? (post.helpfulBy ||= []) : (post.inspiringBy ||= []);
  const idx = list.indexOf(req.user.id);
  if (idx >= 0) list.splice(idx, 1);
  else {
    list.push(req.user.id);
    await notify(post.authorId, req.user, "reaction",
      `${req.user.name} found your post ${kind}`);
  }
  await persist("posts", post);
  res.json({ post: publicPost(post, req.user) });
}));

app.post("/api/posts/:id/save", requireAuth, wrap(async (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  req.user.savedPostIds = req.user.savedPostIds || [];
  const idx = req.user.savedPostIds.indexOf(post.id);
  let saved;
  if (idx >= 0) { req.user.savedPostIds.splice(idx, 1); saved = false; }
  else { req.user.savedPostIds.push(post.id); saved = true; }
  await persist("users", req.user);
  res.json({ saved, post: publicPost(post, req.user) });
}));

app.get("/api/posts/:id/comments", optionalAuth, (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  const comments = db.comments
    .filter((c) => c.postId === post.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => publicComment(c, req.user));
  res.json({ comments });
});

app.post("/api/posts/:id/comments", requireAuth, wrap(async (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  const body = clean(req.body?.body, 1000);
  if (!body) return res.status(400).json({ error: "Comment body is required" });
  const comment = {
    id: `c_${randomUUID()}`, postId: post.id, authorId: req.user.id, body,
    createdAt: new Date().toISOString(),
  };
  db.comments.push(comment);
  await persist("comments", comment);
  await notify(post.authorId, req.user, "comment", `${req.user.name} commented on your post`);
  markMission(req.user, "community");
  recordActivity(req.user);
  await persist("users", req.user);
  res.status(201).json({ comment: publicComment(comment, req.user) });
}));

// Review 2: owner or staff (admin/moderator) can delete a post; its
// comments and saved references go with it.
app.delete("/api/posts/:id", requireAuth, wrap(async (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  if (post.authorId !== req.user.id && !isStaff(req.user)) {
    return res.status(403).json({ error: "You can only delete your own post" });
  }
  const deletedComments = await deletePostCascade(post);
  res.json({ ok: true, deletedComments });
}));

// Review 2: comment owner, post owner, or staff can delete a comment.
app.delete("/api/posts/:id/comments/:commentId", requireAuth, wrap(async (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  const comment = db.comments.find(
    (c) => c.id === req.params.commentId && c.postId === post.id);
  if (!comment) return res.status(404).json({ error: "Comment not found" });
  if (comment.authorId !== req.user.id && post.authorId !== req.user.id &&
      !isStaff(req.user)) {
    return res.status(403).json({ error: "You cannot delete this comment" });
  }
  db.comments = db.comments.filter((c) => c.id !== comment.id);
  await removeDoc("comments", comment.id);
  res.json({
    ok: true,
    commentCount: db.comments.filter((c) => c.postId === post.id).length,
  });
}));

// ---- Concepts / curriculum ----------------------------------------------------
// Phase 2: two tracks. `levels` keeps the Phase 1 shape (Full-Stack Web,
// now Levels 0–4); `tracks` groups every track; `concepts` is the flat list.
// Every concept summary carries track + level + status.
app.get("/api/concepts", optionalAuth, (req, res) => {
  const { statusBySlug, currentSlug } = progressFor(req.user);
  const done = req.user ? (req.user.progress || {}) : {};
  const summarize = (c) => ({
    slug: c.slug, title: c.title, summary: c.summary, minutes: c.minutes,
    xp: c.xp, topic: c.topic, track: c.track, level: c.level, order: c.order,
    status: statusBySlug[c.slug],
    score: done[c.slug] !== undefined ? done[c.slug] : null,
  });
  const levelsFor = (track) => {
    const levelNumbers = [...new Set(
      ORDERED_CONCEPTS.filter((c) => c.track === track).map((c) => c.level))].sort((a, b) => a - b);
    return levelNumbers.map((level) => ({
      level,
      title: (TRACK_LEVEL_TITLES[track] || {})[level] || `Level ${level}`,
      track,
      concepts: ORDERED_CONCEPTS
        .filter((c) => c.track === track && c.level === level)
        .map(summarize),
    }));
  };
  const summary = progressSummary(req.user);
  const current = currentSlug ? CONCEPT_BY_SLUG.get(currentSlug) : null;
  res.json({
    levels: levelsFor(TRACK_WEB),
    tracks: TRACKS.map((track) => ({
      track, key: courseKeyOf(track), levels: levelsFor(track),
      enrollment: req.user ? selectionFor(req.user, "course", courseKeyOf(track)) : null,
    })),
    enrollments: enrollmentPayload(req.user),
    concepts: ORDERED_CONCEPTS.map(summarize),
    progress: summary.progress,
    streak: summary.streak, xp: summary.xp, level: summary.level,
    continueConcept: current
      ? { slug: current.slug, title: current.title, level: current.level, track: current.track, minutes: current.minutes, xp: current.xp }
      : null,
  });
});

app.get("/api/concepts/:slug", optionalAuth, (req, res) => {
  const found = CONCEPT_BY_SLUG.get(req.params.slug);
  if (!found) return res.status(404).json({ error: "Concept not found" });
  if (!req.user) {
    return res.status(401).json({ error: "Please log in and start this course to open its lessons.", code: "LOGIN_REQUIRED" });
  }
  if (!requireSelectionAccess(req, res, "course", courseKeyOf(found.track), found.track)) return;
  const { statusBySlug } = progressFor(req.user);
  const next = nextConceptInTrack(found);
  res.json({ concept: found, status: statusBySlug[found.slug], nextSlug: next ? next.slug : null });
});

app.post("/api/concepts/:slug/complete", requireAuth, wrap(async (req, res) => {
  const found = CONCEPT_BY_SLUG.get(req.params.slug);
  if (!found) return res.status(404).json({ error: "Concept not found" });
  if (!requireSelectionAccess(req, res, "course", courseKeyOf(found.track), found.track)) return;
  const score = Number(req.body?.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return res.status(400).json({ error: "Score must be a number between 0 and 100" });
  }
  req.user.progress = req.user.progress || {};
  const alreadyDone = req.user.progress[found.slug] !== undefined;
  req.user.progress[found.slug] = Math.max(req.user.progress[found.slug] || 0, Math.round(score));
  if (!alreadyDone) {
    awardXp(req.user, found.xp);
    req.user.streak = (req.user.streak || 0) + 1;
    recordActivity(req.user);
  }
  // Phase 2: schedule spaced revision + auto-complete today's lesson mission.
  scheduleRevision(req.user, found.slug);
  markMission(req.user, "lesson");
  await persist("users", req.user);
  const summary = progressSummary(req.user);
  const next = nextConceptInTrack(found);
  res.json({
    progress: summary.progress, streak: summary.streak, xp: summary.xp,
    level: summary.level, nextSlug: next ? next.slug : null,
    unlocked: alreadyDone ? null : (next ? next.slug : null),
    enrollments: enrollmentPayload(req.user),
  });
}));

// ---- Explore ------------------------------------------------------------------
app.get("/api/explore", optionalAuth, (req, res) => {
  const q = clean(req.query.q, 100).toLowerCase();
  const topic = clean(req.query.topic, 60).toLowerCase();
  const matches = (...fields) => !q || fields.some((f) => String(f || "").toLowerCase().includes(q));

  const concepts = ORDERED_CONCEPTS
    .filter((c) => matches(c.title, c.summary, c.topic, c.slug))
    .filter((c) => !topic || c.topic.toLowerCase() === topic)
    .map((c) => ({
      slug: c.slug, title: c.title, summary: c.summary, level: c.level,
      minutes: c.minutes, xp: c.xp, topic: c.topic, track: c.track,
    }));
  const posts = [...db.posts]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((p) => matches(p.title, p.body, (p.tags || []).join(" ")))
    .filter((p) => !topic || (p.tags || []).some((t) => t.toLowerCase() === topic))
    .map((p) => publicPost(p, req.user));
  const learners = db.users
    .filter((u) => u.role !== "admin")
    .filter((u) => matches(u.name, u.username, u.headline, u.targetRole))
    .sort((a, b) => (b.xp || 0) - (a.xp || 0))
    .map((u) => publicUser(u, req.user));
  res.json({
    concepts, posts, learners,
    comparisons: COMPARISONS.map(({ slug, title, a, b, summary, tag }) =>
      ({ slug, title, a, b, summary, tag })),
    challenge: challengePayload(req.user),
  });
});

// ---- Notifications --------------------------------------------------------------
app.get("/api/notifications", requireAuth, wrap(async (req, res) => {
  // Phase 5: surface due technology revisions alongside notifications so the
  // client can badge them (push itself stays on the existing reminders flow).
  const techRevisionDueCount = (req.user.techRevisions || [])
    .filter((r) => new Date(r.dueAt).getTime() <= Date.now()).length;
  const due = dueRevisions(req.user);
  if (due.length) {
    const alreadyToday = db.notifications.some((n) =>
      n.userId === req.user.id && n.type === "revision" &&
      dateKey(new Date(n.createdAt)) === dateKey());
    if (!alreadyToday) {
      await notify(req.user.id, null, "revision",
        `You have ${due.length} revision${due.length === 1 ? "" : "s"} due today — a few minutes keeps concepts in memory`);
    }
  }
  const notifications = db.notifications
    .filter((n) => n.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((n) => ({
      id: n.id, type: n.type, text: n.text, read: Boolean(n.read),
      createdAt: n.createdAt,
      actor: n.actorId ? authorSummary(byId(db.users, n.actorId)) : null,
    }));
  if (techRevisionDueCount > 0) {
    const alreadyToday = db.notifications.some((n) =>
      n.userId === req.user.id && n.type === "tech-revision" &&
      dateKey(new Date(n.createdAt)) === dateKey());
    if (!alreadyToday) {
      await notify(req.user.id, null, "tech-revision",
        `You have ${techRevisionDueCount} topic revision${techRevisionDueCount === 1 ? "" : "s"} due — a 3-question review keeps it in memory`);
      const fresh = db.notifications
        .filter((n) => n.userId === req.user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((n) => ({
          id: n.id, type: n.type, text: n.text, read: Boolean(n.read),
          createdAt: n.createdAt,
          actor: n.actorId ? authorSummary(byId(db.users, n.actorId)) : null,
        }));
      return res.json({ notifications: fresh, techRevisionDueCount });
    }
  }
  res.json({ notifications, techRevisionDueCount });
}));

app.post("/api/notifications/read", requireAuth, wrap(async (req, res) => {
  for (const n of db.notifications) {
    if (n.userId === req.user.id && !n.read) {
      n.read = true;
      await persist("notifications", n);
    }
  }
  res.json({ ok: true });
}));

// ---- Phase 2: Stories ---------------------------------------------------------
app.get("/api/stories", optionalAuth, (req, res) => {
  const now = Date.now();
  const stories = db.stories
    .filter((st) => new Date(st.expiresAt).getTime() > now)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((st) => publicStory(st, req.user));
  res.json({ stories });
});

app.post("/api/stories", requireAuth, wrap(async (req, res) => {
  const text = clean(req.body?.text, 280);
  const bg = clean(req.body?.bg, 200) || "linear-gradient(135deg,#0ea5a4,#155e8a)";
  if (!text) return res.status(400).json({ error: "Story text is required" });
  const now = new Date();
  const storyObj = {
    id: `s_${randomUUID()}`, authorId: req.user.id, text, bg,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 3600e3).toISOString(),
    seenBy: [req.user.id],
  };
  db.stories.unshift(storyObj);
  await persist("stories", storyObj);
  recordActivity(req.user);
  await persist("users", req.user);
  res.status(201).json({ story: publicStory(storyObj, req.user) });
}));

app.post("/api/stories/:id/seen", requireAuth, wrap(async (req, res) => {
  const storyObj = byId(db.stories, req.params.id);
  if (!storyObj) return res.status(404).json({ error: "Story not found" });
  storyObj.seenBy = storyObj.seenBy || [];
  if (!storyObj.seenBy.includes(req.user.id)) {
    storyObj.seenBy.push(req.user.id);
    await persist("stories", storyObj);
  }
  res.json({ ok: true });
}));

// ---- Phase 2: Groups ------------------------------------------------------------
app.get("/api/groups", optionalAuth, (req, res) => {
  const groups = [...db.groups]
    .sort((a, b) => (b.memberIds || []).length - (a.memberIds || []).length)
    .map((g) => publicGroup(g, req.user));
  res.json({ groups });
});

app.post("/api/groups", requireAuth, wrap(async (req, res) => {
  const name = clean(req.body?.name, 80);
  const description = clean(req.body?.description, 500);
  const emoji = clean(req.body?.emoji, 8) || "💬";
  if (!name) return res.status(400).json({ error: "Group name is required" });
  let slug = slugify(name);
  if (db.groups.some((g) => g.slug === slug)) {
    let n = 2;
    while (db.groups.some((g) => g.slug === `${slug}-${n}`)) n += 1;
    slug = `${slug}-${n}`;
  }
  const track = TRACKS.includes(clean(req.body?.track, 40)) ? clean(req.body.track, 40) : (req.user.track || TRACK_WEB);
  const level = Number.isInteger(req.body?.level) ? req.body.level : null;
  const groupObj = {
    id: `g_${randomUUID()}`, slug, name, description, emoji, track, level,
    memberIds: [req.user.id], createdBy: req.user.id,
    createdAt: new Date().toISOString(),
  };
  db.groups.push(groupObj);
  await persist("groups", groupObj);
  res.status(201).json({ group: publicGroup(groupObj, req.user) });
}));

app.get("/api/groups/:slug", optionalAuth, (req, res) => {
  const groupObj = db.groups.find((g) => g.slug === req.params.slug);
  if (!groupObj) return res.status(404).json({ error: "Group not found" });
  const posts = db.posts
    .filter((p) => p.groupSlug === groupObj.slug)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => publicPost(p, req.user));
  res.json({ group: publicGroup(groupObj, req.user), posts });
});

app.post("/api/groups/:slug/join", requireAuth, wrap(async (req, res) => {
  const groupObj = db.groups.find((g) => g.slug === req.params.slug);
  if (!groupObj) return res.status(404).json({ error: "Group not found" });
  groupObj.memberIds = groupObj.memberIds || [];
  const idx = groupObj.memberIds.indexOf(req.user.id);
  let joined;
  if (idx >= 0) { groupObj.memberIds.splice(idx, 1); joined = false; }
  else { groupObj.memberIds.push(req.user.id); joined = true; }
  await persist("groups", groupObj);
  res.json({ joined, memberCount: groupObj.memberIds.length, group: publicGroup(groupObj, req.user) });
}));

// ---- Phase 2: Messages & study buddies -------------------------------------------
app.get("/api/conversations", requireAuth, (req, res) => {
  const byPartner = new Map();
  for (const m of db.messages) {
    if (m.fromId !== req.user.id && m.toId !== req.user.id) continue;
    const partnerId = m.fromId === req.user.id ? m.toId : m.fromId;
    const entry = byPartner.get(partnerId) || { partnerId, last: null, unread: 0 };
    if (!entry.last || m.createdAt > entry.last.createdAt) entry.last = m;
    if (m.toId === req.user.id && !m.read && !m.deleted) entry.unread += 1;
    byPartner.set(partnerId, entry);
  }
  const conversations = [...byPartner.values()]
    .filter((e) => byId(db.users, e.partnerId))
    .sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt))
    .map((e) => ({
      id: `conv_${e.partnerId}`,
      user: miniUser(byId(db.users, e.partnerId), req.user),
      lastMessage: e.last.deleted ? "Message deleted" : e.last.text,
      lastMessageDeleted: Boolean(e.last.deleted),
      unread: e.unread,
      updatedAt: e.last.createdAt,
    }));
  res.json({ conversations });
});

app.get("/api/conversations/:username", requireAuth, wrap(async (req, res) => {
  const partner = userByUsername(req.params.username);
  if (!partner) return res.status(404).json({ error: "User not found" });
  const thread = db.messages
    .filter((m) =>
      (m.fromId === req.user.id && m.toId === partner.id) ||
      (m.fromId === partner.id && m.toId === req.user.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const m of thread) {
    if (m.toId === req.user.id && !m.read) {
      m.read = true;
      await persist("messages", m);
    }
  }
  res.json({
    user: miniUser(partner, req.user),
    messages: thread.map((m) => ({
      id: m.id, fromMe: m.fromId === req.user.id,
      // Unsent messages stay as a tombstone so both sides see the removal.
      text: m.deleted ? "" : m.text, deleted: Boolean(m.deleted),
      createdAt: m.createdAt,
    })),
  });
}));

app.post("/api/conversations/:username", requireAuth, wrap(async (req, res) => {
  const partner = userByUsername(req.params.username);
  if (!partner) return res.status(404).json({ error: "User not found" });
  if (partner.id === req.user.id) return res.status(400).json({ error: "You cannot message yourself" });
  const text = clean(req.body?.text, 1000);
  if (!text) return res.status(400).json({ error: "Message text is required" });
  const messageObj = {
    id: `m_${randomUUID()}`, fromId: req.user.id, toId: partner.id, text,
    read: false, createdAt: new Date().toISOString(),
  };
  db.messages.push(messageObj);
  await persist("messages", messageObj);
  res.status(201).json({
    message: {
      id: messageObj.id, fromMe: true, text: messageObj.text,
      deleted: false, createdAt: messageObj.createdAt,
    },
  });
}));

// Review 2: unsend your own message. It is marked deleted and its text is
// cleared (tombstone), so the other user sees a removed state, not a gap.
app.delete("/api/conversations/:username/messages/:messageId",
  requireAuth, wrap(async (req, res) => {
    const partner = userByUsername(req.params.username);
    if (!partner) return res.status(404).json({ error: "User not found" });
    const messageObj = db.messages.find((m) => m.id === req.params.messageId &&
      ((m.fromId === req.user.id && m.toId === partner.id) ||
       (m.fromId === partner.id && m.toId === req.user.id)));
    if (!messageObj) return res.status(404).json({ error: "Message not found" });
    if (messageObj.fromId !== req.user.id) {
      return res.status(403).json({ error: "You can only unsend your own message" });
    }
    if (!messageObj.deleted) {
      messageObj.deleted = true;
      messageObj.text = "";
      messageObj.deletedAt = new Date().toISOString();
      await persist("messages", messageObj);
    }
    res.json({
      ok: true,
      message: {
        id: messageObj.id, fromMe: true, text: "", deleted: true,
        createdAt: messageObj.createdAt,
      },
    });
  }));

app.get("/api/study-buddies", requireAuth, (req, res) => {
  const myLevel = levelFromXp(req.user.xp);
  const myTrack = req.user.track || TRACK_WEB;
  const buddies = db.users
    .filter((u) => u.id !== req.user.id && u.role !== "admin")
    .map((u) => {
      const level = levelFromXp(u.xp);
      const sameTrack = (u.track || TRACK_WEB) === myTrack;
      const levelDiff = Math.abs(level - myLevel);
      let score = 0;
      if (sameTrack) score += 3;
      if (levelDiff === 0) score += 3;
      else if (levelDiff === 1) score += 2;
      if (u.role === "mentor") score += 2;
      if ((req.user.following || []).includes(u.id)) score += 1;
      let reason;
      if (u.role === "mentor") reason = `Mentor on the ${u.track || TRACK_WEB} track — great for reviews and guidance`;
      else if (sameTrack && levelDiff === 0) reason = `Same track and level as you (Level ${level}) — perfect pace partner`;
      else if (sameTrack) reason = `Also learning ${myTrack}, currently Level ${level}`;
      else if (levelDiff === 0) reason = `Same level as you (Level ${level}) on the ${u.track || TRACK_WEB} track`;
      else reason = `Active learner on the ${u.track || TRACK_WEB} track (Level ${level})`;
      return { user: miniUser(u, req.user), reason, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ user, reason }) => ({ user, reason }));
  res.json({ buddies });
});

// ---- Phase 2: Daily mission --------------------------------------------------------
app.get("/api/mission", requireAuth, wrap(async (req, res) => {
  const before = JSON.stringify(req.user.missions || {});
  const mission = missionFor(req.user);
  if (JSON.stringify(req.user.missions || {}) !== before) await persist("users", req.user);
  res.json(mission);
}));

app.post("/api/mission/:taskId/complete", requireAuth, wrap(async (req, res) => {
  const task = MISSION_TASKS.find((t) => t.id === req.params.taskId);
  if (!task) return res.status(404).json({ error: "Mission task not found" });
  const newlyDone = markMission(req.user, task.id);
  if (newlyDone) recordActivity(req.user);
  await persist("users", req.user);
  res.json(missionFor(req.user));
}));

// ---- Phase 2: Spaced revision --------------------------------------------------------
app.get("/api/revision", requireAuth, (req, res) => {
  const now = Date.now();
  const all = (req.user.revisions || []).filter((r) => CONCEPT_BY_SLUG.has(r.slug));
  const due = all
    .filter((r) => new Date(r.dueAt).getTime() <= now)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .map((r) => {
      const c = CONCEPT_BY_SLUG.get(r.slug);
      const item = revisionQuizFor(c, r.stage);
      return {
        slug: c.slug, title: c.title, level: c.level, track: c.track,
        stage: r.stage, dueAt: r.dueAt,
        // Never reveal the correct index — question + options only.
        quiz: item ? { question: item.q, options: item.options } : null,
      };
    });
  const upcoming = all
    .filter((r) => new Date(r.dueAt).getTime() > now)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .map((r) => ({
      slug: r.slug, title: CONCEPT_BY_SLUG.get(r.slug).title,
      dueAt: r.dueAt, stage: r.stage,
    }));
  res.json({ due, upcoming, dueCount: due.length });
});

app.post("/api/revision/:slug/answer", requireAuth, wrap(async (req, res) => {
  const conceptObj = CONCEPT_BY_SLUG.get(req.params.slug);
  if (!conceptObj) return res.status(404).json({ error: "Concept not found" });
  const revision = (req.user.revisions || []).find((r) => r.slug === conceptObj.slug);
  if (!revision) return res.status(404).json({ error: "No revision scheduled for this concept" });
  const item = revisionQuizFor(conceptObj, revision.stage);
  if (!item) return res.status(400).json({ error: "This concept has no revision quiz" });
  const answerIndex = Number(req.body?.answerIndex);
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= item.options.length) {
    return res.status(400).json({ error: "answerIndex must be a valid option index" });
  }
  const correct = answerIndex === item.answer;
  const now = new Date();
  revision.lastReviewedAt = now.toISOString();
  let xpAwarded;
  if (correct) {
    xpAwarded = 15;
    revision.stage = Math.min(REVISION_INTERVALS.length, revision.stage + 1);
    revision.dueAt = new Date(
      now.getTime() + REVISION_INTERVALS[revision.stage - 1] * 86400e3).toISOString();
  } else {
    xpAwarded = 5;
    // Wrong: keep the stage, retry tomorrow, and file it in the notebook.
    revision.dueAt = new Date(now.getTime() + 86400e3).toISOString();
    const mistakeObj = {
      id: `mk_${randomUUID()}`, userId: req.user.id,
      conceptSlug: conceptObj.slug, conceptTitle: conceptObj.title,
      question: item.q, chosen: item.options[answerIndex],
      correctAnswer: item.options[item.answer], explanation: item.explain,
      mastered: false, manual: false, createdAt: now.toISOString(),
    };
    db.mistakes.unshift(mistakeObj);
    await persist("mistakes", mistakeObj);
  }
  awardXp(req.user, xpAwarded);
  markMission(req.user, "revision");
  recordActivity(req.user);
  await persist("users", req.user);
  res.json({
    correct, explanation: item.explain, xpAwarded,
    nextDueAt: revision.dueAt, stage: revision.stage,
  });
}));

// ---- Phase 2: Mistake notebook ---------------------------------------------------------
app.get("/api/mistakes", requireAuth, (req, res) => {
  const mistakes = db.mistakes
    .filter((m) => m.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(publicMistake);
  res.json({ mistakes });
});

app.post("/api/mistakes", requireAuth, wrap(async (req, res) => {
  const title = clean(req.body?.title, 200);
  const note = clean(req.body?.note, 2000);
  const question = clean(req.body?.question, 500);
  let mistakeObj;
  if (title || note) {
    // Manual note: stored as question = title, explanation = note.
    if (!title) return res.status(400).json({ error: "Title is required for a manual note" });
    mistakeObj = {
      id: `mk_${randomUUID()}`, userId: req.user.id,
      conceptSlug: clean(req.body?.conceptSlug, 80) || null,
      conceptTitle: clean(req.body?.conceptTitle, 120) || "My note",
      question: title, chosen: "", correctAnswer: "",
      explanation: note, mastered: false, manual: true,
      createdAt: new Date().toISOString(),
    };
  } else {
    if (!question) return res.status(400).json({ error: "Question is required" });
    const conceptSlug = clean(req.body?.conceptSlug, 80) || null;
    const conceptObj = conceptSlug ? CONCEPT_BY_SLUG.get(conceptSlug) : null;
    mistakeObj = {
      id: `mk_${randomUUID()}`, userId: req.user.id,
      conceptSlug,
      conceptTitle: clean(req.body?.conceptTitle, 120) || (conceptObj ? conceptObj.title : ""),
      question,
      chosen: clean(req.body?.chosen, 500),
      correctAnswer: clean(req.body?.correctAnswer, 500),
      explanation: clean(req.body?.explanation, 2000),
      mastered: false, manual: false,
      createdAt: new Date().toISOString(),
    };
  }
  db.mistakes.unshift(mistakeObj);
  await persist("mistakes", mistakeObj);
  res.status(201).json({ mistake: publicMistake(mistakeObj) });
}));

app.patch("/api/mistakes/:id", requireAuth, wrap(async (req, res) => {
  const mistakeObj = db.mistakes.find((m) => m.id === req.params.id && m.userId === req.user.id);
  if (!mistakeObj) return res.status(404).json({ error: "Mistake not found" });
  if (typeof req.body?.mastered !== "boolean") {
    return res.status(400).json({ error: "mastered must be true or false" });
  }
  mistakeObj.mastered = req.body.mastered;
  await persist("mistakes", mistakeObj);
  res.json({ mistake: publicMistake(mistakeObj) });
}));

app.delete("/api/mistakes/:id", requireAuth, wrap(async (req, res) => {
  const idx = db.mistakes.findIndex((m) => m.id === req.params.id && m.userId === req.user.id);
  if (idx < 0) return res.status(404).json({ error: "Mistake not found" });
  const [removed] = db.mistakes.splice(idx, 1);
  await removeDoc("mistakes", removed.id);
  res.json({ ok: true });
}));

// ---- Phase 2: Comparisons ---------------------------------------------------------------
app.get("/api/compare", optionalAuth, (_req, res) => {
  res.json({
    comparisons: COMPARISONS.map(({ slug, title, a, b, summary, tag }) =>
      ({ slug, title, a, b, summary, tag })),
  });
});

app.get("/api/compare/:slug", optionalAuth, (req, res) => {
  const comparison = COMPARISON_BY_SLUG.get(req.params.slug);
  if (!comparison) return res.status(404).json({ error: "Comparison not found" });
  res.json({ comparison });
});

// ---- Review 2: Mentor booking -------------------------------------------------------
// Availability windows live on the mentor user as
//   availability: [{ weekday: 0-6 (Sun-Sat), startHour, endHour }]
// in Asia/Dhaka time. Absent field = default Mon-Fri 18:00-21:00; an
// explicit [] means the mentor is unavailable. Slots are 60 minutes,
// starting on the hour. Bangladesh stays on UTC+6 year-round (no DST),
// so Dhaka wall time converts with a fixed offset.
const DHAKA_OFFSET_MS = 6 * 3600e3;
const DEFAULT_AVAILABILITY = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday, startHour: 18, endHour: 21,
}));
const isMentorUser = (u) => Boolean(u) && ["mentor", "admin"].includes(u.role);
function normalizeAvailability(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const weekday = Number(entry.weekday);
    const startHour = Number(entry.startHour);
    const endHour = Number(entry.endHour);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 ||
        !Number.isInteger(startHour) || startHour < 0 || startHour > 23 ||
        !Number.isInteger(endHour) || endHour < 1 || endHour > 24 ||
        endHour <= startHour) return null;
    out.push({ weekday, startHour, endHour });
  }
  const seen = new Set();
  return out
    .filter((e) => {
      const key = `${e.weekday}:${e.startHour}:${e.endHour}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.weekday - b.weekday || a.startHour - b.startHour);
}
function availabilityFor(mentor) {
  const configured = normalizeAvailability(mentor?.availability);
  return configured === null ? DEFAULT_AVAILABILITY : configured;
}
function mentorSlots(mentor, days) {
  const windows = availabilityFor(mentor);
  const now = Date.now();
  const confirmed = (db.bookings || []).filter(
    (b) => b.mentorId === mentor.id && b.status === "confirmed");
  const slots = [];
  const dhakaToday = new Date(now + DHAKA_OFFSET_MS);
  for (let offset = 0; offset < days; offset += 1) {
    const day = new Date(Date.UTC(
      dhakaToday.getUTCFullYear(), dhakaToday.getUTCMonth(),
      dhakaToday.getUTCDate() + offset));
    const weekday = day.getUTCDay();
    for (const w of windows.filter((x) => x.weekday === weekday)) {
      for (let hour = w.startHour; hour < w.endHour; hour += 1) {
        const startMs = Date.UTC(
          day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour) -
          DHAKA_OFFSET_MS;
        const endMs = startMs + 3600e3;
        if (startMs <= now) continue; // past slots are excluded
        const booked = confirmed.some((b) =>
          new Date(b.start).getTime() < endMs &&
          startMs < new Date(b.end).getTime());
        if (booked) continue; // already-booked slots are excluded
        slots.push({
          start: new Date(startMs).toISOString(),
          end: new Date(endMs).toISOString(),
          available: true,
        });
      }
    }
  }
  return slots.sort((a, b) => a.start.localeCompare(b.start));
}
function publicBooking(booking, viewer = null) {
  const mentor = byId(db.users, booking.mentorId);
  const learner = byId(db.users, booking.learnerId);
  return {
    id: booking.id,
    mentor: authorSummary(mentor, viewer),
    learner: authorSummary(learner, viewer),
    mentorUsername: mentor ? mentor.username : "",
    learnerUsername: learner ? learner.username : "",
    start: booking.start, end: booking.end,
    topic: booking.topic || "", status: booking.status,
    role: viewer
      ? (viewer.id === booking.mentorId ? "mentor"
        : viewer.id === booking.learnerId ? "learner" : null)
      : null,
    createdAt: booking.createdAt,
    cancelledAt: booking.cancelledAt || null,
  };
}
const bookingWhen = (iso) => new Date(iso).toLocaleString("en-GB", {
  timeZone: "Asia/Dhaka", weekday: "short", day: "numeric", month: "short",
  hour: "numeric", minute: "2-digit", hour12: true,
});

app.get("/api/mentors/:username/availability", optionalAuth, (req, res) => {
  const mentor = userByUsername(req.params.username);
  if (!mentor || !isMentorUser(mentor)) {
    return res.status(404).json({ error: "Mentor not found" });
  }
  const rawDays = Number(req.query.days);
  const days = Number.isInteger(rawDays) && rawDays > 0
    ? Math.min(30, rawDays) : 7;
  res.json({
    mentor: authorSummary(mentor, req.user),
    timezone: "Asia/Dhaka", slotMinutes: 60, days,
    availability: availabilityFor(mentor),
    slots: mentorSlots(mentor, days),
  });
});

app.put("/api/mentors/me/availability", requireAuth, wrap(async (req, res) => {
  if (!isMentorUser(req.user)) {
    return res.status(403).json({ error: "Only mentors can set availability" });
  }
  const raw = req.body?.availability ?? req.body?.slots;
  const availability = normalizeAvailability(raw);
  if (availability === null) {
    return res.status(400).json({
      error: "availability must be a list of { weekday (0-6), startHour, endHour } with endHour after startHour",
    });
  }
  req.user.availability = availability;
  await persist("users", req.user);
  res.json({ ok: true, availability, timezone: "Asia/Dhaka" });
}));

app.post("/api/bookings", requireAuth, wrap(async (req, res) => {
  const mentorUsername = clean(
    req.body?.mentorUsername ?? req.body?.username, 24).toLowerCase();
  const mentor = mentorUsername
    ? userByUsername(mentorUsername)
    : byId(db.users, clean(req.body?.mentorId, 80));
  if (!mentor) return res.status(404).json({ error: "Mentor not found" });
  if (!isMentorUser(mentor)) {
    return res.status(400).json({ error: "That user is not a mentor" });
  }
  if (mentor.id === req.user.id) {
    return res.status(400).json({ error: "You cannot book a session with yourself" });
  }
  const start = new Date(req.body?.start ?? req.body?.startsAt ?? "");
  if (Number.isNaN(start.getTime())) {
    return res.status(400).json({ error: "start must be a valid date/time" });
  }
  if (start.getTime() <= Date.now()) {
    return res.status(400).json({ error: "Please pick a time in the future" });
  }
  const end = new Date(start.getTime() + 3600e3);
  db.bookings = db.bookings || [];
  const conflict = db.bookings.some((b) =>
    b.mentorId === mentor.id && b.status === "confirmed" &&
    new Date(b.start).getTime() < end.getTime() &&
    start.getTime() < new Date(b.end).getTime());
  if (conflict) {
    return res.status(409).json({
      error: "That time is already booked — please pick another slot",
    });
  }
  const booking = {
    id: `bk_${randomUUID()}`,
    mentorId: mentor.id, learnerId: req.user.id,
    start: start.toISOString(), end: end.toISOString(),
    topic: clean(req.body?.topic, 200), status: "confirmed",
    createdAt: new Date().toISOString(), cancelledAt: null, cancelledBy: null,
  };
  db.bookings.unshift(booking);
  await persist("bookings", booking);
  const when = bookingWhen(booking.start);
  await notify(mentor.id, req.user, "booking",
    `${req.user.name} booked a mentor session with you on ${when} (Dhaka time)`);
  await notify(req.user.id, mentor, "booking",
    `Your mentor session with ${mentor.name} is booked for ${when} (Dhaka time)`);
  res.status(201).json({ booking: publicBooking(booking, req.user) });
}));

app.get("/api/bookings/me", requireAuth, (req, res) => {
  const bookings = (db.bookings || [])
    .filter((b) => b.learnerId === req.user.id || b.mentorId === req.user.id)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((b) => publicBooking(b, req.user));
  res.json({ bookings });
});

app.post("/api/bookings/:id/cancel", requireAuth, wrap(async (req, res) => {
  const booking = (db.bookings || []).find((b) => b.id === req.params.id);
  if (!booking) return res.status(404).json({ error: "Booking not found" });
  if (booking.learnerId !== req.user.id && booking.mentorId !== req.user.id) {
    return res.status(403).json({ error: "You cannot cancel this booking" });
  }
  if (booking.status === "cancelled") {
    return res.status(409).json({ error: "This booking is already cancelled" });
  }
  booking.status = "cancelled";
  booking.cancelledAt = new Date().toISOString();
  booking.cancelledBy = req.user.id;
  await persist("bookings", booking);
  const otherId = booking.learnerId === req.user.id
    ? booking.mentorId : booking.learnerId;
  const other = byId(db.users, otherId);
  const when = bookingWhen(booking.start);
  await notify(otherId, req.user, "booking",
    `${req.user.name} cancelled the mentor session on ${when} (Dhaka time)`);
  await notify(req.user.id, other, "booking",
    `You cancelled the mentor session on ${when} (Dhaka time)`);
  res.json({ ok: true, booking: publicBooking(booking, req.user) });
}));

// ---- Phase 2: Mentors & endorsements ------------------------------------------------------
app.get("/api/mentors", optionalAuth, (req, res) => {
  const mentors = db.users
    .filter((u) => u.role === "mentor")
    .sort((a, b) => (b.xp || 0) - (a.xp || 0))
    .map((u) => publicUser(u, req.user));
  let myRequest = null;
  if (req.user) {
    const mine = db.mentorRequests
      .filter((r) => r.userId === req.user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (mine) {
      myRequest = {
        id: mine.id, status: mine.status,
        message: mine.message || "", createdAt: mine.createdAt,
      };
    }
  }
  res.json({ mentors, myRequest });
});

app.post("/api/mentor/apply", requireAuth, wrap(async (req, res) => {
  if (req.user.role === "mentor" || req.user.role === "admin") {
    return res.status(409).json({ error: "You are already a mentor" });
  }
  const pending = db.mentorRequests.find(
    (r) => r.userId === req.user.id && r.status === "pending");
  if (pending) return res.status(409).json({ error: "You already have a pending mentor application" });
  const message = clean(req.body?.message, 1000);
  if (!message) return res.status(400).json({ error: "Tell us why you want to mentor" });
  const request = {
    id: `mr_${randomUUID()}`, userId: req.user.id, message,
    status: "pending", createdAt: new Date().toISOString(),
  };
  db.mentorRequests.unshift(request);
  await persist("mentorRequests", request);
  for (const admin of db.users.filter((u) => u.role === "admin")) {
    await notify(admin.id, req.user, "mentor", `${req.user.name} applied to become a mentor`);
  }
  res.status(201).json({
    request: { id: request.id, status: request.status, message: request.message, createdAt: request.createdAt },
  });
}));

app.get("/api/admin/mentor-requests", requireAuth, requireAdmin, (req, res) => {
  const requests = [...db.mentorRequests]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => publicMentorRequest(r, req.user));
  res.json({ requests });
});

app.post("/api/admin/mentor-requests/:id/approve", requireAuth, requireAdmin, wrap(async (req, res) => {
  const request = byId(db.mentorRequests, req.params.id);
  if (!request) return res.status(404).json({ error: "Mentor request not found" });
  const target = byId(db.users, request.userId);
  if (!target) return res.status(404).json({ error: "Applicant not found" });
  if (request.status !== "approved") {
    request.status = "approved";
    target.role = "mentor";
    await persist("mentorRequests", request);
    await persist("users", target);
    await notify(target.id, req.user, "mentor",
      "Your mentor application was approved — welcome to the mentor team! 🎉");
  }
  res.json({ ok: true, request: publicMentorRequest(request, req.user) });
}));

app.post("/api/admin/mentor-requests/:id/reject", requireAuth, requireAdmin, wrap(async (req, res) => {
  const request = byId(db.mentorRequests, req.params.id);
  if (!request) return res.status(404).json({ error: "Mentor request not found" });
  request.status = "rejected";
  await persist("mentorRequests", request);
  await notify(request.userId, req.user, "mentor",
    "Your mentor application was not approved this time — keep building and apply again");
  res.json({ ok: true, request: publicMentorRequest(request, req.user) });
}));

app.post("/api/users/:username/endorse", requireAuth, wrap(async (req, res) => {
  if (req.user.role !== "mentor") {
    return res.status(403).json({ error: "Only mentors can endorse learners" });
  }
  const target = userByUsername(req.params.username);
  if (!target) return res.status(404).json({ error: "User not found" });
  if (target.id === req.user.id) return res.status(400).json({ error: "You cannot endorse yourself" });
  const text = clean(req.body?.text, 600);
  if (!text) return res.status(400).json({ error: "Endorsement text is required" });
  const endorsementObj = {
    id: `e_${randomUUID()}`, mentorId: req.user.id,
    mentorName: req.user.name, mentorUsername: req.user.username,
    text, createdAt: new Date().toISOString(),
  };
  target.endorsements = target.endorsements || [];
  target.endorsements.unshift(endorsementObj);
  await persist("users", target);
  await notify(target.id, req.user, "mentor", `${req.user.name} endorsed you on your profile`);
  res.status(201).json({ endorsement: endorsementObj, endorsements: target.endorsements });
}));

// ---- Phase 2: Challenge ---------------------------------------------------------------------
app.get("/api/challenge", requireAuth, (req, res) => {
  res.json({ challenge: challengePayload(req.user) });
});

app.post("/api/challenge/join", requireAuth, wrap(async (req, res) => {
  req.user.challengeJoined = !req.user.challengeJoined;
  await persist("users", req.user);
  const challenge = challengePayload(req.user);
  res.json({ joined: challenge.joined, participants: challenge.participants, challenge });
}));

// ---- Phase 3: Reels ---------------------------------------------------------------
app.get("/api/reels", optionalAuth, (req, res) => {
  const reels = [...db.reels]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => publicReel(r, req.user));
  res.json({ reels });
});

app.post("/api/reels", requireAuth, wrap(async (req, res) => {
  const title = clean(req.body?.title, 140);
  const body = clean(req.body?.body, 2000);
  const code = typeof req.body?.code === "string" ? req.body.code.trim().slice(0, 2000) : "";
  const conceptSlug = clean(req.body?.conceptSlug, 80) || null;
  const youtubeUrl = clean(req.body?.youtubeUrl, 500);
  if (!title) return res.status(400).json({ error: "Title is required" });
  if (!body) return res.status(400).json({ error: "Body is required" });
  const conceptObj = conceptSlug ? CONCEPT_BY_SLUG.get(conceptSlug) : null;
  if (conceptSlug && !conceptObj) return res.status(400).json({ error: "Concept not found" });
  let youtubeId = "";
  if (youtubeUrl) {
    youtubeId = parseYouTubeUrl(youtubeUrl) || "";
    if (!youtubeId) {
      return res.status(400).json({ error: "youtubeUrl must be a valid YouTube link" });
    }
  }
  // Quiz: accept a supplied one, else reuse the concept's first quiz item,
  // else a generic reflection question — every reel stays quizzable.
  let quizObj = null;
  const supplied = req.body?.quiz;
  if (supplied && typeof supplied === "object") {
    const question = clean(supplied.question, 500);
    const options = Array.isArray(supplied.options)
      ? supplied.options.map((o) => clean(String(o), 200)).filter(Boolean).slice(0, 6)
      : [];
    const answer = Number(supplied.answer);
    if (!question || options.length < 2 ||
        !Number.isInteger(answer) || answer < 0 || answer >= options.length) {
      return res.status(400).json({ error: "Quiz needs a question, at least 2 options and a valid answer index" });
    }
    quizObj = {
      question, options, answer,
      explanation: clean(supplied.explanation, 1000) || "Review the reel and try the concept lesson for the full reasoning.",
    };
  } else if (conceptObj && conceptObj.lesson.quiz && conceptObj.lesson.quiz[0]) {
    const item = conceptObj.lesson.quiz[0];
    quizObj = { question: item.q, options: item.options, answer: item.answer, explanation: item.explain };
  } else {
    quizObj = {
      question: "What is the best next step after watching this reel?",
      options: ["Try it in a tiny example yourself", "Forget it immediately", "Only watch more reels"],
      answer: 0,
      explanation: "Trying the idea in your own small example is what turns watching into learning.",
    };
  }
  const reelObj = {
    id: `r_${randomUUID()}`, authorId: req.user.id, title, body, code,
    conceptSlug, youtubeUrl, youtubeId,
    bg: clean(req.body?.bg, 200) ||
      REEL_GRADIENTS[title.length % REEL_GRADIENTS.length],
    quiz: quizObj, likedBy: [], savedBy: [],
    createdAt: new Date().toISOString(),
  };
  db.reels.unshift(reelObj);
  await persist("reels", reelObj);
  recordActivity(req.user);
  await persist("users", req.user);
  res.status(201).json({ reel: publicReel(reelObj, req.user) });
}));

app.post("/api/reels/:id/like", requireAuth, wrap(async (req, res) => {
  const reelObj = byId(db.reels, req.params.id);
  if (!reelObj) return res.status(404).json({ error: "Reel not found" });
  reelObj.likedBy = reelObj.likedBy || [];
  const idx = reelObj.likedBy.indexOf(req.user.id);
  let liked;
  if (idx >= 0) { reelObj.likedBy.splice(idx, 1); liked = false; }
  else {
    reelObj.likedBy.push(req.user.id); liked = true;
    await notify(reelObj.authorId, req.user, "reaction",
      `${req.user.name} liked your reel "${reelObj.title}"`);
  }
  await persist("reels", reelObj);
  res.json({ liked, likeCount: reelObj.likedBy.length });
}));

app.post("/api/reels/:id/save", requireAuth, wrap(async (req, res) => {
  const reelObj = byId(db.reels, req.params.id);
  if (!reelObj) return res.status(404).json({ error: "Reel not found" });
  reelObj.savedBy = reelObj.savedBy || [];
  const idx = reelObj.savedBy.indexOf(req.user.id);
  let saved;
  if (idx >= 0) { reelObj.savedBy.splice(idx, 1); saved = false; }
  else { reelObj.savedBy.push(req.user.id); saved = true; }
  await persist("reels", reelObj);
  res.json({ saved, saveCount: reelObj.savedBy.length });
}));

app.get("/api/reels/:id/comments", optionalAuth, (req, res) => {
  const reelObj = byId(db.reels, req.params.id);
  if (!reelObj) return res.status(404).json({ error: "Reel not found" });
  const comments = db.reelComments
    .filter((c) => c.reelId === reelObj.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => publicReelComment(c, req.user));
  res.json({ comments });
});

app.post("/api/reels/:id/comments", requireAuth, wrap(async (req, res) => {
  const reelObj = byId(db.reels, req.params.id);
  if (!reelObj) return res.status(404).json({ error: "Reel not found" });
  const body = clean(req.body?.body, 1000);
  if (!body) return res.status(400).json({ error: "Comment body is required" });
  const commentObj = {
    id: `rc_${randomUUID()}`, reelId: reelObj.id, authorId: req.user.id, body,
    createdAt: new Date().toISOString(),
  };
  db.reelComments.push(commentObj);
  await persist("reelComments", commentObj);
  await notify(reelObj.authorId, req.user, "comment",
    `${req.user.name} commented on your reel`);
  markMission(req.user, "community");
  recordActivity(req.user);
  await persist("users", req.user);
  res.status(201).json({ comment: publicReelComment(commentObj, req.user) });
}));

app.post("/api/reels/:id/quiz", requireAuth, wrap(async (req, res) => {
  const reelObj = byId(db.reels, req.params.id);
  if (!reelObj) return res.status(404).json({ error: "Reel not found" });
  if (!reelObj.quiz) return res.status(400).json({ error: "This reel has no quiz" });
  const choice = Number(req.body?.choice);
  if (!Number.isInteger(choice) || choice < 0 || choice >= reelObj.quiz.options.length) {
    return res.status(400).json({ error: "choice must be a valid option index" });
  }
  const correct = choice === reelObj.quiz.answer;
  req.user.reelQuizDone = req.user.reelQuizDone || [];
  let xpAwarded = 0;
  if (correct && !req.user.reelQuizDone.includes(reelObj.id)) {
    req.user.reelQuizDone.push(reelObj.id);
    xpAwarded = 15;
    awardXp(req.user, xpAwarded);
  }
  // Attempting a reel quiz completes today's reel mission task.
  markMission(req.user, "reel");
  recordActivity(req.user);
  await persist("users", req.user);
  res.json({ correct, explanation: reelObj.quiz.explanation, xpAwarded });
}));

// ---- Phase 3: Live sessions ---------------------------------------------------------
app.get("/api/live", optionalAuth, (req, res) => {
  const rank = { live: 0, upcoming: 1, ended: 2 };
  const sessions = [...db.liveSessions]
    .sort((a, b) => {
      const byStatus = (rank[a.status] ?? 3) - (rank[b.status] ?? 3);
      if (byStatus !== 0) return byStatus;
      return a.status === "ended"
        ? b.startsAt.localeCompare(a.startsAt)
        : a.startsAt.localeCompare(b.startsAt);
    })
    .map((s) => publicLiveSession(s, req.user));
  res.json({ sessions });
});

app.post("/api/live", requireAuth, wrap(async (req, res) => {
  const title = clean(req.body?.title, 140);
  const topic = clean(req.body?.topic, 80);
  const description = clean(req.body?.description, 1000);
  const startNow = req.body?.startNow === true;
  if (!title) return res.status(400).json({ error: "Title is required" });
  let startsAt;
  if (startNow) {
    startsAt = new Date().toISOString();
  } else if (req.body?.startsAt) {
    const parsed = new Date(req.body.startsAt);
    if (Number.isNaN(parsed.getTime())) {
      return res.status(400).json({ error: "startsAt must be a valid date" });
    }
    if (parsed.getTime() <= Date.now()) {
      return res.status(400).json({ error: "startsAt must be in the future, or use startNow" });
    }
    startsAt = parsed.toISOString();
  } else {
    startsAt = new Date(Date.now() + 3600e3).toISOString();
  }
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6);
  const room = `kovimera-${slugify(title)}-${suffix}`;
  const session = {
    id: `live_${randomUUID()}`, title, topic, description,
    hostId: req.user.id, startsAt,
    status: startNow ? "live" : "upcoming",
    participantIds: [req.user.id],
    jitsiRoom: room, jitsiUrl: `https://meet.jit.si/${room}`,
    createdAt: new Date().toISOString(), endedAt: null,
  };
  db.liveSessions.unshift(session);
  await persist("liveSessions", session);
  recordActivity(req.user);
  await persist("users", req.user);
  res.status(201).json({ session: publicLiveSession(session, req.user) });
}));

app.get("/api/live/:id", optionalAuth, (req, res) => {
  const session = byId(db.liveSessions, req.params.id);
  if (!session) return res.status(404).json({ error: "Live session not found" });
  res.json({ session: publicLiveSession(session, req.user) });
});

app.post("/api/live/:id/join", requireAuth, wrap(async (req, res) => {
  const session = byId(db.liveSessions, req.params.id);
  if (!session) return res.status(404).json({ error: "Live session not found" });
  if (session.status === "ended") {
    return res.status(409).json({ error: "This session has ended" });
  }
  session.participantIds = session.participantIds || [];
  if (!session.participantIds.includes(req.user.id)) {
    session.participantIds.push(req.user.id);
    await persist("liveSessions", session);
    await notify(session.hostId, req.user, "live",
      `${req.user.name} joined your live session "${session.title}"`);
  }
  res.json({ session: publicLiveSession(session, req.user) });
}));

app.post("/api/live/:id/start", requireAuth, wrap(async (req, res) => {
  const session = byId(db.liveSessions, req.params.id);
  if (!session) return res.status(404).json({ error: "Live session not found" });
  if (session.hostId !== req.user.id) {
    return res.status(403).json({ error: "Only the host can start this session" });
  }
  if (session.status === "ended") {
    return res.status(409).json({ error: "This session has ended" });
  }
  if (session.status !== "live") {
    session.status = "live";
    session.startsAt = new Date().toISOString();
    await persist("liveSessions", session);
    for (const participantId of session.participantIds || []) {
      await notify(participantId, req.user, "live",
        `"${session.title}" is live now — join in!`);
    }
  }
  res.json({ session: publicLiveSession(session, req.user) });
}));

app.post("/api/live/:id/end", requireAuth, wrap(async (req, res) => {
  const session = byId(db.liveSessions, req.params.id);
  if (!session) return res.status(404).json({ error: "Live session not found" });
  if (session.hostId !== req.user.id) {
    return res.status(403).json({ error: "Only the host can end this session" });
  }
  if (session.status !== "ended") {
    session.status = "ended";
    session.endedAt = new Date().toISOString();
    await persist("liveSessions", session);
  }
  res.json({ session: publicLiveSession(session, req.user) });
}));

app.get("/api/live/:id/messages", requireAuth, (req, res) => {
  const session = byId(db.liveSessions, req.params.id);
  if (!session) return res.status(404).json({ error: "Live session not found" });
  const messages = db.liveMessages
    .filter((m) => m.sessionId === session.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => publicLiveMessage(m, req.user));
  res.json({ messages });
});

app.post("/api/live/:id/messages", requireAuth, wrap(async (req, res) => {
  const session = byId(db.liveSessions, req.params.id);
  if (!session) return res.status(404).json({ error: "Live session not found" });
  if (session.status === "ended") {
    return res.status(409).json({ error: "This session has ended" });
  }
  const body = clean(req.body?.body, 1000);
  if (!body) return res.status(400).json({ error: "Message body is required" });
  // Posting in the session chat auto-joins the session.
  session.participantIds = session.participantIds || [];
  if (!session.participantIds.includes(req.user.id)) {
    session.participantIds.push(req.user.id);
    await persist("liveSessions", session);
  }
  const messageObj = {
    id: `lm_${randomUUID()}`, sessionId: session.id,
    authorId: req.user.id, body, createdAt: new Date().toISOString(),
  };
  db.liveMessages.push(messageObj);
  await persist("liveMessages", messageObj);
  res.status(201).json({ message: publicLiveMessage(messageObj, req.user) });
}));

// ---- Phase 3: AI mentor (hint mode) ---------------------------------------------------
app.post("/api/mentor/chat", requireAuth, wrap(async (req, res) => {
  const message = clean(req.body?.message, 1000);
  if (!message) return res.status(400).json({ error: "Message is required" });
  const requestedSlug = clean(req.body?.conceptSlug, 80) || null;
  if (requestedSlug && !CONCEPT_BY_SLUG.has(requestedSlug)) {
    return res.status(400).json({ error: "Concept not found" });
  }
  let chat = null;
  if (req.body?.chatId) {
    chat = db.mentorChats.find(
      (c) => c.id === req.body.chatId && c.userId === req.user.id);
    if (!chat) return res.status(404).json({ error: "Mentor chat not found" });
  }
  const now = new Date().toISOString();
  if (!chat) {
    chat = {
      id: `mc_${randomUUID()}`, userId: req.user.id,
      title: message.slice(0, 80),
      conceptSlug: requestedSlug, hintLevel: 0, messages: [],
      createdAt: now, updatedAt: now,
    };
    db.mentorChats.unshift(chat);
  }
  if (requestedSlug) chat.conceptSlug = requestedSlug;
  const conceptObj = chat.conceptSlug
    ? CONCEPT_BY_SLUG.get(chat.conceptSlug)
    : matchConceptForMessage(message);
  if (conceptObj && !chat.conceptSlug) chat.conceptSlug = conceptObj.slug;

  // Stage = hints already given in this chat (0, 1, 2+).
  const stage = Math.min(2, chat.hintLevel || 0);
  let reply = null;
  let mode = "guided";
  if (GEMINI_API_KEY) {
    reply = await geminiMentorReply({ conceptObj, stage, chat, message });
    if (reply) mode = "gemini";
  }
  if (!reply) reply = guidedMentorReply(conceptObj, stage, message);

  chat.messages = chat.messages || [];
  chat.messages.push({ role: "user", text: message, createdAt: now });
  chat.messages.push({ role: "mentor", text: reply, createdAt: new Date().toISOString() });
  chat.hintLevel = Math.min(3, (chat.hintLevel || 0) + 1);
  chat.updatedAt = new Date().toISOString();
  await persist("mentorChats", chat);
  recordActivity(req.user);
  await persist("users", req.user);
  res.json({
    chatId: chat.id, reply,
    hintLevel: chat.hintLevel,
    canShowAnswer: chat.hintLevel >= 2,
    mode,
  });
}));

app.get("/api/mentor/chats", requireAuth, (req, res) => {
  const chats = db.mentorChats
    .filter((c) => c.userId === req.user.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(publicMentorChatSummary);
  res.json({ chats });
});

app.get("/api/mentor/chats/:id", requireAuth, (req, res) => {
  const chat = db.mentorChats.find(
    (c) => c.id === req.params.id && c.userId === req.user.id);
  if (!chat) return res.status(404).json({ error: "Mentor chat not found" });
  res.json({ chat: publicMentorChat(chat) });
});

app.post("/api/mentor/chats/:id/reveal", requireAuth, wrap(async (req, res) => {
  const chat = db.mentorChats.find(
    (c) => c.id === req.params.id && c.userId === req.user.id);
  if (!chat) return res.status(404).json({ error: "Mentor chat not found" });
  if ((chat.hintLevel || 0) < 2) {
    return res.status(403).json({
      error: "Try at least two hints first — the struggle is where learning happens",
    });
  }
  const conceptObj = chat.conceptSlug ? CONCEPT_BY_SLUG.get(chat.conceptSlug) : null;
  res.json({ answer: mentorRevealAnswer(conceptObj, chat) });
}));

// ---- Phase 3: Interview practice --------------------------------------------------------
app.get("/api/interview/meta", requireAuth, (_req, res) => {
  // Per-topic availability so the client can cap its count picker honestly:
  // each topic holds only a handful of questions, fewer per level.
  const topicCounts = INTERVIEW_TOPICS.map((topic) => {
    const inTopic = INTERVIEW_QUESTIONS.filter((q) => q.topic === topic);
    return {
      topic, count: inTopic.length, available: inTopic.length,
      levels: Object.fromEntries([1, 2, 3, 4].map((level) => [
        level, inTopic.filter((q) => q.level === level).length,
      ])),
    };
  });
  res.json({
    topics: INTERVIEW_TOPICS,
    levels: [1, 2, 3, 4],
    totalQuestions: INTERVIEW_QUESTIONS.length,
    topicCounts,
  });
});

app.post("/api/interview/sessions", requireAuth, wrap(async (req, res) => {
  let topic = clean(req.body?.topic, 60) || null;
  if (topic && ["mixed", "all"].includes(topic.toLowerCase())) topic = null;
  if (topic && !INTERVIEW_TOPICS.includes(topic)) {
    return res.status(400).json({ error: "Unknown interview topic" });
  }
  let level = null;
  if (req.body?.level !== undefined && req.body.level !== null && req.body.level !== "") {
    const levelLabels = { beginner: 1, intermediate: 2, advanced: 3, expert: 4 };
    level = typeof req.body.level === "string" &&
        levelLabels[req.body.level.trim().toLowerCase()]
      ? levelLabels[req.body.level.trim().toLowerCase()]
      : Number(req.body.level);
    if (!Number.isInteger(level) || level < 1 || level > 4) {
      return res.status(400).json({ error: "level must be between 1 and 4" });
    }
  }
  let count = 5;
  if (req.body?.count !== undefined && req.body.count !== null) {
    count = Number(req.body.count);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      return res.status(400).json({ error: "count must be between 1 and 20" });
    }
  }
  // Exact-count guarantee: a topic+level pool can hold as few as 1-2
  // questions, far below a requested count of 8-10. Build a prioritised
  // pool — exact topic+level first, then the same topic at nearby levels,
  // then other topics at the chosen level, then the rest — and slice the
  // requested count from it, so the session always has exactly `count`
  // questions (count is capped at 20, the bank holds more).
  const exactPool = INTERVIEW_QUESTIONS.filter((q) =>
    (!topic || q.topic === topic) && (!level || q.level === level));
  const tier = (q) => {
    if ((!topic || q.topic === topic) && (!level || q.level === level)) return 0;
    if (topic && q.topic === topic) return 1;
    if (level && q.level === level) return 2;
    return 3;
  };
  const pool = [0, 1, 2, 3].flatMap((t) => shuffle(
    INTERVIEW_QUESTIONS.filter((q) => tier(q) === t)
      .sort((a, b) => Math.abs((a.level || 0) - (level || a.level)) -
        Math.abs((b.level || 0) - (level || b.level)))));
  if (!pool.length) {
    return res.status(400).json({ error: "No interview questions match that topic and level" });
  }
  const availableCount = topic
    ? INTERVIEW_QUESTIONS.filter((q) => q.topic === topic).length
    : INTERVIEW_QUESTIONS.length;
  const session = {
    id: `is_${randomUUID()}`, userId: req.user.id,
    topic: topic || "Mixed", level,
    status: "in-progress",
    questionIds: pool.slice(0, count).map((q) => q.id),
    answers: [], score: null,
    createdAt: new Date().toISOString(), completedAt: null,
  };
  db.interviewSessions.unshift(session);
  await persist("interviewSessions", session);
  res.status(201).json({
    session: interviewSessionPayload(session),
    requestedCount: count,
    returnedCount: session.questionIds.length,
    availableCount,
    exactMatchCount: exactPool.length,
  });
}));

app.get("/api/interview/sessions/:id", requireAuth, (req, res) => {
  const session = db.interviewSessions.find(
    (s) => s.id === req.params.id && s.userId === req.user.id);
  if (!session) return res.status(404).json({ error: "Interview session not found" });
  res.json({ session: interviewSessionPayload(session, { withAnswers: true }) });
});

app.post("/api/interview/sessions/:id/answer", requireAuth, wrap(async (req, res) => {
  const session = db.interviewSessions.find(
    (s) => s.id === req.params.id && s.userId === req.user.id);
  if (!session) return res.status(404).json({ error: "Interview session not found" });
  const questionId = clean(req.body?.questionId, 60);
  const question = INTERVIEW_BY_ID.get(questionId);
  if (!question || !(session.questionIds || []).includes(questionId)) {
    return res.status(404).json({ error: "Question not found in this session" });
  }
  const alreadyAnswered = (session.answers || []).some((a) => a.questionId === questionId);
  if (!alreadyAnswered) {
    const answer = clean(req.body?.answer, 3000);
    const selfRating = Number(req.body?.selfRating);
    if (!answer) return res.status(400).json({ error: "Answer is required" });
    if (!Number.isInteger(selfRating) || selfRating < 1 || selfRating > 5) {
      return res.status(400).json({ error: "selfRating must be between 1 and 5" });
    }
    session.answers = session.answers || [];
    session.answers.push({
      questionId, answer, selfRating, answeredAt: new Date().toISOString(),
    });
    if (session.answers.length >= session.questionIds.length) {
      const avg = session.answers.reduce((sum, a) => sum + a.selfRating, 0) /
        session.answers.length;
      session.status = "completed";
      session.score = Math.round((avg / 5) * 100);
      session.completedAt = new Date().toISOString();
    }
    await persist("interviewSessions", session);
    markMission(req.user, "interview");
    recordActivity(req.user);
    await persist("users", req.user);
  }
  res.json({
    modelAnswer: question.modelAnswer,
    keyPoints: question.keyPoints,
    session: interviewSessionPayload(session, { withAnswers: true }),
  });
}));

app.get("/api/interview/history", requireAuth, (req, res) => {
  const mine = db.interviewSessions
    .filter((s) => s.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const allAnswers = mine.flatMap((s) => s.answers || []);
  const avgRating = allAnswers.length
    ? Math.round((allAnswers.reduce((sum, a) => sum + a.selfRating, 0) /
        allAnswers.length) * 100) / 100
    : 0;
  res.json({
    sessions: mine.map((s) => ({
      id: s.id, topic: s.topic, level: s.level, status: s.status,
      createdAt: s.createdAt, completedAt: s.completedAt || null,
      score: s.score === undefined ? null : s.score,
      answeredCount: (s.answers || []).length,
      totalCount: (s.questionIds || []).length,
    })),
    weakTopics: weakTopicsFromAnswers(allAnswers),
    totalAnswered: allAnswers.length,
    avgRating,
  });
});

// ---- Phase 3: Assessments & certificates --------------------------------------------------
app.get("/api/assessments", requireAuth, (req, res) => {
  const assessments = ASSESSMENT_LEVELS.map((level) => {
    const skillName = skillNameForLevel(level);
    const mine = db.assessments.filter(
      (a) => a.userId === req.user.id && a.level === level && a.score !== null && a.score !== undefined);
    return {
      level,
      title: LEVEL_TITLES[level],
      skillName,
      questionCount: 10,
      durationMinutes: 15,
      passMark: 70,
      cooldownUntil: isStaff(req.user) ? null : cooldownUntilFor(req.user, level),
      bestScore: mine.length ? Math.max(...mine.map((a) => a.score)) : null,
      verified: (req.user.verifiedSkills || []).some(
        (s) => s.name === skillName && s.verified),
    };
  });
  res.json({ assessments });
});

app.post("/api/assessments/:level/start", requireAuth, wrap(async (req, res) => {
  const level = Number(req.params.level);
  if (!Number.isInteger(level) || !ASSESSMENT_LEVELS.includes(level)) {
    return res.status(400).json({ error: "level must be between 0 and 5" });
  }
  const cooldownUntil = isStaff(req.user) ? null : cooldownUntilFor(req.user, level);
  if (cooldownUntil) {
    return res.status(429).json({
      error: "You are in a cooldown after a failed attempt — revise, then try again",
      cooldownUntil,
    });
  }
  // Question pool: every quiz item from this level's Full-Stack Web concepts.
  const pool = [];
  for (const c of ORDERED_CONCEPTS.filter(
    (x) => x.track === TRACK_WEB && x.level === level)) {
    (c.lesson.quiz || []).forEach((item, index) => {
      pool.push({
        id: `${c.slug}:${index}`, question: item.q, options: item.options,
        conceptSlug: c.slug, correctIndex: item.answer,
      });
    });
  }
  if (pool.length < 10) {
    return res.status(400).json({ error: "Not enough questions for this level yet" });
  }
  const now = new Date();
  const attempt = {
    id: `as_${randomUUID()}`, userId: req.user.id, level,
    skillName: skillNameForLevel(level),
    status: "in-progress",
    questions: shuffle(pool).slice(0, 10),
    answers: null, score: null, correctCount: null, totalCount: 10,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 15 * 60e3).toISOString(),
    submittedAt: null, cooldownUntil: null,
    projectTitle: "", projectLiveUrl: "", projectGithubUrl: "", explain: "",
  };
  db.assessments.unshift(attempt);
  await persist("assessments", attempt);
  res.status(201).json({
    attempt: {
      id: attempt.id, level: attempt.level, skillName: attempt.skillName,
      expiresAt: attempt.expiresAt,
      // Correct answers stay server-side; only question + options go out.
      questions: attempt.questions.map(({ id, question, options, conceptSlug }) =>
        ({ id, question, options, conceptSlug })),
    },
  });
}));

app.post("/api/assessments/attempts/:id/submit", requireAuth, wrap(async (req, res) => {
  const attempt = db.assessments.find(
    (a) => a.id === req.params.id && a.userId === req.user.id);
  if (!attempt) return res.status(404).json({ error: "Assessment attempt not found" });
  if (attempt.status !== "in-progress") {
    return res.status(409).json({ error: "This attempt was already submitted" });
  }
  if (new Date(attempt.expiresAt).getTime() < Date.now()) {
    attempt.status = "expired";
    await persist("assessments", attempt);
    return res.status(410).json({ error: "This attempt has expired — start a fresh one" });
  }
  const answers = req.body?.answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return res.status(400).json({ error: "answers must be an object of questionId to choice index" });
  }
  const projectTitle = clean(req.body?.projectTitle, 140);
  const projectLiveUrl = clean(req.body?.projectLiveUrl, 500);
  const projectGithubUrl = clean(req.body?.projectGithubUrl, 500);
  const explain = clean(req.body?.explain, 3000);
  if (!projectTitle) return res.status(400).json({ error: "Project title is required" });
  // Project links are truly optional: empty is fine, a filled-in link must
  // be a real http(s) URL.
  if (projectLiveUrl && !isHttpUrl(projectLiveUrl)) {
    return res.status(400).json({ error: "Enter a valid link, or leave it empty." });
  }
  if (projectGithubUrl && !isHttpUrl(projectGithubUrl)) {
    return res.status(400).json({ error: "Enter a valid link, or leave it empty." });
  }
  if (explain.length < 80) {
    return res.status(400).json({ error: "Explain your project in at least 80 characters" });
  }

  const totalCount = attempt.questions.length;
  const correctCount = attempt.questions.filter(
    (q) => Number(answers[q.id]) === q.correctIndex).length;
  const score = Math.round((correctCount / totalCount) * 100);
  const passed = score >= 70;
  const now = new Date();
  attempt.answers = answers;
  attempt.score = score;
  attempt.correctCount = correctCount;
  attempt.totalCount = totalCount;
  attempt.submittedAt = now.toISOString();
  attempt.projectTitle = projectTitle;
  attempt.projectLiveUrl = projectLiveUrl;
  attempt.projectGithubUrl = projectGithubUrl;
  attempt.explain = explain;

  req.user.assessmentCooldowns = req.user.assessmentCooldowns || {};
  let certificate = null;
  let cooldownUntil = null;
  let xpAwarded = 0;
  if (passed) {
    attempt.status = "passed";
    delete req.user.assessmentCooldowns[attempt.level];
    const certObj = {
      id: `cert_${randomUUID()}`, code: newCertificateCode(),
      userId: req.user.id, skillName: attempt.skillName,
      score, level: attempt.level, issuedAt: now.toISOString(),
      projectTitle, projectLiveUrl, projectGithubUrl,
    };
    db.certificates.unshift(certObj);
    await persist("certificates", certObj);
    certificate = { code: certObj.code, verifyUrl: `/verify/${certObj.code}` };

    req.user.verifiedSkills = req.user.verifiedSkills || [];
    const existingIdx = req.user.verifiedSkills.findIndex(
      (s) => s.name === attempt.skillName);
    const alreadyVerified = existingIdx >= 0 &&
      Boolean(req.user.verifiedSkills[existingIdx].verified);
    const skillRecord = {
      name: attempt.skillName, score, conceptSlug: null, verified: true,
      verifiedAt: now.toISOString(), certificateCode: certObj.code,
    };
    if (existingIdx >= 0) req.user.verifiedSkills[existingIdx] = skillRecord;
    else req.user.verifiedSkills.push(skillRecord);

    req.user.projects = req.user.projects || [];
    req.user.projects.unshift({
      title: projectTitle, desc: explain.slice(0, 500),
      tags: [attempt.skillName], link: projectLiveUrl,
      githubUrl: projectGithubUrl,
    });
    // XP is awarded the first time a level skill is verified, so retakes
    // cannot be farmed; the certificate is issued on every pass.
    if (!alreadyVerified) {
      xpAwarded = 100;
      awardXp(req.user, xpAwarded);
    }
    await notify(req.user.id, null, "certificate",
      `You verified ${attempt.skillName} with ${score}% — certificate ${certObj.code} is ready to share 🎉`);
  } else {
    attempt.status = "failed";
    cooldownUntil = new Date(now.getTime() + 24 * 3600e3).toISOString();
    attempt.cooldownUntil = cooldownUntil;
    req.user.assessmentCooldowns[attempt.level] = cooldownUntil;
  }
  await persist("assessments", attempt);
  recordActivity(req.user);
  await persist("users", req.user);
  res.json({
    passed, score, correctCount, totalCount,
    certificate, skillName: attempt.skillName, cooldownUntil, xpAwarded,
  });
}));

app.get("/api/verify/:code", optionalAuth, (req, res) => {
  const cert = db.certificates.find(
    (c) => c.code.toUpperCase() === String(req.params.code || "").toUpperCase());
  if (!cert) return res.status(404).json({ error: "Certificate not found" });
  const learner = byId(db.users, cert.userId);
  res.json({
    certificate: {
      code: cert.code, skillName: cert.skillName, score: cert.score,
      level: cert.level, issuedAt: cert.issuedAt,
      learner: learner
        ? {
            name: learner.name, username: learner.username,
            avatarColor: learner.avatarColor || "#0ea5a4",
            headline: learner.headline || "",
            targetRole: learner.targetRole || "",
          }
        : {
            name: "Former learner", username: "", avatarColor: "#64748b",
            headline: "", targetRole: "",
          },
      projectTitle: cert.projectTitle || "",
      projectLiveUrl: cert.projectLiveUrl || "",
      projectGithubUrl: cert.projectGithubUrl || "",
    },
    valid: true,
  });
});

app.get("/api/certificates/me", requireAuth, (req, res) => {
  const certificates = db.certificates
    .filter((c) => c.userId === req.user.id)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .map(publicCertificate);
  res.json({ certificates });
});

// ---- Phase 3: Talent directory -------------------------------------------------------------
app.get("/api/talent", optionalAuth, (req, res) => {
  const q = clean(req.query.q, 100).toLowerCase();
  const skill = clean(req.query.skill, 100).toLowerCase();
  const role = clean(req.query.role, 100).toLowerCase();
  const minLevel = Number(req.query.level);
  const talent = db.users
    .filter((u) => u.role !== "admin" && (u.verifiedSkills || []).length >= 1)
    .filter((u) => !skill || (u.verifiedSkills || []).some(
      (s) => s.name.toLowerCase().includes(skill)))
    .filter((u) => !role ||
      (u.targetRole || "").toLowerCase().includes(role) ||
      (u.headline || "").toLowerCase().includes(role) ||
      (u.role || "").toLowerCase().includes(role))
    .filter((u) => !Number.isFinite(minLevel) || minLevel <= 0 ||
      levelFromXp(u.xp) >= minLevel)
    .filter((u) => !q ||
      u.name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.headline || "").toLowerCase().includes(q) ||
      (u.targetRole || "").toLowerCase().includes(q) ||
      (u.verifiedSkills || []).some((s) => s.name.toLowerCase().includes(q)))
    .sort((a, b) =>
      (b.verifiedSkills || []).length - (a.verifiedSkills || []).length ||
      (b.xp || 0) - (a.xp || 0))
    .map((u) => ({
      user: publicUser(u, req.user),
      verifiedSkills: u.verifiedSkills || [],
      projects: (u.projects || []).slice(0, 3),
      projectCount: (u.projects || []).length,
      endorsementCount: (u.endorsements || []).length,
    }));
  res.json({ talent });
});


// ---- Phase 4: Leaderboard ---------------------------------------------------
// Weekly = XP earned in the last 7 days (from xpLog); all-time = total XP.
// Only public profile fields are exposed (never emails). Admin excluded.
app.get("/api/leaderboard", optionalAuth, (req, res) => {
  const period = req.query.period === "all" ? "all" : "week";
  const days = [];
  for (let d = 6; d >= 0; d -= 1) days.push(dateKey(new Date(Date.now() - d * 86400e3)));
  const weekXpOf = (u) => days.reduce((sum, d) => sum + ((u.xpLog || {})[d] || 0), 0);
  const ranked = db.users
    .filter((u) => u.role !== "admin")
    .map((u) => ({
      user: u, weekXp: weekXpOf(u),
      score: period === "all" ? (u.xp || 0) : weekXpOf(u),
    }))
    .sort((a, b) => b.score - a.score || (b.user.streak || 0) - (a.user.streak || 0) || (b.user.xp || 0) - (a.user.xp || 0));
  const entry = (r, i) => ({
    rank: i + 1,
    username: r.user.username, name: r.user.name,
    avatarColor: r.user.avatarColor || "#0ea5a4",
    verified: Boolean(r.user.verified), role: r.user.role || "learner",
    level: levelFromXp(r.user.xp), streak: r.user.streak || 0,
    xp: r.user.xp || 0, weekXp: r.weekXp, score: r.score,
    isMe: Boolean(req.user && req.user.id === r.user.id),
  });
  const entries = ranked.slice(0, 50).map(entry);
  let me = null;
  if (req.user) {
    const idx = ranked.findIndex((r) => r.user.id === req.user.id);
    if (idx >= 0) me = entry(ranked[idx], idx);
  }
  res.json({ period, weekStart: days[0], weekEnd: days[6], entries, me, total: ranked.length });
});

// ---- Phase 4: Web Push (optional, free, off without VAPID keys) -------------
let webPushLib = null;
async function getWebPush() {
  if (!PUSH_ENABLED) return null;
  if (!webPushLib) {
    const mod = await import("web-push");
    webPushLib = mod.default || mod;
    webPushLib.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  }
  return webPushLib;
}
async function sendPushToUser(user, payload) {
  const lib = await getWebPush();
  if (!lib || !user) return { sent: 0, enabled: PUSH_ENABLED };
  const subs = user.pushSubscriptions || [];
  let sent = 0;
  const alive = [];
  for (const sub of subs) {
    try {
      await lib.sendNotification(sub, JSON.stringify(payload));
      sent += 1; alive.push(sub);
    } catch (err) {
      if (err && (err.statusCode === 404 || err.statusCode === 410)) continue; // gone
      alive.push(sub);
    }
  }
  if (alive.length !== subs.length) {
    user.pushSubscriptions = alive;
    await persist("users", user);
  }
  return { sent, enabled: true };
}
app.get("/api/push/config", (_req, res) => {
  res.json({ enabled: PUSH_ENABLED, publicKey: PUSH_ENABLED ? VAPID_PUBLIC_KEY : "" });
});
app.post("/api/push/subscribe", requireAuth, wrap(async (req, res) => {
  const sub = req.body?.subscription;
  if (!sub || typeof sub.endpoint !== "string" || !sub.keys?.p256dh || !sub.keys?.auth) {
    return res.status(400).json({ error: "A valid push subscription is required" });
  }
  req.user.pushSubscriptions = req.user.pushSubscriptions || [];
  if (!req.user.pushSubscriptions.some((x) => x.endpoint === sub.endpoint)) {
    req.user.pushSubscriptions.push({ endpoint: sub.endpoint, keys: sub.keys });
    await persist("users", req.user);
  }
  res.json({ ok: true, enabled: PUSH_ENABLED, subscriptions: req.user.pushSubscriptions.length });
}));
app.post("/api/push/unsubscribe", requireAuth, wrap(async (req, res) => {
  const endpoint = clean(req.body?.endpoint, 1000);
  req.user.pushSubscriptions = (req.user.pushSubscriptions || [])
    .filter((x) => x.endpoint !== endpoint);
  await persist("users", req.user);
  res.json({ ok: true, subscriptions: req.user.pushSubscriptions.length });
}));
app.post("/api/push/test", requireAuth, wrap(async (req, res) => {
  if (!PUSH_ENABLED) {
    return res.json({ ok: false, enabled: false, sent: 0,
      message: "Push is not configured on the server yet (VAPID keys missing)." });
  }
  const due = (req.user.revisions || []).filter((r) => new Date(r.dueAt) <= new Date()).length;
  const result = await sendPushToUser(req.user, {
    title: "Kovimera reminder",
    body: due > 0
      ? `You have ${due} revision${due === 1 ? "" : "s"} due. A few minutes keeps your streak alive.`
      : "Your streak is waiting — complete one small lesson today.",
    url: due > 0 ? "/revision" : "/learn",
  });
  res.json({ ok: result.sent > 0, enabled: true, sent: result.sent });
}));
// Admin: send revision/streak reminders to every subscribed learner.
// (Manual trigger for now — schedule it later with any free cron pinger.)
app.post("/api/admin/push/reminders", requireAuth, requireAdmin, wrap(async (_req, res) => {
  if (!PUSH_ENABLED) return res.json({ ok: false, enabled: false, sent: 0, users: 0 });
  let sent = 0, users = 0;
  for (const u of db.users) {
    if (!(u.pushSubscriptions || []).length) continue;
    const due = (u.revisions || []).filter((r) => new Date(r.dueAt) <= new Date()).length;
    const r = await sendPushToUser(u, {
      title: "Kovimera reminder",
      body: due > 0
        ? `You have ${due} revision${due === 1 ? "" : "s"} due today.`
        : "Keep your streak alive — one small lesson today.",
      url: due > 0 ? "/revision" : "/learn",
    });
    if (r.sent > 0) { sent += r.sent; users += 1; }
  }
  res.json({ ok: true, enabled: true, sent, users });
}));

// ---- Admin ----------------------------------------------------------------------
app.delete("/api/admin/posts/:id", requireAuth, requireAdmin, wrap(async (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  await deletePostCascade(post);
  res.json({ ok: true });
}));

const ASSIGNABLE_ROLES = ["learner", "mentor", "moderator", "admin"];
async function changeUserRole(req, res, target) {
  const role = clean(req.body?.role, 20);
  if (!ASSIGNABLE_ROLES.includes(role)) {
    return res.status(400).json({
      error: "Role must be learner, mentor, moderator or admin" });
  }
  if (target.id === req.user.id && role !== target.role) {
    return res.status(400).json({ error: "You cannot change your own role" });
  }
  if (target.role === "admin" && role !== "admin" &&
      db.users.filter((u) => u.role === "admin").length <= 1) {
    return res.status(400).json({ error: "Cannot demote the last admin" });
  }
  target.role = role;
  await persist("users", target);
  await addAudit(req, req.user, "user_role_change", target.username);
  res.json({ user: publicUser(target) });
}

app.patch("/api/admin/users/:id/role", requireAuth, requireAdmin, wrap(async (req, res) => {
  const target = byId(db.users, req.params.id);
  if (!target) return res.status(404).json({ error: "User not found" });
  await changeUserRole(req, res, target);
}));

app.patch("/api/admin/users/by-username/:username/role",
  requireAuth, requireAdmin, wrap(async (req, res) => {
    const target = userByUsername(req.params.username);
    if (!target) return res.status(404).json({ error: "User not found" });
    await changeUserRole(req, res, target);
  }));


// ---- Phase 5 routes: learner technology tracks -------------------------------

// ---- Enrollments: max 2 active (courses + technologies combined) -------------
app.get("/api/enrollments", requireAuth, (req, res) => {
  res.json({ enrollments: enrollmentPayload(req.user) });
});

app.post("/api/enrollments", requireAuth, wrap(async (req, res) => {
  const kind = clean(req.body?.kind, 20);
  let key = clean(req.body?.key, 120).toLowerCase();
  if (!["course", "technology"].includes(kind) || !key) {
    return res.status(400).json({ error: "Choose a course or technology to start" });
  }
  // Accept a course title as well as its key.
  if (kind === "course") key = courseKeyOf(key);
  const sel = selectionFor(req.user, kind, key);
  if (!sel) return res.status(404).json({ error: kind === "course" ? "Course not found" : "Technology not found" });
  if (sel.total === 0 && !isStaff(req.user)) {
    return res.status(409).json({ error: `${sel.title} has no published lessons yet, so it cannot be started.`, code: "NOT_AVAILABLE", enrollments: enrollmentPayload(req.user) });
  }
  if (sel.completed) {
    return res.json({ ok: true, alreadyCompleted: true, selection: sel, enrollments: enrollmentPayload(req.user) });
  }
  if (sel.active) {
    // Already active (explicit or grandfathered from earlier progress):
    // materialise grandfathered selections so they are visible as enrolled.
    if (!sel.enrolled) {
      req.user.enrollments = req.user.enrollments || [];
      req.user.enrollments.push({ kind, key, startedAt: new Date().toISOString(), completedAt: null, grandfathered: true });
      await persist("users", req.user);
    }
    return res.json({ ok: true, alreadyActive: true, selection: selectionFor(req.user, kind, key), enrollments: enrollmentPayload(req.user) });
  }
  const payload = enrollmentPayload(req.user);
  if (payload.full) {
    return res.status(409).json({
      error: `Your 2 learning slots are full (${payload.active.map((a) => a.title).join(" + ")}). Courses and technologies count together, so finish one before starting ${sel.title}.`,
      code: "ACTIVE_LIMIT",
      enrollments: payload,
    });
  }
  req.user.enrollments = req.user.enrollments || [];
  req.user.enrollments.push({ kind, key, startedAt: new Date().toISOString(), completedAt: null });
  await persist("users", req.user);
  res.status(201).json({ ok: true, selection: selectionFor(req.user, kind, key), enrollments: enrollmentPayload(req.user) });
}));

// Admin reset: the only way out of an unfinished selection. Removes the
// enrollment AND clears that selection's progress so the slot truly frees.
app.get("/api/admin/users/by-username/:username/enrollments",
  requireAuth, requireAdmin, (req, res) => {
    const target = db.users.find((u) => u.username === clean(req.params.username, 40).toLowerCase());
    if (!target) return res.status(404).json({ error: "User not found" });
    res.json({ username: target.username, enrollments: enrollmentPayload(target) });
  });
app.post("/api/admin/users/by-username/:username/enrollments/reset",
  requireAuth, requireAdmin, wrap(async (req, res) => {
    const target = db.users.find((u) => u.username === clean(req.params.username, 40).toLowerCase());
    if (!target) return res.status(404).json({ error: "User not found" });
    const kind = clean(req.body?.kind, 20);
    let key = clean(req.body?.key, 120).toLowerCase();
    if (kind === "course") key = courseKeyOf(key);
    const sel = selectionFor(target, kind, key);
    if (!sel) return res.status(404).json({ error: "Selection not found" });
    target.enrollments = (target.enrollments || []).filter((e) => !(e.kind === kind && e.key === key));
    if (kind === "course") {
      const track = TRACKS.find((t) => courseKeyOf(t) === key);
      for (const c of ORDERED_CONCEPTS.filter((x) => x.track === track)) {
        if (target.progress) delete target.progress[c.slug];
      }
      target.revisions = (target.revisions || []).filter(
        (r) => !ORDERED_CONCEPTS.some((c) => c.track === track && c.slug === r.conceptSlug));
    } else {
      for (const t of topicsOfTrack(key)) {
        if (target.techProgress) delete target.techProgress[t.slug];
      }
      target.techRevisions = (target.techRevisions || []).filter(
        (r) => !topicsOfTrack(key).some((t) => t.slug === r.topicSlug));
    }
    await persist("users", target);
    await addAudit(req, req.user, "enrollment_reset", `${target.username}:${kind}:${key}`);
    res.json({ ok: true, username: target.username, enrollments: enrollmentPayload(target) });
  }));

app.get("/api/tech-tracks", optionalAuth, (req, res) => {
  const tracks = techTracksSorted().map((track) => {
    const published = topicsOfTrack(track.slug, { publishedOnly: true });
    const visible = isStaff(req.user) ? topicsOfTrack(track.slug) : published;
    const modules = [];
    const moduleByTitle = new Map();
    visible.forEach((topic) => {
      const index = published.findIndex((t) => t.slug === topic.slug);
      const title = topic.moduleTitle || "Topics";
      if (!moduleByTitle.has(title)) {
        const mod = { title, topics: [] };
        moduleByTitle.set(title, mod);
        modules.push(mod);
      }
      const entry = req.user ? techProgressEntry(req.user, topic.slug) : null;
      moduleByTitle.get(title).topics.push({
        slug: topic.slug, title: topic.title, summary: topic.summary || "",
        order: topic.order, minutes: topic.minutes,
        status: index >= 0 ? techStatusFor(req.user, published, index)
          : (req.user && techProgressEntry(req.user, topic.slug)?.examPassed ? "passed" : "current"),
        draft: topic.status !== "published",
        hasVideo: videoOf(topic).hasVideo,
        examPassed: Boolean(entry && entry.examPassed),
        bestScore: entry && entry.bestScore !== undefined ? entry.bestScore : null,
        practiceTotal: practiceTasksOf(topic).length,
      });
    });
    const passedCount = published.filter((t) => {
      const entry = req.user ? techProgressEntry(req.user, t.slug) : null;
      return entry && entry.examPassed;
    }).length;
    return {
      slug: track.slug, name: track.name, description: track.description || "",
      enrollment: req.user ? selectionFor(req.user, "technology", track.slug) : null,
      totalTopics: published.length, passedCount,
      percent: published.length ? Math.round((passedCount / published.length) * 100) : 0,
      modules,
    };
  });
  res.json({ tracks, enrollments: enrollmentPayload(req.user) });
});

app.get("/api/tech-tracks/:trackSlug/topics/:slug", requireAuth, (req, res) => {
  const resolved = resolveLearnerTopic(req, res);
  if (!resolved) return;
  const { topic, status } = resolved;
  const { hasVideo, youtubeId, variants } = videoOf(topic);
  // Exam answers and cheat-sheet content NEVER leave the server here.
  // Video variants + captions go only to enrolled, unlocked learners
  // (resolveLearnerTopic above enforces enrollment + sequential lock).
  res.json({
    topic: {
      slug: topic.slug, title: topic.title, summary: topic.summary || "",
      moduleTitle: topic.moduleTitle || "", order: topic.order, minutes: topic.minutes,
      lesson: topic.lesson, practice: topic.practice || null,
      practiceTasks: practiceTasksOf(topic).map(publicPracticeTask),
      hasVideo, youtubeId, videoUrl: topic.videoUrl || "",
      videos: variants, captions: captionsOf(topic),
      videoDurationSec: topic.videoDurationSec || 0,
    },
    progress: techProgressPayload(req.user, topic, status),
    watermark: { name: req.user.name, email: req.user.email },
  });
});

app.post("/api/tech-tracks/:trackSlug/topics/:slug/watch", requireAuth, wrap(async (req, res) => {
  const resolved = resolveLearnerTopic(req, res);
  if (!resolved) return;
  const { topic, status } = resolved;
  const watchedPercent = Number(req.body?.watchedPercent);
  const completed = req.body?.completed === true;
  if (req.body?.watchedPercent !== undefined &&
      (!Number.isFinite(watchedPercent) || watchedPercent < 0 || watchedPercent > 100)) {
    return res.status(400).json({ error: "watchedPercent must be a number between 0 and 100" });
  }
  const entry = techProgressEntry(req.user, topic.slug, true);
  if (Number.isFinite(watchedPercent)) {
    entry.watchedPercent = Math.max(entry.watchedPercent || 0, Math.round(watchedPercent));
  }
  if (completed) {
    entry.videoCompleted = true;
    entry.watchedPercent = 100;
  }
  await persist("users", req.user);
  res.json({ progress: techProgressPayload(req.user, topic, status) });
}));

app.post("/api/tech-tracks/:trackSlug/topics/:slug/practice/:taskId/complete",
  requireAuth, wrap(async (req, res) => {
    const resolved = resolveLearnerTopic(req, res);
    if (!resolved) return;
    const { topic } = resolved;
    const task = practiceTasksOf(topic).find((t) => t.id === req.params.taskId);
    if (!task) return res.status(404).json({ error: "Practice task not found" });
    const code = typeof req.body?.code === "string" ? req.body.code.slice(0, 20000) : "";
    if (!code.trim()) return res.status(400).json({ error: "Write some code first, then check it" });
    const checks = Array.isArray(task.checkContains) ? task.checkContains : [];
    const lower = code.toLowerCase();
    const missing = checks.filter((needle) => !lower.includes(String(needle).toLowerCase()));
    const correct = missing.length === 0;
    const entry = techProgressEntry(req.user, topic.slug, true);
    entry.practiceDone = entry.practiceDone || {};
    if (correct) {
      entry.practiceDone[task.id] = true;
      recordActivity(req.user);
      await persist("users", req.user);
    }
    const practice = practiceState(req.user, topic);
    res.json({
      ok: true, correct,
      feedback: correct
        ? "Correct — practice task complete. Well done!"
        : `Not quite yet. ${task.hint || "Compare your code with the lesson example and try again."}`,
      practiceDoneCount: practice.practiceDoneCount,
      practiceTotal: practice.practiceTotal,
      practiceCompleted: practice.practiceCompleted,
    });
  }));

app.post("/api/tech-tracks/:trackSlug/topics/:slug/exam/start",
  requireAuth, examRateLimit, wrap(async (req, res) => {
    noStore(res);
    const resolved = resolveLearnerTopic(req, res);
    if (!resolved) return;
    const { topic, trackSlug } = resolved;
    const entry = techProgressEntry(req.user, topic.slug, true);
    if (!isStaff(req.user) && !entry.videoCompleted) {
      return res.status(403).json({
        error: videoOf(topic).hasVideo
          ? "Finish watching the video before starting the exam"
          : "Mark the lesson as studied before starting the exam",
      });
    }
    const practice = practiceState(req.user, topic);
    if (!isStaff(req.user) && !practice.practiceCompleted) {
      return res.status(403).json({
        error: `Complete all practice tasks before the exam (${practice.practiceDoneCount}/${practice.practiceTotal} done)`,
        practiceDoneCount: practice.practiceDoneCount,
        practiceTotal: practice.practiceTotal,
      });
    }
    if (!isStaff(req.user) && entry.cooldownUntil && new Date(entry.cooldownUntil).getTime() > Date.now()) {
      return res.status(403).json({
        error: "You are in a cooldown after a failed attempt — revise, then try again",
        cooldownUntil: entry.cooldownUntil,
      });
    }
    const bank = topic.exam?.questions || [];
    if (!bank.length) return res.status(400).json({ error: "This topic has no exam questions yet" });
    const passMark = topic.exam?.passMark || TECH_EXAM_PASS_DEFAULT;
    const durationSec = topic.exam?.durationSec || Math.max(300, bank.length * 60);
    // Shuffle questions and options; the answer mapping stays server-side.
    const questions = shuffle(bank).map((item, i) => {
      const optionOrder = shuffle(item.options.map((text, index) => ({ text, index })));
      return {
        id: `q_${i + 1}`, q: item.q,
        options: optionOrder.map((o) => o.text),
        answer: optionOrder.findIndex((o) => o.index === item.answer),
        explain: item.explain || "",
        topicTag: item.topicTag || topic.moduleTitle || "",
        videoTimestampSec: item.videoTimestampSec || 0,
      };
    });
    const now = new Date();
    const attempt = {
      id: `te_${randomUUID()}`, kind: "exam", userId: req.user.id,
      trackSlug, topicSlug: topic.slug, status: "in-progress",
      questions, answers: null, score: null, passed: null,
      tabSwitches: 0, passMark, durationSec,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + durationSec * 1000).toISOString(),
      submittedAt: null, cooldownUntil: null,
    };
    db.techExamAttempts.unshift(attempt);
    await persist("techExamAttempts", attempt);
    res.status(201).json({
      attemptId: attempt.id, expiresAt: attempt.expiresAt,
      durationSec, passMark,
      questions: questions.map(({ id, q, options }) => ({ id, q, options })),
    });
  }));

app.post("/api/tech-tracks/:trackSlug/topics/:slug/exam/submit",
  requireAuth, examRateLimit, wrap(async (req, res) => {
    noStore(res);
    const resolved = resolveLearnerTopic(req, res);
    if (!resolved) return;
    const { topic, published, index, trackSlug } = resolved;
    const attemptId = clean(req.body?.attemptId, 120);
    const attempt = db.techExamAttempts.find((a) => a.id === attemptId);
    if (!attempt || attempt.userId !== req.user.id ||
        attempt.topicSlug !== topic.slug || attempt.kind !== "exam") {
      return res.status(404).json({ error: "Exam attempt not found" });
    }
    if (attempt.status !== "in-progress") {
      return res.status(409).json({ error: "This attempt was already submitted" });
    }
    if (new Date(attempt.expiresAt).getTime() + 30 * 1000 < Date.now()) {
      attempt.status = "expired";
      await persist("techExamAttempts", attempt);
      return res.status(410).json({ error: "This attempt has expired — start a fresh one" });
    }
    const answers = req.body?.answers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      return res.status(400).json({ error: "answers must be an object of questionId to option index" });
    }
    const tabSwitches = clampInt(req.body?.tabSwitches, 0, 10000, 0);
    const results = attempt.questions.map((q) => {
      const chosen = Number.isInteger(answers[q.id]) ? answers[q.id] : -1;
      return {
        id: q.id, q: q.q, correct: chosen === q.answer,
        chosen, answer: q.answer, explain: q.explain,
        topicTag: q.topicTag || "", tag: q.topicTag || "",
        videoTimestampSec: q.videoTimestampSec || 0,
        chosenText: chosen >= 0 ? q.options[chosen] || "" : "",
        answerText: q.options[q.answer] || "",
      };
    });
    const correctCount = results.filter((r) => r.correct).length;
    const score = Math.round((correctCount / attempt.questions.length) * 100);
    const passMark = attempt.passMark || TECH_EXAM_PASS_DEFAULT;
    const passed = score >= passMark;
    const now = new Date();
    attempt.answers = answers;
    attempt.tabSwitches = tabSwitches;
    attempt.score = score;
    attempt.passed = passed;
    attempt.status = passed ? "passed" : "failed";
    attempt.submittedAt = now.toISOString();

    const entry = techProgressEntry(req.user, topic.slug, true);
    entry.attempts = (entry.attempts || 0) + 1;
    entry.bestScore = Math.max(entry.bestScore || 0, score);
    let cooldownUntil = null;
    let certificateCode = null;
    if (passed) {
      const firstPass = !entry.examPassed;
      entry.examPassed = true;
      entry.passedAt = entry.passedAt || now.toISOString();
      entry.cooldownUntil = null;
      if (firstPass && !entry.xpAwarded) {
        entry.xpAwarded = true;
        awardXp(req.user, TECH_EXAM_XP);
      }
      if (scheduleTechRevision(req.user, topic.slug)) {
        await notify(req.user.id, null, "revision",
          `Revision scheduled for "${topic.title}" — first review in 1 day, then 3, 7 and 30 days.`);
      }
      const cert = await maybeIssueTechCertificate(req.user, trackSlug);
      certificateCode = cert ? cert.code : null;
    } else {
      cooldownUntil = new Date(now.getTime() + TECH_EXAM_COOLDOWN_MS).toISOString();
      entry.cooldownUntil = cooldownUntil;
      attempt.cooldownUntil = cooldownUntil;
    }
    const wrong = results.filter((r) => !r.correct);
    await saveTechMistakes(req.user, topic, wrong);
    await persist("techExamAttempts", attempt);
    recordActivity(req.user);
    await persist("users", req.user);
    await addAudit(req, req.user, passed ? "exam_pass" : "exam_fail", topic.slug);
    res.json({
      passed, score, passMark, correctCount,
      totalCount: attempt.questions.length,
      results: results.map(({ id, correct, chosen, answer, explain, tag, videoTimestampSec }) =>
        ({ id, correct, chosen, answer, explain, tag, videoTimestampSec })),
      weakAreas: weakAreasFrom(wrong),
      cooldownUntil,
      cheatSheetUnlocked: Boolean(entry.examPassed),
      nextTopicSlug: passed && published[index + 1] ? published[index + 1].slug : null,
      certificateCode,
    });
  }));

app.get("/api/tech-tracks/:trackSlug/topics/:slug/cheatsheet",
  requireAuth, cheatSheetRateLimit, wrap(async (req, res) => {
    noStore(res);
    const resolved = resolveLearnerTopic(req, res);
    if (!resolved) return;
    const { topic } = resolved;
    const entry = techProgressEntry(req.user, topic.slug);
    if (!isStaff(req.user) && (!entry || !entry.examPassed)) {
      return res.status(403).json({ error: "Pass the exam to unlock this cheat sheet" });
    }
    const date = new Date().toISOString().slice(0, 10);
    await addAudit(req, req.user, "cheatsheet_view", topic.slug);
    res.json({
      title: topic.title,
      sections: topic.cheatSheet?.sections || [],
      code: topic.cheatSheet?.code || "",
      verifyCode: cheatSheetVerifyCode(req.user, topic),
      watermark: { name: req.user.name, email: req.user.email, date },
    });
  }));

app.post("/api/tech-tracks/:trackSlug/topics/:slug/cheatsheet-token",
  requireAuth, cheatSheetTokenRateLimit, wrap(async (req, res) => {
    noStore(res);
    const resolved = resolveLearnerTopic(req, res);
    if (!resolved) return;
    const { topic } = resolved;
    const entry = techProgressEntry(req.user, topic.slug);
    if (!isStaff(req.user) && (!entry || !entry.examPassed)) {
      return res.status(403).json({ error: "Pass the exam to unlock this cheat sheet" });
    }
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const token = jwt.sign(
      { sub: req.user.id, purpose: "cheatsheet", topicSlug: topic.slug },
      CONTENT_TOKEN_SECRET, { expiresIn: "5m" });
    await addAudit(req, req.user, "cheatsheet_token", topic.slug);
    res.json({
      token, expiresAt: expiresAt.toISOString(),
      url: `/api/cheatsheets/${topic.slug}?token=${encodeURIComponent(token)}`,
    });
  }));

// Watermarked cheat-sheet PDF. Token is short-lived and bound to one learner;
// if an Authorization header is also present it must be the same learner.
app.get("/api/cheatsheets/:slug", wrap(async (req, res) => {
  noStore(res);
  const slug = clean(req.params.slug, 120).toLowerCase();
  const token = clean(req.query.token, 2000);
  let payload;
  try {
    payload = jwt.verify(token, CONTENT_TOKEN_SECRET);
  } catch {
    return res.status(403).json({ error: "This cheat-sheet link is invalid or has expired" });
  }
  if (payload.purpose !== "cheatsheet" || payload.topicSlug !== slug) {
    return res.status(403).json({ error: "This cheat-sheet link is invalid or has expired" });
  }
  if (req.headers.authorization) {
    const viewer = readViewer(req);
    if (!viewer || viewer.id !== payload.sub) {
      return res.status(403).json({ error: "This cheat sheet belongs to another learner" });
    }
  }
  const user = byId(db.users, payload.sub);
  const topic = techTopicBySlug(slug);
  if (!user || !topic || (topic.status !== "published" && !isStaff(user))) {
    return res.status(404).json({ error: "Cheat sheet not found" });
  }
  const entry = techProgressEntry(user, topic.slug);
  if (!isStaff(user) && (!entry || !entry.examPassed)) {
    return res.status(403).json({ error: "Pass the exam to unlock this cheat sheet" });
  }
  const dateStr = new Date().toISOString().slice(0, 10);
  const verifyCode = cheatSheetVerifyCode(user, topic);
  const pdf = buildCheatSheetPdf({ topic, user, verifyCode, dateStr });
  await addAudit(req, user, "cheatsheet_pdf", topic.slug);
  // Allow the trusted client origin to embed the PDF; API framing stays denied.
  res.removeHeader("X-Frame-Options");
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${topic.slug}-cheatsheet.pdf"`,
    "Content-Length": String(pdf.length),
    "Content-Security-Policy":
      `default-src 'none'; frame-ancestors 'self' ${clientOrigins.join(" ")}; base-uri 'none'`,
  });
  res.send(pdf);
}));

// ---- Phase 5: Revision ---------------------------------------------------------
app.get("/api/tech-revision", requireAuth, (req, res) => {
  const now = Date.now();
  const items = (req.user.techRevisions || []).map((r) => {
    const topic = techTopicBySlug(r.topicSlug);
    return {
      topicSlug: r.topicSlug,
      topicTitle: topic ? topic.title : r.topicSlug,
      stage: r.stage, dueAt: r.dueAt, lastResult: r.lastResult || null,
    };
  }).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const due = items.filter((i) => new Date(i.dueAt).getTime() <= now);
  const upcoming = items.filter((i) => new Date(i.dueAt).getTime() > now);
  res.json({ due, upcoming, dueCount: due.length });
});

app.post("/api/tech-revision/:slug/start", requireAuth, examRateLimit, wrap(async (req, res) => {
  noStore(res);
  const slug = clean(req.params.slug, 120).toLowerCase();
  const topic = techTopicBySlug(slug);
  if (!topic || (topic.status !== "published" && !isStaff(req.user))) {
    return res.status(404).json({ error: "Topic not found" });
  }
  const entry = techProgressEntry(req.user, slug);
  if (!isStaff(req.user) && (!entry || !entry.examPassed)) {
    return res.status(403).json({ error: "Pass the topic exam before revising it" });
  }
  // Early revision is allowed; the due list still follows the 1/3/7/30 schedule.
  req.user.techRevisions = req.user.techRevisions || [];
  let revision = req.user.techRevisions.find((r) => r.topicSlug === slug);
  if (!revision) {
    revision = scheduleTechRevision(req.user, slug);
    await persist("users", req.user);
  }
  const bank = topic.exam?.questions || [];
  if (!bank.length) return res.status(400).json({ error: "This topic has no revision questions yet" });
  const questions = shuffle(bank).slice(0, 3).map((item, i) => {
    const optionOrder = shuffle(item.options.map((text, index) => ({ text, index })));
    return {
      id: `q_${i + 1}`, q: item.q,
      options: optionOrder.map((o) => o.text),
      answer: optionOrder.findIndex((o) => o.index === item.answer),
      explain: item.explain || "",
      topicTag: item.topicTag || topic.moduleTitle || "",
      videoTimestampSec: item.videoTimestampSec || 0,
    };
  });
  const now = new Date();
  const attempt = {
    id: `tr_${randomUUID()}`, kind: "revision", userId: req.user.id,
    trackSlug: topic.trackSlug, topicSlug: slug, status: "in-progress",
    questions, answers: null, score: null, passed: null, tabSwitches: 0,
    passMark: TECH_EXAM_PASS_DEFAULT, durationSec: 600, stage: revision.stage,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
    submittedAt: null, cooldownUntil: null,
  };
  db.techExamAttempts.unshift(attempt);
  await persist("techExamAttempts", attempt);
  res.status(201).json({
    attemptId: attempt.id, stage: revision.stage,
    expiresAt: attempt.expiresAt,
    questions: questions.map(({ id, q, options }) => ({ id, q, options })),
  });
}));

app.post("/api/tech-revision/:slug/submit", requireAuth, examRateLimit, wrap(async (req, res) => {
  noStore(res);
  const slug = clean(req.params.slug, 120).toLowerCase();
  const topic = techTopicBySlug(slug);
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  const attempt = db.techExamAttempts.find((a) => a.id === clean(req.body?.attemptId, 120));
  if (!attempt || attempt.userId !== req.user.id ||
      attempt.topicSlug !== slug || attempt.kind !== "revision") {
    return res.status(404).json({ error: "Revision attempt not found" });
  }
  if (attempt.status !== "in-progress") {
    return res.status(409).json({ error: "This attempt was already submitted" });
  }
  if (new Date(attempt.expiresAt).getTime() + 30 * 1000 < Date.now()) {
    attempt.status = "expired";
    await persist("techExamAttempts", attempt);
    return res.status(410).json({ error: "This attempt has expired — start a fresh one" });
  }
  const answers = req.body?.answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return res.status(400).json({ error: "answers must be an object of questionId to option index" });
  }
  const results = attempt.questions.map((q) => {
    const chosen = Number.isInteger(answers[q.id]) ? answers[q.id] : -1;
    return {
      id: q.id, q: q.q, correct: chosen === q.answer, chosen,
      answer: q.answer, explain: q.explain, tag: q.topicTag || "",
      videoTimestampSec: q.videoTimestampSec || 0,
      chosenText: chosen >= 0 ? q.options[chosen] || "" : "",
      answerText: q.options[q.answer] || "",
    };
  });
  const score = Math.round(
    (results.filter((r) => r.correct).length / attempt.questions.length) * 100);
  const passed = score >= TECH_EXAM_PASS_DEFAULT;
  const now = new Date();
  attempt.answers = answers;
  attempt.score = score;
  attempt.passed = passed;
  attempt.status = passed ? "passed" : "failed";
  attempt.submittedAt = now.toISOString();
  req.user.techRevisions = req.user.techRevisions || [];
  let revision = req.user.techRevisions.find((r) => r.topicSlug === slug);
  if (!revision) revision = scheduleTechRevision(req.user, slug);
  revision.lastResult = { score, passed, at: now.toISOString() };
  if (passed) {
    revision.stage = Math.min(TECH_REVISION_DAYS.length, (revision.stage || 1) + 1);
    const days = TECH_REVISION_DAYS[revision.stage - 1];
    revision.dueAt = new Date(now.getTime() + days * 86400e3).toISOString();
  } else {
    revision.dueAt = new Date(now.getTime() + 86400e3).toISOString();
  }
  await saveTechMistakes(req.user, topic, results.filter((r) => !r.correct));
  await persist("techExamAttempts", attempt);
  recordActivity(req.user);
  await persist("users", req.user);
  res.json({
    score, passed, stage: revision.stage, nextDueAt: revision.dueAt,
    results: results.map(({ id, correct, chosen, answer, explain, tag, videoTimestampSec }) =>
      ({ id, correct, chosen, answer, explain, tag, videoTimestampSec })),
  });
}));

// ---- Phase 5: Projects (learner) ------------------------------------------------
app.get("/api/tech-tracks/:trackSlug/projects", requireAuth, (req, res) => {
  const trackSlug = clean(req.params.trackSlug, 60).toLowerCase();
  const projects = db.techProjects
    .filter((p) => p.trackSlug === trackSlug && (p.status === "published" || isStaff(req.user)))
    .sort((a, b) => (a.kind === b.kind ? a.title.localeCompare(b.title) : a.kind === "mini" ? -1 : 1))
    .map((p) => publicProject(p, req.user));
  res.json({ projects });
});

app.post("/api/tech-tracks/:trackSlug/projects/:id/submit", requireAuth, wrap(async (req, res) => {
  const project = db.techProjects.find((p) => p.id === req.params.id);
  if (!project || project.trackSlug !== clean(req.params.trackSlug, 60).toLowerCase() ||
      (project.status !== "published" && !isStaff(req.user))) {
    return res.status(404).json({ error: "Project not found" });
  }
  if (!requireSelectionAccess(req, res, "technology", clean(req.params.trackSlug, 60).toLowerCase(), "this technology")) return;
  const liveUrl = clean(req.body?.liveUrl, 500);
  const githubUrl = clean(req.body?.githubUrl, 500);
  const note = clean(req.body?.note, 2000);
  if (!isHttpUrl(liveUrl)) return res.status(400).json({ error: "liveUrl must be a valid http(s) URL" });
  if (!isHttpUrl(githubUrl)) return res.status(400).json({ error: "githubUrl must be a valid http(s) URL" });
  const submission = {
    id: `ps_${randomUUID()}`, projectId: project.id, userId: req.user.id,
    liveUrl, githubUrl, note, state: "pending", feedback: "",
    reviewedBy: null, reviewedAt: null, createdAt: new Date().toISOString(),
  };
  db.techProjectSubmissions.unshift(submission);
  await persist("techProjectSubmissions", submission);
  res.status(201).json({
    submission: {
      id: submission.id, projectId: project.id, liveUrl, githubUrl, note,
      state: submission.state, createdAt: submission.createdAt,
    },
  });
}));

// ---- Phase 5: Doubts (learner) ----------------------------------------------------
app.post("/api/tech-tracks/:trackSlug/topics/:slug/doubts",
  requireAuth, doubtRateLimit, wrap(async (req, res) => {
    const resolved = resolveLearnerTopic(req, res);
    if (!resolved) return;
    const question = clean(req.body?.question, 2000);
    if (question.length < 5) {
      return res.status(400).json({ error: "Please write your doubt in at least 5 characters" });
    }
    const doubt = {
      id: `dbt_${randomUUID()}`, userId: req.user.id,
      trackSlug: resolved.trackSlug, topicSlug: resolved.topic.slug,
      question, timestampSec: clampInt(req.body?.timestampSec, 0, 86400, 0),
      status: "open", answer: "", answeredBy: null, answeredByName: "",
      answeredAt: null, createdAt: new Date().toISOString(),
    };
    db.techDoubts.unshift(doubt);
    await persist("techDoubts", doubt);
    res.status(201).json({ doubt: publicDoubt(doubt) });
  }));

app.get("/api/tech-tracks/:trackSlug/topics/:slug/doubts", requireAuth, (req, res) => {
  const slug = clean(req.params.slug, 120).toLowerCase();
  const doubts = db.techDoubts
    .filter((d) => d.userId === req.user.id && d.topicSlug === slug)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((d) => publicDoubt(d));
  res.json({ doubts });
});


// ---- Phase 5 routes: content panel (admin + moderator) -------------------------
app.get("/api/admin/content/tracks", requireAuth, requireContentStaff, (req, res) => {
  const tracks = techTracksSorted().map((track) => {
    const all = topicsOfTrack(track.slug);
    const modules = [];
    const moduleByTitle = new Map();
    for (const topic of all) {
      const title = topic.moduleTitle || "Topics";
      if (!moduleByTitle.has(title)) {
        const mod = { title, topics: [] };
        moduleByTitle.set(title, mod);
        modules.push(mod);
      }
      moduleByTitle.get(title).topics.push({
        slug: topic.slug, title: topic.title, summary: topic.summary || "",
        order: topic.order, minutes: topic.minutes, status: topic.status,
        hasVideo: videoOf(topic).hasVideo,
        questionCount: (topic.exam?.questions || []).length,
        practiceTaskCount: practiceTasksOf(topic).length,
      });
    }
    return {
      slug: track.slug, name: track.name, description: track.description || "",
      totalTopics: all.length,
      publishedCount: all.filter((t) => t.status === "published").length,
      draftCount: all.filter((t) => t.status !== "published").length,
      modules,
    };
  });
  res.json({ tracks });
});

app.post("/api/admin/content/tracks", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const name = clean(req.body?.name, 120);
  const slug = clean(req.body?.slug, 60).toLowerCase() || slugify(name);
  if (!name) return res.status(400).json({ error: "Track name is required" });
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)) {
    return res.status(400).json({ error: "Slug must be lowercase letters, numbers or hyphens" });
  }
  if (db.techTracks.some((t) => t.slug === slug)) {
    return res.status(409).json({ error: "A track with this slug already exists" });
  }
  const now = new Date().toISOString();
  const track = {
    id: `track_${slug}`, slug, name,
    description: clean(req.body?.description, 1000),
    order: clampInt(req.body?.order, 0, 1000, db.techTracks.length + 1),
    createdAt: now, updatedAt: now,
  };
  db.techTracks.push(track);
  await persist("techTracks", track);
  await addAudit(req, req.user, "content_track_create", slug);
  res.status(201).json({ track });
}));

app.patch("/api/admin/content/tracks/:slug", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const track = db.techTracks.find((t) => t.slug === clean(req.params.slug, 60).toLowerCase());
  if (!track) return res.status(404).json({ error: "Track not found" });
  if (req.body?.name !== undefined) {
    const name = clean(req.body.name, 120);
    if (!name) return res.status(400).json({ error: "Track name cannot be empty" });
    track.name = name;
  }
  if (req.body?.description !== undefined) track.description = clean(req.body.description, 1000);
  if (req.body?.order !== undefined) track.order = clampInt(req.body.order, 0, 1000, track.order || 0);
  track.updatedAt = new Date().toISOString();
  await persist("techTracks", track);
  await addAudit(req, req.user, "content_track_update", track.slug);
  res.json({ track });
}));

app.delete("/api/admin/content/tracks/:slug", requireAuth, requireAdmin, wrap(async (req, res) => {
  const slug = clean(req.params.slug, 60).toLowerCase();
  const idx = db.techTracks.findIndex((t) => t.slug === slug);
  if (idx < 0) return res.status(404).json({ error: "Track not found" });
  if (db.techTopics.some((t) => t.trackSlug === slug)) {
    return res.status(409).json({ error: "Delete this track's topics first" });
  }
  const [removed] = db.techTracks.splice(idx, 1);
  await removeDoc("techTracks", removed.id);
  await addAudit(req, req.user, "content_track_delete", slug);
  res.json({ ok: true });
}));

app.post("/api/admin/content/topics", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const body = req.body || {};
  const title = clean(body.title, 160);
  let slug = clean(body.slug, 120).toLowerCase();
  if (slug && !/^[a-z0-9][a-z0-9-]{0,119}$/.test(slug)) {
    return res.status(400).json({ error: "Slug must be lowercase letters, numbers or hyphens" });
  }
  if (slug && techTopicBySlug(slug)) {
    return res.status(409).json({ error: "A topic with this slug already exists" });
  }
  if (!slug) {
    if (!title) return res.status(400).json({ error: "Title is required (slug is generated from it)" });
    slug = slugify(title);
    let suffix = 2;
    while (techTopicBySlug(slug)) { slug = `${slugify(title)}-${suffix}`; suffix += 1; }
  }
  const trackSlug = clean(body.trackSlug, 60).toLowerCase();
  const siblings = topicsOfTrack(trackSlug);
  const now = new Date().toISOString();
  const topic = applyTopicInput({
    id: `tt_${slug}`, slug, trackSlug, title, summary: "", moduleTitle: "",
    order: siblings.length ? Math.max(...siblings.map((t) => t.order || 0)) + 1 : 1,
    minutes: 10, status: "draft",
    lesson: { what: "", why: "", how: "", codeExample: "" },
    practice: null, practiceTasks: [], videoUrl: "", videoDurationSec: 0,
    videos: { enMan: "", enWoman: "", bnMan: "", bnWoman: "" },
    captions: { en: "", bn: "" }, scripts: { en: "", bn: "" },
    exam: { passMark: TECH_EXAM_PASS_DEFAULT, durationSec: 600, questions: [] },
    cheatSheet: { sections: [], code: "" },
    createdAt: now, updatedAt: now,
    createdBy: req.user.id, updatedBy: req.user.id,
  }, body);
  topic.slug = slug; // slug is fixed at creation
  const error = validateTopicForSave(topic);
  if (error) return res.status(400).json({ error });
  db.techTopics.push(topic);
  await persist("techTopics", topic);
  await addAudit(req, req.user, "content_topic_create", slug);
  res.status(201).json({ topic });
}));

app.get("/api/admin/content/topics/:slug", requireAuth, requireContentStaff, (req, res) => {
  const topic = techTopicBySlug(clean(req.params.slug, 120).toLowerCase());
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  res.json({ topic });
});

app.patch("/api/admin/content/topics/:slug", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const topic = techTopicBySlug(clean(req.params.slug, 120).toLowerCase());
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  const before = JSON.parse(JSON.stringify(topic));
  applyTopicInput(topic, req.body || {});
  topic.slug = before.slug;
  topic.id = before.id;
  const error = validateTopicForSave(topic);
  if (error) {
    Object.assign(topic, before);
    return res.status(400).json({ error });
  }
  topic.updatedAt = new Date().toISOString();
  topic.updatedBy = req.user.id;
  await persist("techTopics", topic);
  await addAudit(req, req.user, "content_topic_update", topic.slug);
  res.json({ topic });
}));

app.delete("/api/admin/content/topics/:slug", requireAuth, requireAdmin, wrap(async (req, res) => {
  const slug = clean(req.params.slug, 120).toLowerCase();
  const idx = db.techTopics.findIndex((t) => t.slug === slug);
  if (idx < 0) return res.status(404).json({ error: "Topic not found" });
  const [removed] = db.techTopics.splice(idx, 1);
  await removeDoc("techTopics", removed.id);
  await addAudit(req, req.user, "content_topic_delete", slug);
  res.json({ ok: true });
}));

// Earlier contract alias: set/clear a topic video from the panel.
app.patch("/api/admin/tech-topics/:slug", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const topic = techTopicBySlug(clean(req.params.slug, 120).toLowerCase());
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  const before = JSON.parse(JSON.stringify(topic));
  applyTopicInput(topic, {
    ...(req.body?.videoUrl !== undefined ? { videoUrl: req.body.videoUrl } : {}),
    ...(req.body?.videos !== undefined ? { videos: req.body.videos } : {}),
    ...(req.body?.captions !== undefined ? { captions: req.body.captions } : {}),
    ...(req.body?.scripts !== undefined ? { scripts: req.body.scripts } : {}),
  });
  const error = validateTopicForSave(topic);
  if (error) {
    Object.assign(topic, before);
    return res.status(400).json({ error });
  }
  if (req.body?.videoDurationSec !== undefined) {
    topic.videoDurationSec = clampInt(req.body.videoDurationSec, 0, 86400, 0);
  }
  topic.updatedAt = new Date().toISOString();
  topic.updatedBy = req.user.id;
  await persist("techTopics", topic);
  await addAudit(req, req.user, "content_topic_video", topic.slug);
  const { hasVideo, youtubeId, variants } = videoOf(topic);
  res.json({ slug: topic.slug, hasVideo, youtubeId, videoUrl: topic.videoUrl,
    videos: variants, captions: captionsOf(topic) });
}));

// ---- Panel: lesson-pack import (admin + moderator) -----------------------------
// Body: { topics: [ { slug, ...topic fields } ] } — each entry patches the
// existing topic with that slug (videos/captions/scripts/exam/cheatSheet/
// lesson/title/...). Unknown slugs are reported, never silently created.
app.post("/api/admin/content/import", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const entries = Array.isArray(req.body?.topics) ? req.body.topics
    : Array.isArray(req.body) ? req.body : null;
  if (!entries || !entries.length) {
    return res.status(400).json({ error: "Send { topics: [ { slug, ... } ] } with at least one topic" });
  }
  if (entries.length > 50) {
    return res.status(400).json({ error: "Import at most 50 topics at a time" });
  }
  const results = [];
  for (const entry of entries) {
    const slug = clean(entry?.slug, 120).toLowerCase();
    const topic = slug ? techTopicBySlug(slug) : null;
    if (!topic) {
      results.push({ slug: slug || "(missing)", ok: false, error: "Topic not found" });
      continue;
    }
    const before = JSON.parse(JSON.stringify(topic));
    const { slug: _slug, packSlug: _pack, ...fields } = entry;
    // Import never wipes existing links/captions with empty placeholders:
    // drop empty video/caption/script values (clear them in the editor).
    if (fields.videos && typeof fields.videos === "object") {
      fields.videos = Object.fromEntries(Object.entries(fields.videos)
        .filter(([, v]) => (typeof v === "string" ? v.trim() : v?.url)));
    }
    for (const group of ["captions", "scripts"]) {
      if (fields[group] && typeof fields[group] === "object") {
        fields[group] = Object.fromEntries(Object.entries(fields[group])
          .filter(([, v]) => typeof v === "string" && v.trim()));
      }
    }
    applyTopicInput(topic, fields);
    topic.slug = before.slug;
    topic.id = before.id;
    const error = validateTopicForSave(topic);
    if (error) {
      Object.assign(topic, before);
      results.push({ slug, ok: false, error });
      continue;
    }
    topic.updatedAt = new Date().toISOString();
    topic.updatedBy = req.user.id;
    await persist("techTopics", topic);
    results.push({ slug, ok: true, hasVideo: videoOf(topic).hasVideo });
  }
  await addAudit(req, req.user, "content_import",
    results.map((r) => `${r.slug}:${r.ok ? "ok" : "fail"}`).join(","));
  res.json({ ok: results.every((r) => r.ok), results });
}));

// ---- Panel: projects -------------------------------------------------------------
const sanitizeProjectInput = (project, body) => {
  if (body.trackSlug !== undefined) project.trackSlug = clean(body.trackSlug, 60).toLowerCase();
  if (body.moduleTitle !== undefined) {
    project.moduleTitle = body.moduleTitle ? clean(body.moduleTitle, 120) : null;
  }
  if (body.kind !== undefined) project.kind = body.kind === "final" ? "final" : "mini";
  if (body.title !== undefined) project.title = clean(body.title, 200);
  if (body.brief !== undefined) project.brief = clean(body.brief, 3000);
  if (body.requirements !== undefined) {
    project.requirements = (Array.isArray(body.requirements) ? body.requirements : [])
      .slice(0, 20).map((r) => clean(r, 500)).filter(Boolean);
  }
  if (body.status !== undefined) project.status = body.status === "published" ? "published" : "draft";
  return project;
};
const validateProject = (project) => {
  if (!db.techTracks.some((t) => t.slug === project.trackSlug)) {
    return `Unknown track: ${project.trackSlug || "(empty)"}`;
  }
  if (project.status === "published" && !project.title) return "A title is required to publish";
  if (project.status === "published" && !project.brief) return "A brief is required to publish";
  return null;
};

app.get("/api/admin/content/projects", requireAuth, requireContentStaff, (req, res) => {
  const projects = [...db.techProjects]
    .sort((a, b) => a.trackSlug.localeCompare(b.trackSlug) || a.title.localeCompare(b.title))
    .map((p) => ({ ...p, submissionCount: db.techProjectSubmissions.filter((s) => s.projectId === p.id).length }));
  res.json({ projects });
});

app.post("/api/admin/content/projects", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const now = new Date().toISOString();
  const project = sanitizeProjectInput({
    id: `tp_${randomUUID().slice(0, 12)}`, trackSlug: "", moduleTitle: null,
    kind: "mini", title: "", brief: "", requirements: [], status: "draft",
    createdAt: now, updatedAt: now, createdBy: req.user.id, updatedBy: req.user.id,
  }, req.body || {});
  const error = validateProject(project);
  if (error) return res.status(400).json({ error });
  db.techProjects.push(project);
  await persist("techProjects", project);
  await addAudit(req, req.user, "content_project_create", project.id);
  res.status(201).json({ project });
}));

app.patch("/api/admin/content/projects/:id", requireAuth, requireContentStaff, wrap(async (req, res) => {
  const project = db.techProjects.find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: "Project not found" });
  const before = JSON.parse(JSON.stringify(project));
  sanitizeProjectInput(project, req.body || {});
  project.id = before.id;
  const error = validateProject(project);
  if (error) { Object.assign(project, before); return res.status(400).json({ error }); }
  project.updatedAt = new Date().toISOString();
  project.updatedBy = req.user.id;
  await persist("techProjects", project);
  await addAudit(req, req.user, "content_project_update", project.id);
  res.json({ project });
}));

app.delete("/api/admin/content/projects/:id", requireAuth, requireAdmin, wrap(async (req, res) => {
  const idx = db.techProjects.findIndex((p) => p.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: "Project not found" });
  const [removed] = db.techProjects.splice(idx, 1);
  await removeDoc("techProjects", removed.id);
  await addAudit(req, req.user, "content_project_delete", removed.id);
  res.json({ ok: true });
}));

app.get("/api/admin/content/project-submissions", requireAuth, requireContentStaff, (req, res) => {
  const stateOrder = { pending: 0, "changes-requested": 1, approved: 2 };
  const submissions = [...db.techProjectSubmissions]
    .sort((a, b) => (stateOrder[a.state] ?? 3) - (stateOrder[b.state] ?? 3) ||
      b.createdAt.localeCompare(a.createdAt))
    .map((s) => {
      const project = db.techProjects.find((p) => p.id === s.projectId);
      const author = byId(db.users, s.userId);
      return {
        id: s.id, projectId: s.projectId,
        projectTitle: project ? project.title : s.projectId,
        trackSlug: project ? project.trackSlug : "",
        kind: project ? project.kind : "mini",
        liveUrl: s.liveUrl, githubUrl: s.githubUrl, note: s.note || "",
        state: s.state, feedback: s.feedback || "",
        createdAt: s.createdAt, reviewedAt: s.reviewedAt || null,
        user: author ? { id: author.id, name: author.name, username: author.username, email: author.email } : null,
      };
    });
  res.json({ submissions });
});

app.patch("/api/admin/content/project-submissions/:id",
  requireAuth, requireContentStaff, wrap(async (req, res) => {
    const submission = db.techProjectSubmissions.find((s) => s.id === req.params.id);
    if (!submission) return res.status(404).json({ error: "Submission not found" });
    const state = clean(req.body?.state, 40);
    if (!["approved", "changes-requested"].includes(state)) {
      return res.status(400).json({ error: "state must be approved or changes-requested" });
    }
    submission.state = state;
    submission.feedback = clean(req.body?.feedback, 2000);
    submission.reviewedBy = req.user.id;
    submission.reviewedAt = new Date().toISOString();
    await persist("techProjectSubmissions", submission);
    const project = db.techProjects.find((p) => p.id === submission.projectId);
    const learner = byId(db.users, submission.userId);
    let certificateCode = null;
    if (learner && project) {
      await notify(learner.id, req.user, "project",
        state === "approved"
          ? `Your project "${project.title}" was approved 🎉`
          : `Changes requested on "${project.title}": ${submission.feedback || "see the project page for feedback"}`);
      if (state === "approved") {
        const cert = await maybeIssueTechCertificate(learner, project.trackSlug);
        if (cert) {
          certificateCode = cert.code;
          await persist("users", learner);
        }
      }
    }
    await addAudit(req, req.user, `project_submission_${state}`, submission.projectId);
    res.json({
      submission: {
        id: submission.id, projectId: submission.projectId, state: submission.state,
        feedback: submission.feedback, reviewedAt: submission.reviewedAt,
      },
      certificateCode,
    });
  }));

// ---- Panel: doubts -----------------------------------------------------------------
app.get("/api/admin/content/doubts", requireAuth, requireContentStaff, (req, res) => {
  const doubts = [...db.techDoubts]
    .sort((a, b) => (a.status === b.status
      ? b.createdAt.localeCompare(a.createdAt)
      : a.status === "open" ? -1 : 1))
    .map((d) => publicDoubt(d, { withUser: true }));
  res.json({ doubts });
});

app.post("/api/admin/content/doubts/:id/answer",
  requireAuth, requireContentStaff, wrap(async (req, res) => {
    const doubt = db.techDoubts.find((d) => d.id === req.params.id);
    if (!doubt) return res.status(404).json({ error: "Doubt not found" });
    const answer = clean(req.body?.answer, 4000);
    if (answer.length < 2) return res.status(400).json({ error: "An answer is required" });
    doubt.answer = answer;
    doubt.status = "answered";
    doubt.answeredBy = req.user.id;
    doubt.answeredByName = req.user.name;
    doubt.answeredAt = new Date().toISOString();
    await persist("techDoubts", doubt);
    await notify(doubt.userId, req.user, "doubt",
      `Your doubt on "${doubt.topicSlug}" was answered.`);
    await addAudit(req, req.user, "doubt_answer", doubt.topicSlug);
    res.json({ doubt: publicDoubt(doubt, { withUser: true }) });
  }));

// ---- Admin: audit log (admin only) ---------------------------------------------------
app.get("/api/admin/audit-log", requireAuth, requireAdmin, (req, res) => {
  const entries = [...db.auditLog]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100)
    .map(({ id, userId, userName, email, action, topicSlug, ip, createdAt }) =>
      ({ id, userId, userName, email, action, topicSlug, ip, createdAt }));
  res.json({ entries });
});

// ---- Fallbacks --------------------------------------------------------------------
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.parse.failed" || err instanceof SyntaxError) {
    return res.status(400).json({ error: "Invalid JSON body" });
  }
  if (err?.message === "Origin not allowed by CORS") {
    return res.status(403).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
});

// ----------------------------------------------------------------------------
// 7. BOOT
// ----------------------------------------------------------------------------
initData()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`[${CONFIG.name}] ${CONFIG.tagline}`);
      console.log(`[${CONFIG.name}] API listening on http://localhost:${PORT} (mode: ${MODE})`);
      console.log(`[${CONFIG.name}] Health: http://localhost:${PORT}/api/health`);
    });
  })
  .catch((err) => {
    console.error(`[${CONFIG.name}] Failed to start:`, err.message);
    if (MONGODB_URI) {
      console.error(
        "Could not connect to MongoDB. Check MONGODB_URI (user, password, " +
        "cluster host, database name) and that the Atlas Network Access " +
        "allowlist permits this host (Render free tier needs 0.0.0.0/0). " +
        "Or unset MONGODB_URI to run in DEMO MODE (in-memory, resets).");
    }
    process.exit(1);
  });
