# ohsangplay-site-api

ohsangplay.com의 방문·클릭 통계와 리포트 데이터를 저장하는 서버입니다.
Cloudflare Workers + D1(`ohsangplay-site`, 아시아), 주소는 `https://api.ohsangplay.com/site/`.

`main`에 `server/`가 바뀌어 올라가면 `.github/workflows/server.yml`이 자동 배포합니다.

## 처음 한 번: 저장소 Secrets

Settings → Secrets and variables → Actions → New repository secret

| 이름 | 값 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 한지붕(onehouse) 저장소에 넣은 것과 같은 토큰 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 계정 ID |
| `OWNER_EMAIL` | 권한 승인 메일을 받을 주소. Cloudflare 이메일 라우팅의 **받는 주소(Destination addresses)에 인증된 주소**여야 메일이 갑니다 |

넣은 뒤 Actions → Deploy Server → Run workflow.
메일 주소는 저장소(공개)에 남지 않도록 Secret으로만 넣습니다.

## 리포트 보기 페이지

`https://api.ohsangplay.com/site/view`

- 처음 열면 "메일로 확인 받기" → 메일에서 허용 → 그 브라우저에서 30일 동안 보기. 로그아웃하면 그 토큰은 바로 취소됩니다.
- 종류(kind)별 목록, 최신순. 주소 뒤 `#stock/2026-12-12` 로 특정 리포트를 바로 열 수 있습니다.
- **형식이 정해져 있지 않습니다.** 어떤 JSON이든 모양을 보고 자동으로 그립니다.
  - `title`(또는 `제목`·`headline`)이 있으면 제목으로, `summary`·`content`·`markdown` 같은 긴 글과 마크다운은 문서처럼
  - 객체 목록은 표로(열이 많거나 깊으면 카드로), 문자열 목록은 태그로
  - 숫자는 천 단위 쉼표, 키 이름에 `pct`·`change`·`rate`·`등락`·`수익률`이 들어가면 +빨강/−파랑
  - 링크는 눌리는 링크로, ISO 날짜는 한국 시간으로
  - JSON이 아닌 그냥 문자열만 저장해도 마크다운으로 보여 줌
- "원본 JSON"으로 저장된 그대로 볼 수 있습니다. 보기 전용이라 이 페이지에서는 고치거나 지우지 않습니다.

## 인증: 메일 승인

비밀번호를 미리 나눠 주지 않습니다. 에이전트가 권한을 요청하면 주인 메일로 확인 메일이 가고, 주인이 허용해야 토큰이 나옵니다.

```
에이전트                               서버                                  주인(메일)
  │ POST /site/auth/request ─────────▶ │ ── 확인 메일 (확인 코드 K7Q-3XF) ──▶ │
  │ ◀── request_id, poll_secret,        │                                     │ 링크 열기 → 코드 확인 → [허용]
  │     user_code(K7Q-3XF)              │ ◀─────────────────────────────────── │
  │ POST /site/auth/token (5초마다) ──▶ │                                     │
  │ ◀── 202 기다리는 중 … 200 access_token (한 번만)                          │
  │ 이후 Authorization: Bearer osp_…  로 리포트 CRUD                            │
```

- 확인 코드(`user_code`)는 에이전트 화면과 메일에 똑같이 보입니다. 같을 때만 허용하세요.
- 메일 링크를 **열기만 해서는 허용되지 않습니다** (Gmail 보안 검사기가 링크를 미리 열어도 안전). 페이지의 버튼을 눌러야 합니다.
- 요청은 15분 안에 허용해야 하고, 허용 후 15분 안에 에이전트가 토큰을 받아 가야 합니다.
- 토큰 기간은 기본 30일(요청 시 `days` 1~90). 만료되면 에이전트가 다시 요청하면 됩니다.
- **권한 취소**: 그때 받은 메일 링크를 다시 열면 토큰 상태(마지막 사용 시각 포함)와 "권한 취소" 버튼이 있습니다. 에이전트가 `DELETE /site/auth/me`로 스스로 취소할 수도 있습니다.
- 권한 종류: `reports`(리포트 CRUD, 기본), `stats`(방문 통계 보기). 메일에 어떤 권한을 요청했는지 나옵니다.
- 스팸 방지: 같은 IP 시간당 5번, 전체 시간당 20번, 확인 대기 중인 요청 5개까지.
- 토큰·확인 링크 코드·폴링 비밀은 서버에 SHA-256 해시로만 저장합니다.

## API

토큰이 필요한 요청은 `Authorization: Bearer <access_token>` 또는 `X-API-Key: <access_token>` 헤더를 붙입니다.
설명서(OpenAPI): `https://api.ohsangplay.com/site/openapi.json`

