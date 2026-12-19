// iReports server function: moderated community reports backed by Sanity.
// Actions (query ?action=): list (public), mine, submit, report, delete, purgeMine.
// Writes require SANITY_WRITE_TOKEN (Vercel env, set by the publisher).
// Project defaults to the station project; set SANITY_PROJECT_ID (and
// optionally SANITY_DATASET) to use the Iconia-owned project instead.
// Until it is set, write actions return 503 not_configured and the public
// timeline keeps working. See docs/ireport-moderation.md.

const crypto = require("crypto");

function projectId() {
  return (process.env.SANITY_PROJECT_ID || "p9qytxax").trim();
}
function datasetName() {
  return (process.env.SANITY_DATASET || "production").trim();
}
const STEM_BASE = "https://stem.iconiaglobal.com/api/v1";
const CATEGORIES = ["News", "Event", "Traffic", "Weather", "Sport", "Community", "Other"];
const LIMITS = {
  titleMin: 3,
  titleMax: 120,
  bodyMin: 10,
  bodyMax: 4000,
  locationMax: 120,
  reasonMax: 500,
  imageBytes: 2500000,
  listDefault: 20,
  listMax: 50,
  submitsPerHour: 10,
  reportsPerHour: 20,
};

const submitLog = new Map();
const reportLog = new Map();
// Token-authenticated Sanity queries on this API version use the raw
// perspective, which includes drafts. Public/author reads must exclude
// them explicitly. purgeMine intentionally omits this filter so it also
// sweeps the caller's drafts.
const NO_DRAFTS = ' && !(_id in path("drafts.**"))';

function writeToken() {
  return (process.env.SANITY_WRITE_TOKEN || "").trim();
}

function meUser(raw) {
  if (raw && raw.user && typeof raw.user === "object") return raw.user;
  return raw || {};
}

function authorKeyFor(raw) {
  const u = meUser(raw);
  const id = u.id !== undefined && u.id !== null ? u.id : u._id !== undefined && u._id !== null ? u._id : u.user_id;
  if (id !== undefined && id !== null && String(id) !== "") return String(id);
  const email = String(u.email || "").trim().toLowerCase();
  if (!email) return null;
  return crypto.createHash("sha256").update(email).digest("hex");
}

function authorNameFor(raw) {
  const u = meUser(raw);
  return String(u.name || "").trim() || "Afia reader";
}

async function verifyUser(req) {
  const header = req.headers.authorization || req.headers.Authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(String(header).trim());
  if (!match) return null;
  let response;
  try {
    response = await fetch(STEM_BASE + "/auth/me", {
      headers: { Authorization: "Bearer " + match[1].trim(), Accept: "application/json" },
    });
  } catch (error) {
    return null;
  }
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  if (!data) return null;
  const authorKey = authorKeyFor(data);
  if (!authorKey) return null;
  return { authorKey, name: authorNameFor(data) };
}

function httpError(status, message, code) {
  const e = new Error(message);
  e.status = status;
  if (code) e.code = code;
  return e;
}

async function sanityQuery(groq, params, opts) {
  const publicRead = !!(opts && opts.publicRead);
  const token = publicRead ? "" : writeToken();
  const host = publicRead || !token ? projectId() + ".apicdn.sanity.io" : projectId() + ".api.sanity.io";
  let url = "https://" + host + "/v2021-06-07/data/query/" + datasetName() + "?query=" + encodeURIComponent(groq);
  for (const [k, v] of Object.entries(params || {})) {
    url += "&$" + k + "=" + encodeURIComponent(JSON.stringify(v));
  }
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(url, { headers });
  if (!response.ok) throw httpError(502, "The report store did not answer.");
  const data = await response.json().catch(() => ({}));
  return data.result || [];
}

async function sanityMutate(mutations) {
  const response = await fetch("https://" + projectId() + ".api.sanity.io/v2021-06-07/data/mutate/" + datasetName(), {
    method: "POST",
    headers: { Authorization: "Bearer " + writeToken(), "Content-Type": "application/json" },
    body: JSON.stringify({ mutations }),
  });
  if (!response.ok) throw httpError(502, "The report could not be saved.");
  return response.json().catch(() => ({}));
}

function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { type: "image/png", ext: "png" };
  if (buf.length >= 12 && buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP") return { type: "image/webp", ext: "webp" };
  return null;
}

async function uploadAsset(buf, mime, ext) {
  const response = await fetch(
    "https://" + projectId() + ".api.sanity.io/v2021-06-07/assets/images/datasets/" + datasetName() + "?filename=ireport." + ext,
    { method: "POST", headers: { Authorization: "Bearer " + writeToken(), "Content-Type": mime }, body: buf }
  );
  if (!response.ok) throw httpError(502, "The photo could not be saved.");
  const data = await response.json().catch(() => ({}));
  const id = data._id || (data.document && data.document._id) || (data.asset && data.asset._id);
  if (!id) throw httpError(502, "The photo could not be saved.");
  return id;
}

