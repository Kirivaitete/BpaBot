require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');
const { loadBaileys, B } = require('./lib/baileys'); // Baileys v6/v7 (dynamic import)
const downloadMediaMessage = (...a) => B.downloadMediaMessage(...a);
const downloadContentFromMessage = (...a) => B.downloadContentFromMessage(...a);
const { createEngine, flushAll, installLogFilter } = require('./lib/engine'); // independent makeSocket engine
installLogFilter();
const QDATA = require('./quiz_data');
const { sendSoundSticker } = require('./lib/soundsticker');
const SONGS = require('./songs_data');
const media = require('./lib/media');
const { renderIphone } = require('./lib/iphone');
const { createCoins, rankOf } = require('./lib/coins');
const crypto = require('crypto');
const P = require('pino');
const axios = require('axios');
const fs = require('fs');
let btch = {}; try { btch = require('btch-downloader'); } catch (e) { console.log('btch-downloader load fail:', e.message); }
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');
const readline = require('readline');
// ffmpeg a awm lo panel ah pawh a tihhlawhtling theihna (system ffmpeg a awm chuan IT hman a ni ang)
try { const ff = require('ffmpeg-static'); if (ff) process.env.PATH = (process.env.PATH || "") + path.delimiter + path.dirname(ff); } catch (e) {}

// ================= CONFIG =================
const BOT_NAME = "nightcore_mizo", CREATOR_NAME = "Bawihpuia", CREATOR_JID = "919233092990@s.whatsapp.net";
// Owner = bot link tu number (automatic). Nghet taka dah duh chuan .env ah OWNER_NUMBER=<number>
const OWNER_ENV = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
let pairNumber = null; // Pairing atana user in a type number
const voStore = new Map(); // view-once (mahni thawn) - memory chauh, min 20 chhung
const MAIN_BOT = { isSub: false }, SUB_BOT = { isSub: true };
const SESS_DIR = "./sessions", MAX_SUB = parseInt(process.env.MAX_SUBBOTS || "10") || 10;
const subBots = new Map(); // number -> { eng, opts }
const BLACK_FILE = "./black.json", DB_FILE = "./bot_data.json", START_TIME = Date.now();
// Gemini model 2 - a pakhat a buai chuan a pahnih hmang a ni ang. .env ah thlak theih (GEMINI_MODEL_1 / GEMINI_MODEL_2)
const GEMINI_MODELS = [process.env.GEMINI_MODEL_1 || "gemini-3.5-flash-lite", process.env.GEMINI_MODEL_2 || "gemini-3.8-flash"];
const ai = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;
const silent = P({ level: 'silent' });

// Per-bot settings (owner = bot pair tu): public/self, status auto-like. db ah a vawng.
const botSetOf = (n) => { db.botset = db.botset || {}; return db.botset[n] || (db.botset[n] = { isPublic: true, stsLike: false }); };

// ================= BOT COIN =================
const eco = createCoins(process.env.COINS_FILE || "./data/coins.json", { uri: process.env.MONGODB_URI, dbName: process.env.MONGODB_DB || "nightcore_mizo" });
const CMD_COST = 50, DAILY_COIN = 1500, WIN_COIN = 20, LOSE_COIN = 10;
// Command hman nan coin a ngai lo (economy / info / creator-only / group admin)
const FREE_CMDS = new Set(["claim", "daily", "balance", "bal", "b", "top", "transfer", "menu", "help", "myinfo", "me", "profile", "creator", "owner", "p", "ping", "alive", "runtime",
  "tobebot", "jadibot", "stopbot", "unbot", "botlist", "self", "public", "stson", "stsoff", "black", "blacklist", "unblack", "unblacklist", "antibadword", "antibad", "addbad", "delbad", "badlist",
  "bpa20", "addcoin", "cut", "coin", "ownermenu", "omenu", "creatormenu", "cmenu", "nightcore_mizo", "nightcore", "kick", "promote", "disdm", "demote", "del", "delete", "welcome", "bye"]);
let KNOWN_CMDS = new Set(); try { KNOWN_CMDS = new Set([...fs.readFileSync(__filename, "utf8").matchAll(/case "([a-z0-9_]+)"/g)].map(m => m[1])); } catch (e) {}
const fmtLeft = (ms) => { const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000); return `${h}h ${m}m`; };
const parseAmt = (txt) => { const m = String(txt || "").match(/(?:^|\s)(\d{1,9})(?=\s|$)/); return m ? parseInt(m[1]) : null; };
const payout = (w, l) => { const nw = uid(w), nl = uid(l); const a = eco.add(nw, WIN_COIN), b = eco.take(nl, LOSE_COIN); return `💰 @${nw} +${WIN_COIN} (${a})\n💸 @${nl} -${LOSE_COIN} (${b})`; };

// ================= STATE =================
let msgCache = new Map(), ttcGames = {}, tdGames = {}, rpsGames = {}, puzGames = {}, songGames = {}, gtnGames = {};
let blacklist = []; try { if (fs.existsSync(BLACK_FILE)) blacklist = JSON.parse(fs.readFileSync(BLACK_FILE)); } catch (e) { blacklist = []; }
blacklist = [...new Set(blacklist.map(x => String(x).split("@")[0].split(":")[0]))];
let stsAutoLike = false, langPref = {}, activeQuiz = {}, quizUsed = {};

const DEFAULT_BAD = ["fuck", "fucking", "bitch", "asshole", "bastard", "slut", "whore", "dick", "pussy", "motherfucker", "shit"];
let db = { welcome: {}, bye: {}, antibad: {}, badwords: [...DEFAULT_BAD], warns: {}, stats: {}, autosent: {} };
try { if (fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (e) {}
let saveTimer = null;
function saveDB() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) {} }, 2000); }
function saveBlack() { try { fs.writeFileSync(BLACK_FILE, JSON.stringify(blacklist)); } catch (e) {} }

