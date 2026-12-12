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
| `SITE_ADMIN_TOKEN` | 통계·리포트 API용 토큰. 긴 무작위 문자열 (예: `openssl rand -hex 32`) |

넣은 뒤 Actions → Deploy Server → Run workflow.

## API

비밀번호가 필요한 요청은 `Authorization: Bearer <SITE_ADMIN_TOKEN>` 또는 `X-API-Key: <SITE_ADMIN_TOKEN>` 헤더를 붙입니다.
설명서(OpenAPI): `https://api.ohsangplay.com/site/openapi.json` (비밀번호 없이 열림, 비밀번호 값은 들어 있지 않음)

| 메서드·경로 | 비밀번호 | 설명 |
|---|---|---|
| `GET /site/health` | | 상태 확인 |
| `GET /site/openapi.json` | | API 설명서 |
| `POST /site/hit` | | 페이지 조회·클릭 기록 (사이트의 `assets/site.js`가 보냄, ohsangplay.com과 그 서브도메인에서만 받음) |
| `GET /site/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` | ✔ | 기간 합계, 날짜별 조회·방문자·클릭, 페이지별 조회, 클릭 대상, 유입 사이트 (기본 최근 30일) |
| `GET /site/reports` | ✔ | 리포트 종류 목록 |
| `GET /site/reports/:kind` | ✔ | 목록 (최신 먼저). `limit`(기본 20), `before`(다음 페이지는 응답의 `next_before`), `prefix`(예: `2026-12`), `data=1`(내용까지) |
| `POST /site/reports/:kind` | ✔ | 새로 만들기, 키 자동 (`2026-12-12T13-25-03-ab12`) |
| `GET /site/reports/:kind/:key` | ✔ | 하나 읽기 |
| `PUT /site/reports/:kind/:key` | ✔ | 저장. 없으면 만들고(201) 있으면 통째로 덮어씀(200) |
| `PATCH /site/reports/:kind/:key` | ✔ | 일부 고치기. 최상위 필드만 합치고 `null`인 필드는 삭제 |
| `DELETE /site/reports/:kind/:key` | ✔ | 삭제 |

`kind`는 영문·숫자·`_.-` 64자, `key`는 영문·숫자·`_.:-` 128자까지, 내용은 JSON 1MB까지.
날짜(`2026-12-12`)나 주차(`2026-W50`)를 키로 쓰면 최신순으로 정렬됩니다.

```bash
T=<SITE_ADMIN_TOKEN>
curl -X PUT https://api.ohsangplay.com/site/reports/stock/2026-12-12 \
  -H "authorization: Bearer $T" -H "content-type: application/json" \
  -d '{"title":"12월 2주차","items":[{"ticker":"005930","close":71000}]}'
curl -X PATCH https://api.ohsangplay.com/site/reports/stock/2026-12-12 \
  -H "x-api-key: $T" -d '{"summary":"반도체 강세"}'
curl -H "x-api-key: $T" "https://api.ohsangplay.com/site/reports/stock?prefix=2026-12&data=1"
curl -X DELETE -H "x-api-key: $T" https://api.ohsangplay.com/site/reports/stock/2026-12-12
```

## 다른 AI 에이전트에 붙이기

1. 에이전트 설정의 비밀값(환경 변수·시크릿 칸)에 `SITE_ADMIN_TOKEN`과 **같은 값**을 넣습니다. GitHub Secrets는 다시 읽을 수 없으니 값을 따로 보관해 두세요.
2. 도구를 OpenAPI로 연결하는 에이전트(예: GPT의 Actions)라면 `https://api.ohsangplay.com/site/openapi.json`을 불러오고 인증을 API Key(헤더 `X-API-Key`) 또는 Bearer로 설정합니다.
3. 명령어·코드를 실행하는 에이전트라면 아래 안내문을 그대로 붙여 넣습니다.

```text
리포트는 https://api.ohsangplay.com/site/reports 에 JSON으로 저장한다.
모든 요청에 헤더 X-API-Key: $SITE_ADMIN_TOKEN 을 붙인다 (값은 환경 변수에서 읽고 출력하지 않는다).
- 저장/덮어쓰기: PUT /site/reports/{종류}/{키}  본문 JSON
- 일부 수정:     PATCH /site/reports/{종류}/{키}  본문 JSON 객체 (null이면 그 필드 삭제)
- 읽기:          GET /site/reports/{종류}/{키}
- 목록:          GET /site/reports/{종류}?limit=20&data=1
- 삭제:          DELETE /site/reports/{종류}/{키}
주식 리포트는 종류 stock, 키는 한국 날짜 YYYY-MM-DD 로 쓴다.
자세한 형식: https://api.ohsangplay.com/site/openapi.json
```

비밀번호를 바꾸려면 GitHub Secret `SITE_ADMIN_TOKEN`을 새 값으로 고치고 Deploy Server를 다시 실행한 뒤, 에이전트 쪽 값도 바꿉니다.

## 저장하는 통계

날짜별 합계만 저장합니다 (`daily_stats`): 페이지 조회수, 하루 방문자 수, 작품 카드·바깥 링크 클릭수, 외부 유입 사이트.
방문자 수는 IP·브라우저·날짜를 섞은 해시로 세고(`daily_visitors`), 매일 새벽 4시에 지웁니다. 봇으로 보이는 요청은 세지 않습니다.

## 로컬

```bash
cd server
npm install
echo 'ADMIN_TOKEN=dev-token' > .dev.vars
npm run db:migrate:local
npx wrangler dev          # http://127.0.0.1:8787/site/health
node test/smoke.mjs       # 다른 터미널에서
```
