/**
 * 메일 승인 방식 인증
 *
 *   POST /site/auth/request   (공개) 에이전트가 권한 요청 → 주인 메일로 확인 링크 발송
 *        본문: { "agent": "이름", "scopes": ["reports"], "days": 30 }
 *        응답: { request_id, poll_secret, user_code, expires_in, interval }
 *   POST /site/auth/token     (공개) 에이전트가 결과 확인. 허용됐으면 access_token을 한 번만 돌려줌
 *        본문: { "request_id": "...", "poll_secret": "..." }
 *   GET  /site/auth/review?r=&c=   메일 링크로 여는 확인 페이지 (여기서 허용·거절·취소 버튼을 눌러야 반영)
 *   POST /site/auth/review         확인 페이지의 버튼
 *   GET  /site/auth/me        (토큰) 내 토큰 정보
 *   DELETE /site/auth/me      (토큰) 내 토큰 스스로 취소
 */
import { Env, err, esc, html, json, kstTime, randomToken, sha256, userCode } from "./util";

const SCOPES = ["reports", "stats"] as const;
const REQUEST_TTL_MIN = 15; // 이 시간 안에 허용해야 함
const CLAIM_TTL_MIN = 15; // 허용 뒤 이 시간 안에 에이전트가 토큰을 받아가야 함
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;
const LIMIT_PER_IP_HOUR = 5;
const LIMIT_ALL_HOUR = 20;
const LIMIT_PENDING = 5;

type Req = {
  id: string; poll_hash: string; review_hash: string; user_code: string; agent: string; scopes: string; days: number;
  ip: string; country: string; ua: string; status: string; created_at: string; expires_at: string; decided_at: string | null; token_id: string | null;
};
type Tok = { id: string; agent: string; scopes: string; created_at: string; expires_at: string; last_used_at: string | null; revoked_at: string | null };

const SCOPE_LABEL: Record<string, string> = { reports: "리포트 읽기·쓰기·수정·삭제", stats: "방문·클릭 통계 보기" };
const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

// ---------- 토큰 확인 (다른 API에서 사용) ----------

export interface Principal { tokenId: string; agent: string; scopes: string[] }

export async function authenticate(req: Request, env: Env): Promise<Principal | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") || "");
  const raw = (m ? m[1] : req.headers.get("x-api-key") || "").trim();
  if (!raw || raw.length > 200) return null;
  const now = new Date().toISOString();
  const t = await env.DB.prepare(
    `SELECT id, agent, scopes, last_used_at FROM agent_tokens
      WHERE token_hash = ?1 AND revoked_at IS NULL AND expires_at > ?2`,
  ).bind(await sha256(raw), now).first<{ id: string; agent: string; scopes: string; last_used_at: string | null }>();
  if (!t) return null;
  // 마지막 사용 시각은 1분에 한 번만 기록
  if (!t.last_used_at || Date.parse(now) - Date.parse(t.last_used_at) > 60_000) {
    await env.DB.prepare("UPDATE agent_tokens SET last_used_at = ?1 WHERE id = ?2").bind(now, t.id).run();
  }
  return { tokenId: t.id, agent: t.agent, scopes: t.scopes.split(" ") };
}

/** 토큰이 없거나 권한이 모자라면 오류 응답, 통과하면 null */
export async function requireScope(req: Request, env: Env, scope: string): Promise<Response | Principal> {
  const p = await authenticate(req, env);
  if (!p) {
    return err(401, "토큰이 없거나 만료·취소됐어요. POST /site/auth/request 로 권한을 다시 요청하세요", { auth: "/site/auth/request" });
  }
  if (!p.scopes.includes(scope)) return err(403, `이 토큰에는 ${scope} 권한이 없어요`);
  return p;
}

// ---------- 라우팅 ----------

export async function handleAuth(req: Request, url: URL, env: Env, sub: string): Promise<Response> {
  if (sub === "request" && req.method === "POST") return requestAccess(req, url, env);
  if (sub === "token" && req.method === "POST") return claimToken(req, env);
  if (sub === "review" && req.method === "GET") return reviewPage(url.searchParams.get("r"), url.searchParams.get("c"), env);
  if (sub === "review" && req.method === "POST") return reviewAction(req, env);
  if (sub === "me") return me(req, env);
  return err(404, "없는 주소예요");
}

