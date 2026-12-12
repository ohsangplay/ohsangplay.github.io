/**
 * ohsangplay.com 사이트 서버 (https://api.ohsangplay.com/site/*)
 *
 * 공개
 *   GET  /site/health                     상태 확인
 *   GET  /site/openapi.json               API 설명서 (AI 에이전트·도구 연결용, 비밀번호 없음)
 *   POST /site/hit                        페이지 조회·링크 클릭 기록 (사이트의 site.js가 보냄)
 *
 * 비밀번호 필요: Authorization: Bearer <ADMIN_TOKEN>  또는  X-API-Key: <ADMIN_TOKEN>
 *   GET    /site/stats?from=&to=          기간별 통계 (기본: 최근 30일)
 *   GET    /site/reports                  리포트 종류 목록
 *   GET    /site/reports/:kind            키 목록 (?limit=50&before=<key>&prefix=<앞부분>&data=1)
 *   POST   /site/reports/:kind            새 리포트 (키 자동: 한국 시간 2026-12-12T13-25-03-ab12)
 *   GET    /site/reports/:kind/:key       리포트 하나
 *   PUT    /site/reports/:kind/:key       저장 (없으면 만들고 있으면 통째로 덮어씀)
 *   PATCH  /site/reports/:kind/:key       일부 고치기 (최상위 필드만 합침, null이면 그 필드 삭제)
 *   DELETE /site/reports/:kind/:key       삭제
 */

import { openapi } from "./openapi";

export interface Env {
  DB: D1Database;
  ADMIN_TOKEN?: string;
}

const BASE = "/site";
const MAX_REPORT_BYTES = 1_000_000; // D1 행 하나에 넉넉히 들어가는 크기
const ALLOWED_HOST = /^(?:[a-z0-9-]+\.)*ohsangplay\.com$/;
const BOT_UA = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|facebookexternalhit|curl|wget|python|axios|node-fetch/i;
const NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const KEY_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

// ---------- 공통 ----------

