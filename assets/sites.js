/*
 * 오상플레이 사이트/게임 목록
 * ------------------------------------------------------------
 * index.html의 "만든 것들" 영역은 이 배열로 자동 생성됩니다.
 * 새 사이트를 만들면 아래에 항목 하나만 추가하세요.
 *
 *   name        : 표시 이름 (필수)
 *   description : 한두 문장 소개. 광고 심사에 글 콘텐츠로 도움이 됩니다.
 *   url         : 이동할 주소. 비워 두면 "준비 중"으로 표시되고 링크가 걸리지 않습니다.
 *   icon        : 아이콘 이미지 경로 (assets/icons/ 아래 권장, 정사각형 PNG/SVG/WebP).
 *                 비워 두면 emoji 또는 이름 첫 글자로 대신 표시합니다.
 *   emoji       : 아이콘 이미지가 없을 때 쓸 이모지 (선택)
 *   tags        : 짧은 태그 목록 (선택)
 *   platforms   : "web", "android", "ios", "windows" 중 해당하는 것 (선택)
 *   category    : "game"(게임) 또는 "util"(유틸). 홈에서 이 기준으로 나눠 보여 줍니다. 비우면 게임.
 *   page        : ohsangplay.com 안의 게임 소개 페이지 경로 (선택). 있으면 카드가 이 페이지로 연결됩니다.
 *   hidden      : true 로 두면 목록에 표시하지 않습니다 (선택)
 */