// ---------- 1. 권한 요청 ----------

async function requestAccess(req: Request, url: URL, env: Env): Promise<Response> {
  if (!env.OWNER_EMAIL || !env.MAILER) return err(503, "승인 메일 설정(OWNER_EMAIL)이 아직 없어요");

  let body: Record<string, unknown> = {};
  try {
    const t = await req.text();
    if (t.length > 2000) return err(413, "요청이 너무 커요");
    body = t ? JSON.parse(t) : {};
  } catch {
    return err(400, "본문이 JSON이 아니에요");
  }

  const agent = typeof body.agent === "string" ? body.agent.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40) : "";
  if (!agent) return err(400, "agent(에이전트 이름, 40자까지)를 넣어 주세요");
  const scopesIn = Array.isArray(body.scopes) && body.scopes.length ? body.scopes : ["reports"];
  const scopes = [...new Set(scopesIn.map(String))];
  if (!scopes.every((s) => (SCOPES as readonly string[]).includes(s))) return err(400, `scopes는 ${SCOPES.join(", ")} 중에서 골라요`);
  const days = body.days == null ? DEFAULT_DAYS : Number(body.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return err(400, `days는 1~${MAX_DAYS} 사이 정수예요`);

  const ip = req.headers.get("cf-connecting-ip") || "";
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 3600_000).toISOString();
  const nowIso = now.toISOString();
  const [perIp, all, pending] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM auth_requests WHERE ip = ?1 AND created_at > ?2").bind(ip, hourAgo),
    env.DB.prepare("SELECT COUNT(*) AS n FROM auth_requests WHERE created_at > ?1").bind(hourAgo),
    env.DB.prepare("SELECT COUNT(*) AS n FROM auth_requests WHERE status = 'pending' AND expires_at > ?1").bind(nowIso),
  ]);
  const n = (r: D1Result) => (r.results[0] as { n: number }).n;
  if (n(perIp) >= LIMIT_PER_IP_HOUR || n(all) >= LIMIT_ALL_HOUR) return err(429, "요청이 너무 많아요. 한 시간 뒤에 다시 해 주세요");
  if (n(pending) >= LIMIT_PENDING) return err(429, "확인을 기다리는 요청이 너무 많아요. 먼저 온 메일을 처리하거나 만료된 뒤 다시 해 주세요");

  const id = randomToken(12);
  const poll = randomToken(32);
  const review = randomToken(32);
  const code = userCode();
  const cf = (req as unknown as { cf?: { country?: string } }).cf;
  await env.DB.prepare(
    `INSERT INTO auth_requests (id, poll_hash, review_hash, user_code, agent, scopes, days, ip, country, ua, status, created_at, expires_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pending', ?11, ?12)`,
  ).bind(
    id, await sha256(poll), await sha256(review), code, agent, scopes.join(" "), days,
    ip, cf?.country || "", (req.headers.get("user-agent") || "").slice(0, 200), nowIso, minutesFromNow(REQUEST_TTL_MIN),
  ).run();

  const reviewUrl = `${url.origin}/site/auth/review?r=${id}&c=${review}`;
  const mail = approvalMail({ agent, code, scopes, days, ip, country: cf?.country || "", ua: req.headers.get("user-agent") || "", reviewUrl });
  try {
    await env.MAILER.send({
      to: env.OWNER_EMAIL,
      from: { email: env.MAIL_FROM || "noreply@ohsangplay.com", name: "오상플레이" },
      subject: `[오상플레이] ${agent} 에이전트가 권한을 요청했어요 (${code})`,
      text: mail.text,
      html: mail.html,
    });
  } catch (e) {
    console.error("mail failed", e);
    await env.DB.prepare("DELETE FROM auth_requests WHERE id = ?1").bind(id).run();
    return err(502, "승인 메일을 보내지 못했어요. 잠시 뒤 다시 해 주세요");
  }

  return json({
    request_id: id,
    poll_secret: poll,
    user_code: code,
    expires_in: REQUEST_TTL_MIN * 60,
    interval: 5,
    message: `주인의 메일로 확인 요청을 보냈어요. 확인 코드 ${code} 가 메일과 같은지 주인에게 알려 주고, POST /site/auth/token 에 request_id와 poll_secret을 넣어 5초마다 결과를 확인하세요.`,
    ...(env.DEV_EXPOSE_REVIEW_URL ? { review_url: reviewUrl } : {}),
  }, 202);
}