function json(data: unknown, status = 200, extra: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function err(status: number, message: string): Response {
  return json({ error: message }, status);
}

/** 한국 시간 기준 날짜 (YYYY-MM-DD) */
function kstDay(d = new Date()): string {
  return new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 길이가 달라도 시간이 같게 걸리는 비교 */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

async function requireAdmin(req: Request, env: Env): Promise<Response | null> {
  if (!env.ADMIN_TOKEN) return err(503, "ADMIN_TOKEN이 설정되지 않았어요");
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") || "");
  const given = (m ? m[1] : req.headers.get("x-api-key") || "").trim();
  if (!given || !(await safeEqual(given, env.ADMIN_TOKEN))) return err(401, "비밀번호가 맞지 않아요");
  return null;
}

// ---------- 통계 수집 ----------

function originHost(req: Request): string | null {
  const src = req.headers.get("origin") || req.headers.get("referer");
  if (!src) return null;
  try {
    return new URL(src).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function cleanPath(p: unknown): string | null {
  if (typeof p !== "string") return null;
  let path = p.split(/[?#]/)[0] || "/";
  if (!path.startsWith("/")) path = "/" + path;
  path = path.replace(/\/index\.html$/, "/");
  if (path.length > 120 || !/^[A-Za-z0-9/_.%~-]+$/.test(path)) return null;
  return path;
}

function cleanText(t: unknown, max = 60): string {
  if (typeof t !== "string") return "";
  return t.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

function refHost(r: unknown, selfHost: string): string {
  if (typeof r !== "string" || !r) return "";
  try {
    const h = new URL(r).hostname.toLowerCase().replace(/^www\./, "");
    if (!h || h === selfHost || ALLOWED_HOST.test(h)) return ""; // 우리 사이트끼리 이동은 유입으로 안 셈
    return h.slice(0, 80);
  } catch {
    return "";
  }
}

function bump(env: Env, day: string, kind: string, page: string, target: string): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO daily_stats (day, kind, page, target, count) VALUES (?1, ?2, ?3, ?4, 1)
     ON CONFLICT (day, kind, page, target) DO UPDATE SET count = count + 1`,
  ).bind(day, kind, page, target);
}

async function handleHit(req: Request, env: Env): Promise<Response> {
  const noContent = new Response(null, { status: 204 });
  const host = originHost(req);
  if (!host || !ALLOWED_HOST.test(host)) return noContent; // 다른 사이트에서 온 요청은 조용히 무시
  if (BOT_UA.test(req.headers.get("user-agent") || "")) return noContent;

  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 2000) return noContent;
    body = JSON.parse(text);
  } catch {
    return noContent;
  }

  const path = cleanPath(body.p);
  if (!path) return noContent;
  const page = host + path;
  const day = kstDay();
  const stmts: D1PreparedStatement[] = [];

  if (body.t === "view") {
    stmts.push(bump(env, day, "view", page, ""));
    const ref = refHost(body.r, host);
    if (ref) stmts.push(bump(env, day, "ref", "", ref));

    // 하루 방문자: IP·브라우저·날짜를 섞은 해시로만 센다 (원래 값은 저장 안 함, 다음 날 지움)
    const ip = req.headers.get("cf-connecting-ip") || "";
    const ua = req.headers.get("user-agent") || "";
    const hash = (await sha256(`${day}|${ip}|${ua}|${env.ADMIN_TOKEN || "ohsangplay"}`)).slice(0, 32);
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO daily_visitors (day, hash) VALUES (?1, ?2)")
      .bind(day, hash)
      .run();
    if (ins.meta.changes > 0) stmts.push(bump(env, day, "visitor", "", ""));
  } else if (body.t === "click") {
    const target = cleanText(body.target);
    if (!target) return noContent;
    stmts.push(bump(env, day, "click", page, target));
  } else {
    return noContent;
  }

  await env.DB.batch(stmts);
  return noContent;
}

// ---------- 통계 조회 ----------

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

async function handleStats(url: URL, env: Env): Promise<Response> {
  const to = url.searchParams.get("to") || kstDay();
  const from = url.searchParams.get("from") || addDays(to, -29);
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) return err(400, "from·to는 YYYY-MM-DD 형식이어야 해요");

  const q = (sql: string) => env.DB.prepare(sql).bind(from, to);
  const [daily, pages, clicks, refs] = await env.DB.batch([
    q(`SELECT day,
              SUM(CASE WHEN kind='view' THEN count ELSE 0 END)    AS views,
              SUM(CASE WHEN kind='visitor' THEN count ELSE 0 END) AS visitors,
              SUM(CASE WHEN kind='click' THEN count ELSE 0 END)   AS clicks
         FROM daily_stats WHERE day BETWEEN ?1 AND ?2 GROUP BY day ORDER BY day`),
    q(`SELECT page, SUM(count) AS views FROM daily_stats
        WHERE kind='view' AND day BETWEEN ?1 AND ?2 GROUP BY page ORDER BY views DESC LIMIT 100`),
    q(`SELECT target, SUM(count) AS clicks FROM daily_stats
        WHERE kind='click' AND day BETWEEN ?1 AND ?2 GROUP BY target ORDER BY clicks DESC LIMIT 100`),
    q(`SELECT target AS host, SUM(count) AS visits FROM daily_stats
        WHERE kind='ref' AND day BETWEEN ?1 AND ?2 GROUP BY target ORDER BY visits DESC LIMIT 50`),
  ]);

  const days = daily.results as { views: number; visitors: number; clicks: number }[];
  const total = days.reduce(
    (a, d) => ({ views: a.views + d.views, visitors: a.visitors + d.visitors, clicks: a.clicks + d.clicks }),
    { views: 0, visitors: 0, clicks: 0 },
  );
  return json({ from, to, total, daily: days, pages: pages.results, clicks: clicks.results, referrers: refs.results });
}

// ---------- 리포트 ----------

type Row = { key: string; data: string; created_at: string; updated_at: string };

function rowOut(kind: string, r: Row) {
  return { kind, key: r.key, data: JSON.parse(r.data), created_at: r.created_at, updated_at: r.updated_at };
}

async function readJson(req: Request): Promise<{ ok: true; data: unknown } | { ok: false; res: Response }> {
  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_REPORT_BYTES) return { ok: false, res: err(413, "1MB까지 저장할 수 있어요") };
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, res: err(400, "본문이 JSON이 아니에요") };
  }
}

function autoKey(): string {
  const t = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 19).replace(/:/g, "-");
  const rand = [...crypto.getRandomValues(new Uint8Array(2))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${t}-${rand}`;
}

async function getRow(env: Env, kind: string, key: string): Promise<Row | null> {
  return env.DB.prepare("SELECT key, data, created_at, updated_at FROM reports WHERE kind = ?1 AND key = ?2")
    .bind(kind, key)
    .first<Row>();
}

async function upsert(env: Env, kind: string, key: string, data: unknown): Promise<Row> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO reports (kind, key, data, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
     ON CONFLICT (kind, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).bind(kind, key, JSON.stringify(data), now).run();
  return (await getRow(env, kind, key))!;
}

async function handleReports(req: Request, url: URL, env: Env, parts: string[]): Promise<Response> {
  const [kind, key] = parts;

  // GET /reports
  if (!kind) {
    if (req.method !== "GET") return err(405, "GET만 가능해요");
    const r = await env.DB.prepare(
      "SELECT kind, COUNT(*) AS count, MAX(updated_at) AS updated_at FROM reports GROUP BY kind ORDER BY kind",
    ).all();
    return json({ kinds: r.results });
  }
  if (!NAME_RE.test(kind)) return err(400, "kind는 영문·숫자·_.- 로 64자까지예요");

  // /reports/:kind
  if (!key) {
    if (req.method === "POST") {
      const body = await readJson(req);
      if (!body.ok) return body.res;
      const row = await upsert(env, kind, autoKey(), body.data);
      return json(rowOut(kind, row), 201);
    }
    if (req.method !== "GET") return err(405, "GET, POST만 가능해요");

    const withData = ["1", "true"].includes(url.searchParams.get("data") || "");
    const max = withData ? 50 : 500;
    const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "20", 10) || 20, 1), max);
    const before = url.searchParams.get("before");
    const prefix = url.searchParams.get("prefix");
    const where = ["kind = ?1"];
    const args: unknown[] = [kind];
    if (before) { args.push(before); where.push(`key < ?${args.length}`); }
    if (prefix) { args.push(prefix.replace(/[\\%_]/g, "\\$&") + "%"); where.push(`key LIKE ?${args.length} ESCAPE '\\'`); }
    args.push(limit);
    const cols = withData ? "key, data, created_at, updated_at" : "key, created_at, updated_at, LENGTH(data) AS bytes";
    const r = await env.DB.prepare(
      `SELECT ${cols} FROM reports WHERE ${where.join(" AND ")} ORDER BY key DESC LIMIT ?${args.length}`,
    ).bind(...args).all();
    const items = withData ? (r.results as Row[]).map((x) => rowOut(kind, x)) : r.results;
    const next = r.results.length === limit ? (r.results[r.results.length - 1] as { key: string }).key : null;
    return json({ kind, items, next_before: next });
  }
  if (!KEY_RE.test(key) || parts.length > 2) return err(400, "key는 영문·숫자·_.:- 로 128자까지예요");

  // /reports/:kind/:key
  if (req.method === "GET") {
    const row = await getRow(env, kind, key);
    return row ? json(rowOut(kind, row)) : err(404, "리포트가 없어요");
  }

  if (req.method === "PUT") {
    const body = await readJson(req);
    if (!body.ok) return body.res;
    const existed = !!(await getRow(env, kind, key));
    const row = await upsert(env, kind, key, body.data);
    return json(rowOut(kind, row), existed ? 200 : 201);
  }

  if (req.method === "PATCH") {
    const body = await readJson(req);
    if (!body.ok) return body.res;
    const patch = body.data;
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) return err(400, "PATCH 본문은 JSON 객체여야 해요");
    const row = await getRow(env, kind, key);
    if (!row) return err(404, "리포트가 없어요");
    const cur = JSON.parse(row.data);
    if (!cur || typeof cur !== "object" || Array.isArray(cur)) return err(409, "저장된 데이터가 객체가 아니라 합칠 수 없어요. PUT으로 덮어써 주세요");
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete cur[k];
      else cur[k] = v;
    }
    const merged = JSON.stringify(cur);
    if (new TextEncoder().encode(merged).length > MAX_REPORT_BYTES) return err(413, "합친 결과가 1MB를 넘어요");
    return json(rowOut(kind, await upsert(env, kind, key, cur)));
  }

  if (req.method === "DELETE") {
    const r = await env.DB.prepare("DELETE FROM reports WHERE kind = ?1 AND key = ?2").bind(kind, key).run();
    return r.meta.changes ? json({ ok: true, kind, key }) : err(404, "리포트가 없어요");
  }

  return err(405, "GET, PUT, PATCH, DELETE만 가능해요");
}

// ---------- 라우팅 ----------

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    let path = url.pathname;
    if (path === BASE || path.startsWith(BASE + "/")) path = path.slice(BASE.length) || "/";
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent);

    try {
      if (parts[0] === "hit") {
        if (req.method === "OPTIONS") return new Response(null, { status: 204 });
        if (req.method !== "POST") return err(405, "POST만 가능해요");
        return await handleHit(req, env);
      }
      if (parts[0] === "openapi.json") {
        return json(openapi(url.origin), 200, { "access-control-allow-origin": "*" });
      }
      if (parts.length === 0 || parts[0] === "health") {
        return json({ ok: true, service: "ohsangplay-site-api", day: kstDay() });
      }
      if (parts[0] === "stats") {
        const denied = await requireAdmin(req, env);
        if (denied) return denied;
        if (req.method !== "GET") return err(405, "GET만 가능해요");
        return await handleStats(url, env);
      }
      if (parts[0] === "reports") {
        const denied = await requireAdmin(req, env);
        if (denied) return denied;
        return await handleReports(req, url, env, parts.slice(1));
      }
      return err(404, "없는 주소예요");
    } catch (e) {
      console.error(e);
      return err(500, "서버 오류가 났어요");
    }
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    // 어제까지의 방문자 해시는 더 쓸 일이 없다 (합계는 daily_stats에 이미 들어 있음)
    await env.DB.prepare("DELETE FROM daily_visitors WHERE day < ?1").bind(kstDay()).run();
  },
};
