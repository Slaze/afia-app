// Tests for api/ireports.js with Stem + Sanity fetch stubbed.
// Run: node scripts/test-ireports.js
process.env.SANITY_WRITE_TOKEN = "test-token";
process.env.SANITY_PROJECT_ID = "testproj";

const state = {
  queries: [],
  queryUrls: [],
  queryOpts: [],
  mutates: [],
  assets: 0,
  deleteReadback: null,
  purgeMode: false,
  purgeDocs: [],
  purgeReports: [],
  listResult: [],
  failCreates: false,
  mutateHeaders: [],
  assetUrls: [],
};

function resp(ok, status, obj) {
  return { ok, status, json: async () => obj, text: async () => JSON.stringify(obj) };
}

global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes("stem.iconiaglobal.com/api/v1/auth/me")) {
    const auth = (opts.headers && opts.headers.Authorization) || "";
    if (auth === "Bearer good-token") return resp(true, 200, { id: 42, name: "Test Reporter", email: "t@example.com" });
    if (auth === "Bearer nested-token") return resp(true, 200, { user: { _id: "u9", name: "Nested", email: "n@example.com" } });
    if (auth === "Bearer noid-token") return resp(true, 200, { name: "NoId", email: "noid@example.com" });
    if (auth === "Bearer throttle-token") return resp(true, 200, { id: "thr1", name: "Thr", email: "thr@example.com" });
    if (auth === "Bearer empty-token") return resp(true, 200, { name: "Mystery" });
    if (auth === "Bearer reporter-token") return resp(true, 200, { id: "rep1", name: "Reporter", email: "rep@example.com" });
    return resp(false, 401, { message: "Unauthenticated." });
  }
  if (u.includes("/data/query/")) {
    const q = new URL(u).searchParams.get("query") || "";
    state.queries.push(q);
    state.queryUrls.push(u);
    state.queryOpts.push(opts.headers || {});
    if (q.includes("ireportReport") && q.includes("reporterId")) return resp(true, 200, { result: state.purgeReports });
    if (q.includes("_id==")) return resp(true, 200, { result: state.deleteReadback ? [state.deleteReadback] : [] });
    if (q.includes("authorId") && state.purgeMode) return resp(true, 200, { result: state.purgeDocs });
    if (q.includes('status=="approved"')) return resp(true, 200, { result: state.listResult });
    return resp(true, 200, { result: [] });
  }
  if (u.includes("/assets/images/")) {
    state.assets += 1;
    state.assetUrls.push(u);
    return resp(true, 200, { _id: "asset" + state.assets });
  }
  if (u.includes("/data/mutate/")) {
    const body = JSON.parse(opts.body || "{}");
    state.mutateHeaders.push(opts.headers || {});
    if (state.failCreates && (body.mutations || []).some((m) => m.create)) return resp(false, 500, { error: "boom" });
    state.mutates.push(body.mutations || []);
    return resp(true, 200, { transactionId: "tx", results: (body.mutations || []).map(() => ({ id: "x", operation: "create" })) });
  }
  throw new Error("unexpected fetch: " + u);
};

const handler = require("../api/ireports.js");

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log("PASS", name); }
  else { fail += 1; console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra) : ""); }
}
function reset() {
  state.queries = []; state.queryUrls = []; state.queryOpts = []; state.mutates = []; state.assets = 0;
  state.deleteReadback = null; state.purgeMode = false;
  state.purgeDocs = []; state.purgeReports = []; state.listResult = []; state.failCreates = false;
  state.mutateHeaders = [];
  state.assetUrls = [];
}
async function call(action, { method = "GET", token, body } = {}) {
  const req = { method, query: { action }, headers: token ? { authorization: "Bearer " + token } : {}, body };
  const res = {
    statusCode: null, body: null, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
  await handler(req, res);
  return res;
}
function creates() {
  const out = [];
  for (const ms of state.mutates) for (const m of ms) if (m.create) out.push(m.create);
  return out;
}
function deleteIds() {
  const out = [];
  for (const ms of state.mutates) for (const m of ms) if (m.delete) out.push(m.delete.id);
  return out;
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]);
const valid = { title: "Test headline", body: "Something happened near the market today.", category: "News" };