function approvalMail(o: { agent: string; code: string; scopes: string[]; days: number; ip: string; country: string; ua: string; reviewUrl: string }) {
  const scopeText = o.scopes.map((s) => SCOPE_LABEL[s] || s).join(", ");
  const text = [
    `"${o.agent}" 에이전트가 오상플레이 서버 권한을 요청했어요.`,
    ``,
    `확인 코드: ${o.code}`,
    `권한: ${scopeText}`,
    `기간: 허용하면 ${o.days}일`,
    `요청한 곳: ${o.ip}${o.country ? " (" + o.country + ")" : ""}`,
    ``,
    `아래 링크를 열어 확인 코드가 에이전트에 보이는 것과 같으면 허용을 눌러 주세요 (${REQUEST_TTL_MIN}분 안에):`,
    o.reviewUrl,
    ``,
    `직접 요청한 게 아니라면 아무것도 하지 않으면 됩니다. 링크를 열기만 해서는 허용되지 않아요.`,
  ].join("\n");
  const row = (k: string, v: string) => `<tr><td style="padding:6px 12px 6px 0;color:#6b6460;white-space:nowrap">${k}</td><td style="padding:6px 0;color:#1d1b1a">${v}</td></tr>`;
  const body = `<!doctype html><html lang="ko"><body style="margin:0;background:#f7f4ef;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
  <div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #ece6df">
    <p style="margin:0 0 4px;font-size:13px;color:#ff6a3d;font-weight:700">오상플레이 서버</p>
    <h1 style="margin:0 0 16px;font-size:20px;color:#1d1b1a">"${esc(o.agent)}" 에이전트가 권한을 요청했어요</h1>
    <div style="font-size:28px;font-weight:800;letter-spacing:3px;background:#fff2ec;color:#c4421a;border-radius:12px;padding:14px;text-align:center;margin-bottom:16px">${esc(o.code)}</div>
    <table style="font-size:14px;border-collapse:collapse;margin-bottom:20px">
      ${row("권한", esc(scopeText))}
      ${row("기간", `허용하면 ${o.days}일`)}
      ${row("요청한 곳", esc(o.ip + (o.country ? " (" + o.country + ")" : "")))}
      ${row("프로그램", esc(o.ua.slice(0, 80)))}
    </table>
    <a href="${esc(o.reviewUrl)}" style="display:block;text-align:center;background:#ff6a3d;color:#fff;text-decoration:none;font-weight:700;border-radius:12px;padding:14px">확인하고 허용·거절하기</a>
    <p style="font-size:13px;color:#6b6460;line-height:1.6;margin:16px 0 0">위 확인 코드가 에이전트에 보이는 코드와 같을 때만 허용해 주세요. 링크는 ${REQUEST_TTL_MIN}분 동안 유효하고, 열기만 해서는 허용되지 않아요. 직접 요청한 게 아니라면 이 메일은 무시하면 됩니다.</p>
  </div>
</div></body></html>`;
  return { text, html: body };
}

// ---------- 2. 에이전트가 결과 확인·토큰 받기 ----------