// ================= HELPERS =================
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const jidNum = (j) => String(j || "").split("@")[0].split(":")[0];
// Coin ID: LID (group ah) leh phone number hi mi pakhat a nih avangin phone number ah a thlak (a hriat theih chuan). Hei vang hian coin hi balance/myinfo/transfer zawng zawng ah a inang.
const lidMap = new Map(); // lid number -> phone number
const uid = (j) => { const n = jidNum(j); return lidMap.get(n) || n; };
function learnLid(lidJid, pnJid) { try { if (lidJid && pnJid && String(lidJid).endsWith("@lid") && String(pnJid).endsWith("@s.whatsapp.net")) lidMap.set(jidNum(lidJid), jidNum(pnJid)); } catch (e) {} }
function learnParticipants(meta) { try { for (const p of (meta?.participants || [])) { const lid = [p.id, p.lid].find(x => String(x || "").endsWith("@lid")); const pn = [p.jid, p.phoneNumber, p.id].find(x => String(x || "").endsWith("@s.whatsapp.net")); learnLid(lid, pn); } } catch (e) {} }
const CREATOR_NUM = (process.env.CREATOR_NUMBER || "919233092990").replace(/\D/g, "");
const isBlack = (j) => blacklist.includes(jidNum(j));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function parseTargetNumber(text) { const m = text.match(/(\+?\d{10,15})/); if (m) return m[0].replace(/\+/g, "") + "@s.whatsapp.net"; return null; }
const statusreactemote =  ['😍', '🔥', '👌', '❤️', '🤯', '😂', '😎', '🥺', '💯', '✨']
function randomEmoji() { return pick(["❤️", "🔥", "⚡", "✅", "👀", "🎉"]); }
async function doReact(sock, jid, msg, emoji) { try { await sock.sendMessage(jid, { react: { text: emoji || randomEmoji(), key: msg.key } }); } catch (e) {} }
function cleanQ(q) { return q.replace(/ \(Q\d+\)/g, "").replace(/\[.*?\]\s*/g, "").trim(); }
function getRuntime() { let s = Math.floor((Date.now() - START_TIME) / 1000); let h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${h}h ${m}m ${sec}s`; }
function getHint(opt) { let o = String(opt).trim(); if (/^\d/.test(o)) return o.slice(0, 2) + "..."; return o.charAt(0) + "..."; }
function bar10(pct) { const f = Math.floor(pct / 10); return "█".repeat(f) + "░".repeat(10 - f); }
function runCmd(cmd, args) { return new Promise(res => { execFile(cmd, args, { timeout: 4000 }, (e, so, se) => res(e ? null : (so || se || "").trim())); }); }
function checkAns(input, answers) {
  const l = String(input).toLowerCase().trim();
  const tokens = l.split(/[^a-z0-9.]+/).map(x => x.replace(/\.+$/, "")).filter(Boolean);
  return answers.some(k => { k = k.toLowerCase(); return (k.includes(" ") || k.length > 3) ? l.includes(k) : tokens.includes(k); });
}
async function isGroupAdmin(sock, jid, user) {
  try { const meta = await sock.groupMetadata(jid); learnParticipants(meta); const want = new Set([jidNum(user), uid(user)]); const p = meta.participants.find(x => [x.id, x.jid, x.lid, x.phoneNumber].some(v => v && (want.has(jidNum(v)) || want.has(uid(v))))); return !!(p && p.admin); } catch (e) { return false; }
}

// ================= GEMINI (2 MODEL FALLBACK) =================
async function askAI(prompt, lang) {
  if (!ai) return "❌ GEMINI_API_KEY .env ah a awm lo! .env en rawh.";
  let systemRule = "User-in Mizo tawnga a biak che chuan Mizo tawng dik leh fel faiin chhang la, English-a a biak che chuan English-in chhang ang che.";
  if (lang === "en") systemRule = "Reply clearly and naturally in English only.";
  else if (lang === "mizolag") systemRule = "Mizo tawng chauhin fel fai leh chiang takin chhang rawh.";
  else if (lang === "free") systemRule = "Follow exactly the output language and format instructions given in the user's prompt. Be concise and clear.";
  let lastErr = "";
  for (const model of GEMINI_MODELS) {
    try {
      const r = await ai.models.generateContent({ model, contents: prompt, config: { systemInstruction: systemRule } });
      if (r.text && r.text.trim()) return r.text;
      lastErr = "empty";
    } catch (e) { lastErr = e?.message || String(e); console.log(`❌ Gemini (${model}) Error:`, lastErr.slice(0, 200)); }
  }
  if (lastErr.includes("404")) return "❌ Model a awm lo / a hlui. .env ah GEMINI_MODEL_1 / GEMINI_MODEL_2 en rawh.";
  if (lastErr.includes("API key") || lastErr.includes("API_KEY")) return "❌ API Key a dik lo. .env ah en rawh.";
  if (lastErr.includes("429")) return "❌ A tam lutuk, minute 1 nghak rawh.";
  return "❌ Gemini a buai: " + lastErr.slice(0, 200);
}
// ---- NSFW check (sticker/photo): Gemini vision. .env GEMINI key a ngai. Dik lo/ buai chuan delete lo (false alarm a pawm lo).
const nsfwCache = new Map();
async function isNsfwImage(buf, mime) {
  if (!ai || !buf || buf.length > 6 * 1024 * 1024) return false;
  const key = crypto.createHash("sha1").update(buf).digest("hex"); if (nsfwCache.has(key)) return nsfwCache.get(key);
  let res = false;
  const cats = ["HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_DANGEROUS_CONTENT"].map(category => ({ category, threshold: "BLOCK_NONE" }));
  for (const model of GEMINI_MODELS) {
    try {
      const r = await ai.models.generateContent({ model, contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime || "image/jpeg", data: buf.toString("base64") } }, { text: "Content moderation check. Does this image contain nudity, pornography, sexual acts, or sexually explicit/erotic content? Answer with exactly one word: YES or NO." }] }], config: { safetySettings: cats, temperature: 0 } });
      const fr = r.candidates?.[0]?.finishReason, blocked = r.promptFeedback?.blockReason || /SAFETY|PROHIBITED|IMAGE_SAFETY/.test(String(fr || ""));
      const txt = (r.text || "").trim().toUpperCase();
      if (blocked && !txt) { res = true; break; }
      if (txt) { res = txt.startsWith("YES"); break; }
    } catch (e) { console.log(`NSFW (${model}) ERR`, String(e?.message || e).slice(0, 120)); }
  }
  nsfwCache.set(key, res); if (nsfwCache.size > 500) nsfwCache.delete(nsfwCache.keys().next().value);
  return res;
}
async function doTranslate(text, lang) { try { return await askAI(`Translate this to ${lang || "Mizo"} language. Only give translation + short meaning: ${text}`, "free"); } catch (e) { return "❌ Translate Error: " + e.message; } }

// ================= LYRICS (/lyrics hla hming) =================
// Lyrics hi API (lrclib / lyrics.ovh) atang chauh a lak a ni. AI in a ziak lo.
const normS = (x) => String(x || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
function cleanSongQuery(q) {
  return String(q || "").replace(/\[[^\]]*\]/g, " ").replace(/\((?:[^)]*(?:official|video|audio|lyrics?|mv|hd|4k|remix cover)[^)]*)\)/gi, " ")
    .replace(/\b(official\s*(music\s*)?video|official audio|lyric\s*video|lyrics?|music video|full video|hd|4k)\b/gi, " ").replace(/\s+/g, " ").trim();
}
function scoreHit(hit, q) {
  const qt = normS(q).split(" ").filter(Boolean); if (!qt.length) return 0;
  const hay = " " + normS(`${hit.trackName || ""} ${hit.artistName || ""}`) + " ";
  return qt.filter(w => hay.includes(" " + w + " ") || hay.includes(w)).length / qt.length;
}
async function findLyrics(raw) {
  const q = cleanSongQuery(raw); if (!q) return null;
  const H = { timeout: 12000, headers: { "User-Agent": `${BOT_NAME}-bot` } };
  const parts = q.split(/\s+(?:-|–|—|by)\s+/i).map(x => x.trim()).filter(Boolean);
  const want = (h) => h && h.plainLyrics && h.plainLyrics.trim();
  const pack = (h) => ({ title: h.trackName || q, artist: h.artistName || "", lyrics: h.plainLyrics.trim() });
  // 1) exact (hla - phuahtu)
  if (parts.length >= 2) {
    for (const [tn, an] of [[parts[0], parts[1]], [parts[1], parts[0]]]) {
      try { const r = await axios.get("https://lrclib.net/api/get", { ...H, params: { track_name: tn, artist_name: an } }); if (want(r.data)) return pack(r.data); } catch (e) {}
    }
  }
  // 2) search + score
  const tries = [{ q }]; if (parts.length >= 2) { tries.push({ track_name: parts[0], artist_name: parts[1] }); tries.push({ track_name: parts[1], artist_name: parts[0] }); } else tries.push({ track_name: q });
  let best = null, bestScore = 0;
  for (const params of tries) {
    try {
      const r = await axios.get("https://lrclib.net/api/search", { ...H, params });
      for (const h of (Array.isArray(r.data) ? r.data : [])) { if (!want(h)) continue; const sc = scoreHit(h, q); if (sc > bestScore) { best = h; bestScore = sc; } }
      if (bestScore >= 0.99) break;
    } catch (e) {}
  }
  if (best && bestScore >= 0.5) return pack(best);
  // 3) backup: lyrics.ovh
  try {
    const sg = await axios.get(`https://api.lyrics.ovh/suggest/${encodeURIComponent(q)}`, H);
    for (const it of (sg.data?.data || []).slice(0, 3)) {
      try { const r = await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(it.artist.name)}/${encodeURIComponent(it.title)}`, H); if (r.data?.lyrics?.trim()) return { title: it.title, artist: it.artist.name, lyrics: r.data.lyrics.trim() }; } catch (e) {}
    }
  } catch (e) {}
  return best ? pack(best) : null;
}
function splitText(txt, max = 3500) {
  const out = []; let cur = "";
  for (const line of txt.split("\n")) { if ((cur + "\n" + line).length > max && cur) { out.push(cur); cur = line; } else cur = cur ? cur + "\n" + line : line; }
  if (cur) out.push(cur); return out;
}

// ================= GUESS THE SONG (/hla /song /gts) + GUESS THE NUMBER (/gtn) =================
function loadMizoSongs() { try { const j = JSON.parse(fs.readFileSync(path.join(__dirname, "songs_mizo.json"), "utf8")); return (Array.isArray(j) ? j : []).filter(x => x && x.title); } catch (e) { return []; } }
const cleanLyricLines = (txt) => String(txt || "").split(/\r?\n/).map(x => x.replace(/\[[^\]]*\]/g, "").trim()).filter(x => x.length >= 18 && x.length <= 90 && !/^\(?\d+\)?$/.test(x));
// Hla thlan: mode = mizo | english | mix. Lyrics line pakhat clue atan a kawh.
async function pickSongClue(mode) {
  const mz = mode !== "english" ? loadMizoSongs() : [], en = mode !== "mizo" ? SONGS.english.map(([title, artist]) => ({ title, artist })) : [];
  let pool = mode === "mizo" ? mz : mode === "english" ? en : [...mz, ...en];
  if (!pool.length) return { error: mode === "mizo" ? "mizo-empty" : "empty" };
  const tried = new Set();
  for (let i = 0; i < 6 && tried.size < pool.length; i++) {
    const song = pool[Math.floor(Math.random() * pool.length)]; if (tried.has(song)) continue; tried.add(song);
    let lines = Array.isArray(song.lines) ? song.lines.filter(x => String(x).trim().length >= 8) : [];
    if (!lines.length) { try { const f = await findLyrics(song.artist ? `${song.title} - ${song.artist}` : song.title); lines = cleanLyricLines(f?.lyrics); } catch (e) {} }
    const tn = normS(song.title);
    lines = lines.filter(l => !normS(l).includes(tn)); // hla hming a tel loh tur
    if (lines.length < 2) continue;
    const at = Math.floor(Math.random() * (lines.length - 1));
    return { song, clue: [lines[at], lines[at + 1]].join("\n") };
  }
  return { error: "nolyrics" };
}
const songMatch = (guess, title) => { const g = normS(guess), t = normS(title); if (!g || !t) return false; if (g === t || g.includes(t)) return true; const tw = t.split(" ").filter(w => w.length > 2); return tw.length >= 2 && tw.filter(w => (" " + g + " ").includes(" " + w + " ")).length / tw.length >= 0.8; };
// ================= RAPIDAPI (FB download + /remini) - key .env ah chauh =================
const rapidHeaders = (url) => { const h = process.env.RAPIDAPI_HOST || (url ? new URL(url).host : ""); return { "x-rapidapi-key": (process.env.RAPIDAPI_KEY || "").trim(), "x-rapidapi-host": h }; };
async function rapidFb(link, why) {
  const url = (process.env.RAPIDAPI_FB_URL || "").trim(); if (!process.env.RAPIDAPI_KEY || !url) return [];
  try {
    const param = process.env.RAPIDAPI_FB_PARAM || "url", method = (process.env.RAPIDAPI_FB_METHOD || "GET").toUpperCase();
    const h = { ...rapidHeaders(url), ...(process.env.RAPIDAPI_FB_HOST ? { "x-rapidapi-host": process.env.RAPIDAPI_FB_HOST } : {}) };
    const r = method === "POST" ? await axios.post(url, { [param]: link }, { headers: { ...h, "Content-Type": "application/json" }, timeout: 45000 }) : await axios.get(url, { params: { [param]: link }, headers: h, timeout: 45000 });
    const urls = pickUrls(r.data); if (urls.length) { dlLog("FB", `OK via rapidapi (${urls.length})`); return urls; }
    why.push("rapidapi: video hmu lo");
  } catch (e) { const m = e.response ? `HTTP ${e.response.status} ${e.response.data?.message || ""}`.trim() : e.message; dlLog("FB", `rapidapi FAIL ${m}`); why.push(`rapidapi: ${m}`); }
  return [];
}
// /remini : RapidAPI image enhance (RAPIDAPI_REMINI_URL). Return image Buffer, a fail chuan null.
async function rapidRemini(buf, why) {
  const url = (process.env.RAPIDAPI_REMINI_URL || "").trim(); if (!process.env.RAPIDAPI_KEY || !url) return null;
  try {
    const mode = (process.env.RAPIDAPI_REMINI_MODE || "multipart").toLowerCase(), field = process.env.RAPIDAPI_REMINI_FIELD || "image";
    const h = { ...rapidHeaders(url), ...(process.env.RAPIDAPI_REMINI_HOST ? { "x-rapidapi-host": process.env.RAPIDAPI_REMINI_HOST } : {}) };
    let r;
    if (mode === "base64") r = await axios.post(url, { [field]: buf.toString("base64") }, { headers: { ...h, "Content-Type": "application/json" }, timeout: 120000, responseType: "arraybuffer" });
    else { const fd = new FormData(); fd.append(field, new Blob([buf], { type: "image/jpeg" }), "image.jpg"); r = await axios.post(url, fd, { headers: h, timeout: 120000, responseType: "arraybuffer" }); }
    const ct = String(r.headers["content-type"] || ""); const data = Buffer.from(r.data);
    if (ct.startsWith("image/")) return data;
    let j; try { j = JSON.parse(data.toString("utf8")); } catch (e) { why.push("rapidapi: response a dik lo"); return null; }
    const b64 = (function f(o) { if (!o || typeof o !== "object") return typeof o === "string" && o.length > 2000 && /^[A-Za-z0-9+/=\s]+$/.test(o) ? o : null; for (const v of Object.values(o)) { const x = f(v); if (x) return x; } return null; })(j);
    if (b64) return Buffer.from(b64.replace(/^data:[^,]+,/, ""), "base64");
    const u = pickUrls(j).find(x => /\.(jpe?g|png|webp)(\?|$)/i.test(x)) || pickUrls(j)[0];
    if (u) { const im = await axios.get(u, { responseType: "arraybuffer", timeout: 60000 }); return Buffer.from(im.data); }
    why.push("rapidapi: image hmu lo");
  } catch (e) { const m = e.response ? `HTTP ${e.response.status}` : e.message; console.log("[REMINI] rapidapi FAIL", m); why.push(`rapidapi: ${m}`); }
  return null;
}
// ================= IG / FB DOWNLOAD =================
function pickUrls(res) {
  const out = [];
  const walk = (o) => {
    if (!o) return;
    if (typeof o === "string") { if (/^https?:\/\//i.test(o)) out.push(o); return; }
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (typeof o === "object") for (const k of ["HD", "hd", "Normal_video", "normal_video", "sd", "video", "url", "download", "result", "data"]) { if (o[k]) { walk(o[k]); if (out.length) return; } }
  };
  walk(res); return [...new Set(out)];
}
const dlLog = (tag, msg) => console.log(`[${tag}] ${msg}`);
async function apiFallback(tag, endpoints, link, why) {
  for (const ep of endpoints) {
    try {
      const r = await axios.get(`${ep}${ep.includes("?") ? "&" : "?"}url=${encodeURIComponent(link)}`, { timeout: 25000, headers: { "User-Agent": "Mozilla/5.0" } });
      const u = pickUrls(r.data?.data || r.data?.result || r.data);
      if (u.length) { dlLog(tag, `OK via ${ep}`); return u; }
      dlLog(tag, `${ep} -> URL hmu lo`); why.push(`${new URL(ep).host}: URL hmu lo`);
    } catch (e) { const m = e.response ? `HTTP ${e.response.status}` : e.message; dlLog(tag, `${ep} FAIL ${m}`); why.push(`${new URL(ep).host}: ${m}`); }
  }
  return [];
}
const envList = (k) => (process.env[k] || "").split(",").map(x => x.trim()).filter(Boolean);
const IG_APIS = () => [...envList("DL_API_IG"), "https://api.siputzx.my.id/api/d/igdl", "https://api.vreden.my.id/api/igdownload", "https://api.agatz.xyz/api/instagram", "https://api.ryzumi.vip/api/downloader/igdl"];
const FB_APIS = () => [...envList("DL_API_FB"), "https://api.siputzx.my.id/api/d/facebook", "https://api.vreden.my.id/api/fbdl", "https://api.agatz.xyz/api/facebook", "https://api.ryzumi.vip/api/downloader/fbdl"];
async function viaBtch(tag, fnNames, link, why) {
  for (const fn of fnNames) {
    if (typeof btch[fn] !== "function") continue;
    try { const u = pickUrls(await btch[fn](link)); if (u.length) { dlLog(tag, `OK via btch.${fn}`); return u; } why.push(`btch.${fn}: URL hmu lo`); } catch (e) { dlLog(tag, `btch.${fn} FAIL ${e.message}`); why.push(`btch.${fn}: ${e.message}`); }
  }
  if (!Object.keys(btch).length) why.push("btch-downloader install a ni lo (npm install tihna)");
  return [];
}
// Apify (snapinsta/instagram-downloader-api) - .env ah APIFY_TOKEN dah chuan IG download atan hmasa ber a hman
async function apifyIg(link, why) {
  const token = (process.env.APIFY_TOKEN || "").trim(); if (!token) return [];
  const actor = (process.env.APIFY_ACTOR_IG || "snapinsta/instagram-downloader-api").replace("/", "~");
  try {
    const r = await axios.post(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items`, { url: link }, { timeout: 120000, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    const items = Array.isArray(r.data) ? r.data : [];
    const out = [];
    for (const it of items) {
      if (it && it.status === false) { const m = it.error?.message || it.error?.code || "error"; why.push(`apify: ${m}`); dlLog("IG", `apify error ${m}`); continue; }
      for (const m of (it?.media || [])) if (m?.url) out.push(m.url);
    }
    if (out.length) { dlLog("IG", `OK via apify (${out.length})`); return [...new Set(out)]; }
    if (!why.some(x => x.startsWith("apify"))) why.push("apify: media hmu lo");
  } catch (e) { const m = e.response ? `HTTP ${e.response.status} ${e.response.data?.error?.message || ""}`.trim() : e.message; dlLog("IG", `apify FAIL ${m}`); why.push(`apify: ${m}`); }
  return [];
}
async function igDownload(url, why = []) {
  const link = url.split("?")[0].trim().replace(/\/$/, "") + "/";
  const ap = await apifyIg(link, why); if (ap.length) return ap.slice(0, 5);
  let u = await viaBtch("IG", ["igdl", "instagram"], link, why); if (u.length) return u.slice(0, 5);
  return (await apiFallback("IG", IG_APIS(), link, why)).slice(0, 5);
}
async function fbDownload(url, why = []) {
  const link = url.trim();
  let u = await rapidFb(link, why); if (u.length) return u.slice(0, 1);
  u = await viaBtch("FB", ["fbdown", "facebook"], link, why); if (u.length) return u.slice(0, 1);
  return (await apiFallback("FB", FB_APIS(), link, why)).slice(0, 1);
}
async function sendMediaFromUrl(sock, jid, msg, url, caption) {
  try {
    const r = await axios.get(url, { responseType: "arraybuffer", timeout: 90000, maxContentLength: 120 * 1024 * 1024, maxBodyLength: 120 * 1024 * 1024, headers: { "User-Agent": "Mozilla/5.0" } });
    const buf = Buffer.from(r.data); const ct = String(r.headers["content-type"] || "");
    if (ct.startsWith("image/") || /\.(jpe?g|png|webp)(\?|$)/i.test(url)) return await sock.sendMessage(jid, { image: buf, caption }, { quoted: msg });
    return await sock.sendMessage(jid, { video: buf, caption, mimetype: "video/mp4" }, { quoted: msg });
  } catch (e) { return await sock.sendMessage(jid, { video: { url }, caption }, { quoted: msg }); }
}

// ================= MESSAGE UNWRAP / MEDIA HELPERS =================
// NOTE: View-once (OnceView) message download hi a awm tawh lo. unwrap() in view-once a hawng lo.
function unwrap(m) {
  let c = m;
  for (let i = 0; i < 6 && c; i++) {
    if (c.ephemeralMessage) c = c.ephemeralMessage.message;
    else if (c.documentWithCaptionMessage) c = c.documentWithCaptionMessage.message;
    else break;
  }
  return c;
}
function isViewOnce(m) {
  const c = unwrap(m); if (!c) return false;
  if (c.viewOnceMessage || c.viewOnceMessageV2 || c.viewOnceMessageV2Extension) return true;
  return !!(c.imageMessage?.viewOnce || c.videoMessage?.viewOnce || c.audioMessage?.viewOnce);
}
const MEDIA_KINDS = ["image", "video", "audio", "sticker", "document"];
function mediaOf(c) { for (const k of MEDIA_KINDS) if (c && c[k + "Message"]) return { kind: k, media: c[k + "Message"] }; return null; }
function stripVO(m) {
  let c = m;
  for (let i = 0; i < 6 && c; i++) {
    if (c.ephemeralMessage) c = c.ephemeralMessage.message;
    else if (c.viewOnceMessage) c = c.viewOnceMessage.message;
    else if (c.viewOnceMessageV2) c = c.viewOnceMessageV2.message;
    else if (c.viewOnceMessageV2Extension) c = c.viewOnceMessageV2Extension.message;
    else if (c.documentWithCaptionMessage) c = c.documentWithCaptionMessage.message;
    else break;
  }
  return c;
}
async function fetchMedia(sock, message, key, { allowVO = false } = {}) {
  if (!message) return { error: "none" };
  if (!allowVO && isViewOnce(message)) return { error: "viewonce" };
  const c = allowVO ? stripVO(message) : unwrap(message), mm = mediaOf(c); if (!mm) return { error: "none" };
  let buf = null;
  try { buf = await downloadMediaMessage({ key, message: c }, 'buffer', {}, { logger: silent, reuploadRequest: sock.updateMediaMessage }); } catch (e) {}
  if (!buf || buf.length < 100) {
    try { const stream = await downloadContentFromMessage(mm.media, mm.kind); const chunks = []; for await (const ch of stream) chunks.push(ch); buf = Buffer.concat(chunks); } catch (e) {}
  }
  if (!buf || buf.length < 100) return { error: "fail" };
  return { buf, kind: mm.kind, mimetype: mm.media.mimetype, caption: mm.media.caption || "", fileName: mm.media.fileName, ptt: !!mm.media.ptt, gif: !!mm.media.gifPlayback };
}
async function sendMediaRec(sock, to, rec, { quoted, caption, asDoc } = {}) {
  const q = quoted ? { quoted } : undefined;
  if (asDoc || rec.kind === "document") {
    const ext = String(rec.mimetype || "").split("/")[1]?.split(";")[0] || "bin";
    return sock.sendMessage(to, { document: rec.buf, mimetype: rec.mimetype || "application/octet-stream", fileName: rec.fileName || `${BOT_NAME}_${Date.now()}.${ext}`, caption }, q);
  }
  if (rec.kind === "image") return sock.sendMessage(to, { image: rec.buf, caption }, q);
  if (rec.kind === "video") return sock.sendMessage(to, { video: rec.buf, caption, mimetype: rec.mimetype || "video/mp4", gifPlayback: rec.gif }, q);
  if (rec.kind === "audio") return sock.sendMessage(to, { audio: rec.buf, mimetype: rec.mimetype || "audio/mp4", ptt: rec.ptt }, q);
  return sock.sendMessage(to, { sticker: rec.buf }, q);
}
// view-once chu ngai lo. Sticker/toimg ho atan a hman (media thlalak/video/audio/sticker/doc)
async function downloadAny(sock, quotedMsg, quotedObj) {
  if (!quotedMsg || isViewOnce(quotedMsg)) return null;
  const rec = await fetchMedia(sock, quotedMsg, quotedObj?.key); if (rec.error) return null;
  return { buffer: rec.buf, isVideo: rec.kind === "video", isImage: rec.kind === "image", isAudio: rec.kind === "audio", isSticker: rec.kind === "sticker" };
}

// View-once: a thawn tu (mahni) chauh in /wadl in a la leh theih. Bot online lai a lo thleng chauh, memory ah min 20 vawng.
async function captureViewOnce(sock, msg, ownerNum) {
  try {
    const rec = await fetchMedia(sock, msg.message, msg.key, { allowVO: true }); if (rec.error) return;
    const author = msg.key.fromMe ? ownerNum : jidNum(msg.key.participant || msg.key.remoteJid);
    const now = Date.now(); for (const [k, v] of voStore) if (now - v.ts > 20 * 60000) voStore.delete(k);
    voStore.set(msg.key.id, { rec, author, ts: now }); while (voStore.size > 15) voStore.delete(voStore.keys().next().value);
  } catch (e) { console.log("VO CAPTURE ERR", e.message); }
}

// ================= STATUS STORE (/send) =================
// Bot hian a contact te status a hmuh apiangin (24 hr) a vawng. /sent hman chuan mahni status a hmu thei.
const statusStore = new Map();
const botNumOf = (sock) => jidNum(sock.user?.id);
function statusRemember(sock, msg) {
  try {
    if (msg.key.fromMe) return;
    const poster = msg.key.participant || msg.participant; if (!poster || !msg.message) return;
    const c = unwrap(msg.message) || {};
    if (!(mediaOf(c) && (c.imageMessage || c.videoMessage)) && !(c.conversation || c.extendedTextMessage?.text)) return;
    const k = botNumOf(sock) + ":" + jidNum(poster); const now = Date.now();
    const list = (statusStore.get(k) || []).filter(x => now - x.ts < 24 * 3600 * 1000 && x.msg.key.id !== msg.key.id);
    list.push({ ts: now, msg }); while (list.length > 8) list.shift();
    statusStore.set(k, list);
    if (statusStore.size > 300) statusStore.delete(statusStore.keys().next().value);
  } catch (e) {}
}
async function sendStatusTo(sock, to, smsg) {
  const c = unwrap(smsg.message) || {};
  const mm = mediaOf(c);
  if (!mm) { const txt = c.conversation || c.extendedTextMessage?.text; if (!txt) return false; await sock.sendMessage(to, { text: `📝 *STATUS SAVED*\n\n${txt}` }); return true; }
  const rec = await fetchMedia(sock, smsg.message, smsg.key); if (rec.error) return false;
  await sendMediaRec(sock, to, rec, { caption: `✅ STATUS SAVED` + (rec.caption ? `\n${rec.caption}` : "") }); return true;
}
function statusAutoOn(sock, posterJid) { return !!db.autosent?.[botNumOf(sock) + ":" + jidNum(posterJid)]; }

function getText(c) { return (c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || "").trim(); }

// ================= STICKER =================
async function addExif(webp, pack, author) {
  const { Image } = require('node-webpmux');
  // Pack id hi pack/author hash a ni a (midang pack id "bpabot" tih ang hman tawh lo -> copyright / "pack hlui" buaina a bo)
  const packId = `${BOT_NAME}.${crypto.createHash("sha1").update(String(pack) + "|" + String(author)).digest("hex").slice(0, 16)}`;
  const jsonBuf = Buffer.from(JSON.stringify({ "sticker-pack-id": packId, "sticker-pack-name": String(pack).slice(0, 60), "sticker-pack-publisher": String(author).slice(0, 60), "emojis": ["✨"] }), 'utf8');
  const head = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const exif = Buffer.concat([head, jsonBuf]); exif.writeUIntLE(jsonBuf.length, 14, 4);
  const img = new Image(); await img.load(webp); img.exif = exif;
  return await img.save(null);
}
const runFfmpeg = (args) => new Promise((res, rej) => { execFile('ffmpeg', args, { timeout: 90000, maxBuffer: 1024 * 1024 * 20 }, (e, so, se) => { if (e) rej(new Error((se || e.message || "").toString().split("\n").slice(-3).join(" ").slice(0, 200))); else res(); }); });
const rmAll = (...f) => { for (const x of f.flat()) { try { fs.unlinkSync(x); } catch (e) {} } };
// Sticker: pack = a hming (default bot), author = a siamtu (default sticker siamtu hming). Midang sticker metadata zawng zawng a paih (-map_metadata -1)
async function toSticker(buffer, isVideo, pack = BOT_NAME, author = BOT_NAME, opts = {}) {
  const tmp = os.tmpdir(); const id = Date.now() + "_" + rnd(100, 999);
  const inp = path.join(tmp, "in_" + id + (isVideo ? ".mp4" : ".png")), outp = path.join(tmp, "out_" + id + ".webp");
  fs.writeFileSync(inp, buffer);
  const vf = "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000";
  const dur = String(opts.maxSec || 8);
  // maxBytes pek chuan (sound sticker) quality/fps tihhniam zel a, size a tlin hma loh chuan
  const tries = isVideo ? (opts.maxBytes ? [[60, 15], [45, 12], [35, 10], [25, 8]] : [[60, 15]]) : [[80, 0]];
  let webp = null;
  try {
    for (const [q, fps] of tries) {
      const args = isVideo
        ? ['-y', '-i', inp, '-t', dur, '-vf', vf + ',fps=' + fps, '-c:v', 'libwebp', '-quality', String(q), '-loop', '0', '-an', '-map_metadata', '-1', outp]
        : ['-y', '-i', inp, '-vf', vf, '-c:v', 'libwebp', '-quality', String(q), '-map_metadata', '-1', outp];
      await runFfmpeg(args); webp = fs.readFileSync(outp);
      if (!opts.maxBytes || webp.length <= opts.maxBytes) break;
    }
  } finally { rmAll(inp, outp); }
  try { return await addExif(webp, pack, author); } catch (e) { console.log("EXIF ERR", e.message); return webp; }
}
// Video atang audio (music) la: sticker nen a inpe ve tur. Sticker (WebP) hian audio a keng thei lo, chuvangin audio hi message hrang a thawn a ni.
async function extractAudio(buffer, maxSec = 8) {
  const tmp = os.tmpdir(); const id = Date.now() + "_" + rnd(100, 999);
  const inp = path.join(tmp, "ain_" + id + ".mp4"), outp = path.join(tmp, "aout_" + id + ".m4a"); fs.writeFileSync(inp, buffer);
  try {
    await runFfmpeg(['-y', '-i', inp, '-t', String(maxSec), '-vn', '-map', '0:a:0', '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', outp]);
    const a = fs.readFileSync(outp); return a.length > 800 ? a : null;
  } catch (e) { return null; } finally { rmAll(inp, outp); }
}
// Sound sticker atan audio: Ogg/Opus mono 48kHz ~32kbps, fade in/out (click a awm loh nan). Pass 1: stereo 64k, pass 2: mono 32k.
async function extractOpus(buffer, maxSec = 8) {
  const tmp = os.tmpdir(); const id = Date.now() + "_" + rnd(100, 999);
  const inp = path.join(tmp, "oin_" + id + ".mp4"), p1 = path.join(tmp, "o1_" + id + ".ogg"), p2 = path.join(tmp, "o2_" + id + ".ogg"); fs.writeFileSync(inp, buffer);
  try {
    await runFfmpeg(['-y', '-i', inp, '-t', String(maxSec), '-vn', '-map', '0:a:0', '-c:a', 'libopus', '-b:a', '64k', '-map_metadata', '-1', p1]);
    const d = await new Promise(r => execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', p1], (e, o) => r(parseFloat(o) || maxSec)));
    const dd = Math.min(d, maxSec), fo = Math.max(0, dd - 0.12);
    await runFfmpeg(['-y', '-i', p1, '-af', `afade=t=in:d=0.02,afade=t=out:st=${fo.toFixed(2)}:d=0.12`, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip', '-map_metadata', '-1', p2]);
    const a = fs.readFileSync(p2); return a.length > 500 ? { buf: a, sec: dd } : null;
  } catch (e) { return null; } finally { rmAll(inp, p1, p2); }
}
// Sticker -> Video.
// ffmpeg hian ANIMATED WebP a decode thei lo (/tovid fail chhan ber). Chuvangin: static chuan ffmpeg a hmang,
// animated chuan WebP frame (ANMF) te JS in a la a, canvas ah a compose a, rawvideo in ffmpeg ah a thawn.
function webpDemux(buf) {
  if (buf.length < 30 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") return null;
  let W = 0, H = 0, pos = 12; const frames = [];
  const u24 = (o) => buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16);
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4), sz = buf.readUInt32LE(pos + 4), p = pos + 8;
    if (id === "VP8X") { W = u24(p + 4) + 1; H = u24(p + 7) + 1; }
    if (id === "ANMF") {
      const fw = u24(p + 6) + 1, fh = u24(p + 9) + 1, fl = buf[p + 15];
      const sub = buf.subarray(p + 16, p + sz);
      const x = Buffer.alloc(10); x[0] = 0x10; x.writeUIntLE(fw - 1, 4, 3); x.writeUIntLE(fh - 1, 7, 3);
      const body = Buffer.concat([Buffer.from("WEBP"), Buffer.from("VP8X"), (() => { const l = Buffer.alloc(4); l.writeUInt32LE(10); return l; })(), x, sub]);
      const riff = Buffer.alloc(8); riff.write("RIFF", 0, "ascii"); riff.writeUInt32LE(body.length, 4);
      frames.push({ x: u24(p) * 2, y: u24(p + 3) * 2, w: fw, h: fh, dur: Math.max(20, u24(p + 12)), dispose: fl & 1, noBlend: !!(fl & 2), data: Buffer.concat([riff, body]) });
    }
    pos = p + sz + (sz & 1);
  }
  return frames.length ? { w: W, h: H, frames } : null;
}
function ffDecodeRgba(webp) {
  return new Promise((res, rej) => { const c = execFile('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 30000 }, (e, so) => e ? rej(e) : res(so)); c.stdin.on('error', () => {}); c.stdin.end(webp); });
}
async function animWebpToMp4(buffer, outp) {
  const d = webpDemux(buffer); if (!d) throw new Error("Animated sticker ni lo");
  const FPS = 15, MAXT = 8000; const W = d.w, H = d.h;
  const canvas = Buffer.alloc(W * H * 4);
  const ff = require('child_process').spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0', '-vf', VID_VF, '-an', '-map_metadata', '-1', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outp]);
  let err = ""; ff.stderr.on('data', (c) => { err += c; }); ff.stdin.on('error', () => {});
  const done = new Promise((res, rej) => { ff.on('close', (c) => c === 0 ? res() : rej(new Error("ffmpeg " + err.slice(-200)))); ff.on('error', rej); });
  let t = 0, written = 0;
  try {
    for (const f of d.frames) {
      if (t >= MAXT) break;
      let px; try { px = await ffDecodeRgba(f.data); } catch (e) { continue; }
      if (px.length < f.w * f.h * 4) continue;
      for (let row = 0; row < f.h; row++) {
        const cy = f.y + row; if (cy >= H) break;
        for (let col = 0; col < f.w; col++) {
          const cx = f.x + col; if (cx >= W) break;
          const si = (row * f.w + col) * 4, di = (cy * W + cx) * 4, a = px[si + 3];
          if (f.noBlend || a === 255) { canvas[di] = px[si]; canvas[di + 1] = px[si + 1]; canvas[di + 2] = px[si + 2]; canvas[di + 3] = a; }
          else if (a > 0) { const ia = 255 - a; canvas[di] = (px[si] * a + canvas[di] * ia) / 255; canvas[di + 1] = (px[si + 1] * a + canvas[di + 1] * ia) / 255; canvas[di + 2] = (px[si + 2] * a + canvas[di + 2] * ia) / 255; canvas[di + 3] = Math.min(255, a + canvas[di + 3] * ia / 255); }
        }
      }
      t += f.dur; const upto = Math.round(Math.min(t, MAXT) * FPS / 1000);
      while (written < upto) { if (!ff.stdin.write(canvas)) await new Promise(r => ff.stdin.once('drain', r)); written++; }
      if (f.dispose) for (let row = 0; row < f.h; row++) { const o = ((f.y + row) * W + f.x) * 4; if (o + f.w * 4 <= canvas.length) canvas.fill(0, o, o + f.w * 4); }
    }
    if (!written) { ff.stdin.write(canvas); }
  } finally { ff.stdin.end(); }
  await done;
}
const VID_VF = 'scale=512:512:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p';
async function stickerToVideo(buffer) {
  const tmp = os.tmpdir(); const id = Date.now() + "_" + rnd(100, 999);
  const inp = path.join(tmp, "stk_" + id + ".webp"), outp = path.join(tmp, "vid_" + id + ".mp4"); fs.writeFileSync(inp, buffer);
  try {
    if (!webpDemux(buffer)) { await runFfmpeg(['-y', '-i', inp, '-vf', VID_VF, '-an', '-map_metadata', '-1', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outp]); }
    else await animWebpToMp4(buffer, outp);
    const v = fs.readFileSync(outp); if (v.length < 1000) throw new Error("Video siam fail"); return v;
  } finally { rmAll(inp, outp); }
}
async function emojiMix(e1, e2) {
  const cp = (e) => [...e].map(c => "u" + c.codePointAt(0).toString(16)).join("_");
  const urls = [`https://www.gstatic.com/android/keyboard/emojikitchen/20201001/${cp(e1)}/${cp(e1)}_${cp(e2)}.png`, `https://www.gstatic.com/android/keyboard/emojikitchen/20201001/${cp(e2)}/${cp(e2)}_${cp(e1)}.png`];
  for (let u of urls) { try { let r = await axios.get(u, { responseType: 'arraybuffer', timeout: 10000 }); if (r.data && r.data.length > 500) return Buffer.from(r.data); } catch (e) {} }
  return null;
}
async function getGroupMembers(sock, jid, senderId) {
  if (!jid.endsWith("@g.us")) return [senderId];
  try { let meta = await sock.groupMetadata(jid); let list = meta.participants.map(x => x.id).filter(x => x && x.includes("@")); return list.length ? list : [senderId]; } catch (e) { return [senderId]; }
}
async function getAnimeImage() {
  try { if (fs.existsSync("./menu.jpg")) return fs.readFileSync("./menu.jpg"); } catch (e) {}
  const apis = [
    async () => (await axios.get("https://api.waifu.pics/sfw/waifu", { timeout: 8000 })).data.url,
    async () => (await axios.get("https://nekos.best/api/v2/neko", { timeout: 8000 })).data.results[0].url,
  ];
  for (const f of apis) { try { const u = await f(); if (u) { const r = await axios.get(u, { responseType: "arraybuffer", timeout: 15000 }); return Buffer.from(r.data); } } catch (e) {} }
  return null;
}

// ================= QUIZ DATA (quiz_data.js atang) =================
const MIZO_QUIZ = [];
for (const cat of Object.keys(QDATA)) for (const [q, a, opt] of QDATA[cat]) MIZO_QUIZ.push({ cat, q, a: a.split("|"), opt: opt || a.split("|")[0].replace(/^./, c => c.toUpperCase()) });

// ================= FUN DATA =================
const TRUTHS = ["I crush hming sawi rawh!", "I thil zahthlak ber sawi rawh!", "Tunge i ngaihzawng hmasa ber?", "I ex hnen ah eng nge i sawi duh?", "I thuruk lian ber sawi rawh!", "Tunge he group ah i star ber?", "I phone ah thlalak zahthlak ber eng nge?", "I vawi khat inru an tawn tawh em?"];
const DARES = ["Group ah 'Ka hmangaih che' tiin au rawh!", "I crush hnen ah 'Hi' tiin thawn rawh!", "Hla 1 sa rawh!", "I dp ah 1 min chhung mi dang thlalak dah rawh!", "Group ah i hmelchhe thlalak thawn rawh!", "Min 1 chhung Mizo tawng chauh hmang rawh!", "I bula mi hming in au rawh!", "Emoji 10 hmang in i ngaihdan sawi rawh!"];
const LOVE_RESULTS = ["A hmangaih hle", "A kawp", "A hmangaihlo", "A thil neih chiah a duh", "Lunglen dalah ati", "A be ve mai mai", "A play", "A ning", "A cute ati", "A star", "A zunah a uai", "Dawthei ati", "A mawl ati", "A chhelo ati", "A duh ngawih ngawih", "A enthla thin", "A stalk thin", "In kiss pui a duh", "A duhthu a hrilh ngamlo", "A rel thin", "Tictactoe khelhpuiah chiah a duh", "Check atan chiah a duh", "Thian ang chauhin a en", "A duh velo", "Nang ai duh zawk anei", "Lunglen hnem nan mai mai ati", "Hmangaih 1 anei a duh 1 nen nangchu a bawl che", "Side chick atan ati che"];
const STATUS_EMOJIS = ["💙", "❤️", "🤍", "💜", "😂"];
const NUM_EMOJI = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];
const QUOTES = [
  "I tumna a lian chuan, i kawng a sei deuh pawh pawi lo.", "Beidawng suh, naktuk hi ni thar a ni.", "Hmangaihna dik tak chu a nghak thiam.", "I theihna i hriat loh chu i chakna a ni.",
  "Mizo nih hi a zahawm.", "Thil tha chu a thlawna a awm ngai lo.", "I vawiin i hman dan in i naktuk a siam.", "Harsatna hi chakna inthlakna a ni.", "Mi fel chu a tawng tam lo.",
  "I dream kha i thil tih in zui rawh.", "Lungngaihna chu hun in a tidam.", "Thian tha chu sum aiin a hlu.", "I chhungte hi i ro hlu ber an ni.", "Zirna chu thil ruk theih loh ro a ni.",
  "I thinlung a dik chuan i kawng a dik.", "Hnathawhna ah rinawmna a pawimawh ber.", "I hlimna chu midang kut ah dah suh.", "Hun hi a kir leh theih loh ro a ni.", "I tlin lohna atangin zir rawh.",
  "Beiseina nei reng rawh, a bo ngai lo.", "Mi dang tan malsawmna ni rawh.", "I tawngkam in mi a tina thei, a tidam thei bawk.", "Chhelna chu hnehna bul a ni.", "I nihna hi zahpui suh.",
  "Pathian in a duhsak che.", "I hmangaih te tan hun pe rawh.", "Hlawhtlinna chu a vawi khat na ah a thleng ngai lo.", "I rilru a tha chuan i hmel a tha.", "Thil te ber pawh lawm thiam rawh.", "I ngaihtuahna in i nun a siam.",
  "Tlukpui a tlak hnu ah pawh, tho leh tur a ni.", "Nun hi a rei lo, a tha taka hman rawh.", "Thu tha sawi mai hi a tawk lo, thawk ve tel ngei rawh.", "Nghet takin ding la, thlipui pawh a liam ang.",
  "Mi dang nen i inthlau suh, nangmah chauh i ni.", "Ruahtui hnu ah ni a chhuak thin.", "Fimkhur takin kal la, rinawm takin awm rawh.", "I thil tih apiangah thinlung nen tih rawh.",
  "Tun hunah lawm la, naktuk tan inbuatsaih rawh.", "Hmasawnna chu pa-pa te in a tan thin.", "Rinna nen kal la, hlauhna chu hnuaia dah rawh.", "Mi inngaihtuahna a tha chuan khawvel a tha.",
  "I kawng a harsa a nih chuan, a sang tur i kal tihna a ni.", "Nuam taka inhmangaihna chuan in tin a ti hlim.", "Harh tak leh fimkhur takin hun hman rawh.",
];
// ================= IGCHECK (Instagram profile info) =================
const fmtN = (n) => (n === undefined || n === null || n === "" ? "?" : Number(n).toLocaleString("en-US"));
async function igProfile(user, why) {
  const norm = (o) => o && o.username ? { username: o.username, name: o.fullName || o.full_name || "", bio: o.biography || "", followers: o.followersCount ?? o.edge_followed_by?.count, following: o.followsCount ?? o.edge_follow?.count, posts: o.postsCount ?? o.edge_owner_to_timeline_media?.count, pic: o.profilePicUrlHD || o.profile_pic_url_hd || o.profilePicUrl || o.profile_pic_url, priv: o.private ?? o.is_private, verified: o.verified ?? o.is_verified, url: o.externalUrl || o.external_url, cat: o.businessCategoryName || o.category_name } : null;
  const token = (process.env.APIFY_TOKEN || "").trim();
  if (token) {
    try {
      const actor = (process.env.APIFY_ACTOR_IGPROFILE || "apify/instagram-profile-scraper").replace("/", "~");
      const r = await axios.post(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items`, { usernames: [user] }, { timeout: 120000, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
      const it = Array.isArray(r.data) ? r.data[0] : null; const p = norm(it); if (p) return p;
      why.push("apify: profile hmu lo");
    } catch (e) { why.push(`apify: ${e.response ? "HTTP " + e.response.status : e.message}`); }
  }
  try {
    const r = await axios.get(`https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(user)}`, { timeout: 20000, headers: { "x-ig-app-id": "936619743392459", "User-Agent": "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", Accept: "*/*" } });
    const p = norm(r.data?.data?.user); if (p) return p;
    why.push("web: profile hmu lo");
  } catch (e) { why.push(`web: ${e.response ? "HTTP " + e.response.status : e.message}`); }
  return null;
}
// ================= ANIMEX =================
const ANIME_NAMES = ["Naruto","Sasuke","Kakashi","Itachi","Hinata","Sakura","Luffy","Zoro","Sanji","Nami","Ace","Goku","Vegeta","Gohan","Piccolo","Ichigo","Rukia","Light Yagami","L","Ryuk","Eren Yeager","Mikasa","Levi","Armin","Tanjiro","Nezuko","Zenitsu","Inosuke","Rengoku","Gojo Satoru","Yuji Itadori","Megumi","Nobara","Sukuna","Deku","Bakugo","Todoroki","All Might","Edward Elric","Alphonse","Roy Mustang","Killua","Gon","Hisoka","Kurapika","Spike Spiegel","Saitama","Genos","Asta","Yuno","Meliodas","Natsu","Lucy","Erza","Gray","Kirito","Asuna","Rimuru","Anya Forger","Loid Forger","Yor Forger","Denji","Power","Makima","Aki","Senku","Shinichi","Conan","Inuyasha","Kagome","Sailor Moon","Doraemon","Shinchan","Mob","Tatsumaki","Maki Zenin","Nanami","Toji","Mitsuri","Giyu","Shinobu","Muzan","Madara","Minato","Jiraiya","Tsunade","Gaara","Rock Lee","Shikamaru","Boruto","Mikey","Draken","Takemichi","Yugi","Kaneki","Ken","Violet Evergarden","Zero Two","Hachiman","Rem","Subaru","Emilia","Misa Amane","Ayanokoji","Okabe","Guts","Griffith","Thorfinn","Vash","Hei","Lelouch","C.C.","Shoyo Hinata","Kageyama","Ryomen Sukuna","Frieren","Fern","Jotaro","Dio","Josuke"];
const ANIME_TPL = [
  (n, a, b) => `Nang chu *${a}* nen in2 hmeh ber tilapia 😆`,
  (n, a, b) => `Nang chu *${a}* ang in huaisen em em a ni 🔥`,
  (n, a, b) => `Nang leh *${a}* chu thian tha ber ni ula, nitin an inkawm 🤝`,
  (n, a, b) => `Nang chu *${a}* ang in chak ber a ni, mahse *${b}* hmuh chuan i hlau 😨`,
  (n, a, b) => `Nang chu *${a}* nen inpawlh ula, *${b}* chu in dotu a ni ang ⚔️`,
  (n, a, b) => `*${a}* chu nang ang in a hmel hmin lo 😎`,
  (n, a, b) => `Nang chu *${a}* ang in ei ngah ber, *${b}* ang in muthilh ber a ni 😴🍜`,
  (n, a, b) => `Nang chu *${a}* nen inhmangaih tawn tur an ni 💘`,
  (n, a, b) => `Nang chu anime ah chuan *${a}* a ni ang! Rank: S 🏆`,
  (n, a, b) => `Nang chu *${a}* ang in tawng thiam ber, *${b}* ang in bengchheng ber 🤣`,
  (n, a, b) => `*${a}* nen in2 hmeh ber leh *${b}* nen inbiakpawh ber chu nang a ni ✨`,
  (n, a, b) => `Nang chu *${a}* ang in thinlung tha ber, mahse *${b}* ang in thin a rim ngai 😤`,
  (n, a, b) => `Nang chu *${a}* i ni a, i thiannu/thian chu *${b}* a ni 👯`,
  (n, a, b) => `Nang chu *${a}* ang in hlim ber, *${b}* ang in thil ngaihtuah ber a ni 🌸`,
];
const animeRoll = (n) => { const p = (a) => a[Math.floor(Math.random() * a.length)]; const A = p(ANIME_NAMES); let B2 = p(ANIME_NAMES); while (B2 === A) B2 = p(ANIME_NAMES); return p(ANIME_TPL)(n, A, B2); };
const FACTS = [
  "Khawvel a tlang sang ber Everest hi kum tin 4mm vel in a sang zel.", "Mizo tawng ah alphabet 25 a awm.", "Mihring ruh 206 a awm.", "Thla hi kum tin 3.8cm in Earth atanga a hla zel.",
  "Honey hi a chhe thei lo thil ei theih a ni.", "Octopus in lungphu 3 a nei.", "India hi khawvel a mihring tam ber ram a ni.", "Mizoram ah district 11 a awm.",
  "Light hi second 1 ah 300,000 km a kal.", "Tui hi mihring taksa 60% vel a ni.", "Mau hi ni 1 ah 1 metre vel a sei thei.", "Aizawl pin code 796001 a ni.", "Sun hi star a ni.",
  "Earth hi kum 4.5 billion a upa.", "Banana hi berry a ni.", "Penguin (Gentoo) in a nupui a thlangin lung a pe.", "Dolphin in a muhilh lai pawh in a thluak a then a harh reng.",
  "Computer hmasa ber ENIAC a ni.", "Venus ah ni khat hi (a vir hun) a kum aiin a sei zawk.", "Mihring thinlung hi ni khat ah vawi 100,000 vel a tla.", "Shark hi thing aiin a upa zawk.",
  "Antarctica hi khawvel desert lian ber a ni.", "Giraffe leh mihring neck ruh hi 7 vek a ni.", "Saturn hi tui chunga a luang thei (a density a tlem avangin).",
  "Sun hi Earth aiin a zau zawk vawi 109 vel.", "Mizoram hi lehkha thiam zat ah state zinga a 2-na vel a ni (Census 2011).", "Mizoram hi ramngaw 80% chuangin a khuh.",
  "Mihring ke pakhat ah ruh 26 a awm.", "Great Wall of China hi space atangin hmuh theih a ni lo.", "Chess hi India ramah a pian chhuak (Chaturanga).",
  "WhatsApp hi kum 2009 a din a ni.", "Internet hmasa ber ARPANET hi kum 1969 a siam.", "Mihring thluak hi tui 75% vel a ni.", "Bee pakhat in a nunna chhunga honey teaspoon 1/12 vel a siam.",
  "Mizoram hi 'Zoram' ti a, Mizo mite ram tihna a ni.", "Mihring hmuh theih rawng (rainbow) 7 a awm.", "Lightning hi Sun chunga thil aiin a lum zawk.", "Mihring taksa ah ruh pakhat (femur) hi a chak ber a ni.", "Chandrayaan-3 hi Moon south pole bulah India in a thlen hmasa ber (2023).",
];
const BDAY_WISHES = [
  "Lawmthu hi chhungkua zawng zawng nen i hlim em em tur a ni! Kum tin i hlim zel rawh se! 🎉",
  "I nun hi hlimna, hmasawnna leh malsawmna in khat se! Happy Birthday! 💙",
  "Pathian in i dam leh i hlawhtling tur a ti ang che. Many many happy returns of the day! 🎂",
  "Kum thar, beiseina thar! I tum zawng zawng a thleng se! Happy Birthday! 🥳",
  "Thian tha tak i ni a, vawiin hi i ni a ni! Hlim takin awm rawh! 🎁",
  "Happy Birthday! Wishing you endless joy, good health and lots of cake! 🍰",
  "May all your dreams come true this year! Have a blast, my friend! 🎈",
  "I birthday hi mawi takin hmang rawh, cake tam tak ei la, a hlim rawh! 🍭",
];
const WORDS = ["mizoram", "aizawl", "nightcore", "whatsapp", "computer", "internet", "keyboard", "mountain", "friend", "football", "kitchen", "teacher", "chocolate", "elephant", "umbrella"];
const RIDDLES = [
  ["What has keys but can't open locks?", "piano|keyboard"], ["What gets wetter the more it dries?", "towel"], ["What has hands but can't clap?", "clock"],
  ["I speak without a mouth and hear without ears. What am I?", "echo"], ["What has a neck but no head?", "bottle"], ["The more you take, the more you leave behind. What am I?", "footsteps|footstep|steps"],
  ["What has one eye but cannot see?", "needle"], ["What has teeth but cannot bite?", "comb"], ["What goes up but never comes down?", "age"], ["What can travel around the world while staying in a corner?", "stamp"],
];
function shuffleWord(w) { let a = w.split(""), r = w; for (let i = 0; i < 10; i++) { a.sort(() => Math.random() - 0.5); r = a.join(""); if (r !== w) return r; } return r; }
function makePuzzle() {
  const k = rnd(0, 3);
  if (k === 0) { const s = rnd(1, 15), d = rnd(2, 9), seq = [0, 1, 2, 3, 4].map(i => s + i * d), idx = rnd(1, 4); const ans = String(seq[idx]); seq[idx] = "?"; return { q: `🔢 *NUMBER SERIES*\n${seq.join(" , ")}\n\n❓ ? hi eng nge?`, a: [ans], show: ans }; }
  if (k === 1) { const w = pick(WORDS); return { q: `🔤 *WORD SCRAMBLE*\n${shuffleWord(w).toUpperCase()}\n\n❓ He thumal dik tak chu?`, a: [w], show: w }; }
  if (k === 2) { const r = pick(RIDDLES); const ans = r[1].split("|"); return { q: `🧩 *RIDDLE*\n${r[0]}`, a: ans, show: ans[0] }; }
  const a = rnd(2, 9), b = rnd(2, 9), c = rnd(2, 9), d = rnd(1, 8), res = String((a + b) * c - d);
  return { q: `🧮 *MATH*\n(${a} + ${b}) x ${c} - ${d} = ?`, a: [res], show: res };
}

// ================= GAME HELPERS =================
function ttcBoard(b) { let d = b.map((x, i) => x === "⭕" ? "⭕" : x === "❌" ? "❌" : NUM_EMOJI[i]); return `⭕❌ *TICTACTOE*\n\n ${d[0]} | ${d[1]} | ${d[2]} \n---|---|---\n ${d[3]} | ${d[4]} | ${d[5]} \n---|---|---\n ${d[6]} | ${d[7]} | ${d[8]} \n\n1️⃣-9️⃣ in thlang rawh! (30s)`; }
function ttcWin(b, s) { return [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]].some(x => x.every(i => b[i] === s)); }
function rpsWin(a, b) { if (a === b) return 0; if ((a === "rock" && b === "scissors") || (a === "paper" && b === "rock") || (a === "scissors" && b === "paper")) return 1; return 2; }
function safeCalc(expr) { let e = expr.replace(/[^0-9+\-*/().% ^]/g, "").replace(/\^/g, "**"); if (!e) return null; try { let v = Function('"use strict";return (' + e + ')')(); if (typeof v !== "number" || !isFinite(v)) return null; return v; } catch (_) { return null; } }
function calcAge(by, bm, bd, ty, tm, td) { let y = ty - by, m = tm - bm, d = td - bd; if (d < 0) { m--; d += new Date(Date.UTC(ty, tm - 1, 0)).getUTCDate(); } if (m < 0) { y--; m += 12; } return { y, m, d }; }

// ================= MENU =================
function menuText(senderId, set = { isPublic: true }) {
  const S = (title, items) => `╭──❮ ${title} ❯──╮\n${items.map(i => `│ ❖ ${i}`).join("\n")}\n╰──────────────╯`;
  const head = `╔═══════════════╗\n║ ✧ *${BOT_NAME.toUpperCase()}* ✧\n║ ⚡ _Anime • AI • Robot_\n╚═══════════════╝`;
  return [head,
    S("📊 STATUS", [`Creator : *${CREATOR_NAME}*`, `Mode    : ${set.isPublic ? "🌐 Public" : "🔒 Self"}`, `Runtime : ${getRuntime()}`, `Quiz    : ${MIZO_QUIZ.length}`]),
    S("🤖 AI & INFO", ["/ai <zawhna> ⇢ AI chhang", "/idea <topic> ⇢ Idea/Caption/Bio", "/compare A vs B ⇢ Compare", "/tr <thu> ⇢ Translate", "/lyrics <hla hming> ⇢ Lyrics 🎵", "/myinfo ⇢ I info + DP", "/p ⇢ Ping", "/sysinfo ⇢ Device info", "/creator ⇢ Creator", "/owner ⇢ Bot owner number", "/info ⇢ Group/Bot info"]),
    S("🎛️ CONVERTER", ["Voice/MP3 ah reply la (video a ni lo):", "/bass /reverse /nightcore /karaoke /lofi", "/alien /echo /slow /minion /8d /monster", "/fast /deep /underwater /smooth", "/converter ⇢ List", "/say <thu> ⇢ Bot in voice in a sawi 🗣️", "/remini ⇢ Thlalak chiang tir ✨", "/iphone <thu> ⇢ iPhone chat screenshot 📱"]),
    S("🤖 TOBEBOT", ["/tobebot [number] ⇢ I number bot a ni ve 🤖", "/stopbot ⇢ I bot tihtawp"]),
    S("💰 BOT COIN", ["/claim /daily ⇢ Nitin coin 1500 🎁", "/b /balance ⇢ I coin", "/top ⇢ Coin tam ber 10", "/transfer 50 @user ⇢ Coin pe", "Command tin = coin 50", "Quiz/Game chak +20 • chak lo -10"]),
    S("🧠 QUIZ & GAME", ["/quiz ⇢ Quiz mix", "/mizoquiz ⇢ Mizoram quiz", "/bible ⇢ Bible quiz", "/fball ⇢ Football quiz ⚽", "/puz [@user] ⇢ Puzzle 🧩", "/hla ⇢ Guess song (Mizo) 🎶", "/song ⇢ Guess song (English)", "/gts ⇢ Guess song (mix)", "/gtn ⇢ Guess the number 🔢", "/ttc @user ⇢ TicTacToe", "/td @user ⇢ Truth or Dare", "/rps @user ⇢ Rock Paper Scissors", "/777 @user ⇢ Slot 🎰"]),
    S("📥 DOWNLOAD", ["/ig <link> ⇢ Instagram Reels/Post", "/fb <link> ⇢ Facebook video", "/once ⇢ View-once reply ➜ lang 👁️", "/sv ⇢ Status reply ➜ DM ah thawn 📱", "/dpdl @user ⇢ Profile pic", "/search <hla> ⇢ YouTube"]),
    S("🎨 FUN & TOOLS", ["/s ⇢ Sticker (/s pack | author)", "/sm ⇢ Video ➜ Sound Sticker 🔊", "/toimg ⇢ Sticker ➜ Image", "/tovid ⇢ Sticker ➜ Video", "/mix 😎 🔥 ⇢ Emoji mix", "/calc 2+2*3 ⇢ Chhiarna", "/dob 15-08-2005 ⇢ Pian ni/kum", "/birthday @user ⇢ Birthday wish 🎂", "/fact /quote ⇢ Fact & Thu tha", "/igcheck user ⇢ IG profile (pp, follower, bio) 📸", "/anime ⇢ Anime pic random (hming nen) 🎌", "/animex ⇢ Nang chu anime character eng nge? 🎌", "/englishlag ⇢ English mode", "/mizolag ⇢ Mizo mode"]),
    S("💘 CHECK & FUN", ["/check @user ⇢ Check", "/checkme ⇢ Nangmah check", "/fn @user ⇢ Fitness check 💪", "/love @user ⇢ Love check", "/rc @user ⇢ Relationship %", "/lie @user ⇢ Lie detector 🤥", "/bc @user ⇢ Body count 💀", "/glsy @user ⇢ Rainbow meter 🌈", "/cp ⇢ Couple pick 💑", "/device @user ⇢ Device check"]),
    S("🏆 BER (Group)", ["/hmeltha ber  /hmelchhia ber", "/lulian ber  /vawihuih ber", "/mawl ber  /lerh ber", "/sek ber  /luck ber", "/hman ber  /buai ber", "/min star"]),
    S("📣 GROUP", ["/tag <thu> ⇢ Mi zawng tag", "/hidetag <thu> ⇢ Hidden tag", "/gcinfo ⇢ Group info", "/topactive ⇢ Member active ber", "/welcome on|off ⇢ Welcome (admin)", "/bye on|off ⇢ Bye (admin)", "/kick /promote /disdm ⇢ Admin", "/del ⇢ Reply ➜ message delete (member zawng)"]),
    S("👑 CREATOR ONLY", ["/black @user ⇢ Bot hman lo tur", "/unblack @user ⇢ La chhuak", "/blacklist ⇢ Blacklist en", "/botlist ⇢ Sub-bot list", "/antibadword on|off ⇢ Bad word", "/addbad /delbad /badlist", "/stson /stsoff ⇢ Status like", "/nightcore_mizo ⇢ Admin"]),
    S("🛠️ OWNER / CREATOR", ["/ownermenu ⇢ Owner menu (bot pair tu)", "/creatormenu ⇢ Creator menu (coin)"]),
    `┏━━━━━━━━━━━━━━━┓\n┃ 💡 @user = mention / reply\n┃ 🤖 Powered by *${CREATOR_NAME}*\n┗━━━━━━━━━━━━━━━┛`,
  ].join("\n\n");
}

// ================= GROUP EVENTS (welcome / bye) =================
function setupGroupEvents(sock) {
  sock.ev.on('group-participants.update', async (u) => {
    try {
      const { id, participants, action } = u;
      const isAdd = action === "add", isRemove = action === "remove" || action === "leave";
      if (!((isAdd && db.welcome[id]) || (isRemove && db.bye[id]))) return;
      const meta = await sock.groupMetadata(id).catch(() => null);
      const gname = meta?.subject || "Group", count = meta?.participants?.length || "-";
      for (const p of participants) {
        const who = typeof p === "string" ? p : p.id; const num = jidNum(who);
        const txt = isAdd
          ? `╭━━━❮ 🎉 *WELCOME* ❯━━━╮\n┃ 👋 Hi @${num}!\n┃ 🏠 Group: *${gname}*\n┃ 👥 Member: *${count}*\n┃\n┃ In lo lawm e! Group rule zawm la,\n┃ hlim takin awm rawh 💙\n╰━━━━━━━━━━━━━━━╯`
          : `╭━━━❮ 👋 *GOOD BYE* ❯━━━╮\n┃ 😢 @${num} chu a chhuak ta!\n┃ 🏠 Group: *${gname}*\n┃ 👥 Member: *${count}*\n┃\n┃ Hmuh leh ang, kal chhunzawm rawh! 💙\n╰━━━━━━━━━━━━━━━╯`;
        let pp = null; try { pp = await sock.profilePictureUrl(who, 'image'); } catch (e) {}
        if (pp) await sock.sendMessage(id, { image: { url: pp }, caption: txt, mentions: [who] }).catch(() => sock.sendMessage(id, { text: txt, mentions: [who] }));
        else await sock.sendMessage(id, { text: txt, mentions: [who] });
      }
    } catch (e) { console.log("GROUP EVT ERR", e.message); }
  });
}

// ================= MAIN HANDLER =================
async function handleMsg(sock, msg, bot = MAIN_BOT) {
  if (!msg.message) return;
  const jid = msg.key.remoteJid; if (!jid) return;
  const ownerJid = jidNum(sock.user?.id) + "@s.whatsapp.net", ownerNum = jidNum(ownerJid); // bot link tu number
  const set = botSetOf(ownerNum);
  if (sock.user?.lid) learnLid(sock.user.lid, ownerJid); // bot mahni LID -> phone
  { const k = msg.key || {}; learnLid(k.participant, k.participantPn || k.participantAlt || k.senderPn); learnLid(k.remoteJid, k.remoteJidAlt); }

 /*
   // ----- STATUS AUTO LIKE -----
  if (jid === "status@broadcast") {
    if (stsAutoLike) { try { await sock.readMessages([msg.key]); const me = sock.user.id.split(":")[0] + "@s.whatsapp.net"; await sock.sendMessage("status@broadcast", { react: { text: pick(STATUS_EMOJIS), key: msg.key } }, { statusJidList: [msg.key.participant || msg.participant, me] }); } catch (e) { console.log("STS LIKE ERR", e.message); } }
    return;
  }
  */
  
  if (jid === 'status@broadcast') {
    statusRemember(sock, msg);
    // /send auto: poster in /send auto a ti tawh chuan a status thar zawng zawng a DM ah thawn nghal
    try { const poster = msg.key.participant || msg.participant; if (poster && !msg.key.fromMe && statusAutoOn(sock, poster)) { const to = jidNum(poster) + "@s.whatsapp.net"; await sendStatusTo(sock, to, msg); } } catch (e) { console.log("SENT AUTO ERR", e.message); }
    if (set.stsLike) {
      try {
        await sock.readMessages([msg.key]);
        const randomEmoji = pick(statusreactemote);
        setTimeout(async () => { try { await sock.sendMessage('status@broadcast', { react: { text: randomEmoji, key: msg.key } }, { statusJidList: [msg.participant || msg.key.participant] }); } catch (e) {} }, 2000);
      } catch (e) {}
    }
    return;
  }

  // ----- VIEW-ONCE: a thawn tu mahni retrieve nan -----
  if (isViewOnce(msg.message)) captureViewOnce(sock, msg, ownerNum);

  // ----- UNSENT DETECT -----
  const proto = msg.message.protocolMessage;
  if (proto && proto.type === 0) {
    const delKey = proto.key; const cached = msgCache.get(delKey.id);
    const who = cached?.senderId || delKey.participant || delKey.remoteJid; const whoJid = String(who).includes("@") ? String(who) : String(who) + "@s.whatsapp.net";
    const base = `🗑️ *UNSENT DETECTED*\n👤 Delete tu: @${whoJid.split("@")[0]}\n💬 A awmna: ${delKey.remoteJid}\n📝 A thu: `;
    if (cached && cached.buffer) { const cap = base + (cached.text || "(Media)"); if (cached.isVideo) await sock.sendMessage(ownerJid, { video: cached.buffer, caption: cap, mentions: [whoJid] }); else await sock.sendMessage(ownerJid, { image: cached.buffer, caption: cap, mentions: [whoJid] }); }
    else if (cached && cached.text) await sock.sendMessage(ownerJid, { text: base + cached.text, mentions: [whoJid] });
    else await sock.sendMessage(ownerJid, { text: `🗑️ *UNSENT DETECTED*\n👤 Tu emaw in message a delete - ${delKey.remoteJid}` });
    return;
  }
  if (proto) return;

  const isGroup = jid.endsWith("@g.us");
  let senderId = msg.key.participant || jid; if (msg.key.fromMe) senderId = ownerJid;
  const isCreator = !bot.isSub && (jidNum(senderId) === ownerNum || uid(senderId) === ownerNum || (OWNER_ENV && uid(senderId) === OWNER_ENV));
  const isOwner = isCreator || (bot.isSub && uid(senderId) === ownerNum); // bot pair tu (owner)
  const isSuper = uid(senderId) === CREATOR_NUM || (msg.key.fromMe && ownerNum === CREATOR_NUM); // CREATOR (coin menu)
  const pushName = msg.pushName || "Mizo User";
  const content = unwrap(msg.message) || {};
  const t = getText(content);
  const send = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });
  const num = (j) => jidNum(j);

  // ----- CACHE (unsent) + STATS -----
  try {
    const isImage = !!content.imageMessage, isVideo = !!content.videoMessage; let buf = null;
    const mSize = Number(content.imageMessage?.fileLength || content.videoMessage?.fileLength || 0);
    if ((isImage || isVideo) && !isViewOnce(msg.message) && mSize < 3 * 1024 * 1024) { try { buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: silent, reuploadRequest: sock.updateMediaMessage }); } catch (e) {} }
    if (t || buf) msgCache.set(msg.key.id, { text: t, senderId, buffer: buf, isImage, isVideo });
    if (msgCache.size > 200) msgCache.delete(msgCache.keys().next().value);
  } catch (e) {}
  if (isGroup) { const g = db.stats[jid] || (db.stats[jid] = {}); g[senderId] = (g[senderId] || 0) + 1; saveDB(); }
  if (!t) return;

  // ----- ANTI BAD WORD -----
  // Text: thumal tha lo = unsent chauh (warning/kick awm lo). Sticker/photo sex: unsent + post tu mention.
  if (isGroup && db.antibad[jid] && !msg.key.fromMe && !isCreator) {
    const low = t.toLowerCase();
    const hit = t && db.badwords.find(w => new RegExp(`(^|[^a-z0-9])${escRe(w.toLowerCase())}([^a-z0-9]|$)`, "i").test(low));
    if (hit && !(await isGroupAdmin(sock, jid, senderId))) {
      try { await sock.sendMessage(jid, { delete: msg.key }); } catch (e) {}
      return;
    }
    if ((content.imageMessage || content.stickerMessage) && !isViewOnce(msg.message)) {
      (async () => { // background: chat dang a thiang loh nan
        try {
          if (await isGroupAdmin(sock, jid, senderId)) return;
          const rec = await fetchMedia(sock, msg.message, msg.key); if (rec.error || !rec.buf) return;
          if (!(await isNsfwImage(rec.buf, rec.mimetype || (rec.kind === "sticker" ? "image/webp" : "image/jpeg")))) return;
          try { await sock.sendMessage(jid, { delete: msg.key }); } catch (e) {}
          await sock.sendMessage(jid, { text: `🚫 @${num(senderId)} ${rec.kind === "sticker" ? "sticker" : "photo"} sex lam a post avangin unsent a ni.`, mentions: [senderId] });
        } catch (e) { console.log("NSFW GUARD ERR", e.message); }
      })();
    }
  }

  // ----- PARSE COMMAND -----
  const lower = t.toLowerCase();
  const m1 = t.match(/^[\/.]([^\s]+)\s*([\s\S]*)$/);
  let cmd = m1 ? m1[1].toLowerCase() : ""; let args = m1 ? m1[2].trim() : "";
  if (!cmd && lower === "menu") cmd = "menu";
  const ctx = Object.values(content).find(v => v && typeof v === "object" && v.contextInfo)?.contextInfo;
  const quoted = ctx?.quotedMessage; const mentioned = ctx?.mentionedJid || []; const targetFromReply = ctx?.participant || null;
  const quotedMsgObj = quoted ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: targetFromReply, fromMe: false }, message: quoted } : null;
  const tgt = () => mentioned[0] || targetFromReply || parseTargetNumber(t);
  // ----- CONVERTER: voice/mp3 ah reply la /bass /nightcore ... (video a ni lo) -----
  const FXEMOJI = { bass: "🔊", reverse: "⏪", nightcore: "🌙", karaoke: "🎤", lofi: "📻", alien: "👽", echo: "🔁", slow: "🐢", minion: "🍌", "8d": "🎧", monster: "👹", fast: "⚡", deep: "🕳️", underwater: "🌊", smooth: "🧈" };
  const doFx = async (name) => {
    try {
      if (!quoted || !(quoted.audioMessage || unwrap(quoted)?.audioMessage)) return send(`❌ Voice emaw MP3 ah reply la /${name} ti rawh!\n🎛️ Video a ni lo, audio chauh.\n📋 /converter`);
      await doReact(sock, jid, msg, "⏳");
      const rec = await fetchMedia(sock, quoted, quotedMsgObj.key);
      if (rec.error || rec.kind !== "audio") { await doReact(sock, jid, msg, "❌"); return send(`❌ Audio download fail! Voice/MP3 ah reply rawh.`); }
      if (name === "karaoke" && rec.ptt) return send(`❌ /karaoke chu hla (MP3 stereo) atan a ni. Voice note ah a tha lo.`);
      const out = await media.applyFx(rec.buf, name, !!rec.ptt);
      await sock.sendMessage(jid, rec.ptt ? { audio: out, mimetype: "audio/ogg; codecs=opus", ptt: true } : { audio: out, mimetype: "audio/mpeg", ptt: false, fileName: `${name}.mp3` }, { quoted: msg });
      return doReact(sock, jid, msg, FXEMOJI[name] || "✅");
    } catch (e) { console.log("FX ERR", e.message); return send(`❌ ${name} Error: ${e.message}`); }
  };
  const quizKey = jid + "_" + senderId;
  if (isBlack(senderId) && !isCreator) return; // BLACKLIST - bot hmang thei lo

  // ----- CREATOR TOGGLES (public gate hmain) -----
  if (cmd === "self" || cmd === "public") { if (!isOwner) return send(`❌ Bot pair tu (owner) chauh in a thlak thei!`); set.isPublic = (cmd === "public"); saveDB(); return send(set.isPublic ? `🌍 *PUBLIC MODE*` : `🔒 *SELF MODE*\nNangmah chauh in i hmang thei tawh!`); }
  if (cmd === "stson") { if (!isOwner) return send(`❌ Bot pair tu (owner) chauh!`); set.stsLike = true; saveDB(); return send(`✅ *STATUS AUTO-LIKE ON*`); }
  if (cmd === "stsoff") { if (!isOwner) return send(`❌ Bot pair tu (owner) chauh!`); set.stsLike = false; saveDB(); return send(`❌ *STATUS AUTO-LIKE OFF*`); }
  // ----- OWNER MENU (bot pair tu) / CREATOR MENU (Creator chauh) -----
  if (cmd === "ownermenu" || cmd === "omenu") {
    if (!isOwner) return send(`❌ *OWNER MENU* hi bot pair tu (owner) chauh a ni.`);
    return send(`👑 *OWNER MENU*\n━━━━━━━━━━\n📱 Owner: +${ownerNum}\n🌍 Mode: ${set.isPublic ? "Public" : "Self"}  •  📸 Status like: ${set.stsLike ? "ON" : "OFF"}\n━━━━━━━━━━\n/self ⇢ Self mode (nangmah chauh)\n/public ⇢ Public mode\n/stson ⇢ Status auto-like ON\n/stsoff ⇢ Status auto-like OFF\n━━━━━━━━━━`);
  }
  if (cmd === "creatormenu" || cmd === "cmenu") {
    if (!isSuper) return send(`❌ *CREATOR MENU* hi Creator (+${CREATOR_NUM}) chauh a ni.`);
    return send(`🛠️ *CREATOR MENU*\n━━━━━━━━━━\n/bpa20 <coin> @user ⇢ Coin set\n/addcoin <coin> @user ⇢ Coin add\n/cut <coin> @user ⇢ Coin cut\n/coin @user ⇢ Coin en\n━━━━━━━━━━\n💡 @user hi mention emaw message ah reply emaw number.`);
  }
  if (cmd === "creator") return send(`👑 *CREATOR*\n━━━━━━━━━━\n👤 Min siamtu chu *${CREATOR_NAME}* a ni\n📱 Number - +${CREATOR_JID.split("@")[0]}\n📸 Instagram - https://www.instagram.com/nightcore_mizo?fqnt=c241NGR4eDRuZ3Z5\n━━━━━━━━━━`);
  if (cmd === "owner") return send(`👑 *OWNER*\n━━━━━━━━━━\n📱 Number - +${ownerNum}\n🤖 Bot hi he number link tu a ni\n━━━━━━━━━━`, { mentions: [ownerJid] });
  if (!set.isPublic && !isOwner) return;

  // ================= GAME REPLIES (command ni lo) =================
  if (!cmd) {
    const rpsKey = Object.keys(rpsGames).find(k => rpsGames[k].stage === "choose" && (senderId === rpsGames[k].p1 || senderId === rpsGames[k].p2) && !isGroup);
    if (rpsKey && ["rock", "paper", "scissors", "lung", "le", "cheh"].includes(lower)) {
      let g = rpsGames[rpsKey]; let choice = lower === "lung" ? "rock" : lower === "le" ? "paper" : lower === "cheh" ? "scissors" : lower;
      if (senderId === g.p1) g.c1 = choice; else g.c2 = choice;
      await send(`✅ I thlan: ${choice} - A dang a nghak mek...`);
      if (g.c1 && g.c2) {
        let w = rpsWin(g.c1, g.c2); let txt = `🎮 *RPS - BEST OF 1*\n\n@${num(g.p1)}: ${g.c1}\n@${num(g.p2)}: ${g.c2}\n\n`;
        if (w === 0) { txt += `🤝 Draw! Thlang leh rawh u!`; await sock.sendMessage(g.group, { text: txt, mentions: [g.p1, g.p2] }); g.c1 = null; g.c2 = null; await sock.sendMessage(g.p1, { text: `🎮 RPS - Draw! DM ah rock / paper / scissors thawn leh rawh!` }); await sock.sendMessage(g.p2, { text: `🎮 RPS - Draw! DM ah rock / paper / scissors thawn leh rawh!` }); }
        else { let winner = w === 1 ? g.p1 : g.p2; txt += `🏆 @${num(winner)} a chak ta!\n\n${payout(winner, winner === g.p1 ? g.p2 : g.p1)}`; await sock.sendMessage(g.group, { text: txt, mentions: [g.p1, g.p2] }); delete rpsGames[rpsKey]; }
      }
      return;
    }
    if (ttcGames[jid] && ttcGames[jid].stage === "invite") {
      let g = ttcGames[jid];
      if (senderId === g.opponent && (lower === "yes" || lower === "y")) {
        g.stage = "play"; g.turn = g.challenger; clearTimeout(g.inviteTimer);
        await send(`✅ @${num(g.opponent)} in a pawm!\n\n${ttcBoard(g.board)}\n\n@${num(g.challenger)} hun a ni - 1️⃣-9️⃣ thlang rawh! (⭕) 30s chiah!`, { mentions: [g.challenger, g.opponent] });
        g.timer = setTimeout(async () => { if (ttcGames[jid] && ttcGames[jid].stage === "play") { let winner = g.opponent; delete ttcGames[jid]; await sock.sendMessage(jid, { text: `⏰ *TIME UP!*\n\n@${num(g.turn)} 30s chhung a chhang lo!\n\n🏆 @${num(winner)} a chak!\n\n${payout(winner, g.turn)}`, mentions: [g.turn, winner] }); } }, 30000); return;
      }
      if (senderId === g.opponent && (lower === "no" || lower === "n")) { clearTimeout(g.inviteTimer); delete ttcGames[jid]; return send(`❌ A duhlo tlat mai, midang sawm mai rawh!`); }
    }
    if (ttcGames[jid] && ttcGames[jid].stage === "play") {
      let g = ttcGames[jid];
      if ((senderId === g.challenger || senderId === g.opponent) && /^[1-9]$/.test(t.trim())) {
        if (senderId !== g.turn) return send(`⏳ I hun a la ni lo!`);
        let idx = parseInt(t.trim()) - 1; if (["⭕", "❌"].includes(g.board[idx])) return send(`❌ A hauh tawh! Dang thlang rawh!`);
        clearTimeout(g.timer); let sym = senderId === g.challenger ? "⭕" : "❌"; g.board[idx] = sym;
        if (ttcWin(g.board, sym)) { delete ttcGames[jid]; await doReact(sock, jid, msg, "🏆"); { const lo = senderId === g.challenger ? g.opponent : g.challenger; return send(`🏆 *GAME OVER!*\n\n${ttcBoard(g.board)}\n\n🎉 @${num(senderId)} a chak!\n\n${payout(senderId, lo)}`, { mentions: [senderId, lo] }); } }
        if (g.board.every(x => x === "⭕" || x === "❌")) { delete ttcGames[jid]; return send(`🤝 *DRAW!*\n\n${ttcBoard(g.board)}`); }
        g.turn = (g.turn === g.challenger) ? g.opponent : g.challenger;
        await send(`${ttcBoard(g.board)}\n\n@${num(g.turn)} hun a ni! 30s chiah!`, { mentions: [g.turn] });
        g.timer = setTimeout(async () => { if (ttcGames[jid] && ttcGames[jid].stage === "play") { let winner = g.turn === g.challenger ? g.opponent : g.challenger; let loser = g.turn; delete ttcGames[jid]; await sock.sendMessage(jid, { text: `⏰ *TIME UP!*\n\n@${num(loser)} 30s chhung a chhang lo!\n\n🏆 @${num(winner)} a chak!\n\n${payout(winner, loser)}`, mentions: [loser, winner] }); } }, 30000); return;
      }
    }
    if (tdGames[jid] && tdGames[jid].stage === "invite") {
      let g = tdGames[jid];
      if (senderId === g.target && (lower === "truth" || lower === "dare")) { clearTimeout(g.inviteTimer); delete tdGames[jid]; let txt = lower === "truth" ? `💬 *TRUTH*\n\n@${num(g.target)}, zawhna:\n\n❓ ${pick(TRUTHS)}` : `🔥 *DARE*\n\n@${num(g.target)}, tih tur:\n\n🔥 ${pick(DARES)}`; return send(txt, { mentions: [g.target] }); }
      if (senderId === g.target && (lower === "no" || lower === "n")) { clearTimeout(g.inviteTimer); delete tdGames[jid]; return send(`❌ A duhlo tlat mai, midang sawm mai rawh!`); }
    }
    if (rpsGames[jid] && rpsGames[jid].stage === "invite") {
      let g = rpsGames[jid];
      if (senderId === g.p2 && (lower === "yes" || lower === "y")) { g.stage = "choose"; g.c1 = null; g.c2 = null; clearTimeout(g.inviteTimer); await send(`✅ @${num(g.p2)} in a pawm!\n\n🎮 *RPS - BEST OF 1*\n\nDM ah *rock / paper / scissors* thawn ve ve rawh u!`, { mentions: [g.p1, g.p2] }); await sock.sendMessage(g.p1, { text: `🎮 RPS Best of 1 - DM ah rock / paper / scissors thawn rawh!` }); await sock.sendMessage(g.p2, { text: `🎮 RPS Best of 1 - DM ah rock / paper / scissors thawn rawh!` }); return; }
      if (senderId === g.p2 && (lower === "no" || lower === "n")) { clearTimeout(g.inviteTimer); delete rpsGames[jid]; return send(`❌ A duhlo tlat mai, midang sawm mai rawh!`); }
    }
    // ----- GUESS THE NUMBER -----
    const gn = gtnGames[jid];
    if (gn && /^\d{1,4}$/.test(t.trim())) {
      const v = parseInt(t.trim()); gn.tries++;
      if (v === gn.n) { clearTimeout(gn.timer); delete gtnGames[jid]; await doReact(sock, jid, msg, "🏆"); const bal = eco.add(uid(senderId), WIN_COIN); return send(`🏆 *DIK E!*\n\n🎉 @${num(senderId)} in a hmu! Number chu *${gn.n}* a ni.\n🎯 Tum zat: ${gn.tries}\n\n💰 +${WIN_COIN} coin (${bal})`, { mentions: [senderId] }); }
      if (gn.tries >= gn.max) { clearTimeout(gn.timer); delete gtnGames[jid]; return send(`😢 *GAME OVER!* Tum ${gn.max} a zo.\n✅ Number chu *${gn.n}* a ni.`); }
      return send(`${v < gn.n ? "⬆️ *Sang zawk* rawh!" : "⬇️ *Tlem zawk* rawh!"}  (${gn.tries}/${gn.max})`);
    }
    // ----- GUESS THE SONG -----
    const sg = songGames[jid];
    if (sg && t.length >= 2 && t.length < 80 && !/^[\/.]/.test(t)) {
      if (songMatch(t, sg.title)) { clearTimeout(sg.t1); clearTimeout(sg.t2); delete songGames[jid]; await doReact(sock, jid, msg, "🎉"); const bal = eco.add(uid(senderId), WIN_COIN); return send(`🎉 *DIK E!*\n\n🎵 *${sg.title}*${sg.artist ? `\n🎤 ${sg.artist}` : ""}\n\n🏆 @${num(senderId)} a chak!\n💰 +${WIN_COIN} coin (${bal})`, { mentions: [senderId] }); }
    }
    // ----- PUZZLE ANSWER -----
    const pz = puzGames[jid];
    if (pz && pz.players.includes(senderId) && t.length < 60) {
      if (checkAns(t, pz.a)) { clearTimeout(pz.timer); delete puzGames[jid]; await doReact(sock, jid, msg, "🏆"); { const bal = eco.add(uid(senderId), WIN_COIN); return send(`🏆 *PUZZLE SOLVED!*\n\n🎉 @${num(senderId)} a chak!\n✅ Dik: ${pz.show}\n\n💰 +${WIN_COIN} coin (${bal})`, { mentions: [senderId] }); } }
      return doReact(sock, jid, msg, "❌");
    }
    // ----- QUIZ ANSWER -----
    if (activeQuiz[quizKey] && t.length < 60) {
      let cur = activeQuiz[quizKey]; let qClean = cleanQ(cur.q);
      if (checkAns(t, cur.a)) { delete activeQuiz[quizKey]; await doReact(sock, jid, msg, "🎉"); { const bal = eco.add(uid(senderId), WIN_COIN); return send(`✅ *DIK E!*\n\n📚 Category: ${cur.cat}\n❓ Zawhna: ${qClean}\n✅ Dik: ${cur.opt}\n\n💰 +${WIN_COIN} coin (${bal})`); } }
      if (!cur.attempts) { cur.attempts = 1; await doReact(sock, jid, msg, "❌"); return send(`❌ *A dik lo!*\n\n❓ Zawhna: ${qClean}\n💡 Hint: ${getHint(cur.opt)}\n\n⚠️ Chance 1 i la nei! Chhang leh rawh!`); }
      delete activeQuiz[quizKey]; await doReact(sock, jid, msg, "😢");
      { const bal = eco.take(uid(senderId), LOSE_COIN); return send(`❌ *I chhan dik lo leh!*\n\n📚 Category: ${cur.cat}\n❓ Zawhna: ${qClean}\n✅ Dik chu: ${cur.opt}\n\n💸 -${LOSE_COIN} coin (${bal})\n📖 *Inchhiar zau rawh!* Lehkhabu chhiar tam la, i hre leh mai ang!`); }
    }
    return;
  }

  console.log(`CMD /${cmd} from ${jidNum(senderId)}${quoted ? " (reply)" : ""}`);
  // ================= COMMANDS =================
  const sendQuiz = (pool, poolKey) => {
    let used = quizUsed[poolKey] || new Set(); if (used.size >= pool.length) used = new Set();
    let avail = pool.filter((_, i) => !used.has(i)); let qi = pool.indexOf(pick(avail)); used.add(qi); quizUsed[poolKey] = used;
    let q = pool[qi]; activeQuiz[quizKey] = { ...q, attempts: 0 }; return q;
  };
  const BER = { hmeltha: ["HMELTHA BER", "😍"], hmelchhia: ["HMELCHHIA BER", "😂"], lulian: ["LULIAN BER", "🧠"], vawihuih: ["VAWIHUIH BER", "💨"], mawl: ["MAWL BER", "🤪"], lerh: ["LERH BER", "😏"], sek: ["SEK BER", "🔥"], luck: ["LUCK BER", "🍀"], hman: ["HMAN BER", "😴"], buai: ["BUAI BER", "😵"] };
  const canManage = async () => isOwner || (isGroup && await isGroupAdmin(sock, jid, senderId));

  // old removed commands
  if (["box", "coins", "wallet", "topb", "baltop", "pay", "checkcoin", "bpa2007", "riddle"].includes(cmd)) return send(`❌ He command hi a awm tawh lo!\n${BOT_NAME} hi FREE vek a ni tawh. /menu en rawh!`);

  // ----- COIN: command tin coin 50 -----
  if (!isOwner && !isSuper && !FREE_CMDS.has(cmd) && (KNOWN_CMDS.has(cmd) || BER[cmd] || cmd === "minstar" || cmd === "min")) {
    const me = uid(senderId), have = eco.get(me);
    if (have < CMD_COST) { await doReact(sock, jid, msg, "💸"); return send(`💸 *COIN TLIN LO!*\nCommand hman nan coin *${CMD_COST}* a ngai.\n💰 I nei: *${have}*\n\n🎁 /claim emaw /daily in nitin coin *${DAILY_COIN}* la rawh!`); }
    eco.take(me, CMD_COST);
  }

  // ----- BER commands -----
  if ((BER[cmd] && (args === "" || args.toLowerCase() === "ber")) || cmd === "minstar" || (cmd === "min" && args.toLowerCase() === "star")) {
    if (!isGroup) return send(`❌ Hei hi Group ah chiah a hman theih!`);
    const members = await getGroupMembers(sock, jid, senderId); let chosen = pick(members);
    if (cmd === "minstar" || cmd === "min") {
      const others = members.filter(x => x !== senderId); if (others.length) chosen = pick(others);
      await doReact(sock, jid, msg, "⭐");
      return send(`⭐ *MIN STAR*\n━━━━━━━━━━\n@${num(senderId)}, nangmah star tu chu...\n\n⭐ @${num(chosen)} a ni!\n\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [senderId, chosen] });
    }
    const [title, emoji] = BER[cmd]; await doReact(sock, jid, msg, emoji);
    return send(`${emoji} *${title}*\n━━━━━━━━━━\nHe group a ${title.toLowerCase()} chu...\n\n👉 @${num(chosen)} a ni!\n\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [senderId, chosen] });
  }

  switch (cmd) {
    // ---------- CREATOR ----------
    // /black @user (reply/mention/number) = bot hman tir theih tawh lohna  |  /blacklist = bot hman theih lo te list  |  /unblack @user = la chhuak
    case "black": case "blacklist": case "unblack": case "unblacklist": {
      if (!isCreator) return send(`❌ Creator chauh!`);
      if (cmd === "blacklist") {
        return send(`🚫 *BLACKLIST* (${blacklist.length})\n━━━━━━━━━━\n${blacklist.length ? blacklist.map((x, i) => `${i + 1}. @${x}`).join("\n") : "Tumah an awm lo"}\n━━━━━━━━━━\n💡 /black @user  •  /unblack @user`, { mentions: blacklist.map(x => x + "@s.whatsapp.net") });
      }
      const tj = tgt(); if (!tj) return send(`❌ /black @user  emaw  /unblack @user ti rawh! (reply emaw number pawh a ni)`);
      const n = jidNum(tj);
      if (n === ownerNum) return send(`❌ Owner black theih loh!`);
      if (cmd === "unblack" || cmd === "unblacklist") { blacklist = blacklist.filter(x => x !== n); saveBlack(); return send(`✅ @${n} unblack zo! Bot a hmang thei leh ta.`, { mentions: [tj] }); }
      if (!blacklist.includes(n)) blacklist.push(n); saveBlack();
      return send(`🚫 @${n} blacklist zo! Tun atang chuan bot a hmang thei lo vang.`, { mentions: [tj] });
    }
    case "antibadword": case "antibad": {
      if (!isCreator) return send(`❌ Creator chauh!`); if (!isGroup) return send(`❌ Group ah chiah!`);
      const a = args.toLowerCase();
      if (a === "on") { db.antibad[jid] = true; saveDB(); return send(`✅ *ANTI BADWORD ON*\nThumal tha lo = unsent chauh (warning/kick awm lo).\n🔞 Sticker/photo sex an post chuan unsent + post tu mention ang.\nBot kha Group Admin ah dah rawh!`); }
      if (a === "off") { db.antibad[jid] = false; saveDB(); return send(`❌ *ANTI BADWORD OFF*`); }
      return send(`🛡️ Anti Badword: ${db.antibad[jid] ? "ON ✅" : "OFF ❌"}\n\n/antibadword on | off\n/addbad <thumal> | /delbad <thumal> | /badlist`);
    }
    case "addbad": { if (!isCreator) return send(`❌ Creator chauh!`); const w = args.toLowerCase(); if (!w) return send(`❌ /addbad <thumal> ti rawh!`); if (!db.badwords.includes(w)) db.badwords.push(w); saveDB(); return send(`✅ "${w}" bad word list ah dah zo! (Total: ${db.badwords.length})`); }
    case "delbad": { if (!isCreator) return send(`❌ Creator chauh!`); const w = args.toLowerCase(); db.badwords = db.badwords.filter(x => x !== w); saveDB(); return send(`✅ "${w}" list atang paih zo!`); }
    case "badlist": { if (!isCreator) return send(`❌ Creator chauh!`); return send(`🛡️ *BAD WORD LIST* (${db.badwords.length})\n\n${db.badwords.join(", ") || "A ruak"}`); }

    // ---------- GROUP ADMIN ----------
    case "kick": {
      if (!isGroup) return send(`❌ Group ah chiah!`); if (!(await canManage())) return send(`❌ Creator / Admin chauh!`);
      const tj = tgt(); if (!tj) return send(`❌ /kick @user ti rawh!`); if (jidNum(tj) === ownerNum) return send(`❌ Mahni kick theih loh!`);
      try { await sock.groupParticipantsUpdate(jid, [tj], "remove"); return send(`👢 @${num(tj)} group atang a kick zo!`, { mentions: [tj] }); } catch (e) { return send(`❌ Kick fail! Bot kha Group Admin ah dah rawh!`); }
    }
    case "promote": {
      if (!isGroup) return send(`❌ Group ah chiah!`); if (!(await canManage())) return send(`❌ Creator / Admin chauh!`);
      const tj = tgt(); if (!tj) return send(`❌ /promote @user ti rawh!`);
      try { await sock.groupParticipantsUpdate(jid, [tj], "promote"); return send(`👑 @${num(tj)} Admin ah ka dah tawh!`, { mentions: [tj] }); } catch (e) { return send(`❌ Promote fail! Bot kha Group Admin ah dah rawh!`); }
    }
    case "disdm": case "demote": {
      if (!isGroup) return send(`❌ Group ah chiah!`); if (!(await canManage())) return send(`❌ Creator / Admin chauh!`);
      const tj = tgt(); if (!tj) return send(`❌ /disdm @user ti rawh!`); if (jidNum(tj) === ownerNum) return send(`❌ Mahni dismiss theih loh!`);
      try { await sock.groupParticipantsUpdate(jid, [tj], "demote"); return send(`⬇️ @${num(tj)} Admin atang ka dismiss tawh!`, { mentions: [tj] }); } catch (e) { return send(`❌ Dismiss fail! Bot kha Group Admin ah dah rawh!`); }
    }
    case "nightcore_mizo": case "nightcore": {
      if (cmd === "nightcore" && quoted && (quoted.audioMessage || unwrap(quoted)?.audioMessage)) return doFx("nightcore");
      if (!isCreator) return send(`❌ Creator chauh!`); if (!isGroup) return send(`❌ Group ah chiah!`);
      try { await sock.groupParticipantsUpdate(jid, [ownerJid], "promote"); return send(`👑 *NIGHTCORE_MIZO*\n\n✅ @${num(ownerJid)} Admin ah ka dah tawh!`, { mentions: [CREATOR_JID] }); } catch (e) { return send(`❌ Promote fail! Bot kha Group Admin ah dah hmasa rawh!`); }
    }
    case "del": case "delete": {
      if (!quoted || !ctx?.stanzaId) return send(`❌ Delete tur message ah reply la /del ti rawh!`);
      try { await sock.sendMessage(jid, { delete: { remoteJid: jid, id: ctx.stanzaId, participant: targetFromReply, fromMe: false } }); return; } catch (e) { return send(`❌ Delete fail! Bot kha Group Admin ah dah rawh!`); }
    }
    case "welcome": case "bye": {
      if (!isGroup) return send(`❌ Group ah chiah!`); if (!(await canManage())) return send(`❌ Group Admin chauh!`);
      const store = cmd === "welcome" ? db.welcome : db.bye; const a = args.toLowerCase(); const label = cmd === "welcome" ? "WELCOME" : "BYE";
      if (a === "on") { store[jid] = true; saveDB(); return send(`✅ *${label} ON*`); }
      if (a === "off") { store[jid] = false; saveDB(); return send(`❌ *${label} OFF*`); }
      return send(`ℹ️ ${label}: ${store[jid] ? "ON ✅" : "OFF ❌"}\n\n/${cmd} on | off`);
    }
    case "gcinfo": {
      if (!isGroup) return send(`❌ Group ah chiah!`);
      try {
        const meta = await sock.groupMetadata(jid); const admins = meta.participants.filter(p => p.admin);
        const owner = meta.owner || admins.find(p => p.admin === "superadmin")?.id;
        const created = meta.creation ? new Date(meta.creation * 1000).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : "-";
        const txt = `╭──❮ 👥 *GROUP INFO* ❯──╮\n│ 🏠 Name: *${meta.subject}*\n│ 👤 Member: ${meta.participants.length}\n│ 👮 Admin: ${admins.length}\n│ 👑 Owner: ${owner ? "@" + num(owner) : "-"}\n│ 📅 Siam ni: ${created}\n│ 💬 Message: ${meta.announce ? "Admin chauh 🔒" : "Mi zawng 🔓"}\n│ ✏️ Info edit: ${meta.restrict ? "Admin chauh 🔒" : "Mi zawng 🔓"}\n│ 🎉 Welcome: ${db.welcome[jid] ? "ON" : "OFF"}  |  👋 Bye: ${db.bye[jid] ? "ON" : "OFF"}\n│ 🛡️ AntiBadword: ${db.antibad[jid] ? "ON" : "OFF"}\n│ 📝 Desc: ${(meta.desc || "A awm lo").slice(0, 300)}\n╰──────────────╯`;
        let pp = null; try { pp = await sock.profilePictureUrl(jid, 'image'); } catch (e) {}
        const mn = owner ? [owner] : [];
        if (pp) return sock.sendMessage(jid, { image: { url: pp }, caption: txt, mentions: mn }, { quoted: msg });
        return send(txt, { mentions: mn });
      } catch (e) { return send(`❌ Group info fail!`); }
    }
    case "topactive": {
      if (!isGroup) return send(`❌ Group ah chiah!`);
      if (args.toLowerCase() === "reset") { if (!isCreator) return send(`❌ Creator chauh!`); db.stats[jid] = {}; saveDB(); return send(`✅ Rank reset zo!`); }
      const st = db.stats[jid] || {}; const arr = Object.entries(st).sort((a, b) => b[1] - a[1]).slice(0, 10);
      if (!arr.length) return send(`📊 Data a la awm lo!`);
      const medals = ["🥇", "🥈", "🥉"]; const total = Object.values(st).reduce((a, b) => a + b, 0);
      const lines = arr.map(([u, c], i) => `${medals[i] || `*${i + 1}.*`} @${num(u)} — ${c} msg`);
      await doReact(sock, jid, msg, "🏆");
      return send(`╭──❮ 🏆 *TOP ACTIVE* ❯──╮\n${lines.join("\n")}\n╰──────────────╯\n📨 Total: ${total} messages`, { mentions: arr.map(x => x[0]) });
    }
    case "tag": { if (!isGroup) return send(`❌ Group ah chiah!`); const members = await getGroupMembers(sock, jid, senderId); const txt = args || "In dam maw"; return send(`📣 @${num(senderId)}:\n${txt}`, { mentions: [senderId, ...members] }); }
    case "hidetag": { if (!isGroup) return send(`❌ Group ah chiah!`); const members = await getGroupMembers(sock, jid, senderId); return send(args || "In dam maw", { mentions: [...members] }); }

    // ---------- FUN ----------
    case "777": {
      const tj = tgt() || senderId; const em = ["🍒", "🍋", "🔔", "⭐", "💎", "🍇", "7️⃣", "🍀"]; const s1 = rnd(0, 7), s2 = rnd(0, 7), s3 = rnd(0, 7);
      let txt = `🎰 *777 SLOT*\n━━━━━━━━━━\n@${num(senderId)} VS @${num(tj)}\n\n| ${em[s1]} | ${em[s2]} | ${em[s3]} |\n\n`;
      if (s1 === 6 && s2 === 6 && s3 === 6) txt += `🎉 *777! JACKPOT!*\n🏆 @${num(senderId)} a chak ta!\n💰 +${WIN_COIN} coin (${eco.add(uid(senderId), WIN_COIN)})`; else if (s1 === s2 && s2 === s3) txt += `✨ *TRIPLE!* A tha hle!\n💰 +${WIN_COIN} coin (${eco.add(uid(senderId), WIN_COIN)})`; else if (s1 === s2 || s2 === s3 || s1 === s3) txt += `🙂 *PAIR!* A tlem a zawng a chak!`; else txt += `😢 A tling lo! A dang try leh rawh!\n💸 -${LOSE_COIN} coin (${eco.take(uid(senderId), LOSE_COIN)})`;
      await doReact(sock, jid, msg, "🎰"); return send(txt, { mentions: [senderId, tj] });
    }
    case "device": { const tj = tgt() || senderId; return send(`📱 *DEVICE CHECK*\n━━━━━━━━━━\n👤 @${num(tj)}\n📱 Device: iOS / Android hriat theih loh a ni.\n💡 WhatsApp API in device type a pe chhuak lo.\n━━━━━━━━━━`, { mentions: [tj] }); }
    case "rc": {
      const tj = tgt(); if (!tj) return send(`❌ /rc @user ti rawh!`);
      const pct = rnd(1, 100); let m = pct >= 90 ? "In inhmeh tawk lutuk! Inneih mai rawh u! 💍" : pct >= 70 ? "In in duh hle a ni! Be chhunzawm rawh! ❤️" : pct >= 50 ? "Chance a tha! I bei a ngai! 😍" : pct >= 30 ? "A la chiang lo, thian ang in awm phawt rawh! 🙂" : pct >= 10 ? "A har deuh ang, mahse beidawng suh! 🥲" : "Aih, thian tha ber in ni mai! 😂";
      await doReact(sock, jid, msg, "💘"); return send(`💘 *RELATIONSHIP CHECK*\n━━━━━━━━━━\n@${num(senderId)} ❤️ @${num(tj)}\n\n📊 *${pct}%*\n${bar10(pct)}\n\n💬 ${m}\n\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [senderId, tj] });
    }
    case "lie": {
      const tj = tgt() || senderId; const pct = rnd(0, 100);
      const v = pct >= 90 ? "Dawthei lutuk! Engmah a dik lo 🤥" : pct >= 70 ? "A dawt tam hle, rin theih lo 😏" : pct >= 50 ? "A dik leh dawt a inchhawng 🤔" : pct >= 30 ? "A dik deuh, dawt tlem a awm 🙂" : pct >= 10 ? "A dik tho mai 😇" : "A dik tak tak! Rin theih 😍";
      await doReact(sock, jid, msg, "🤥"); return send(`🤥 *LIE DETECTOR*\n━━━━━━━━━━\n👤 @${num(tj)}\n\n📊 Dawt: *${pct}%*\n${bar10(pct)}\n\n💬 ${v}\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [tj] });
    }
    case "bc": {
      const tj = tgt() || senderId; const n = rnd(0, 30);
      const v = n === 0 ? "Hmasa ber a la ni lo, a thianghlim 😇" : n <= 3 ? "A tlem, a fel hle 🙂" : n <= 8 ? "A pangngai mai 😏" : n <= 15 ? "A tam deuh e 😳" : n <= 22 ? "Aw maw, a tam hle! 🔥" : "Legend! Record a tikhawm 😂👑";
      await doReact(sock, jid, msg, "💀"); return send(`💀 *BODY COUNT*\n━━━━━━━━━━\n👤 @${num(tj)}\n\n🔢 Count: *${n}*\n\n💬 ${v}\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [tj] });
    }
    case "glsy": {
      const tj = tgt() || senderId; const g = rnd(0, 100), l = rnd(0, 100);
      const v = (g + l) / 2 >= 70 ? "Rainbow vibes a sang hle! 🌈✨" : (g + l) / 2 >= 40 ? "A rainbow deuh mai 🌈" : "A straight deuh mai 😎";
      await doReact(sock, jid, msg, "🌈"); return send(`🌈 *RAINBOW METER*\n━━━━━━━━━━\n👤 @${num(tj)}\n\n🏳️‍🌈 Gay: *${g}%*\n${bar10(g)}\n👩‍❤️‍👩 Lesbian: *${l}%*\n${bar10(l)}\n\n💬 ${v}\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [tj] });
    }
    case "love": {
      const tj = tgt(); if (!tj) return send(`❌ /love @user ti rawh! Entirnan: /love @bawihpuia`);
      await doReact(sock, jid, msg, "❤️"); return send(`❤️ *LOVE CHECK*\n━━━━━━━━━━\n@${num(tj)} chuan @${num(senderId)} chu...\n\n💘 *${pick(LOVE_RESULTS)}*\n\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [tj, senderId] });
    }
    // ---------- BOT COIN ----------
    case "claim": case "daily": {
      const me = uid(senderId); const r = eco.claim(me, DAILY_COIN);
      if (!r.ok) { await doReact(sock, jid, msg, "⏳"); return send(`⏳ *DAILY CLAIM*\nNitin 24h ah vawi khat chiah!\nA la awm: *${fmtLeft(r.left)}*`); }
      await doReact(sock, jid, msg, "🎁"); return send(`🎁 *DAILY CLAIM*\n━━━━━━━━━━\n💰 +${DAILY_COIN} coin!\n💰 Total: *${r.coins}*\n🏅 Rank: ${rankOf(r.coins)}\n━━━━━━━━━━\n⏰ A hnuaia 24h hnuah la leh rawh!`);
    }
    case "balance": case "bal": case "b": {
      await doReact(sock, jid, msg, "💰"); return send(`💰 *BOT COIN*\n━━━━━━━━━━\n👤 @${num(senderId)}\n💰 Coin: *${eco.get(uid(senderId))}*\n━━━━━━━━━━`, { mentions: [senderId] });
    }
    case "top": {
      const list = eco.top(10); if (!list.length) return send(`🏆 *TOP COIN*\n\nTumah coin an nei lo! /claim in la rawh.`);
      const medal = ["🥇", "🥈", "🥉"]; const mj = list.map(([n]) => n + "@s.whatsapp.net");
      return send(`🏆 *TOP 10 COIN*\n━━━━━━━━━━\n${list.map(([n, c], i) => `${medal[i] || (i + 1) + "."} @${n} — *${c}* coin\n     ${rankOf(c)}`).join("\n")}\n━━━━━━━━━━`, { mentions: mj });
    }
    case "transfer": {
      const tj = tgt(); const amt = parseAmt(args);
      if (!tj || !amt) return send(`❌ /transfer <coin> @user  (emaw reply)\nEntirnan: /transfer 50 @user`);
      const from = uid(senderId), to = uid(tj);
      if (from === to) return send(`❌ Mahni hnenah transfer theih loh!`);
      if (eco.get(from) < amt) return send(`❌ Coin i nei a tlin lo! I nei: *${eco.get(from)}*`);
      eco.take(from, amt); const nb = eco.add(to, amt);
      await doReact(sock, jid, msg, "💸"); return send(`💸 *TRANSFER*\n━━━━━━━━━━\n@${from} ➜ @${to}\n💰 *${amt}* coin\n\n👤 I coin: *${eco.get(from)}*\n👤 @${to} coin: *${nb}*\n━━━━━━━━━━`, { mentions: [senderId, tj] });
    }
    case "bpa20": case "addcoin": case "cut": {
      if (!isSuper) return send(`❌ Creator (+${CREATOR_NUM}) chauh!`);
      const tj = tgt(); const amt = parseAmt(args);
      if (!tj || amt === null) return send(`❌ /${cmd} <coin> @user  (emaw reply)\nEntirnan: /${cmd} 1000 @user`);
      const n = uid(tj); let nb;
      if (cmd === "bpa20") nb = eco.set(n, amt); else if (cmd === "addcoin") nb = eco.add(n, amt); else nb = eco.take(n, amt);
      await doReact(sock, jid, msg, "✅");
      return send(`${cmd === "cut" ? "✂️ *COIN CUT*" : cmd === "addcoin" ? "➕ *COIN ADD*" : "👑 *COIN SET*"}\n━━━━━━━━━━\n👤 @${n}\n💰 Coin: *${nb}*\n🏅 ${rankOf(nb)}\n━━━━━━━━━━`, { mentions: [tj] });
    }
    case "coin": {
      if (!isSuper) return send(`❌ Creator (+${CREATOR_NUM}) chauh!`);
      const tj = tgt() || senderId; const c = eco.get(uid(tj));
      return send(`💰 *COIN CHECK*\n━━━━━━━━━━\n👤 @${num(tj)}\n💰 Coin: *${c}*\n🏅 ${rankOf(c)}\n━━━━━━━━━━`, { mentions: [tj] });
    }
    case "fn": case "fitness": {
      const tj = tgt() || senderId; // mention / reply / number; a dah loh chuan nangmah
      const st = { "💪 Chakna (Strength)": rnd(15, 100), "🏃 Tlan (Speed)": rnd(15, 100), "🫁 Thawk (Stamina)": rnd(15, 100), "🤸 Chuan (Flexibility)": rnd(15, 100) };
      const avg = Math.round(Object.values(st).reduce((a, b) => a + b, 0) / 4);
      const lvl = avg >= 85 ? ["🏆 Athlete / Gym king", "Olympic ah kal thei ang!"] : avg >= 70 ? ["🔥 Fit tha", "Chhunzawm zel rawh, a tha!"] : avg >= 55 ? ["💪 A tha deuh", "Kawng tha ah i kal mek!"] : avg >= 40 ? ["🙂 Pangngai", "Hmaa tlan hmasa duh em?"] : avg >= 25 ? ["😅 Chhe deuh", "Zing zing tlan tan rawh!"] : ["🛋️ Sofa champion", "Gym ah lut ve rawh... nitin!"];
      const rows = Object.entries(st).map(([k, v]) => `${k}\n   ${bar10(v)} ${v}%`).join("\n");
      await doReact(sock, jid, msg, "💪");
      return send(`💪 *FITNESS CHECK*\n━━━━━━━━━━\n👤 @${num(tj)}\n\n${rows}\n\n📊 Overall: *${avg}%*\n🏅 ${lvl[0]}\n💬 ${lvl[1]}\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [tj] });
    }
    case "check": case "checkme": {
      const tj = cmd === "checkme" ? senderId : (tgt() || senderId); const name = tj === senderId ? pushName : num(tj);
      const rel = pick(["Single", "Taken", "Mi a kawp", "Lerh lutuk - Single", "A inthup", "Mi 1 a ti lawm", "Mi 2 a hmangaih"]);
      const hmel = pick(["Hmelchhe lutuk", "Hmeltha tep", "Hmeltha ltk", "Zawhte hmaibal a ang", "A hmelchu a fel ltk", "Hmuh thut Chuan ka pi/pu tihtur", "Khawkhat hmeltha", "Khawkhat hmelchhia", "Thimah a hmuh theihloh"]);
      const height = pick(["4.1ft", "4.3ft", "4.5ft", "4.7ft", "5.1ft", "5.4ft", "5.6ft", "5.8ft", "5.9ft", "5.7ft"]);
      await doReact(sock, jid, msg, "🔍"); return send(`🔍 *CHECK RESULT*\n━━━━━━━━━━\n👤 Name: @${num(tj)} - ${name}\n💘 Relationship: ${rel}\n😍 Hmeltha em: ${hmel}\n📏 San zawng: ${height}\n━━━━━━━━━━\n😂 Just for fun!`, { mentions: [tj] });
    }
    case "cp": {
      if (!isGroup) return send(`❌ Group ah chiah!`); const members = await getGroupMembers(sock, jid, senderId); const others = members.filter(x => x !== senderId);
      if (!others.length) return send(`❌ Couple tur an awm lo!`); const partner = pick(others);
      return send(`💑 *COUPLE PICK*\n━━━━━━━━━━\n@${num(senderId)} ❤️ @${num(partner)}\n\n💘 Match: *${rnd(60, 99)}%*\nIn inhmeh lutuk! Inneih mai rawh u! 💍\n\n😂 Just for fun!`, { mentions: [senderId, partner] });
    }
    case "birthday": case "bday": {
      const tj = tgt(); if (!tj) return send(`❌ Thian message ah reply la /birthday ti rawh, emaw /birthday @user ti rawh!`);
      await doReact(sock, jid, msg, "🎂");
      return send(`🎂🎉 *HAPPY BIRTHDAY* 🎉🎂\n━━━━━━━━━━━━━━\n🥳 @${num(tj)}\n\n${pick(BDAY_WISHES)}\n\n🎁 Lawmthu thawn tu: @${num(senderId)}\n━━━━━━━━━━━━━━`, { mentions: [tj, senderId] });
    }
    case "dob": {
      const mm = args.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/) || null; const mm2 = args.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
      let bd, bm, by;
      if (mm) { bd = +mm[1]; bm = +mm[2]; by = +mm[3]; } else if (mm2) { by = +mm2[1]; bm = +mm2[2]; bd = +mm2[3]; }
      if (!by) return send(`❌ Pian ni dah rawh!\nEntirnan: /dob 15-08-2005\nHeta pawh: reply emaw @mention nen /dob 15-08-2005`);
      const now = new Date(Date.now() + 5.5 * 3600 * 1000); const ty = now.getUTCFullYear(), tm = now.getUTCMonth() + 1, td = now.getUTCDate();
      const dt = new Date(Date.UTC(by, bm - 1, bd)); const todayUTC = Date.UTC(ty, tm - 1, td);
      if (bm < 1 || bm > 12 || bd < 1 || dt.getUTCMonth() !== bm - 1 || dt.getUTCDate() !== bd || dt.getTime() > todayUTC) return send(`❌ Pian ni a dik lo! (DD-MM-YYYY)`);
      const { y, m, d } = calcAge(by, bm, bd, ty, tm, td);
      let nb = Date.UTC(ty, bm - 1, bd); if (nb < todayUTC) nb = Date.UTC(ty + 1, bm - 1, bd); const left = Math.round((nb - todayUTC) / 86400000);
      const lived = Math.floor((todayUTC - dt.getTime()) / 86400000); const wd = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
      const who = mentioned[0] || targetFromReply || senderId;
      await doReact(sock, jid, msg, "🎂");
      return send(`🎂 *DOB CALCULATOR*\n━━━━━━━━━━━━━━\n👤 @${num(who)}\n📅 Pian ni: ${String(bd).padStart(2, "0")}-${String(bm).padStart(2, "0")}-${by} (${wd})\n\n🧮 Tun dinhmun: *${y} kum, ${m} thla, ${d} ni*\n📆 Ni zat: ${lived.toLocaleString("en-IN")} ni\n\n${left === 0 ? "🎉 *VAWIIN HI I BIRTHDAY NI A NI!* 🥳" : `⏳ Birthday lo la thleng tur: *${left} ni*`}\n━━━━━━━━━━━━━━`, { mentions: [who] });
    }

    // ---------- GAMES ----------
    case "ttc": {
      const tj = tgt(); if (!tj) return send(`❌ /ttc @user ti rawh!`); if (tj === senderId) return send(`❌ Mahni nen a khel theih loh!`);
      ttcGames[jid] = { challenger: senderId, opponent: tj, stage: "invite", board: ["1", "2", "3", "4", "5", "6", "7", "8", "9"], turn: senderId };
      await send(`🎮 *TICTACTOE INVITE*\n\n@${num(tj)}, @${num(senderId)} in a sawm che!\n\n1 min chhung in *Yes* emaw *No* ti rawh!\nChhan loh chuan Game Over!`, { mentions: [tj, senderId] });
      ttcGames[jid].inviteTimer = setTimeout(async () => { if (ttcGames[jid] && ttcGames[jid].stage === "invite") { delete ttcGames[jid]; try { await sock.sendMessage(jid, { text: `⏰ *GAME OVER!* 1 min a liam tawh, chhan loh vangin!` }); } catch (e) {} } }, 60000); return;
    }
    case "td": case "tod": {
      const tj = tgt(); if (!tj) return send(`❌ /td @user ti rawh! /tod @user pawh a thawk!`);
      tdGames[jid] = { challenger: senderId, target: tj, stage: "invite" };
      await send(`😈 *TRUTH OR DARE*\n\n@${num(tj)}, @${num(senderId)} in a sawm che!\n\n1 min chhung in *Truth* emaw *Dare* ti rawh!`, { mentions: [tj, senderId] });
      tdGames[jid].inviteTimer = setTimeout(async () => { if (tdGames[jid] && tdGames[jid].stage === "invite") { delete tdGames[jid]; try { await sock.sendMessage(jid, { text: `⏰ *GAME OVER!* 1 min a liam tawh!` }); } catch (e) {} } }, 60000); return;
    }
    case "rps": {
      const tj = tgt(); if (!tj) return send(`❌ /rps @user ti rawh! Entirnan: /rps @hruaia`); if (tj === senderId) return send(`❌ Mahni nen a khel theih loh!`);
      rpsGames[jid] = { p1: senderId, p2: tj, stage: "invite", group: jid };
      await send(`🎮 *RPS INVITE - BEST OF 1*\n\n@${num(tj)}, @${num(senderId)} in a sawm che!\n\n1 min chhung in *Yes* emaw *No* ti rawh!\nA pawm chuan DM ah rock / paper / scissors in thlang ang!`, { mentions: [tj, senderId] });
      rpsGames[jid].inviteTimer = setTimeout(async () => { if (rpsGames[jid] && rpsGames[jid].stage === "invite") { delete rpsGames[jid]; try { await sock.sendMessage(jid, { text: `⏰ *GAME OVER!* 1 min a liam tawh!` }); } catch (e) {} } }, 60000); return;
    }
    case "bass": case "reverse": case "karaoke": case "lofi": case "alien": case "echo": case "slow": case "minion": case "8d": case "monster": case "fast": case "deep": case "underwater": case "smooth": return doFx(cmd);
    case "converter": case "convert": case "fx": return send(`🎛️ *CONVERTER*\n━━━━━━━━━━\nVoice emaw MP3 ah reply la hetiang ti rawh (video a ni lo):\n\n${media.FX_NAMES.map(n => `${FXEMOJI[n] || "🎵"} /${n}`).join("\n")}\n━━━━━━━━━━\nVoice chu voice in, MP3 chu MP3 in a lo chhuak ang.`);
    case "say": case "tts": {
      let txt = args.trim(), lang = process.env.SAY_LANG || "id";
      const lm = txt.match(/^(en|id|hi|bn|es|fr|de|ja|ko|ar|ru|pt|it|zh|th|vi|ta|te|ne|ur)\s+([\s\S]+)$/i); if (lm) { lang = lm[1].toLowerCase(); txt = lm[2].trim(); }
      if (!txt) return send(`🗣️ *SAY*\n\n/say Bawihpuia ka ni a\n/say en Hello everyone\n\nBot in voice in a chhiar ang. (Mizo voice a awm loh avangin Indonesian voice hman a ni - a thlak theih: en, hi, ...)`);
      if (txt.length > 400) return send(`❌ A rei lutuk! (400 character chhung)`);
      await doReact(sock, jid, msg, "🗣️");
      try { const a = await media.tts(txt, lang); return sock.sendMessage(jid, { audio: a, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: msg }); }
      catch (e) { console.log("SAY ERR", e.message); return send(`❌ Say fail (internet / Google TTS): ${e.message}`); }
    }
    case "remini": case "enhance": case "hd": {
      try {
        let rec = null;
        if (content.imageMessage) rec = await fetchMedia(sock, msg.message, msg.key);
        if ((!rec || rec.error) && quoted) rec = await fetchMedia(sock, quoted, quotedMsgObj.key);
        if (!rec || rec.error || rec.kind !== "image") return send(`❌ Thlalak ah reply la /remini ti rawh!\n✨ A thlalak hi a chiang zawk ang.`);
        await doReact(sock, jid, msg, "✨"); const why = [];
        let out = await rapidRemini(rec.buf, why), via = "RapidAPI";
        if (!out) { out = await media.enhanceLocal(rec.buf); via = "Local"; }
        await sock.sendMessage(jid, { image: out, caption: `✨ *REMINI* (${via})${why.length && via === "Local" ? `\n🔧 ${why[0]}` : ""}` }, { quoted: msg });
        return doReact(sock, jid, msg, "✅");
      } catch (e) { console.log("REMINI ERR", e.message); return send(`❌ Remini Error: ${e.message}`); }
    }
    case "iphone": {
      const txt = (args || "").trim(); if (!txt) return send(`📱 *IPHONE CHAT*\n\n/iphone hello\nI thu ziak hi iPhone WhatsApp message (long press) screenshot angin a siam ang.`);
      await doReact(sock, jid, msg, "📱");
      try {
        const tz = process.env.TZ || "Asia/Kolkata", now = new Date();
        const clock = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: tz }).replace(/^24/, "0");
        const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz });
        const png = await renderIphone({ text: txt, time, clock });
        return sock.sendMessage(jid, { image: png, caption: `📱 iPhone` }, { quoted: msg });
      } catch (e) { console.log("IPHONE ERR", e.message); return send(`❌ iPhone Error: ${e.message}`); }
    }
    case "hla": case "song": case "gts": case "guesssong": {
      if (songGames[jid]) return send(`⏳ Hla a la awm mek! A hming chhang hmasa rawh. (/skipsong)`);
      const mode = cmd === "hla" ? "mizo" : cmd === "song" ? "english" : "mix";
      await doReact(sock, jid, msg, "🎵");
      const r = await pickSongClue(mode);
      if (r.error === "mizo-empty") return send(`🎵 Mizo hla list a la awm lo.\n💡 *songs_mizo.json* ah hla hming (leh hla tlar) dah rawh - README en rawh.\n/song = English | /gts = mix`);
      if (r.error) return send(`❌ Hla tlar a lak theih lo (internet / lyrics API). Tawi tak hnuah ti leh rawh.`);
      const sgm = { title: r.song.title, artist: r.song.artist || "" }; songGames[jid] = sgm;
      sgm.t1 = setTimeout(() => { if (songGames[jid] === sgm) sock.sendMessage(jid, { text: `💡 *HINT*: ${sgm.artist ? "🎤 " + sgm.artist + "\n" : ""}🔤 ${sgm.title.replace(/[A-Za-z0-9]/g, (c, i) => (i === 0 ? c : "•"))}` }).catch(() => {}); }, 30000);
      sgm.t2 = setTimeout(async () => { if (songGames[jid] === sgm) { delete songGames[jid]; try { await sock.sendMessage(jid, { text: `⏰ *TIME UP!*\n🎵 Hla chu: *${sgm.title}*${sgm.artist ? ` - ${sgm.artist}` : ""}` }); } catch (e) {} } }, 60000);
      return send(`🎶 *GUESS THE SONG* ${mode === "mizo" ? "🇮🇳 Mizo" : mode === "english" ? "🌍 English" : "🔀 Mix"}\n━━━━━━━━━━\n_${r.clue}_\n━━━━━━━━━━\n❓ A hla hming chu eng nge?\n⏱️ 60s chhung | 30s ah hint a lo chhuak ang\n💰 Dik chuan +${WIN_COIN} coin`);
    }
    case "skipsong": {
      const g = songGames[jid]; if (!g) return send(`❌ Hla a awm lo.`);
      clearTimeout(g.t1); clearTimeout(g.t2); delete songGames[jid]; return send(`⏭️ Skip! Hla chu: *${g.title}*${g.artist ? ` - ${g.artist}` : ""}`);
    }
    case "gtn": case "guessnumber": {
      if (gtnGames[jid]) return send(`⏳ Game a la awm mek! Number (1-100) chhang rawh.`);
      const g = { n: Math.floor(Math.random() * 100) + 1, tries: 0, max: 7 }; gtnGames[jid] = g;
      g.timer = setTimeout(() => { if (gtnGames[jid] === g) { delete gtnGames[jid]; sock.sendMessage(jid, { text: `⏰ *TIME UP!* Number chu *${g.n}* a ni.` }).catch(() => {}); } }, 120000);
      await doReact(sock, jid, msg, "🔢");
      return send(`🔢 *GUESS THE NUMBER*\n━━━━━━━━━━\nNumber 1 atanga 100 inkar ka ngaihtuah a, tum 7 chhung in hmu rawh!\n⬆️ Sang zawk / ⬇️ Tlem zawk ka hrilh ang.\n⏱️ 2 min | 💰 Dik chuan +${WIN_COIN} coin\n\n👇 Number ziak rawh!`);
    }
    case "anime": {
      await doReact(sock, jid, msg, "🎌");
      for (let i = 0; i < 4; i++) {
        try {
          const chr = Math.random() < 0.5;
          const r = await axios.get(`https://api.jikan.moe/v4/random/${chr ? "characters" : "anime?sfw"}`, { timeout: 15000, headers: { "User-Agent": `${BOT_NAME}-bot` } });
          const d = r.data?.data; const img = d?.images?.jpg?.large_image_url || d?.images?.jpg?.image_url; if (!d || !img) continue;
          if (!chr && /Rx|Hentai/i.test(d.rating || "")) continue;
          const name = chr ? d.name : (d.title_english || d.title);
          const im = await axios.get(img, { responseType: "arraybuffer", timeout: 25000 });
          return sock.sendMessage(jid, { image: Buffer.from(im.data), caption: `🎌 *${name}*${chr ? "\n👤 Anime character" : `\n🎬 Anime${d.score ? " • ⭐ " + d.score : ""}${d.year ? " • " + d.year : ""}`}` }, { quoted: msg });
        } catch (e) { console.log("ANIME ERR", e.message); await new Promise(r => setTimeout(r, 1200)); }
      }
      return send(`❌ Anime pic a lak theih lo (internet / API a buai). Tawi tak hnuah ti leh rawh.`);
    }
    case "puz": case "puzzle": {
      if (puzGames[jid]) return send(`⏳ Puzzle a la awm mek! A chhang hmasa rawh.`);
      const tj = tgt(); if (tj && tj === senderId) return send(`❌ Mahni nen a khel theih loh! /puz ringawt ti la solo khel thei i ni.`);
      const p = makePuzzle(); const players = tj ? [senderId, tj] : [senderId];
      puzGames[jid] = { players, a: p.a, show: p.show, timer: setTimeout(async () => { if (puzGames[jid]) { delete puzGames[jid]; try { await sock.sendMessage(jid, { text: `⏰ *TIME UP!* Tumah a chhang dik lo.\n✅ Dik: ${p.show}` }); } catch (e) {} } }, 60000) };
      await doReact(sock, jid, msg, "🧩");
      return send(`🧩 *PUZZLE ${tj ? "DUEL" : "TIME"}*\n━━━━━━━━━━\n${tj ? `@${num(senderId)} ⚔️ @${num(tj)}\n` : `@${num(senderId)}\n`}\n${p.q}\n\n⏱️ 60s chhung a hmasa ber chhang chu a chak ang!`, { mentions: players });
    }
    case "quiz": case "mzquiz": { const q = sendQuiz(MIZO_QUIZ, "all"); await doReact(sock, jid, msg, "🧠"); return send(`🧠 *QUIZ MIX* [${MIZO_QUIZ.length}]\n📚 ${Object.keys(QDATA).join(" | ")}\n\n📚 Category: ${q.cat}\n\n❓ *${cleanQ(q.q)}*\n\n👇 *Chhang rawh!*`); }
    case "mizoquiz": { const pool = MIZO_QUIZ.filter(x => x.cat === "Mizoram"); const q = sendQuiz(pool, "mizo"); await doReact(sock, jid, msg, "🧠"); return send(`🧠 *MIZORAM QUIZ* [${pool.length}]\n📚 Category: ${q.cat}\n\n❓ *${cleanQ(q.q)}*\n\n👇 *Chhang rawh!*`); }
    case "fball": case "football": case "fbquiz": { const pool = MIZO_QUIZ.filter(x => x.cat === "Football"); const q = sendQuiz(pool, "fball"); await doReact(sock, jid, msg, "⚽"); return send(`⚽ *FOOTBALL QUIZ* [${pool.length}]\n🌍 Khawvel football\n\n❓ *${cleanQ(q.q)}*\n\n👇 *Chhang rawh!*`); }
    case "bible": case "biblequiz": { const pool = MIZO_QUIZ.filter(x => x.cat === "Bible"); const q = sendQuiz(pool, "bible"); await doReact(sock, jid, msg, "📖"); return send(`📖 *BIBLE QUIZ* [${pool.length}]\n📚 Category: ${q.cat}\n\n❓ *${cleanQ(q.q)}*\n\n👇 *Chhang rawh!*`); }

    // ---------- /once : view-once (thlalak/video) lo post kha reply la /once ti ----------
    case "once": case "vo": {
      try {
        if (!quoted) return send(`❌ View-once thlalak/video ah reply la /once ti rawh!`);
        const vo = voStore.get(ctx?.stanzaId);
        if (!vo) { await doReact(sock, jid, msg, "❌"); return send(`❌ He view-once hi ka hmu lo.\n💡 Bot online lai a lo thleng chauh a la theih (min 20 chhung).`); }
        await doReact(sock, jid, msg, "📥");
        await sendMediaRec(sock, jid, vo.rec, { quoted: msg, caption: `👁️ *ONCE* - ${BOT_NAME}` + (vo.rec.caption ? `\n\n${vo.rec.caption}` : "") });
        return doReact(sock, jid, msg, "✅");
      } catch (e) { console.log("ONCE ERR", e); return send(`❌ Once Error: ${e.message}`); }
    }
    // ---------- /sv : status ah reply la /sv ti chuan a video/photo hi i DM ah thawn ----------
    case "sv": {
      try {
        const dm = isGroup ? senderId : jid;
        if (!quoted) return send(`❌ Mi status ah reply la /sv ti rawh!\n📱 A video/photo hi i DM ah ka thawn ang.`);
        const ok = await sendStatusTo(sock, dm, { key: quotedMsgObj.key, message: quoted });
        if (!ok) { await doReact(sock, jid, msg, "❌"); return send(`❌ Status hmu lo / download fail! (View-once a ni emaw a bo tawh a ni thei)`); }
        await doReact(sock, jid, msg, "✅"); return isGroup ? send(`✅ I DM ah ka thawn tawh!`) : undefined;
      } catch (e) { console.log("SV ERR", e); return send(`❌ SV Error: ${e.message}`); }
    }

    // ---------- AI ----------
    case "ai": {
      if (!args) { await doReact(sock, jid, msg, "🤖"); return send(langPref[quizKey] === "en" ? `🤖 My creator is ${CREATOR_NAME}, how can I help you?` : `🤖 Min siamtu chu ${CREATOR_NAME} a ni a, engtin nge ka puih ang che?`); }
      await doReact(sock, jid, msg, "⚡");
      try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
      const iv = setInterval(() => { sock.sendPresenceUpdate('composing', jid).catch(() => {}); }, 4000);
      let answer; try { answer = await askAI(args, langPref[quizKey]); } finally { clearInterval(iv); }
      try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
      await send(answer); await doReact(sock, jid, msg, "✨"); return;
    }
    case "idea": {
      await doReact(sock, jid, msg, "💡");
      const topic = args || "random (a chhunga thil rawn lang)";
      const en = langPref[quizKey] === "en";
      const prompt = `Topic: "${topic}".\nGive me:\n1) 2 short PROJECT IDEAS (1 line each)\n2) 3 short CAPTIONS for social media post\n3) 3 short STATUS/BIO lines in Mizo tawng${en ? "" : ""}\n4) 3 short STATUS/BIO lines in English\nFormat neat with numbers and emoji. Keep every line SHORT. Mizo tawng dik leh natural hmang rawh.`;
      try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
      const ans = await askAI(prompt, "free");
      return send(`💡 *IDEA GENERATOR*\n🎯 ${topic}\n━━━━━━━━━━\n${ans}`);
    }
    case "compare": case "cmp": {
      const parts = args.split(/\s+vs\.?\s+|\s*\|\s*/i).map(x => x.trim()).filter(Boolean);
      if (parts.length < 2) return send(`❌ /compare Tea vs Coffee ti rawh!`);
      await doReact(sock, jid, msg, "⚖️");
      const ans = await askAI(`Compare "${parts[0]}" vs "${parts[1]}". For each give 3 short pros and 2 short cons (bullet points), then 1 line verdict. Max 130 words. ${langPref[quizKey] === "en" ? "English" : "Mizo tawng"} in chhang rawh.`, "free");
      return send(`⚖️ *COMPARE*\n*${parts[0]}* 🆚 *${parts[1]}*\n━━━━━━━━━━\n${ans}`);
    }
    case "tr": case "translate": {
      if (!args) return send(`❌ /tr how ti rawh! Entirnan: /tr how = eng nge`);
      await doReact(sock, jid, msg, "🌐"); const ans = await doTranslate(args, langPref[quizKey] === "en" ? "English" : "Mizo");
      return send(`🌐 *TRANSLATE*\n\n📝 ${args}\n➡️ ${ans}`);
    }
    case "lyrics": {
      const qText = quoted ? getText(unwrap(quoted) || {}) : "";
      const query = (args || qText).trim();
      if (!query) return send(`❌ Hla hming ti rawh!\nEntirnan: /lyrics Shape of You\nEmaw: /lyrics hla hming - phuahtu hming`);
      await doReact(sock, jid, msg, "🎵");
      const res = await findLyrics(query);
      if (!res) return send(`❌ "${query}" lyrics hmu lo!\n💡 Hla hming leh phuahtu hming ziak rawh: /lyrics hla hming - phuahtu hming`);
      const chunks = splitText(res.lyrics);
      for (let i = 0; i < chunks.length; i++) await send((i === 0 ? `🎤 *${res.title}*${res.artist ? ` - ${res.artist}` : ""}\n\n` : "") + chunks[i]);
      return;
    }

    // ---------- TOBEBOT : mahni WhatsApp number bot a siam ----------
    case "tobebot": case "jadibot": {
      if (bot.isSub) return send(`❌ Sub-bot atang hian /tobebot hman theih loh. ${BOT_NAME} main bot ah ti rawh.`);
      let n = (args.match(/\d{10,15}/) || [])[0]?.replace(/^0+/, "");
      const mine = String(senderId).endsWith("@s.whatsapp.net") ? jidNum(senderId) : null;
      if (!n) n = mine;
      if (!n) return send(`❌ I number country code nen dah rawh!\nEntirnan: /tobebot 919233092990`);
      if (mine && n !== mine && !isCreator) return send(`❌ Mahni number chauh i link theih! (/tobebot ${mine})`);
      if (n === ownerNum) return send(`❌ He number hi main bot a ni tawh!`);
      if (subBots.has(n)) return send(`✅ +${n} hi bot a ni tawh! Link a nih loh chuan /stopbot ${n} ti la /tobebot leh rawh.`);
      if (subBots.size >= MAX_SUB) return send(`❌ Bot hi a khat tawh (${MAX_SUB}). Eng hunah emaw try leh rawh.`);
      const dm = n + "@s.whatsapp.net";
      await doReact(sock, jid, msg, "🤖");
      await send(`⏳ +${n} atan Pairing Code ka siam mek e... I DM ah ka thawn ang!`);
      try {
        await startSubBot(n, {
          onCode: async (code) => { await sock.sendMessage(dm, { text: `🤖 *${BOT_NAME} - TOBEBOT*\n━━━━━━━━━━\n🔑 *PAIRING CODE:*\n\n*${code}*\n\n━━━━━━━━━━\n1️⃣ WhatsApp ➜ *Settings* ➜ *Linked Devices*\n2️⃣ *Link a Device* ➜ *Link with phone number instead*\n3️⃣ Code kha dah rawh\n\n⏰ Minute 3 chhung chiah a hman theih. Code hi tuman pe suh!` }).catch(() => {}); if (isGroup) await sock.sendMessage(jid, { text: `✅ @${n} i DM ah code ka thawn tawh!`, mentions: [dm] }).catch(() => {}); },
          notify: (txt) => sock.sendMessage(dm, { text: txt }).catch(() => {}),
        });
      } catch (e) { return send(`❌ Tobebot Error: ${e.message}`); }
      return;
    }
    case "stopbot": case "unbot": {
      if (bot.isSub) { const me = jidNum(sock.user?.id); setTimeout(() => stopSubBot(me), 500); return send(`✅ Bot hi unlink a ni ang. /tobebot in link leh theih.`); }
      const n = (args.match(/\d{10,15}/) || [])[0] || (String(senderId).endsWith("@s.whatsapp.net") ? jidNum(senderId) : null);
      if (!n || !subBots.has(n)) return send(`❌ Bot a awm lo!`);
      if (!isCreator && n !== jidNum(senderId)) return send(`❌ Mahni bot chauh i tihtawp theih!`);
      await stopSubBot(n); return send(`✅ +${n} bot tihtawp a ni.`);
    }
    case "botlist": {
      if (!isCreator) return send(`❌ Creator chauh!`);
      return send(`🤖 *SUB-BOTS* (${subBots.size}/${MAX_SUB})\n━━━━━━━━━━\n${subBots.size ? [...subBots.keys()].map((x, i) => `${i + 1}. +${x}`).join("\n") : "A awm lo"}`);
    }

    // ---------- INFO ----------
    case "myinfo": case "me": case "profile": {
      try {
        await doReact(sock, jid, msg, "👤"); let ppUrl = null; try { ppUrl = await sock.profilePictureUrl(senderId, 'image'); } catch (e) {}
        let bio = "Bio a awm lo"; try { let st = await sock.fetchStatus(senderId); if (st && st.status) bio = st.status; } catch (e) {}
        const txt = `👤 *MY INFO*\n━━━━━━━━━━━━━━━━━━━━\n👤 Name: @${num(senderId)} - ${pushName}\n📱 Number: ${num(senderId)}\n📝 Bio: ${bio}\n🏅 Rank: ${rankOf(eco.get(uid(senderId)))}\n💰 Bot Coin: ${eco.get(uid(senderId))}\n━━━━━━━━━━━━━━━━━━━━`;
        if (ppUrl) return sock.sendMessage(jid, { image: { url: ppUrl }, caption: txt, mentions: [senderId] }, { quoted: msg });
        return send(txt, { mentions: [senderId] });
      } catch (e) { return send(`❌ MyInfo Error`); }
    }
    case "p": case "ping": case "alive": case "runtime": {
      await doReact(sock, jid, msg, "✅"); const now = new Date(); const pingMs = Math.max(0, Date.now() - (msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now()));
      return send(`✅ *${BOT_NAME} a nung e!*\n📶 Online\n🏓 Ping: ${pingMs}ms ${pingMs < 300 ? "⚡ Fast" : pingMs < 800 ? "🙂 Normal" : "🐢 Slow"}\n👑 Creator: ${CREATOR_NAME}\n🧠 Quiz: ${MIZO_QUIZ.length}\n⏱️ Runtime: ${getRuntime()}\n📅 Date: ${now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}\n🕐 Time: ${now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}\n🌍 Mode: ${set.isPublic ? "Public" : "Self"}`);
    }
    case "sysinfo": {
      await doReact(sock, jid, msg, "🖥️");
      const total = os.totalmem(), free = os.freemem(), used = total - free; const mb = (b) => (b / 1048576).toFixed(0) + " MB";
      const py = (await runCmd("python3", ["--version"])) || (await runCmd("python", ["--version"])) || "N/A";
      const cpus = os.cpus(); const termux = (process.env.PREFIX || "").includes("com.termux") ? " (Termux)" : "";
      const pm = process.memoryUsage();
      return send(`╭──❮ 🖥️ *SYSINFO* ❯──╮\n│ 📱 Platform: ${os.platform()} ${os.arch()}${termux}\n│ 🐧 OS: ${os.release()}\n│ ⚙️ CPU: ${cpus[0]?.model?.slice(0, 30) || "N/A"} x${cpus.length}\n│ 💾 RAM: ${mb(used)} / ${mb(total)} (${Math.round(used / total * 100)}%)\n│ 🧠 Bot RAM: ${mb(pm.rss)}\n│ 🟢 Node.js: ${process.version}\n│ 🐍 Python: ${py}\n│ ⏱️ Bot Runtime: ${getRuntime()}\n│ 🔌 Device Uptime: ${Math.floor(os.uptime() / 3600)}h ${Math.floor(os.uptime() % 3600 / 60)}m\n│ 🤖 Bot: ${BOT_NAME}\n│ ✨ AI: ${GEMINI_MODELS.join(" → ")}\n╰──────────────╯`);
    }
    case "info": {
      let info = `ℹ️ *INFO*\n━━━━━━━━━━\n🤖 Bot: ${BOT_NAME}\n👑 Creator: ${CREATOR_NAME}\n🌍 Mode: ${set.isPublic ? "Public" : "Self"}\n⏱️ Runtime: ${getRuntime()}\n🧠 Quiz: ${MIZO_QUIZ.length}\n━━━━━━━━━━`;
      if (isGroup) { try { let meta = await sock.groupMetadata(jid); info += `\n👥 Group: ${meta.subject}\n👤 Members: ${meta.participants.length}\n📝 Desc: ${meta.desc || "A awm lo"}`; } catch (e) {} } else info += `\n💬 Chat: Private`;
      return send(info);
    }
    case "dp": case "dpdl": case "pp": {
      try {
        const tj = tgt() || senderId; await doReact(sock, jid, msg, "📥"); const sent = await send(`📥 DP ka la mek...`);
        try { let ppUrl = await sock.profilePictureUrl(tj, 'image'); await sock.sendMessage(jid, { image: { url: ppUrl }, caption: `✅ DP - @${num(tj)}`, mentions: [tj] }, { quoted: msg }); await sock.sendMessage(jid, { text: `✅ Zo!` }, { edit: sent.key }); }
        catch { await sock.sendMessage(jid, { text: `❌ DP nei lo / private!` }, { edit: sent.key }); }
      } catch (e) { return send(`❌ DP Error`); } return;
    }

    // ---------- TOOLS ----------
    // /sm : video ah reply -> SOUND STICKER (sticker chhunga audio awm tak tak). Fail chuan sticker + audio hrang a thawn (fallback).
    case "sm": case "smusic": case "stickermusic": {
      try {
        let buffer = null;
        if (content.videoMessage) { try { buffer = await downloadMediaMessage(msg,'buffer',{}, {logger: silent, reuploadRequest: sock.updateMediaMessage}); } catch(e){} }
        if (!buffer) { const dl = await downloadAny(sock, quoted, quotedMsgObj); buffer = dl?.isVideo ? dl.buffer : null; }
        if (!buffer) return send(`❌ Video ah reply la /sm ti rawh!\n🔊 Sound sticker (music nen) a siam ang.\n💡 /sm pack | author`);
        await doReact(sock, jid, msg, "🎵");
        const [pk, au] = args.split("|").map(x => x.trim());
        const SEC = 8;
        const [st, op] = await Promise.all([toSticker(buffer, true, pk || BOT_NAME, au || pushName || BOT_NAME, { maxSec: SEC, maxBytes: 480 * 1024 }), extractOpus(buffer, SEC)]);
        if (!op) { await sock.sendMessage(jid, { sticker: st }, { quoted: msg }); return send(`ℹ️ He video-ah hian audio (music) a awm lo, sticker chauh ka thawn.`); }
        if (process.env.SOUND_STICKER !== "0") {
          try { await sendSoundSticker(sock, jid, st, op.buf, op.sec); return doReact(sock, jid, msg, "✅"); }
          catch (e) { console.log("SOUND STICKER ERR (fallback)", e); }
        }
        // fallback: sticker + audio hrang
        await sock.sendMessage(jid, { sticker: st }, { quoted: msg });
        const au8 = await extractAudio(buffer, SEC);
        if (au8) await sock.sendMessage(jid, { audio: au8, mimetype: "audio/mp4", ptt: false }, { quoted: msg });
        return doReact(sock, jid, msg, "✅");
      } catch (e) { console.log("SM ERR", e); return send(`❌ Sticker Music Error: ${e.message}`); }
    }
    case "s": case "sticker": {
      try {
        let buffer = null, isVid = false;
        if (content.imageMessage || content.videoMessage) { isVid = !!content.videoMessage; try { buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: silent, reuploadRequest: sock.updateMediaMessage }); } catch (e) {} }
        if (!buffer) { const dl = await downloadAny(sock, quoted, quotedMsgObj); buffer = dl?.buffer || null; isVid = !!dl?.isVideo; }
        if (!buffer) return send(`❌ Thlalak ah reply la /s ti rawh! Emaw thlalak caption ah /s dah rawh!`);
        await doReact(sock, jid, msg, "✨"); const [pk, au] = args.split("|").map(x => x.trim()); const st = await toSticker(buffer, isVid, pk || BOT_NAME, au || pushName || BOT_NAME); return sock.sendMessage(jid, { sticker: st }, { quoted: msg });
      } catch (e) { return send(`❌ Sticker Error: ${e.message}`); }
    }
    case "toimg": case "photo": case "tomp4": {
      try { const dl = await downloadAny(sock, quoted, quotedMsgObj); if (!dl?.buffer) return send(`❌ Sticker ah reply la /toimg ti rawh!`); await doReact(sock, jid, msg, "🖼️"); return sock.sendMessage(jid, { image: dl.buffer, caption: `✅ Image` }, { quoted: msg }); } catch (e) { return send(`❌ ToImg Error`); }
    }
    case "tovid": {
      try { const dl = await downloadAny(sock, quoted, quotedMsgObj); if (!dl?.buffer) return send(`❌ Sticker ah reply la /tovid ti rawh!`); await doReact(sock, jid, msg, "🎬"); const vid = await stickerToVideo(dl.buffer); return sock.sendMessage(jid, { video: vid, caption: `✅ TOVID - Video ah ka siam tawh!` }, { quoted: msg }); } catch (e) { return send(`❌ Tovid Error: ${e.message}`); }
    }
    case "mix": {
      try {
        const emojis = t.match(/\p{Extended_Pictographic}/gu) || []; if (emojis.length < 2) return send(`❌ /mix 😎 + 🔥 ti rawh! Entirnan: /mix 😎 🔥`);
        await doReact(sock, jid, msg, "✨"); const buf = await emojiMix(emojis[0], emojis[1]); if (!buf) return send(`❌ He emoji 2 hi mix theih loh! Dang try rawh!`);
        const sticker = await toSticker(buf, false); return sock.sendMessage(jid, { sticker }, { quoted: msg });
      } catch (e) { return send(`❌ Mix Error: ${e.message}`); }
    }
    case "ig": case "fb": case "facebook": {
      const isFb = cmd !== "ig";
      try {
        const qText = quoted ? getText(unwrap(quoted) || {}) : "";
        const link = ((args + " " + qText).match(/https?:\/\/\S+/) || [])[0];
        if (!link) return send(isFb ? `❌ /fb <Facebook video link> ti rawh!` : `❌ /ig <Instagram reel / post link> ti rawh!`);
        if (isFb ? !/(facebook\.com|fb\.watch|fb\.com)/i.test(link) : !/instagram\.com/i.test(link)) return send(`❌ ${isFb ? "Facebook" : "Instagram"} link dik tak dah rawh!`);
        await doReact(sock, jid, msg, "📥"); const sent = await send(`📥 Download mek...`);
        const why = []; const urls = isFb ? await fbDownload(link, why) : await igDownload(link, why);
        if (!urls.length) return sock.sendMessage(jid, { text: `❌ Download fail!\nLink hi private emaw a hlui a ni thei.\n\n🔎 Chhan:\n${why.slice(0, 5).map(x => "• " + x).join("\n")}` }, { edit: sent.key });
        for (const u of urls) await sendMediaFromUrl(sock, jid, msg, u, `✅ ${isFb ? "Facebook" : "Instagram"} - ${BOT_NAME}`);
        return sock.sendMessage(jid, { text: `✅ Zo!` }, { edit: sent.key });
      } catch (e) { console.log("DL ERR", e); return send(`❌ ${isFb ? "FB" : "IG"} Error: ${e.message}`); }
    }
    case "englishlag": case "englag": langPref[quizKey] = "en"; return send(`✅ English mode ON. From now I will reply in English only.`);
    case "mizolag": langPref[quizKey] = "mizolag"; return send(`✅ Mizo mode ON. Tun atangin Mizo tawng chauh in ka chhang ang.`);
    case "calc": case "cal": {
      if (!args) return send(`❌ /calc 2+2*3 ti rawh!`); const v = safeCalc(args); if (v === null) return send(`❌ Calculation dik lo!`);
      return send(`🧮 *CALC*\n\n${args} = *${v}*`);
    }
    case "igcheck": case "igstalk": case "igprofile": {
      const m = args.trim().match(/(?:instagram\.com\/)?@?([A-Za-z0-9._]{1,30})/); const user = m && m[1].replace(/\.$/, "").toLowerCase();
      if (!user) return send("📸 *IG CHECK*\n\n/igcheck <username>\nEntir nan: /igcheck cristiano");
      await doReact(sock, jid, msg, "🔎"); const why = [];
      const p = await igProfile(user, why);
      if (!p) return send(`❌ @${user} hi hmu theih a ni lo (username dik lo emaw server tihbuai).${why.length ? "\n🔧 " + why.join(" | ") : ""}${process.env.APIFY_TOKEN ? "" : "\n💡 .env ah APIFY_TOKEN dah chuan a chak zawk."}`);
      const cap = `📸 *INSTAGRAM PROFILE*\n━━━━━━━━━━━━━━━━━━━━\n👤 Username: @${p.username}${p.verified ? " ✔️" : ""}\n📛 Name: ${p.name || "-"}\n👥 Followers: *${fmtN(p.followers)}*\n➡️ Following: *${fmtN(p.following)}*\n🖼️ Posts: *${fmtN(p.posts)}*\n🔒 Account: ${p.priv ? "Private" : "Public"}${p.cat ? "\n🏷️ Category: " + p.cat : ""}\n📝 Bio: ${p.bio ? p.bio : "Bio a awm lo"}${p.url ? "\n🔗 " + p.url : ""}\n━━━━━━━━━━━━━━━━━━━━\n🌐 instagram.com/${p.username}`;
      if (p.pic) { try { const img = await axios.get(p.pic, { responseType: "arraybuffer", timeout: 30000 }); await sock.sendMessage(jid, { image: Buffer.from(img.data), caption: cap }, { quoted: msg }); return doReact(sock, jid, msg, "✅"); } catch (e) { console.log("IGCHECK PIC ERR", e.message); } }
      return send(cap);
    }
    case "animex": {
      const tj = tgt() || senderId; await doReact(sock, jid, msg, "🎌");
      return send(`🎌 *ANIMEX*\n━━━━━━━━━━\n👤 @${num(tj)}\n\n${animeRoll()}\n━━━━━━━━━━`, { mentions: [tj] });
    }
    case "fact": await doReact(sock, jid, msg, "💡"); return send(`💡 *FACT*\n\n${pick(FACTS)}`);
    case "quote": await doReact(sock, jid, msg, "✨"); return send(`✨ *QUOTE*\n\n"${pick(QUOTES)}"\n\n- ${BOT_NAME}`);
    case "search": case "k": {
      if (!args) return send(`❌ /search Hminga Siar Lalnu ti rawh!`);
      return send(`🔍 *SEARCH - ${args}*\n\n▶️ YouTube:\nhttps://www.youtube.com/results?search_query=${encodeURIComponent(args)}\n\n👆 Link kha hmet la, video a lo lang ang.`);
    }

    // ---------- MENU ----------
    case "menu": case "help": {
      await doReact(sock, jid, msg, "🤖");
      const txt = menuText(senderId, set); const img = await getAnimeImage();
      if (img) { try { return await sock.sendMessage(jid, { image: img, caption: txt, mentions: [senderId] }, { quoted: msg }); } catch (e) {} }
      return send(txt, { mentions: [senderId] });
    }
    default: return;
  }
}

