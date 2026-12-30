// ============================================================================
// Kovimera — Phase 1 server
// ALL backend code lives in this ONE JavaScript file (Express, ESM).
// Sections: 1 Config · 2 Curriculum seed · 3 Seed users/posts · 4 Data layer
//           (demo in-memory / MongoDB) · 5 Helpers & auth · 6 Routes · 7 Boot
// ============================================================================

// ----------------------------------------------------------------------------
// 1. CONFIG — rename the product here and it changes everywhere.
// ----------------------------------------------------------------------------
const CONFIG = {
  name: "Kovimera",
  tagline: "LEARN · PROVE · RISE",
  demoEmail: "demo@kovimera.app",
  demoPassword: "demo1234",
  adminEmail: "admin@kovimera.app",
  adminPassword: "admin1234",
};

import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { randomUUID } from "node:crypto";

dotenv.config();

const PORT = Number(process.env.PORT) || 5000;
const JWT_SECRET = process.env.JWT_SECRET || "kovimera-dev-secret-change-me";
const MONGODB_URI = (process.env.MONGODB_URI || "").trim();
const MODE = MONGODB_URI ? "mongo" : "demo";

// ----------------------------------------------------------------------------
// 2. CURRICULUM — Full-Stack Web, Level 0–3, 24 concepts (6 per level).
//    Fresh, original content. 8 rich lessons + 16 structured lessons.
//    Helpers keep every concept in exactly the same shape.
// ----------------------------------------------------------------------------
const flow = (...steps) => steps.map(([label, sub]) => ({ label, sub }));
const quiz = (...items) =>
  items.map(([q, options, answer, explain]) => ({ q, options, answer, explain }));
const concept = (slug, title, summary, level, order, minutes, xp, topic, lesson) => ({
  slug, title, summary, level, order, minutes, xp, topic, lesson,
});

const LEVEL_TITLES = {
  0: "Foundations — How Things Work",
  1: "Build the Page — HTML, CSS, JavaScript",
  2: "Connect the App — APIs & React",
  3: "Own the Backend — Data, Auth, Deploy",
};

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
];

const CONCEPT_BY_SLUG = new Map(CONCEPTS.map((c) => [c.slug, c]));
const ORDERED_CONCEPTS = [...CONCEPTS].sort((a, b) => a.order - b.order);

// ----------------------------------------------------------------------------
// 3. SEED DATA — fresh demo content. Used in demo mode, and inserted into
//    MongoDB on first boot when the users collection is empty.
// ----------------------------------------------------------------------------
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const daysAgo = (d) => hoursAgo(d * 24);

function seedData() {
  const hash = (pw) => bcrypt.hashSync(pw, 10);
  const skill = (name, score, conceptSlug) => ({ name, score, conceptSlug, verified: true });
  const project = (title, desc, tags, link = "") => ({ title, desc, tags, link });

  const users = [
    {
      id: "u_maya", name: "Maya Chen", username: "maya", email: CONFIG.demoEmail,
      passwordHash: hash(CONFIG.demoPassword), role: "learner",
      headline: "Learning full-stack web, one concept at a time",
      targetRole: "Aspiring Full-Stack Developer",
      bio: "Former barista turned builder. I learn in public: one concept, one small project, every day. Currently connecting my frontend to real APIs.",
      location: "Toronto, Canada", avatarColor: "#0ea5a4", verified: true,
      xp: 860, streak: 12, joinedAt: daysAgo(64),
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
      passwordHash: hash("sofia1234"), role: "mentor",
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
      passwordHash: hash("liam1234"), role: "learner",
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
      passwordHash: hash("aisha1234"), role: "learner",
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
      passwordHash: hash("kenji1234"), role: "learner",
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
      passwordHash: hash("priya1234"), role: "learner",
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
      passwordHash: hash("diego1234"), role: "learner",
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
      passwordHash: hash("emma1234"), role: "learner",
      headline: "Accessibility advocate learning to code", targetRole: "Frontend Developer",
      bio: "If it does not work with a keyboard, it does not work. Learning React now.",
      location: "Stockholm, Sweden", avatarColor: "#0891b2", verified: true,
      xp: 980, streak: 11, joinedAt: daysAgo(58),
      following: ["u_sofia", "u_emma"].filter((x) => x !== "u_emma").concat("u_maya"),
      savedPostIds: [], progress: {},
      verifiedSkills: [skill("Accessibility Basics", 97, "accessibility-basics")],
      projects: [project("Contrast Checker", "Checks colour pairs against WCAG ratios with live preview.", ["JavaScript", "CSS"], "")],
    },
  ];

  const post = (id, authorId, type, title, body, tags, link, helpfulBy, inspiringBy, createdAt) =>
    ({ id, authorId, type, title, body, tags, link, helpfulBy, inspiringBy, createdAt });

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

  return { users, posts, comments, notifications };
}