async function claimToken(req: Request, env: Env): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return err(400, "본문이 JSON이 아니에요");
  }
  const id = String(body.request_id || "");
  const poll = String(body.poll_secret || "");
  if (!id || !poll) return err(400, "request_id와 poll_secret을 넣어 주세요");

  const r = await env.DB.prepare("SELECT * FROM auth_requests WHERE id = ?1").bind(id).first<Req>();
  if (!r || r.poll_hash !== (await sha256(poll))) return err(404, "요청을 찾지 못했어요");

  const now = Date.now();
  if (r.status === "pending") {
    if (now > Date.parse(r.expires_at)) return json({ status: "expired", error: "주인이 시간 안에 허용하지 않아 만료됐어요. 다시 요청하세요" }, 410);
    return json({ status: "pending", user_code: r.user_code, interval: 5 }, 202);
  }
  if (r.status === "denied") return json({ status: "denied", error: "주인이 거절했어요" }, 403);
  if (r.status === "claimed") return json({ status: "claimed", error: "토큰은 이미 받아 갔어요. 잃어버렸다면 다시 요청하세요" }, 409);
  if (r.status !== "approved") return err(400, "알 수 없는 상태예요");
  if (now > Date.parse(r.decided_at!) + CLAIM_TTL_MIN * 60_000) return json({ status: "expired", error: "허용 뒤 너무 늦게 받으러 와서 만료됐어요. 다시 요청하세요" }, 410);

  // 허용됨: 토큰을 만들어 한 번만 돌려준다 (저장은 해시만)
  const token = "osp_" + randomToken(32);
  const tokenId = randomToken(9);
  const nowIso = new Date().toISOString();
  const expires = new Date(now + r.days * 86400_000).toISOString();
  const upd = await env.DB.prepare("UPDATE auth_requests SET status = 'claimed', token_id = ?1 WHERE id = ?2 AND status = 'approved'")
    .bind(tokenId, id).run();
  if (upd.meta.changes !== 1) return json({ status: "claimed", error: "토큰은 이미 받아 갔어요" }, 409);
  await env.DB.prepare(
    `INSERT INTO agent_tokens (id, token_hash, request_id, agent, scopes, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  ).bind(tokenId, await sha256(token), id, r.agent, r.scopes, nowIso, expires).run();

  return json({
    status: "approved",
    access_token: token,
    token_type: "Bearer",
    scopes: r.scopes.split(" "),
    expires_at: expires,
    usage: "이후 요청에 'Authorization: Bearer <access_token>' 또는 'X-API-Key: <access_token>' 헤더를 붙이세요. 이 토큰은 다시 보여주지 않으니 안전한 곳에 보관하세요.",
  });
}

// ---------- 3. 주인이 메일 링크로 여는 확인 페이지 ----------

async function findByReview(id: string | null, code: string | null, env: Env): Promise<Req | null> {
  if (!id || !code || id.length > 40 || code.length > 80) return null;
  const r = await env.DB.prepare("SELECT * FROM auth_requests WHERE id = ?1").bind(id).first<Req>();
  if (!r || r.review_hash !== (await sha256(code))) return null;
  return r;
}

async function tokenOf(r: Req, env: Env): Promise<Tok | null> {
  if (!r.token_id) return null;
  return env.DB.prepare("SELECT id, agent, scopes, created_at, expires_at, last_used_at, revoked_at FROM agent_tokens WHERE id = ?1")
    .bind(r.token_id).first<Tok>();
}

async function reviewPage(id: string | null, code: string | null, env: Env, notice = ""): Promise<Response> {
  const r = await findByReview(id, code, env);
  if (!r) return html(page("링크가 올바르지 않아요", `<p>메일의 링크를 다시 확인해 주세요.</p>`), 404);

  const scopeText = r.scopes.split(" ").map((s) => SCOPE_LABEL[s] || s).join(", ");
  const info = `
    <div class="code">${esc(r.user_code)}</div>
    <table>
      <tr><th>에이전트</th><td>${esc(r.agent)}</td></tr>
      <tr><th>권한</th><td>${esc(scopeText)}</td></tr>
      <tr><th>기간</th><td>허용하면 ${r.days}일</td></tr>
      <tr><th>요청한 곳</th><td>${esc(r.ip)}${r.country ? " (" + esc(r.country) + ")" : ""}</td></tr>
      <tr><th>프로그램</th><td>${esc(r.ua.slice(0, 120))}</td></tr>
      <tr><th>요청 시각</th><td>${kstTime(r.created_at)}</td></tr>
    </table>`;
  const form = (action: string, label: string, cls: string) => `
    <form method="post" action="/site/auth/review">
      <input type="hidden" name="r" value="${esc(r.id)}"><input type="hidden" name="c" value="${esc(code)}">
      <button name="action" value="${action}" class="${cls}">${label}</button>
    </form>`;
  const note = notice ? `<p class="notice">${esc(notice)}</p>` : "";

  if (r.status === "pending") {
    if (Date.now() > Date.parse(r.expires_at)) {
      return html(page("만료된 요청이에요", note + info + `<p>${REQUEST_TTL_MIN}분이 지나 허용할 수 없어요. 필요하면 에이전트에서 다시 요청하세요.</p>`));
    }
    return html(page("권한 요청 확인", note + info +
      `<p>위 <b>확인 코드</b>가 에이전트 화면에 보이는 코드와 같을 때만 허용해 주세요.</p>
       <div class="row">${form("approve", "허용", "primary")}${form("deny", "거절", "ghost")}</div>`));
  }
  if (r.status === "denied") return html(page("거절한 요청이에요", note + info));
  if (r.status === "approved") {
    return html(page("허용했어요", note + info + `<p>에이전트가 ${CLAIM_TTL_MIN}분 안에 토큰을 받아 가면 사용할 수 있어요.</p>
      <div class="row">${form("deny", "허용 취소", "ghost")}</div>`));
  }
  // claimed: 발급된 토큰 상태와 취소 버튼
  const t = await tokenOf(r, env);
  if (!t) return html(page("토큰 정보를 찾지 못했어요", note + info));
  const expired = Date.parse(t.expires_at) < Date.now();
  const state = t.revoked_at ? `취소됨 (${kstTime(t.revoked_at)})` : expired ? "만료됨" : "사용 중";
  const tokInfo = `<table>
      <tr><th>토큰 상태</th><td><b>${state}</b></td></tr>
      <tr><th>발급</th><td>${kstTime(t.created_at)}</td></tr>
      <tr><th>만료</th><td>${kstTime(t.expires_at)}</td></tr>
      <tr><th>마지막 사용</th><td>${t.last_used_at ? kstTime(t.last_used_at) : "아직 없음"}</td></tr>
    </table>`;
  const revoke = !t.revoked_at && !expired ? `<div class="row">${form("revoke", "권한 취소", "danger")}</div><p class="sub">이 메일을 보관해 두면 나중에 언제든 여기서 취소할 수 있어요.</p>` : "";
  return html(page("허용한 에이전트", note + info + tokInfo + revoke));
}

async function reviewAction(req: Request, env: Env): Promise<Response> {
  const f = await req.formData().catch(() => null);
  const id = f?.get("r")?.toString() || null;
  const code = f?.get("c")?.toString() || null;
  const action = f?.get("action")?.toString();
  const r = await findByReview(id, code, env);
  if (!r) return html(page("링크가 올바르지 않아요", `<p>메일의 링크를 다시 확인해 주세요.</p>`), 404);
  const now = new Date().toISOString();

  if (action === "approve") {
    const res = await env.DB.prepare(
      "UPDATE auth_requests SET status = 'approved', decided_at = ?1 WHERE id = ?2 AND status = 'pending' AND expires_at > ?1",
    ).bind(now, r.id).run();
    return reviewPage(id, code, env, res.meta.changes ? "허용했어요. 에이전트가 곧 토큰을 받아 갈 거예요." : "이미 처리됐거나 만료된 요청이에요.");
  }
  if (action === "deny") {
    const res = await env.DB.prepare(
      "UPDATE auth_requests SET status = 'denied', decided_at = ?1 WHERE id = ?2 AND status IN ('pending', 'approved')",
    ).bind(now, r.id).run();
    return reviewPage(id, code, env, res.meta.changes ? "거절했어요." : "이미 처리된 요청이에요.");
  }
  if (action === "revoke" && r.token_id) {
    await env.DB.prepare("UPDATE agent_tokens SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL").bind(now, r.token_id).run();
    return reviewPage(id, code, env, "권한을 취소했어요. 이 에이전트는 더 이상 접근할 수 없어요.");
  }
  return reviewPage(id, code, env);
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} | 오상플레이</title>
<style>
:root{--bg:#f7f4ef;--card:#fff;--ink:#1d1b1a;--muted:#6b6460;--line:#ece6df;--accent:#ff6a3d;--accent-ink:#c4421a;--soft:#fff2ec}
@media (prefers-color-scheme:dark){:root{--bg:#171513;--card:#211e1b;--ink:#f3eee9;--muted:#a79f98;--line:#35302b;--soft:#3a241b;--accent-ink:#ff9b78}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.6}
main{max-width:520px;margin:0 auto;padding:32px 16px}.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:24px}
.brand{font-size:13px;font-weight:700;color:var(--accent);margin:0 0 4px}h1{font-size:21px;margin:0 0 16px}
.code{font-size:30px;font-weight:800;letter-spacing:4px;text-align:center;background:var(--soft);color:var(--accent-ink);border-radius:12px;padding:14px;margin-bottom:16px}
table{width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px}th{text-align:left;color:var(--muted);font-weight:500;padding:6px 12px 6px 0;white-space:nowrap;vertical-align:top;width:1%}td{padding:6px 0;word-break:break-all}
.row{display:flex;gap:10px;margin-top:8px}.row form{flex:1}button{width:100%;font:inherit;font-weight:700;border-radius:12px;padding:13px;cursor:pointer;border:1px solid var(--line)}
.primary{background:var(--accent);color:#fff;border-color:var(--accent)}.ghost{background:transparent;color:var(--ink)}.danger{background:#d6382c;color:#fff;border-color:#d6382c}
.notice{background:var(--soft);color:var(--accent-ink);border-radius:10px;padding:10px 12px;font-weight:600;font-size:14px}.sub{font-size:13px;color:var(--muted)}p{font-size:14px}
</style></head><body><main><div class="card"><p class="brand">오상플레이 서버</p><h1>${esc(title)}</h1>${body}</div></main></body></html>`;
}

