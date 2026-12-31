const B = process.env.SMOKE_BASE || "http://localhost:5000";
let pass = 0, fail = 0;
const ok = (name, cond, extra="") => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra); } };
async function req(path, { method="GET", token, body } = {}) {
  const r = await fetch(B+path, { method, headers: { "Content-Type":"application/json", ...(token?{Authorization:`Bearer ${token}`}:{}) }, body: body?JSON.stringify(body):undefined });
  const data = await r.json().catch(()=>null);
  return { status: r.status, data };
}
const reg = async (name) => {
  const r = await req("/api/auth/register", { method:"POST", body:{ name, username:name, email:`${name}@test.app`, password:"test1234" }});
  if (!r.data?.token) throw new Error("register "+name+" "+JSON.stringify(r));
  return r.data.token;
};
const enroll = (token,kind,key) => req("/api/enrollments",{method:"POST",token,body:{kind,key}});

// health + regression basics
let r = await req("/health"); ok("health", r.status===200 && r.data.ok);
r = await req("/api/concepts"); ok("concepts list guest", r.status===200 && r.data.tracks?.length===2);
const pythonSlugs = r.data.concepts.filter(c=>c.track==="Python & Data").map(c=>c.slug);
const webSlug = r.data.concepts.find(c=>c.track==="Full-Stack Web").slug;
r = await req("/api/tech-tracks"); ok("tech tracks list guest", r.status===200 && r.data.tracks?.length>=1);
const htmlTopic = r.data.tracks[0].modules[0].topics[0].slug;

// admin creates second technology (CSS, 1 published topic)
r = await req("/api/auth/login",{method:"POST",body:{email:"admin@kovimera.app",password:"admin1234"}});
const admin = r.data.token; ok("admin login", Boolean(admin), JSON.stringify(r.data));
r = await req("/api/admin/content/tracks",{method:"POST",token:admin,body:{name:"CSS",slug:"css",description:"Style the web"}});
ok("admin create CSS track", r.status===201, JSON.stringify(r.data));
const q = (n)=>({q:`CSS question ${n}?`,options:["right","wrong"],answer:0,explain:"right",topicTag:"CSS"});
r = await req("/api/admin/content/topics",{method:"POST",token:admin,body:{
  title:"CSS Basics", slug:"css-basics", trackSlug:"css", status:"published", moduleTitle:"Start",
  lesson:{what:"CSS styles pages.",why:"Looks",how:"Selectors"},
  exam:{passMark:70,durationSec:600,questions:[q(1),q(2),q(3)]},
  cheatSheet:{sections:[{heading:"Basics",items:["selector { color: red; }"]}],code:""},
}});
ok("admin create CSS topic", r.status===201, JSON.stringify(r.data));

// A: 2 courses block 3rd (technology)
const a = await reg("slot_a");
r = await enroll(a,"course","full-stack-web"); ok("A start course1", r.status===201 && r.data.enrollments.activeCount===1, JSON.stringify(r.data));
r = await enroll(a,"course","python-data"); ok("A start course2", r.status===201 && r.data.enrollments.activeCount===2);
r = await enroll(a,"technology","html"); ok("A 3rd blocked 409 ACTIVE_LIMIT", r.status===409 && r.data.code==="ACTIVE_LIMIT", JSON.stringify(r.data));
r = await enroll(a,"course","full-stack-web"); ok("A re-start active ok", r.status===200 && r.data.alreadyActive);
// finish Python course -> slot frees -> start HTML
for (const slug of pythonSlugs) {
  r = await req(`/api/concepts/${slug}/complete`,{method:"POST",token:a,body:{score:100}});
  if (r.status!==200) break;
}
ok("A complete python concepts", r.status===200, JSON.stringify(r.data));
r = await req("/api/enrollments",{token:a});
ok("A slot freed after finish", r.data.enrollments.activeCount===1 && r.data.enrollments.completed.some(s=>s.key==="python-data"), JSON.stringify(r.data.enrollments.active));
r = await enroll(a,"technology","html"); ok("A start HTML after finish", r.status===201 && r.data.enrollments.activeCount===2);

// B: 1 course + 1 technology = 2, third blocked
const b = await reg("slot_b");
await enroll(b,"course","full-stack-web");
r = await enroll(b,"technology","html"); ok("B 1course+1tech active=2", r.data.enrollments.activeCount===2);
r = await enroll(b,"course","python-data"); ok("B third blocked", r.status===409 && r.data.code==="ACTIVE_LIMIT");
r = await enroll(b,"technology","css"); ok("B third tech blocked", r.status===409);