window.OHSANG_SITES = [
  {
    name: "상어집사",
    category: "game",
    description: "친수공원에 놀러 온 작은 아기 상어의 집사가 되어 먹이와 운동, 애정으로 돌보는 도트 육성 게임입니다. 상어를 얼마나 크게 키웠는지 몸길이로 겨룹니다.",
    url: "https://shark-keeper.ohsangplay.com/",
    page: "games/shark-keeper.html",
    icon: "assets/icons/sharkkeeper.png",
    tags: ["육성", "도트"],
    platforms: ["android", "ios"]
  },
  {
    name: "4S 챌린지 - 숫자야구",
    category: "game",
    description: "숨겨진 숫자 네 자리를 스트라이크와 볼 힌트로 추리하는 숫자야구 게임입니다.",
    url: "https://4s-challenge.ohsangplay.com/",
    page: "games/4s-challenge.html",
    icon: "assets/icons/fourschallenge.png",
    tags: ["퍼즐", "추리"],
    platforms: ["web", "android", "ios"]
  },
  {
    name: "오늘도 야추",
    category: "game",
    description: "주사위 다섯 개로 족보를 완성하는 주사위 게임입니다. 구글 계정으로 로그인해 기록을 이어갈 수 있습니다.",
    url: "https://yahchoo.ohsangplay.com/",
    page: "games/yahchoo.html",
    icon: "assets/icons/yahchoo.png",
    tags: ["주사위", "보드게임"],
    platforms: ["web", "android", "ios"]
  },
  {
    name: "오늘도 당구",
    category: "game",
    description: "4구·3구·포켓볼(8볼)을 혼자, 한 기기에서 둘이, 또는 온라인으로 치는 웹 당구 게임입니다. 당점·두께·힘에 따라 수구가 한 번 튕긴 뒤까지 경로를 보여 주는 안내선이 있습니다.",
    url: "https://danggu.ohsangplay.com/",
    page: "games/danggu.html",
    icon: "assets/icons/danggu.svg",
    tags: ["당구", "스포츠"],
    platforms: ["web", "android", "ios"]
  },
  {
    name: "오늘도 빙고",
    category: "game",
    description: "친구들과 방 코드 하나로 모여 하는 온라인 빙고입니다. 숫자빙고와 주제빙고, 3×3부터 9×9까지 판 크기를 고르고, 숫자를 직접 부르거나 대포로 뽑습니다.",
    url: "https://today-bingo.ohsangplay.com/",
    page: "games/today-bingo.html",
    icon: "assets/icons/today-bingo.svg",
    tags: ["빙고", "파티"],
    platforms: ["web"]
  },
  {
    name: "틈틈이 큐브",
    category: "game",
    description: "손가락으로 밀어서 돌리는 3D 큐브 퍼즐입니다. 초보자 7단계 튜토리얼과 힌트로 처음이어도 맞출 수 있고, 2×2부터 5×5까지 고르거나 매일 같은 큐브로 랭킹에 도전합니다.",
    url: "https://every-cube.ohsangplay.com/",
    page: "games/everytime-cube.html",
    icon: "assets/icons/everytime-cube.png",
    tags: ["퍼즐", "큐브"],
    platforms: ["android", "ios"]
  },
  {
    name: "한지붕 메모",
    category: "util",
    description: "한지붕 시리즈. 초대코드 하나로 가족과 함께 쓰는 공유 메모장입니다. 글 메모와 체크리스트를 여럿이 동시에 고쳐도 안전하게 합쳐 저장합니다.",
    url: "https://api.ohsangplay.com/onehouse/memo/",
    page: "games/onehouse-memo.html",
    icon: "assets/icons/onehouse-memo.png",
    tags: ["한지붕 시리즈", "공유 메모"],
    platforms: ["android", "ios"]
  },
  {
    name: "한지붕 가계부",
    category: "util",
    description: "한지붕 시리즈. 초대코드 하나로 가족과 함께 쓰는 공유 가계부입니다. 달력과 카테고리 필터로 한 달 지출을 한눈에 볼 수 있습니다.",
    url: "https://api.ohsangplay.com/onehouse/budget/",
    page: "games/onehouse-budget.html",
    icon: "assets/icons/onehouse-budget.png",
    tags: ["한지붕 시리즈", "공유 가계부"],
    platforms: ["android", "ios"]
  },
  {
    name: "딩동메모",
    category: "util",
    description: "바탕화면에 붙여 두는 메모에 시간을 정해 두면, 그 시간에 화면 오른쪽 아래에 메신저처럼 ‘딩동’ 알림이 뜨는 Windows 메모 프로그램입니다. 메모는 내 PC에만 저장됩니다.",
    url: "https://osp-sticky-memo.github.io/",
    page: "games/dingdong-memo.html",
    icon: "assets/icons/dingdong.png",
    tags: ["메모", "알림"],
    platforms: ["windows"]
  },
  {
    name: "하루 한돈",
    category: "util",
    description: "하루 한 번 금고를 열면 금 1돈이 골드바에 더해지고, 오늘의 재물운 덕담을 받는 행운 앱입니다. 10돈이 모이면 1냥 축하와 함께 금고가 업그레이드됩니다.",
    url: "https://haru-handon.ohsangplay.com/",
    page: "games/haru-handon.html",
    icon: "assets/icons/haru-handon.png",
    tags: ["행운", "출석"],
    platforms: ["android", "ios"]
  },
  {
    name: "천 마리 학",
    category: "util",
    description: "소원을 적은 유리통에 매일 받는 색종이로 종이학을 접어 천 마리를 모으는 앱입니다. 점선을 따라 끌어서 한 마리씩 직접 접습니다.",
    url: "https://thousand-paper-cranes.ohsangplay.com/",
    page: "games/thousand-cranes.html",
    icon: "assets/icons/thousand-cranes.png",
    tags: ["종이학", "소원"],
    platforms: ["android", "ios"]
  },
  {
    name: "펼쳐 뽑기",
    category: "util",
    description: "폴더블 폰을 접었다 펴면 랜덤 숫자가 짠 하고 나오는 앱입니다. 중복 제외로 끝까지 뽑을 수 있어 벌칙, 발표 순서, 자리 정하기에 좋습니다. 폴더블 폰 전용.",
    url: "https://foldable.ohsangplay.com/pick/",
    page: "games/foldpick.html",
    icon: "assets/icons/foldpick.png",
    tags: ["랜덤", "폴더블 전용"],
    platforms: ["android"]
  },
  {
    name: "마법의 폴더폰",
    category: "util",
    description: "마음속으로 묻고 폴더블 폰을 펼치면 옛날 폴더폰 화면에 대답이 한 글자씩 찍히고 목소리로 읽어 주는 재미용 앱입니다. 폴더블 폰 전용.",
    url: "https://foldable.ohsangplay.com/magic/",
    page: "games/foldmagic.html",
    icon: "assets/icons/foldmagic.png",
    tags: ["재미", "폴더블 전용"],
    platforms: ["android"]
  }
];