(async () => {
  // 1 list filter
  reset();
  let r = await call("list");
  check("1 list 200 + approved filter + coalesce", r.statusCode === 200 && (state.queries[0] || "").includes('status=="approved"') && (state.queries[0] || "").includes("coalesce(publishedAt, createdAt)"), { s: r.statusCode, q: state.queries[0] });

  // 2 submit no auth
  reset();
  r = await call("submit", { method: "POST", body: valid });
  check("2 submit no auth 401, no writes", r.statusCode === 401 && state.mutates.length === 0, r.statusCode);

  // 3 submit bogus token
  reset();
  r = await call("submit", { method: "POST", token: "bogus", body: valid });
  check("3 submit bogus token 401, no writes", r.statusCode === 401 && state.mutates.length === 0, r.statusCode);

  // 4 bad category
  reset();
  r = await call("submit", { method: "POST", token: "good-token", body: { ...valid, category: "Fun" } });
  check("4 bad category 400", r.statusCode === 400, r.statusCode);

  // 5 oversize image
  reset();
  const big = Buffer.concat([PNG, Buffer.alloc(2600000)]).toString("base64");
  r = await call("submit", { method: "POST", token: "good-token", body: { ...valid, imageBase64: big } });
  check("5 oversize image 413, no asset upload", r.statusCode === 413 && state.assets === 0, r.statusCode);

  // 6 submit success (flat /me)
  reset();
  r = await call("submit", { method: "POST", token: "good-token", body: valid });
  const c6 = creates()[0] || {};
  check("6 submit pending doc, authorId 42, no email stored",
    r.statusCode === 200 && r.body && r.body.status === "pending" &&
    c6._type === "ireport" && c6.status === "pending" && c6.authorId === "42" &&
    c6.authorName === "Test Reporter" && !JSON.stringify(c6).includes("t@example.com"),
    { s: r.statusCode, b: r.body, c: c6 });

  // 7 nested /me + PNG magic, then PDF rejected
  reset();
  r = await call("submit", { method: "POST", token: "nested-token", body: { ...valid, imageBase64: PNG.toString("base64") } });
  check("7a nested /me authorId u9 + asset uploaded", r.statusCode === 200 && (creates()[0] || {}).authorId === "u9" && state.assets === 1, { s: r.statusCode, a: state.assets });
  reset();
  r = await call("submit", { method: "POST", token: "nested-token", body: { ...valid, imageBase64: Buffer.from("%PDF-1.7xxxx").toString("base64") } });
  check("7b PDF bytes 400, no asset upload", r.statusCode === 400 && state.assets === 0 && state.mutates.length === 0, r.statusCode);

  // 8 no-id /me hashed author key
  reset();
  r = await call("submit", { method: "POST", token: "noid-token", body: valid });
  check("8 noid authorId is sha256 hex", r.statusCode === 200 && /^[0-9a-f]{64}$/.test((creates()[0] || {}).authorId || ""), (creates()[0] || {}).authorId);

  // 9 report
  reset();
  r = await call("report", { method: "POST", body: { id: "post1" } });
  check("9a report no auth 401", r.statusCode === 401, r.statusCode);
  reset();
  state.deleteReadback = { _id: "post1", status: "approved" };
  r = await call("report", { method: "POST", token: "good-token", body: { id: "post1", reason: "spam" } });
  const c9 = creates().find((c) => c._type === "ireportReport") || {};
  check("9b report creates ireportReport", r.statusCode === 200 && c9.targetId === "post1", { s: r.statusCode, c: c9 });

  // 10 delete rules
  reset();
  state.deleteReadback = { _id: "p1", authorId: "42", status: "pending" };
  r = await call("delete", { method: "POST", token: "good-token", body: { id: "p1" } });
  check("10a delete own pending 200 + delete mutation", r.statusCode === 200 && deleteIds().includes("p1"), { s: r.statusCode, d: deleteIds() });
  reset();
  state.deleteReadback = { _id: "p1", authorId: "42", status: "approved" };
  r = await call("delete", { method: "POST", token: "good-token", body: { id: "p1" } });
  check("10b delete approved 409", r.statusCode === 409, r.statusCode);
  reset();
  r = await call("delete", { method: "POST", token: "good-token", body: { id: "nope" } });
  check("10c delete unknown 404", r.statusCode === 404, r.statusCode);

  // 11 purgeMine
  reset();
  state.purgeMode = true;
  state.purgeDocs = [{ _id: "p1", image: { asset: { _ref: "a1" } } }, { _id: "p2", image: { asset: { _ref: "a2" } } }];
  state.purgeReports = [{ _id: "r1" }];
  r = await call("purgeMine", { method: "POST", token: "good-token", body: {} });
  const ids = deleteIds();
  check("11 purgeMine deletes docs+assets+reports, deleted=2",
    r.statusCode === 200 && r.body && r.body.deleted === 2 && ["p1", "p2", "a1", "a2", "r1"].every((x) => ids.includes(x)),
    { s: r.statusCode, b: r.body, ids });

  // 12 token unset -> 503, list still works
  reset();
  delete process.env.SANITY_WRITE_TOKEN;
  r = await call("submit", { method: "POST", token: "good-token", body: valid });
  check("12a submit without env token 503 not_configured, no writes", r.statusCode === 503 && r.body && r.body.code === "not_configured" && state.mutates.length === 0, { s: r.statusCode, b: r.body });
  reset();
  r = await call("list");
  check("12b list works without env token", r.statusCode === 200 && state.queries.length === 1, r.statusCode);
  process.env.SANITY_WRITE_TOKEN = "test-token";

  // 13 throttle
  reset();
  const codes = [];
  for (let i = 0; i < 12; i += 1) {
    const rr = await call("submit", { method: "POST", token: "throttle-token", body: valid });
    codes.push(rr.statusCode);
  }
  check("13 throttle: 10 pass then 429", codes.slice(0, 10).every((c) => c === 200) && codes[10] === 429 && codes[11] === 429, codes);

  // 14 author-key collision fail-closed
  reset();
  r = await call("submit", { method: "POST", token: "empty-token", body: valid });
  check("14 empty-id/empty-email user 401, no writes", r.statusCode === 401 && state.mutates.length === 0, r.statusCode);

  // 15 draft exclusion on public/author reads, sweep on purge
  reset();
  await call("list");
  const listQ = state.queries[0] || "";
  reset();
  await call("mine", { token: "good-token" });
  const mineQ = state.queries[0] || "";
  reset();
  state.deleteReadback = { _id: "p1", authorId: "42", status: "pending" };
  await call("delete", { method: "POST", token: "good-token", body: { id: "p1" } });
  const delQ = state.queries[0] || "";
  reset();
  state.purgeMode = true;
  state.purgeDocs = [{ _id: "p1", image: { asset: { _ref: "a1" } } }];
  await call("purgeMine", { method: "POST", token: "good-token", body: {} });
  const purgeQs = state.queries.join(" ");
  check("15 drafts excluded from list/mine/delete, purge sweeps drafts",
    listQ.includes("drafts.**") && mineQ.includes("drafts.**") && delQ.includes("drafts.**") && !purgeQs.includes("drafts.**"),
    { listQ, mineQ, delQ, purgeQs });
  state.purgeMode = false;

  // 16 report dedupe
  reset();
  state.deleteReadback = { _id: "post1", status: "approved" };
  await call("report", { method: "POST", token: "good-token", body: { id: "post1" } });
  const repCreates1 = creates().filter((c) => c._type === "ireportReport").length;
  state.purgeReports = [{ _id: "r1" }];
  r = await call("report", { method: "POST", token: "good-token", body: { id: "post1" } });
  const repCreates2 = creates().filter((c) => c._type === "ireportReport").length;
  check("16 duplicate report deduped",
    r.statusCode === 200 && r.body && r.body.duplicate === true && repCreates1 === 1 && repCreates2 === 1,
    { s: r.statusCode, b: r.body, repCreates1, repCreates2 });

  // 17 report throttle
  reset();
  state.deleteReadback = { _id: "x", status: "approved" };
  const rcodes = [];
  for (let i = 0; i < 21; i += 1) {
    const rr = await call("report", { method: "POST", token: "reporter-token", body: { id: "t" + i } });
    rcodes.push(rr.statusCode);
  }
  check("17 report throttle: 20 pass then 429", rcodes.slice(0, 20).every((c) => c === 200) && rcodes[20] === 429, rcodes);

  // 18 mine requires auth
  reset();
  r = await call("mine");
  check("18 mine no auth 401", r.statusCode === 401 && state.queries.length === 0, r.statusCode);

  // 19 report on pending post 404 (only approved can be reported)
  reset();
  state.deleteReadback = { _id: "p1", status: "pending" };
  r = await call("report", { method: "POST", token: "good-token", body: { id: "p1" } });
  check("19 report pending post 404, no writes", r.statusCode === 404 && state.mutates.length === 0, r.statusCode);

  // 20 write actions 503 without env token (report/delete/purgeMine)
  reset();
  delete process.env.SANITY_WRITE_TOKEN;
  state.deleteReadback = { _id: "p1", authorId: "42", status: "pending" };
  const codes20 = [];
  codes20.push((await call("report", { method: "POST", token: "good-token", body: { id: "p1" } })).statusCode);
  codes20.push((await call("delete", { method: "POST", token: "good-token", body: { id: "p1" } })).statusCode);
  codes20.push((await call("purgeMine", { method: "POST", token: "good-token", body: {} })).statusCode);
  process.env.SANITY_WRITE_TOKEN = "test-token";
  check("20 report/delete/purgeMine 503 without env token, no writes", codes20.every((c) => c === 503) && state.mutates.length === 0, codes20);

  // 21 limit clamping on list
  reset();
  await call("list", { token: undefined });
  reset();
  await (async () => {
    const req = { method: "GET", query: { action: "list", limit: "999" }, headers: {}, body: undefined };
    const res = { statusCode: null, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; }, setHeader(k, v) { this.headers[k] = v; } };
    await handler(req, res);
  })();
  const clampQ = state.queries[0] || "";
  check("21 list limit clamped to 50", clampQ.includes("[0...50]"), clampQ.slice(0, 120));

  // 22 non-owner delete mismatch 404
  reset();
  state.deleteReadback = { _id: "p1", authorId: "someone-else", status: "pending" };
  r = await call("delete", { method: "POST", token: "good-token", body: { id: "p1" } });
  check("22 delete someone else's post 404, no delete mutation", r.statusCode === 404 && !deleteIds().includes("p1"), r.statusCode);

  // 23 method enforcement + cache headers + public list sends no token
  reset();
  r = await call("purgeMine", { token: "good-token" }); // GET by default in helper
  check("23a GET purgeMine 405, no writes", r.statusCode === 405 && state.mutates.length === 0, r.statusCode);
  reset();
  r = await call("mine", { token: "good-token" });
  check("23b mine response no-store", r.statusCode === 200 && r.headers["Cache-Control"] === "no-store", r.headers);
  reset();
  await call("list");
  const listUrl = state.queryUrls[0] || "";
  const listOpts = state.queryOpts[0] || {};
  check("23c public list uses CDN without auth header", listUrl.includes("apicdn.sanity.io") && !listOpts.Authorization, { listUrl: listUrl.slice(0, 80), listOpts });

  // 24 non-string fields rejected
  reset();
  r = await call("submit", { method: "POST", token: "good-token", body: { title: { x: 1 }, body: valid.body, category: "News" } });
  check("24 object title 400, no writes", r.statusCode === 400 && state.mutates.length === 0, r.statusCode);

  // 25 orphan asset cleanup when create fails
  reset();
  state.failCreates = true;
  r = await call("submit", { method: "POST", token: "good-token", body: { ...valid, imageBase64: PNG.toString("base64") } });
  check("25 failed create cleans up uploaded asset, 502", r.statusCode === 502 && deleteIds().includes("asset1"), { s: r.statusCode, d: deleteIds() });

  // 26 delete CAS patch when revision known
  reset();
  state.deleteReadback = { _id: "p1", authorId: "42", status: "pending", _rev: "rev1" };
  r = await call("delete", { method: "POST", token: "good-token", body: { id: "p1" } });
  const flat26 = state.mutates.flat();
  check("26 delete uses ifRevisionID patch before delete",
    r.statusCode === 200 && flat26.some((m) => m.patch && m.patch.ifRevisionID === "rev1") && deleteIds().includes("p1"),
    { s: r.statusCode, flat: flat26 });

  // 27 purgeMine chunking (30 docs -> multiple transactions)
  reset();
  state.purgeMode = true;
  state.purgeDocs = Array.from({ length: 30 }, (_, i) => ({ _id: "p" + i, image: { asset: { _ref: "a" + i } } }));
  r = await call("purgeMine", { method: "POST", token: "good-token", body: {} });
  const allIds27 = deleteIds();
  check("27 purgeMine chunks transactions, deletes all 30 docs",
    r.statusCode === 200 && r.body && r.body.deleted === 30 && state.mutates.length >= 2 && Array.from({ length: 30 }, (_, i) => "p" + i).every((x) => allIds27.includes(x)),
    { s: r.statusCode, b: r.body, calls: state.mutates.length, n: allIds27.length });

  // 28 project id from env, station default fallback
  reset();
  await call("list");
  const projUrl = state.queryUrls[0] || "";
  check("28a list uses SANITY_PROJECT_ID when set", projUrl.includes("testproj.apicdn.sanity.io"), projUrl.slice(0, 90));
  reset();
  delete process.env.SANITY_PROJECT_ID;
  await call("list");
  const defUrl = state.queryUrls[0] || "";
  process.env.SANITY_PROJECT_ID = "testproj";
  check("28b list falls back to station project when unset", defUrl.includes("p9qytxax.apicdn.sanity.io"), defUrl.slice(0, 90));

  // 29 pasted env values with whitespace are trimmed before use
  reset();
  process.env.SANITY_WRITE_TOKEN = " test-token\n";
  process.env.SANITY_PROJECT_ID = " testproj ";
  r = await call("submit", { method: "POST", token: "good-token", body: valid });
  const authHeader = (state.mutateHeaders[0] || {}).Authorization || "";
  process.env.SANITY_WRITE_TOKEN = "test-token";
  process.env.SANITY_PROJECT_ID = "testproj";
  check("29 env whitespace trimmed for token/header", r.statusCode === 200 && authHeader === "Bearer test-token", { s: r.statusCode, authHeader });

  // 30 asset upload uses the real Sanity path (/assets/images/{dataset}, no /datasets/)
  reset();
  r = await call("submit", { method: "POST", token: "nested-token", body: { ...valid, imageBase64: PNG.toString("base64") } });
  const assetUrl = state.assetUrls[0] || "";
  check("30 asset upload URL is /assets/images/production",
    r.statusCode === 200 && assetUrl === "https://testproj.api.sanity.io/v2021-06-07/assets/images/production?filename=ireport.png",
    assetUrl);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("ERROR", e); process.exit(1); });