// ================= START =================
function askPairingNumber() {
  return new Promise((resolve) => {
    // Number file/.env ah dah ngai lo: console ah a zawh ang, an number dah apiang link thei.
    const pre = (process.env.PAIRING_NUMBER || "").replace(/\D/g, ""); if (pre.length >= 10 && pre.length <= 15) return resolve(pre); // optional (test/auto)
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    const ask = () => rl.question("📱 Bot i link na tur WhatsApp number dah rawh (country code nen, + hmang lo, entirnan 919xxxxxxxxx): ", (v) => {
      const d = String(v || "").replace(/\D/g, "");
      if (d.length >= 10 && d.length <= 15) { answered = true; rl.close(); return resolve(d); }
      console.log("❌ Number dik lo! Country code nen dah leh rawh.");
      ask();
    });
    rl.on('close', () => { if (!answered) { console.log("\n❌ Number input a hmuh loh. Panel Console ah number dah theih tur a ni - restart la number dah leh rawh."); process.exit(1); } });
    console.log("\n=== WHATSAPP PAIRING ===\n💡 Panel Console ah *App input* tab hmangin number dah rawh (Shell tab a ni lo!)");
    ask();
  });
}

// ================= START (engine hmangin) =================
async function startMain() {
  await loadBaileys();
  await eco.init(); // MongoDB (MONGODB_URI) - coin load
  const eng = createEngine({
    authDir: 'auth_info', label: 'main', askPairNumber: askPairingNumber,
    onSock: (sock) => setupGroupEvents(sock),
    onMessage: (sock, msg) => handleMsg(sock, msg, MAIN_BOT),
    onOpen: () => { console.log(`=== ${BOT_NAME} ${MIZO_QUIZ.length} Quiz ONLINE | Creator: ${CREATOR_NAME} | AI: ${GEMINI_MODELS.join(" → ")} ===`); resumeSubBots(); },
    onLoggedOut: () => console.log("Logged out! auth_info folder delete la restart rawh."),
  });
  return eng.start();
}