// C: 2 technologies block course; finish CSS frees slot
const c = await reg("slot_c");
await enroll(c,"technology","html");
r = await enroll(c,"technology","css"); ok("C 2 tech active=2", r.data.enrollments.activeCount===2);
r = await enroll(c,"course","full-stack-web"); ok("C course blocked", r.status===409);
r = await req("/api/tech-tracks/css/topics/css-basics/watch",{method:"POST",token:c,body:{completed:true,watchedPercent:100}});
ok("C watch css", r.status===200, JSON.stringify(r.data));
r = await req("/api/tech-tracks/css/topics/css-basics/exam/start",{method:"POST",token:c,body:{}});
ok("C exam start", r.status===200||r.status===201, JSON.stringify(r.data));
const attemptId = r.data.attemptId || r.data.attempt?.id;
const questions = r.data.questions || r.data.attempt?.questions || [];
const answers = Object.fromEntries(questions.map(x=>[x.id,x.options.indexOf("right")]));
r = await req("/api/tech-tracks/css/topics/css-basics/exam/submit",{method:"POST",token:c,body:{attemptId,answers}});
ok("C exam pass", r.status===200 && r.data.passed===true, JSON.stringify(r.data));
r = await req("/api/enrollments",{token:c});
ok("C tech finish frees slot", r.data.enrollments.activeCount===1 && r.data.enrollments.completed.some(s=>s.key==="css"), JSON.stringify(r.data.enrollments));
r = await enroll(c,"course","full-stack-web"); ok("C start course after tech finish", r.status===201);

// D: non-enrolled progress blocked
const d = await reg("slot_d");
r = await req(`/api/concepts/${webSlug}/complete`,{method:"POST",token:d,body:{score:100}});
ok("D complete without enroll 403", r.status===403 && r.data.code==="ENROLLMENT_REQUIRED", JSON.stringify(r.data));
r = await req(`/api/concepts/${webSlug}`,{token:d});
ok("D lesson without enroll 403", r.status===403 && r.data.code==="ENROLLMENT_REQUIRED");
r = await req(`/api/tech-tracks/html/topics/${htmlTopic}/watch`,{method:"POST",token:d,body:{completed:true}});
ok("D tech watch without enroll 403", r.status===403 && r.data.code==="ENROLLMENT_REQUIRED", JSON.stringify(r.data));
r = await req(`/api/tech-tracks/html/topics/${htmlTopic}`,{token:d});
ok("D topic without enroll 403", r.status===403);
r = await req("/api/concepts",{token:d}); ok("D browsing list allowed", r.status===200 && r.data.enrollments.activeCount===0);

// E: grandfathering — demo (Maya) has existing progress
r = await req("/api/auth/demo",{method:"POST",body:{}});
const demo = r.data.token; ok("demo login", Boolean(demo));
r = await req("/api/enrollments",{token:demo});
console.log("demo active:", r.data.enrollments.active.map(s=>`${s.kind}:${s.key}(${s.done}/${s.total})`).join(", "));
ok("demo grandfathered active>=1", r.data.enrollments.activeCount>=1);
const demoActive = r.data.enrollments.active[0];
r = await req(demoActive.kind==="course" ? "/api/concepts" : "/api/tech-tracks",{token:demo});
ok("demo grandfathered access list", r.status===200);

// F: admin reset frees slot + clears progress
r = await req("/api/admin/users/by-username/slot_b/enrollments",{token:admin});
ok("admin view enrollments", r.status===200 && r.data.enrollments.activeCount===2);
r = await req("/api/admin/users/by-username/slot_b/enrollments/reset",{method:"POST",token:admin,body:{kind:"technology",key:"html"}});
ok("admin reset frees slot", r.status===200 && r.data.enrollments.activeCount===1, JSON.stringify(r.data));
r = await enroll(b,"course","python-data"); ok("B start after admin reset", r.status===201);
r = await req("/api/admin/users/by-username/slot_b/enrollments/reset",{method:"POST",token:b,body:{kind:"course",key:"python-data"}});
ok("non-admin reset forbidden", r.status===403);

// regression spot checks
r = await req("/api/feed"); ok("feed", r.status===200);
r = await req("/api/explore"); ok("explore", r.status===200);
r = await req("/api/leaderboard"); ok("leaderboard", r.status===200);
r = await req("/api/compare"); ok("compare", r.status===200);
r = await req("/api/reels"); ok("reels", r.status===200);
r = await req("/api/talent"); ok("talent", r.status===200);
r = await req("/api/enrollments"); ok("enrollments guest 401", r.status===401);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