// ---------- 4. 내 토큰 ----------

async function me(req: Request, env: Env): Promise<Response> {
  const p = await authenticate(req, env);
  if (!p) return err(401, "토큰이 없거나 만료·취소됐어요");
  if (req.method === "DELETE") {
    await env.DB.prepare("UPDATE agent_tokens SET revoked_at = ?1 WHERE id = ?2").bind(new Date().toISOString(), p.tokenId).run();
    return json({ ok: true, revoked: true });
  }
  if (req.method !== "GET") return err(405, "GET, DELETE만 가능해요");
  const t = await env.DB.prepare("SELECT agent, scopes, created_at, expires_at FROM agent_tokens WHERE id = ?1").bind(p.tokenId).first<Tok>();
  return json({ agent: t!.agent, scopes: t!.scopes.split(" "), created_at: t!.created_at, expires_at: t!.expires_at });
}

// ---------- 정리 (cron) ----------

export async function purgeAuth(env: Env): Promise<void> {
  const old = new Date(Date.now() - (MAX_DAYS + 30) * 86400_000).toISOString();
  const tokOld = new Date(Date.now() - 30 * 86400_000).toISOString();
  await env.DB.batch([
    // 만료된 지 30일 지난 토큰
    env.DB.prepare("DELETE FROM agent_tokens WHERE expires_at < ?1 OR revoked_at < ?1").bind(tokOld),
    // 허용 안 된 요청은 30일, 토큰까지 간 요청은 토큰이 사라진 뒤 정리
    env.DB.prepare("DELETE FROM auth_requests WHERE status IN ('pending','denied','approved') AND created_at < ?1").bind(tokOld),
    env.DB.prepare("DELETE FROM auth_requests WHERE status = 'claimed' AND created_at < ?1 AND token_id NOT IN (SELECT id FROM agent_tokens)").bind(old),
  ]);
}