function throttleHit(map, key, limit) {
  const now = Date.now();
  const arr = (map.get(key) || []).filter((t) => now - t < 3600000);
  if (arr.length === 0) map.delete(key);
  else map.set(key, arr);
  return arr.length >= limit;
}

function throttleRecord(map, key) {
  const arr = map.get(key) || [];
  arr.push(Date.now());
  map.set(key, arr);
}

function requireToken() {
  if (!writeToken()) throw httpError(503, "Reports are opening soon.", "not_configured");
}

async function handleList(req, res) {
  let limit = parseInt(req.query.limit || String(LIMITS.listDefault), 10);
  if (!Number.isFinite(limit)) limit = LIMITS.listDefault;
  limit = Math.max(1, Math.min(LIMITS.listMax, limit));
  const before = String(req.query.before || "").trim();
  const beforeFilter = before ? " && coalesce(publishedAt, createdAt) < $before" : "";
  const groq =
    '*[_type=="ireport" && status=="approved"' + beforeFilter + NO_DRAFTS +
    "] | order(coalesce(publishedAt, createdAt) desc)[0..." + limit + "]" +
    '{_id,title,body,location,category,authorName,authorId,publishedAt,createdAt,"imageUrl":image.asset->url}';
  const rows = await sanityQuery(groq, before ? { before } : {}, { publicRead: true });
  res.status(200).json({ posts: rows });
}

async function handleMine(req, res, user) {
  const rows = await sanityQuery(
    '*[_type=="ireport" && authorId==$authorId' + NO_DRAFTS + '] | order(createdAt desc)[0...50]{_id,title,body,location,category,authorName,authorId,status,publishedAt,createdAt,"imageUrl":image.asset->url}',
    { authorId: user.authorKey }
  );
  res.status(200).json({ posts: rows });
}

async function handleSubmit(req, res, user) {
  const body = req.body || {};
  const asString = (v) => (typeof v === "string" ? v : "");
  const title = asString(body.title).trim();
  const text = asString(body.body).trim();
  const location = asString(body.location).trim();
  const category = asString(body.category).trim();
  if (body.imageBase64 !== undefined && body.imageBase64 !== null && typeof body.imageBase64 !== "string") throw httpError(400, "Photo must be sent as an image.");
  if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) throw httpError(400, "Add a headline between 3 and 120 characters.");
  if (text.length < LIMITS.bodyMin || text.length > LIMITS.bodyMax) throw httpError(400, "Write a little more detail (at least 10 characters).");
  if (location.length > LIMITS.locationMax) throw httpError(400, "Location is too long.");
  if (!CATEGORIES.includes(category)) throw httpError(400, "Pick a category from the list.");

  let image = null;
  if (body.imageBase64) {
    const buf = Buffer.from(String(body.imageBase64), "base64");
    if (buf.length > LIMITS.imageBytes) throw httpError(413, "That photo is too large. Try a smaller one.");
    image = sniffImage(buf);
    if (!image) throw httpError(400, "Photo must be a JPEG, PNG, or WebP image.");
    image.buf = buf;
  }

  if (throttleHit(submitLog, user.authorKey, LIMITS.submitsPerHour)) throw httpError(429, "You have sent many reports recently. Please wait a bit.");
  throttleRecord(submitLog, user.authorKey);
  requireToken();

  let assetId = null;
  if (image) assetId = await uploadAsset(image.buf, image.type, image.ext);

  const doc = {
    _type: "ireport",
    title,
    body: text,
    category,
    authorId: user.authorKey,
    authorName: user.name,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  if (location) doc.location = location;
  if (assetId) doc.image = { _type: "image", asset: { _type: "reference", _ref: assetId } };

  let result;
  try {
    result = await sanityMutate([{ create: doc }]);
  } catch (error) {
    if (assetId) {
      try { await sanityMutate([{ delete: { id: assetId } }]); } catch (cleanupError) {}
    }
    throw error;
  }
  const id = result && result.results && result.results[0] ? result.results[0].id : null;
  res.status(200).json({ id, status: "pending" });
}