// ================= SUB-BOT (/tobebot) =================
function rmDir(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} }
function dropSub(opts, reason) {
  if (opts.dropped) return; opts.dropped = true; clearTimeout(opts.linkTimer);
  const cur = subBots.get(opts.num); try { cur?.eng?.stop(); } catch (e) {}
  subBots.delete(opts.num); rmDir(opts.authDir);
  const msgs = { unlinked: `❌ +${opts.num} link a fail / a hun a liam. /tobebot leh rawh.`, number: `❌ Number dik lo. /tobebot leh rawh.`, code: `❌ Pairing code siam theih loh. Number dik tak ti leh rawh.`, loggedout: `ℹ️ +${opts.num} bot hi WhatsApp atang a unlink a ni tawh. /tobebot in link leh theih.` };
  console.log(`SUB-BOT +${opts.num} dropped: ${reason}`); if (opts.notify) opts.notify(msgs[reason] || msgs.unlinked);
}
async function stopSubBot(num) {
  const cur = subBots.get(num); if (!cur) return;
  cur.opts.dropped = true; clearTimeout(cur.opts.linkTimer);
  await cur.eng.logout(); subBots.delete(num); rmDir(cur.opts.authDir);
}
function launchSub(opts) {
  const { num, authDir } = opts;
  const eng = createEngine({
    authDir, label: "sub-" + num, pairNumber: opts.pairNumber, giveUpUnlinked: true,
    onSock: (sock) => setupGroupEvents(sock),
    onMessage: (sock, msg) => handleMsg(sock, msg, SUB_BOT),
    onCode: opts.onCode,
    onOpen: (sock) => {
      clearTimeout(opts.linkTimer);
      if (opts.linked) return; opts.linked = true; console.log(`=== SUB-BOT +${num} ONLINE ===`);
      sock.sendMessage(jidNum(sock.user.id) + "@s.whatsapp.net", { text: `✅ *${BOT_NAME}* link zo! I number hi bot a ni ve ta e 🤖\n\n/menu ti la command en rawh.\n/stopbot ➜ bot tihtawp` }).catch(() => {});
      if (opts.notify) opts.notify(`✅ +${num} bot a ni ta! I WhatsApp "Message yourself" ah /menu ti la en rawh.`);
    },
    onLoggedOut: () => dropSub(opts, "loggedout"),
    onUnlinked: (why) => dropSub(opts, why === "code" ? "code" : why === "number" ? "number" : "unlinked"),
  });
  subBots.set(num, { eng, opts });
  return eng.start();
}
async function startSubBot(num, { onCode, notify }) {
  fs.mkdirSync(SESS_DIR, { recursive: true });
  const opts = { authDir: path.join(SESS_DIR, num), num, pairNumber: num, onCode, notify, linked: false, dropped: false };
  opts.linkTimer = setTimeout(() => { if (!opts.linked) dropSub(opts, "unlinked"); }, 180000);
  await launchSub(opts);
}
let subResumed = false;
function resumeSubBots() {
  if (subResumed) return; subResumed = true;
  try {
    if (!fs.existsSync(SESS_DIR)) return;
    for (const d of fs.readdirSync(SESS_DIR)) {
      if (!/^\d{10,15}$/.test(d)) continue; const authDir = path.join(SESS_DIR, d);
      try {
        const creds = JSON.parse(fs.readFileSync(path.join(authDir, "creds.json"), "utf8"));
        if (!creds.registered) { rmDir(authDir); continue; }
        if (subBots.size >= MAX_SUB) break;
        launchSub({ authDir, num: d, linked: true, dropped: false }).catch(e => console.log("SUB START ERR", d, e.message));
      } catch (e) { rmDir(authDir); }
    }
  } catch (e) { console.log("RESUME ERR", e.message); }
}

process.on('exit', () => { try { eco.flush(); } catch (e) {} });
process.on('unhandledRejection', (e) => console.log("UNHANDLED:", e?.message || e));
process.on('uncaughtException', (e) => console.log("UNCAUGHT:", e?.message || e));
// Panel stop/restart hunah auth write zawng zawng a zo ve hmasa tur (Bad MAC pelh nan)
let shuttingDown = false;
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { if (shuttingDown) return; shuttingDown = true; console.log(`${sig}: auth save mek...`); try { await Promise.race([Promise.all([flushAll(), eco.flushAsync()]), new Promise(r => setTimeout(r, 4000))]); } catch (e) {} process.exit(0); });
startMain().catch(e => console.log("START ERR", e));