// ----------------------------------------------------------------------------
// 4. DATA LAYER — one in-memory store; MongoDB write-through when configured.
//    Routes only ever touch `db`, so demo and mongo modes behave identically.
//    Collections mirror the in-memory shapes (document _id === record id).
// ----------------------------------------------------------------------------
let db = { users: [], posts: [], comments: [], notifications: [] };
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

async function initData() {
  if (!MONGODB_URI) {
    db = seedData();
    console.log("============================================================");
    console.log(`  ${CONFIG.name} DEMO MODE — no MONGODB_URI set.`);
    console.log("  Using in-memory seed data (resets on restart).");
    console.log(`  Demo login:  ${CONFIG.demoEmail} / ${CONFIG.demoPassword}`);
    console.log(`  Admin login: ${CONFIG.adminEmail} / ${CONFIG.adminPassword}`);
    console.log("============================================================");
    return;
  }
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  const database = client.db(); // database name from the connection string
  mongoCollections = {
    users: database.collection("users"),
    posts: database.collection("posts"),
    comments: database.collection("comments"),
    notifications: database.collection("notifications"),
  };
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
    db.posts = await load("posts");
    db.comments = await load("comments");
    db.notifications = await load("notifications");
    console.log(`[${CONFIG.name}] MongoDB connected — loaded ${db.users.length} users, ${db.posts.length} posts.`);
  }
}

// ----------------------------------------------------------------------------
// 5. HELPERS, SERIALIZERS & AUTH
// ----------------------------------------------------------------------------
const app = express();

const clientOrigins = (process.env.CLIENT_URL || "")
  .split(",").map((s) => s.trim()).filter(Boolean);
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

const levelFromXp = (xp) => Math.floor((xp || 0) / 300) + 1;
const byId = (list, id) => list.find((x) => x.id === id);
const userByUsername = (username) =>
  db.users.find((u) => u.username === String(username || "").toLowerCase());
const followersOf = (userId) => db.users.filter((u) => (u.following || []).includes(userId)).length;

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, name: u.name, username: u.username, email: u.email, role: u.role,
    headline: u.headline || "", targetRole: u.targetRole || "", bio: u.bio || "",
    location: u.location || "", avatarColor: u.avatarColor || "#0ea5a4",
    verified: Boolean(u.verified), level: levelFromXp(u.xp), xp: u.xp || 0,
    streak: u.streak || 0, joinedAt: u.joinedAt,
  };
}
function authorSummary(u) {
  if (!u) return { id: null, name: "Former learner", username: "", avatarColor: "#64748b", verified: false, level: 1, headline: "" };
  return {
    id: u.id, name: u.name, username: u.username, avatarColor: u.avatarColor || "#0ea5a4",
    verified: Boolean(u.verified), level: levelFromXp(u.xp), headline: u.headline || "",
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
    link: p.link || "", author: authorSummary(byId(db.users, p.authorId)),
    reactions: { helpful: (p.helpfulBy || []).length, inspiring: (p.inspiringBy || []).length },
    myReactions,
    saved: viewer ? (viewer.savedPostIds || []).includes(p.id) : false,
    commentCount: db.comments.filter((c) => c.postId === p.id).length,
    createdAt: p.createdAt,
  };
}
function publicComment(c) {
  return { id: c.id, postId: c.postId, body: c.body, author: authorSummary(byId(db.users, c.authorId)), createdAt: c.createdAt };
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

const signToken = (u) =>
  jwt.sign({ sub: u.id, role: u.role }, JWT_SECRET, { expiresIn: "7d" });

function readViewer(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return byId(db.users, payload.sub) || null;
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

// Small validation helpers — every failure is JSON { error }.
const clean = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isUsername = (v) => /^[a-z0-9_]{3,24}$/.test(v);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Progress: sequential by concept order; first incomplete = current.
function progressFor(user) {
  const done = user ? (user.progress || {}) : {};
  let currentSlug = null;
  const statusBySlug = {};
  for (const c of ORDERED_CONCEPTS) {
    if (done[c.slug] !== undefined) statusBySlug[c.slug] = "done";
    else if (!currentSlug) { currentSlug = c.slug; statusBySlug[c.slug] = "current"; }
    else statusBySlug[c.slug] = "locked";
  }
  const doneCount = ORDERED_CONCEPTS.filter((c) => statusBySlug[c.slug] === "done").length;
  return { statusBySlug, currentSlug, doneCount };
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

// ----------------------------------------------------------------------------
// 6. ROUTES
// ----------------------------------------------------------------------------
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, mode: MODE, name: CONFIG.name, tagline: CONFIG.tagline });
});