| 메서드·경로 | 토큰 | 설명 |
|---|---|---|
| `GET /site/health` | | 상태 확인 |
| `GET /site/openapi.json` | | API 설명서 |
| `POST /site/hit` | | 페이지 조회·클릭 기록 (사이트의 `assets/site.js`가 보냄, ohsangplay.com과 그 서브도메인에서만 받음) |
| `POST /site/auth/request` | | 권한 요청 `{"agent":"이름","scopes":["reports"],"days":30}` |
| `POST /site/auth/token` | | 결과 확인·토큰 받기 `{"request_id":"…","poll_secret":"…"}` |
| `GET /site/auth/me` · `DELETE /site/auth/me` | ✔ | 내 토큰 정보 / 스스로 취소 |
| `GET /site/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` | stats | 기간 합계, 날짜별 조회·방문자·클릭, 페이지별 조회, 클릭 대상, 유입 사이트 (기본 최근 30일) |
| `GET /site/reports` | reports | 리포트 종류 목록 |
| `GET /site/reports/:kind` | reports | 목록 (최신 먼저). `limit`(기본 20), `before`(다음 페이지는 응답의 `next_before`), `prefix`(예: `2026-12`), `data=1`(내용까지) |
| `POST /site/reports/:kind` | reports | 새로 만들기, 키 자동 (`2026-12-12T13-25-03-ab12`) |
| `GET /site/reports/:kind/:key` | reports | 하나 읽기 |
| `PUT /site/reports/:kind/:key` | reports | 저장. 없으면 만들고(201) 있으면 통째로 덮어씀(200) |
| `PATCH /site/reports/:kind/:key` | reports | 일부 고치기. 최상위 필드만 합치고 `null`인 필드는 삭제 |
| `DELETE /site/reports/:kind/:key` | reports | 삭제 |

`kind`는 영문·숫자·`_.-` 64자, `key`는 영문·숫자·`_.:-` 128자까지, 내용은 JSON 1MB까지.
날짜(`2026-12-12`)나 주차(`2026-W50`)를 키로 쓰면 최신순으로 정렬됩니다.

```bash
API=https://api.ohsangplay.com/site
# 1) 권한 요청 → 메일에서 허용
curl -X POST $API/auth/request -H "content-type: application/json" -d '{"agent":"주식 리포트 에이전트"}'
# 2) 허용 뒤 토큰 받기
curl -X POST $API/auth/token -H "content-type: application/json" -d '{"request_id":"…","poll_secret":"…"}'
T=osp_…
# 3) CRUD
curl -X PUT $API/reports/stock/2026-12-12 -H "authorization: Bearer $T" -H "content-type: application/json" \
  -d '{"title":"12월 2주차","items":[{"ticker":"005930","close":71000}]}'
curl -X PATCH $API/reports/stock/2026-12-12 -H "x-api-key: $T" -d '{"summary":"반도체 강세"}'
curl -H "x-api-key: $T" "$API/reports/stock?prefix=2026-12&data=1"
curl -X DELETE -H "x-api-key: $T" $API/reports/stock/2026-12-12
```

## 다른 AI 에이전트에 붙이기

명령어·코드를 실행할 수 있는 에이전트라면 아래 안내문을 그대로 붙여 넣으면 됩니다.

```text
리포트는 https://api.ohsangplay.com/site 에 JSON으로 저장한다. 형식: https://api.ohsangplay.com/site/openapi.json
[권한 받기] 저장된 토큰이 없거나 401을 받으면:
  1. POST /auth/request  본문 {"agent":"<내 이름>","scopes":["reports"]}
  2. 응답의 user_code를 사용자에게 보여 주고 "메일에서 이 코드를 확인하고 허용해 주세요"라고 말한다.
  3. POST /auth/token 본문 {"request_id":..., "poll_secret":...} 을 5초마다 호출. 200이면 access_token을 저장한다 (출력하지 않는다).
     403=거절, 410=만료(다시 1부터).
[사용] 모든 요청에 헤더 Authorization: Bearer <access_token>
  - 저장/덮어쓰기: PUT /reports/{종류}/{키}  본문 JSON
  - 일부 수정:     PATCH /reports/{종류}/{키}  본문 JSON 객체 (null이면 그 필드 삭제)
  - 읽기:          GET /reports/{종류}/{키}
  - 목록:          GET /reports/{종류}?limit=20&data=1
  - 삭제:          DELETE /reports/{종류}/{키}
주식 리포트는 종류 stock, 키는 한국 날짜 YYYY-MM-DD 로 쓴다.
내용 형식은 자유. 다만 title(제목)은 꼭 넣고, 긴 설명은 마크다운 문자열로, 종목 같은 목록은 객체 배열로 넣으면 보기 좋게 나온다.
```

## 저장하는 통계

날짜별 합계만 저장합니다 (`daily_stats`): 페이지 조회수, 하루 방문자 수, 작품 카드·바깥 링크 클릭수, 외부 유입 사이트.
방문자 수는 IP·브라우저·날짜를 섞은 해시로 세고(`daily_visitors`), 매일 새벽 4시에 지웁니다. 봇으로 보이는 요청은 세지 않습니다.

## 로컬

```bash
cd server
npm install
printf 'OWNER_EMAIL=owner@example.com\nDEV_EXPOSE_REVIEW_URL=1\n' > .dev.vars   # 로컬 전용: 응답에 확인 링크를 같이 줌
npm run db:migrate:local
npx wrangler dev          # http://127.0.0.1:8787/site/health  (메일은 .wrangler/tmp/email/ 에 파일로 저장)
node test/smoke.mjs       # 다른 터미널에서: 요청→허용→토큰→CRUD→통계→취소 전체 확인
```
