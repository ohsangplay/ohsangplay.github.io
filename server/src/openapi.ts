/** AI 에이전트·도구가 읽고 쓸 수 있도록 리포트 API와 메일 승인 인증을 설명하는 OpenAPI 문서 */
export function openapi(origin: string) {
  const kind = { name: "kind", in: "path", required: true, description: "리포트 종류. 영문·숫자·_.- 64자까지 (예: stock, weekly-news)", schema: { type: "string", pattern: "^[A-Za-z0-9_.-]{1,64}$" } };
  const key = { name: "key", in: "path", required: true, description: "리포트 키. 영문·숫자·_.:- 128자까지. 날짜(2026-12-12)·주차(2026-W50)를 쓰면 최신순으로 정렬됨", schema: { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,128}$" } };
  const report = {
    type: "object",
    properties: {
      kind: { type: "string" },
      key: { type: "string" },
      data: { description: "저장한 JSON 그대로" },
      created_at: { type: "string", format: "date-time" },
      updated_at: { type: "string", format: "date-time" },
    },
  };
  const anyJson = { required: true, content: { "application/json": { schema: { description: "저장할 JSON (1MB까지). 객체 권장" } } } };
  const ok = (description: string, schema: object = report) => ({ description, content: { "application/json": { schema } } });
  const errors = {
    "400": { description: "형식 오류" },
    "401": { description: "토큰이 없거나 만료·취소됨. /auth/request 부터 다시" },
    "403": { description: "토큰에 그 권한(scope)이 없음" },
    "404": { description: "리포트 없음" },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "오상플레이 리포트 저장소",
      version: "1.0.0",
      description:
        "주식 리포트 등 리포트 데이터를 JSON으로 저장·조회·수정·삭제하는 API.\n\n" +
        "인증 순서 (비밀번호 없음, 주인의 메일 승인):\n" +
        "1) POST /auth/request {agent, scopes, days} → request_id, poll_secret, user_code 를 받는다. user_code를 사용자에게 보여 준다.\n" +
        "2) 주인에게 확인 메일이 간다. 주인이 메일 링크에서 user_code를 확인하고 허용한다 (15분 안).\n" +
        "3) POST /auth/token {request_id, poll_secret} 를 5초마다 호출한다. 202=기다리는 중, 200=access_token 발급(한 번만), 403=거절, 410=만료.\n" +
        "4) 이후 모든 요청에 'Authorization: Bearer <access_token>' 또는 'X-API-Key: <access_token>' 헤더를 붙인다. 401이면 1)부터 다시.\n\n" +
        "같은 kind 안에서 key는 하나만 있고, 같은 key로 PUT하면 덮어쓴다.",
    },
    servers: [{ url: `${origin}/site` }],
    security: [{ bearer: [] }, { apiKey: [] }],
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer" },
        apiKey: { type: "apiKey", in: "header", name: "X-API-Key" },
      },
    },
    paths: {
      "/auth/request": {
        post: {
          operationId: "requestAccess",
          summary: "권한 요청. 주인 메일로 확인 링크가 간다 (토큰 불필요)",
          security: [],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["agent"], properties: {
            agent: { type: "string", maxLength: 40, description: "에이전트 이름 (메일에 보임)" },
            scopes: { type: "array", items: { type: "string", enum: ["reports", "stats"] }, default: ["reports"], description: "reports=리포트 CRUD, stats=방문 통계 보기" },
            days: { type: "integer", minimum: 1, maximum: 90, default: 30, description: "허용되면 토큰 유효 기간(일)" },
          } } } } },
          responses: {
            "202": ok("메일 발송됨. 사용자에게 user_code를 보여 주고 /auth/token 으로 결과를 확인", { type: "object", properties: {
              request_id: { type: "string" }, poll_secret: { type: "string" }, user_code: { type: "string" }, expires_in: { type: "integer" }, interval: { type: "integer" },
            } }),
            "429": { description: "요청이 너무 많음" },
          },
        },
      },
      "/auth/token": {
        post: {
          operationId: "pollToken",
          summary: "허용 여부 확인·토큰 받기 (interval초마다 호출)",
          security: [],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["request_id", "poll_secret"], properties: {
            request_id: { type: "string" }, poll_secret: { type: "string" },
          } } } } },
          responses: {
            "200": ok("허용됨. access_token은 이번 한 번만 보여 줌", { type: "object", properties: {
              status: { type: "string", enum: ["approved"] }, access_token: { type: "string" }, token_type: { type: "string" },
              scopes: { type: "array", items: { type: "string" } }, expires_at: { type: "string", format: "date-time" },
            } }),
            "202": { description: "아직 허용 전 (status: pending)" },
            "403": { description: "주인이 거절" },
            "409": { description: "이미 받아 감" },
            "410": { description: "만료됨. 다시 요청" },
          },
        },
      },
      "/auth/me": {
        get: { operationId: "whoAmI", summary: "내 토큰 정보 (이름, 권한, 만료)", responses: { "200": { description: "토큰 정보" }, "401": errors["401"] } },
        delete: { operationId: "revokeSelf", summary: "내 토큰 스스로 취소", responses: { "200": { description: "취소됨" }, "401": errors["401"] } },
      },
      "/reports": {
        get: {
          operationId: "listKinds",
          summary: "리포트 종류 목록 (종류별 개수, 마지막 수정 시각)",
          responses: { "200": ok("종류 목록", { type: "object", properties: { kinds: { type: "array", items: { type: "object", properties: { kind: { type: "string" }, count: { type: "integer" }, updated_at: { type: "string" } } } } } }), "401": errors["401"] },
        },
      },
      "/reports/{kind}": {
        parameters: [kind],
        get: {
          operationId: "listReports",
          summary: "한 종류의 리포트 목록 (key 내림차순 = 최신 먼저)",
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", default: 20, maximum: 500 }, description: "data=1이면 최대 50" },
            { name: "before", in: "query", schema: { type: "string" }, description: "이 key보다 앞(작은) 것만. 다음 페이지는 응답의 next_before를 넣는다" },
            { name: "prefix", in: "query", schema: { type: "string" }, description: "key가 이 문자열로 시작하는 것만 (예: 2026-12)" },
            { name: "data", in: "query", schema: { type: "string", enum: ["1"] }, description: "1이면 각 항목에 data까지 포함" },
          ],
          responses: { "200": ok("목록", { type: "object", properties: { kind: { type: "string" }, items: { type: "array", items: report }, next_before: { type: ["string", "null"] } } }), ...errors },
        },
        post: {
          operationId: "createReport",
          summary: "새 리포트 만들기 (key 자동 생성: 한국 시간 2026-12-12T13-25-03-ab12 형식)",
          requestBody: anyJson,
          responses: { "201": ok("만든 리포트"), ...errors },
        },
      },
      "/reports/{kind}/{key}": {
        parameters: [kind, key],
        get: { operationId: "getReport", summary: "리포트 하나 읽기", responses: { "200": ok("리포트"), ...errors } },
        put: {
          operationId: "putReport",
          summary: "리포트 저장. 없으면 만들고(201) 있으면 통째로 덮어씀(200)",
          requestBody: anyJson,
          responses: { "200": ok("덮어씀"), "201": ok("새로 만듦"), ...errors },
        },
        patch: {
          operationId: "patchReport",
          summary: "리포트 일부 고치기. 본문 객체의 최상위 필드만 기존 객체에 합치고, 값이 null인 필드는 삭제",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": ok("고친 결과"), ...errors },
        },
        delete: { operationId: "deleteReport", summary: "리포트 삭제", responses: { "200": { description: "삭제됨" }, ...errors } },
      },
    },
  };
}