// ---- Auth -------------------------------------------------------------------
const AVATAR_COLORS = ["#0ea5a4", "#2563eb", "#e11d63", "#d97706", "#7c3aed", "#059669", "#dc2626", "#0891b2"];

app.post("/api/auth/register", wrap(async (req, res) => {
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

  const user = {
    id: `u_${randomUUID()}`, name, username, email,
    passwordHash: await bcrypt.hash(password, 10), role: "learner",
    headline: "New learner", targetRole: "", bio: "", location: "",
    avatarColor: AVATAR_COLORS[username.length % AVATAR_COLORS.length],
    verified: false, xp: 0, streak: 0, joinedAt: new Date().toISOString(),
    following: [], savedPostIds: [], progress: {}, verifiedSkills: [], projects: [],
  };
  db.users.push(user);
  await persist("users", user);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

app.post("/api/auth/login", wrap(async (req, res) => {
  const email = clean(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });
  const user = db.users.find((u) => u.email === email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  res.json({ token: signToken(user), user: publicUser(user) });
}));

app.post("/api/auth/demo", wrap(async (_req, res) => {
  const user = db.users.find((u) => u.email === CONFIG.demoEmail);
  if (!user) return res.status(404).json({ error: "Demo account is not available" });
  res.json({ token: signToken(user), user: publicUser(user) });
}));

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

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
    user: publicUser(user),
    posts,
    projects: user.projects || [],
    verifiedSkills: user.verifiedSkills || [],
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
    .map(publicUser);
  res.json({ posts, stories, mission, trendingLearners });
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
  const post = {
    id: `p_${randomUUID()}`, authorId: req.user.id, type, title, body, tags, link,
    helpfulBy: [], inspiringBy: [], createdAt: new Date().toISOString(),
  };
  db.posts.unshift(post);
  await persist("posts", post);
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

app.get("/api/posts/:id/comments", (req, res) => {
  const post = byId(db.posts, req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found" });
  const comments = db.comments
    .filter((c) => c.postId === post.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(publicComment);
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
  res.status(201).json({ comment: publicComment(comment) });
}));

// ---- Concepts / curriculum ----------------------------------------------------
app.get("/api/concepts", optionalAuth, (req, res) => {
  const { statusBySlug, currentSlug } = progressFor(req.user);
  const done = req.user ? (req.user.progress || {}) : {};
  const levels = [0, 1, 2, 3].map((level) => ({
    level,
    title: LEVEL_TITLES[level],
    concepts: ORDERED_CONCEPTS.filter((c) => c.level === level).map((c) => ({
      slug: c.slug, title: c.title, summary: c.summary, minutes: c.minutes,
      xp: c.xp, topic: c.topic, status: statusBySlug[c.slug],
      score: done[c.slug] !== undefined ? done[c.slug] : null,
    })),
  }));
  const summary = progressSummary(req.user);
  const current = currentSlug ? CONCEPT_BY_SLUG.get(currentSlug) : null;
  res.json({
    levels,
    progress: summary.progress,
    streak: summary.streak, xp: summary.xp, level: summary.level,
    continueConcept: current
      ? { slug: current.slug, title: current.title, level: current.level, minutes: current.minutes, xp: current.xp }
      : null,
  });
});

app.get("/api/concepts/:slug", optionalAuth, (req, res) => {
  const found = CONCEPT_BY_SLUG.get(req.params.slug);
  if (!found) return res.status(404).json({ error: "Concept not found" });
  const { statusBySlug } = progressFor(req.user);
  const idx = ORDERED_CONCEPTS.findIndex((c) => c.slug === found.slug);
  const next = ORDERED_CONCEPTS[idx + 1] || null;
  res.json({ concept: found, status: statusBySlug[found.slug], nextSlug: next ? next.slug : null });
});

app.post("/api/concepts/:slug/complete", requireAuth, wrap(async (req, res) => {
  const found = CONCEPT_BY_SLUG.get(req.params.slug);
  if (!found) return res.status(404).json({ error: "Concept not found" });
  const score = Number(req.body?.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return res.status(400).json({ error: "Score must be a number between 0 and 100" });
  }
  req.user.progress = req.user.progress || {};
  const alreadyDone = req.user.progress[found.slug] !== undefined;
  req.user.progress[found.slug] = Math.max(req.user.progress[found.slug] || 0, Math.round(score));
  if (!alreadyDone) {
    req.user.xp = (req.user.xp || 0) + found.xp;
    req.user.streak = (req.user.streak || 0) + 1;
  }
  await persist("users", req.user);
  const summary = progressSummary(req.user);
  const idx = ORDERED_CONCEPTS.findIndex((c) => c.slug === found.slug);
  const next = ORDERED_CONCEPTS[idx + 1] || null;
  res.json({
    progress: summary.progress, streak: summary.streak, xp: summary.xp,
    level: summary.level, nextSlug: next ? next.slug : null,
    unlocked: alreadyDone ? null : (next ? next.slug : null),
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
      minutes: c.minutes, xp: c.xp, topic: c.topic,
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
    .map(publicUser);
  res.json({
    concepts, posts, learners,
    challenge: {
      title: "7-Day Build Challenge",
      desc: "Complete one concept and ship one tiny project every day for a week. Post your progress daily and react to two other learners.",
    },
  });
});

// ---- Notifications --------------------------------------------------------------
app.get("/api/notifications", requireAuth, (req, res) => {
  const notifications = db.notifications
    .filter((n) => n.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((n) => ({
      id: n.id, type: n.type, text: n.text, read: Boolean(n.read),
      createdAt: n.createdAt,
      actor: n.actorId ? authorSummary(byId(db.users, n.actorId)) : null,
    }));
  res.json({ notifications });
});

app.post("/api/notifications/read", requireAuth, wrap(async (req, res) => {
  for (const n of db.notifications) {
    if (n.userId === req.user.id && !n.read) {
      n.read = true;
      await persist("notifications", n);
    }
  }
  res.json({ ok: true });
}));

// ---- Admin ----------------------------------------------------------------------
app.delete("/api/admin/posts/:id", requireAuth, requireAdmin, wrap(async (req, res) => {
  const idx = db.posts.findIndex((p) => p.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: "Post not found" });
  const [removed] = db.posts.splice(idx, 1);
  const removedComments = db.comments.filter((c) => c.postId === removed.id);
  db.comments = db.comments.filter((c) => c.postId !== removed.id);
  await removeDoc("posts", removed.id);
  for (const c of removedComments) await removeDoc("comments", c.id);
  res.json({ ok: true });
}));

app.patch("/api/admin/users/:id/role", requireAuth, requireAdmin, wrap(async (req, res) => {
  const target = byId(db.users, req.params.id);
  if (!target) return res.status(404).json({ error: "User not found" });
  const role = clean(req.body?.role, 20);
  if (!["learner", "mentor", "admin"].includes(role)) {
    return res.status(400).json({ error: "Role must be learner, mentor or admin" });
  }
  target.role = role;
  await persist("users", target);
  res.json({ user: publicUser(target) });
}));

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
    if (MONGODB_URI) console.error("Check MONGODB_URI, or unset it to run in DEMO MODE.");
    process.exit(1);
  });