async function handleReport(req, res, user) {
  const body = req.body || {};
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) throw httpError(400, "Missing report id.");
  const reason = (typeof body.reason === "string" ? body.reason : "").trim().slice(0, LIMITS.reasonMax);
  requireToken();
  if (throttleHit(reportLog, user.authorKey, LIMITS.reportsPerHour)) throw httpError(429, "You have sent many reports recently. Please wait a bit.");
  const foundRaw = await sanityQuery('*[_type=="ireport" && _id==$id' + NO_DRAFTS + '][0]{_id,status}', { id });
  const found = Array.isArray(foundRaw) ? foundRaw[0] : foundRaw;
  if (!found || !found._id || found.status !== "approved") throw httpError(404, "That report no longer exists.");
  const since = new Date(Date.now() - 86400000).toISOString();
  const dupRaw = await sanityQuery('*[_type=="ireportReport" && reporterId==$reporterId && targetId==$targetId && createdAt > $since' + NO_DRAFTS + '][0]{_id}', { reporterId: user.authorKey, targetId: id, since });
  const dup = Array.isArray(dupRaw) ? dupRaw[0] : dupRaw;
  if (dup && dup._id) {
    res.status(200).json({ ok: true, duplicate: true });
    return;
  }
  const doc = { _type: "ireportReport", targetId: id, reporterId: user.authorKey, createdAt: new Date().toISOString() };
  if (reason) doc.reason = reason;
  throttleRecord(reportLog, user.authorKey);
  await sanityMutate([{ create: doc }]);
  res.status(200).json({ ok: true });
}

async function handleDelete(req, res, user) {
  const body = req.body || {};
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) throw httpError(400, "Missing report id.");
  requireToken();
  const readbackGroq = '*[_type=="ireport" && _id==$id' + NO_DRAFTS + '][0]{_id,authorId,status,_rev}';
  const docRaw = await sanityQuery(readbackGroq, { id });
  const doc = Array.isArray(docRaw) ? docRaw[0] : docRaw;
  if (!doc || !doc._id || doc.authorId !== user.authorKey) throw httpError(404, "That report no longer exists.");
  if (doc.status !== "pending") throw httpError(409, "Only waiting reports can be deleted here.");
  const mutations = doc._rev
    ? [{ patch: { id, ifRevisionID: doc._rev, set: { deleteGuard: true } } }, { delete: { id } }]
    : [{ delete: { id } }];
  try {
    await sanityMutate(mutations);
  } catch (error) {
    const againRaw = await sanityQuery(readbackGroq, { id }).catch(() => null);
    const again = Array.isArray(againRaw) ? againRaw[0] : againRaw;
    if (again && again.status === "approved") throw httpError(409, "Only waiting reports can be deleted here.");
    throw error;
  }
  res.status(200).json({ ok: true });
}

async function handlePurgeMine(req, res, user) {
  requireToken();
  const docs = await sanityQuery('*[_type=="ireport" && authorId==$authorId]{_id,"assetId":image.asset._ref}', { authorId: user.authorKey });
  const reports = await sanityQuery('*[_type=="ireportReport" && reporterId==$authorId]{_id}', { authorId: user.authorKey });
  const mutations = [];
  for (const d of docs) {
    const assetId = d.assetId || (d.image && d.image.asset && (d.image.asset._ref || d.image.asset._id));
    mutations.push({ delete: { id: d._id } });
    if (assetId) mutations.push({ delete: { id: assetId } });
  }
  for (const r of reports) mutations.push({ delete: { id: r._id } });
  for (let i = 0; i < mutations.length; i += 25) {
    await sanityMutate(mutations.slice(i, i + 25));
  }
  res.status(200).json({ deleted: docs.length });
}

const ACTION_METHODS = { list: "GET", mine: "GET", submit: "POST", report: "POST", delete: "POST", purgeMine: "POST" };

async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).json({});
    return;
  }
  const action = String(req.query.action || "");
  const expectedMethod = ACTION_METHODS[action];
  if (!expectedMethod) {
    res.status(404).json({ message: "Unknown action." });
    return;
  }
  if (req.method !== expectedMethod) {
    res.status(405).json({ message: "Method not allowed." });
    return;
  }
  if (action !== "list") res.setHeader("Cache-Control", "no-store");
  try {
    if (action === "list") return await handleList(req, res);
    const user = await verifyUser(req);
    if (!user) {
      res.status(401).json({ message: "Sign in to use iReports." });
      return;
    }
    if (action === "mine") return await handleMine(req, res, user);
    if (action === "submit") return await handleSubmit(req, res, user);
    if (action === "report") return await handleReport(req, res, user);
    if (action === "delete") return await handleDelete(req, res, user);
    return await handlePurgeMine(req, res, user);
  } catch (error) {
    console.error("ireports", action, error && error.stack ? error.stack : error);
    const status = error.status || 500;
    const body = { message: status >= 500 && !error.code ? "Something went wrong. Try again." : error.message };
    if (error.code) body.code = error.code;
    res.status(status).json(body);
  }
}

module.exports = handler;
module.exports._test = { authorKey: authorKeyFor, CATEGORIES, LIMITS };
