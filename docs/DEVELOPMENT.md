# 개발 문서 — 세탁물 수거 요청 시스템

다른 컴퓨터에서 이어서 개발할 때 이 문서부터 읽으세요.
웹(`cleantopia-pickup-web`)과 앱(`cleantopia-pickup-app`) 공통 문서입니다.

> ⚠️ 이 저장소는 **public** 입니다. 비밀번호, 점주 아이디, service_role/secret 키, 암호화 키, 실제 고객 데이터는
> 저장소·이슈·커밋 메시지 어디에도 넣지 마세요. (Supabase 프로젝트 ID 와 publishable 키는 공개용이라 괜찮습니다.)

---

## 1. 구성

| 구성요소 | 위치 | 역할 |
|---|---|---|
| 고객용 웹 | `biny0715/cleantopia-pickup-web` (public) → GitHub Pages | 수거 요청 입력 화면. 정적 파일만. |
| 점주용 앱 | `biny0715/cleantopia-pickup-app` (private) | Expo(Android). 요청 목록/상태 변경/푸시 수신. |
| DB / 인증 | Supabase (무료 플랜) | Postgres + Auth + RLS |
| 서버 로직 | Supabase Edge Functions (이 저장소 `supabase/functions/` 예정) | 접수 처리, 공동현관 비밀번호 암호화, 푸시 발송 |

```
고객 브라우저 ──(publishable 키)──▶ Supabase Data API : 지점 정보 조회만 가능
      │
      └──▶ Edge Function (service_role 키는 Supabase 환경변수에만) ──▶ pickup_requests INSERT, 푸시 발송
점주 앱 ──(로그인)──▶ Supabase : 소속 지점 요청 조회, 상태·배달 정보·메모 칸만 변경 가능
```

### 왜 이렇게 했나
- **GitHub Pages 는 서버 코드를 못 돌린다.** service_role 키나 암호화 키를 웹 JS 에 넣으면 누구나 볼 수 있다
  → 비밀이 필요한 처리는 전부 Edge Function 으로.
- **GitHub Pro 미사용** → Pages 를 쓰려면 웹 저장소는 public 이어야 함. 그래서 코드에 비밀값이 없어야 함.
- **Supabase 리전은 서울(ap-northeast-2).** 고객 개인정보가 국외에 저장되면 개인정보 처리방침에 국외 이전 고지가 필요해서.
  (리전은 생성 후 변경 불가 — 처음에 싱가포르로 잘못 만들어 삭제 후 재생성함)
- **요청 상태 흐름**: 수거 요청 → 수거 예약 → 수거 완료 → 세탁 중 → 세탁 완료 → 배달 예정 → 배달 완료 / 취소
  (DB enum `requested, scheduled, picked_up, washing, washed, delivery_scheduled, delivered, canceled`, 정렬도 이 순서)
- **개인정보 보관기간: 배달 완료/취소 후 1년** 후 자동 삭제 (pg_cron). 고객 동의 문구·처리방침도 같은 기준.
- **공동현관 비밀번호**는 AES-GCM 암호화 값만 저장하고, 배달 완료/취소 시 트리거가 즉시 삭제 (배달 때도 필요해서 그때까지 보관).

---

## 2. Supabase 프로젝트

| 항목 | 값 |
|---|---|
| 프로젝트 이름 | `cleantopia` (Organization: `cleantopia-pickup`, FREE) |
| Project ID | `oxzdevufwrspjlwsqeea` |
| Project URL | `https://oxzdevufwrspjlwsqeea.supabase.co` |
| 리전 | `ap-northeast-2` (Seoul) |
| publishable 키 | `sb_publishable_hBeMuEyLX0sdg2WNHe13dw_RVC2PHVa` (공개용) |
| secret / service_role 키, DB 비밀번호 | **저장소에 없음.** Supabase 대시보드에서만 확인/입력 |

### 처음부터 다시 만들 때 (DB 복구 절차)
1. New project — Region 은 드롭다운 아래 **"Need a specific region?"** 을 눌러 **Northeast Asia (Seoul)** 선택
   - Data access: *Enable Data API*, *Grant API access to new tables automatically*, *Enable RLS on new tables automatically* 모두 체크
     (스키마가 기본 테이블 권한이 있다는 전제로 작성됨)
2. SQL Editor 에서 [`supabase/schema.sql`](../supabase/schema.sql) 전체 실행
   (`supabase/migrations/` 는 기존 DB 를 고칠 때 쓴 기록. 새 DB 는 schema.sql 에 이미 반영되어 있어 실행 불필요)
3. SQL Editor 에서 [`supabase/seed.sql`](../supabase/seed.sql) 실행 (지점 정보)
4. Database → Extensions 에서 `pg_cron` 켜고 실행:
   ```sql
   select cron.schedule('purge-pickups', '0 4 * * *', 'select public.purge_old_pickup_requests()');
   ```
5. Authentication → Sign In / Providers 에서 **Allow new users to sign up 끄기**, 점주 계정 다시 생성(실제 이메일, Auto Confirm) + `store_members` 연결 (schema.sql 맨 아래 주석의 SQL, 이메일만 바꿔서)
6. 새 Project URL / publishable 키로 이 문서, keep-alive 워크플로, 웹/앱 설정 갱신

### 정상 동작 확인 (publishable 키로)
```bash
U=https://oxzdevufwrspjlwsqeea.supabase.co/rest/v1
K=sb_publishable_hBeMuEyLX0sdg2WNHe13dw_RVC2PHVa
curl -s "$U/stores?select=*" -H "apikey: $K"            # 지점 목록이 보여야 함
curl -s "$U/pickup_requests?select=*" -H "apikey: $K"   # [] 여야 함 (RLS)
curl -s -X POST "$U/pickup_requests" -H "apikey: $K" -H "Content-Type: application/json" -d '{}'  # permission denied 여야 함
```

---

## 3. 무료 플랜 대비

- **7일 미사용 시 프로젝트 일시정지** → [`.github/workflows/supabase-keepalive.yml`](../.github/workflows/supabase-keepalive.yml)
  가 3일마다 DB 조회. 실패하면 GitHub 가 메일로 알림 → Supabase 대시보드에서 Restore.
  - GitHub 는 60일간 저장소 활동이 없으면 예약 워크플로를 끈다. 워크플로가 매번 스스로 enable API 를 호출하지만,
    효과가 확인된 건 아니므로 **2027-02 초에 Actions 탭에서 여전히 켜져 있는지 확인**할 것.
  - 수동 실행: Actions 탭 → Supabase keep-alive → Run workflow (또는 `gh workflow run supabase-keepalive.yml`)
- **자동 백업 없음** → 스키마/지점 정보는 이 저장소에 있음. 수거 요청 데이터는 점주 앱의 CSV 내려받기로 보관 (예정).
- 용량: 요청 1건 ≈ 1KB. 하루 100건이어도 1년 ≈ 37MB (한도 500MB).

---

## 4. 새 컴퓨터에서 개발 환경 준비

1. 설치: Git, [GitHub CLI](https://cli.github.com/), Node.js LTS (웹/앱 개발용), VS Code
2. GitHub 로그인 (**biny0715** 계정)
   ```bash
   gh auth login --hostname github.com --git-protocol https --web
   ```
   - 브라우저가 다른 계정으로 로그인돼 있으면 엉뚱한 계정이 승인됨 →
     시크릿 창에서 https://github.com/login/device 에 biny0715 로 로그인 후 코드 입력.
   - 여러 계정을 쓰는 PC 라면 작업 전 `gh auth switch -u biny0715`, 확인은 `gh auth status`.
3. 저장소 받기 + 커밋 작성자 설정 (개인 이메일 대신 GitHub noreply 이메일)
   ```bash
   mkdir -p ~/projects/cleantopia && cd ~/projects/cleantopia
   gh repo clone biny0715/cleantopia-pickup-web
   gh repo clone biny0715/cleantopia-pickup-app
   for r in cleantopia-pickup-web cleantopia-pickup-app; do
     git -C $r config user.name biny0715
     git -C $r config user.email 73833932+biny0715@users.noreply.github.com
   done
   ```
4. 비밀값(service_role 키 등)이 필요해지면 각 저장소의 `.env` 에 넣는다. `.env` 는 `.gitignore` 로 커밋되지 않음.
   다른 PC 로는 저장소가 아닌 안전한 경로(비밀번호 관리자 등)로 옮길 것.

### Edge Function 배포 (Supabase CLI)
Windows PowerShell 에서는 `npx` 대신 **`npx.cmd`** (실행 정책 오류 회피). 운영 서버를 바꾸는 명령은 확인 질문에 Yes.
```powershell
npx.cmd supabase login                     # 최초 1회, 브라우저 승인
cd <...>\cleantopia-pickup-web             # supabase/config.toml 이 있는 곳에서 실행
npx.cmd supabase functions deploy submit-pickup --remote=oxzdevufwrspjlwsqeea
```
- `supabase/config.toml` 의 `verify_jwt = false` 로 고객(비로그인) 호출 허용. 함수 안에서 검증함.
- 함수는 `SUPABASE_SECRET_KEYS`(기본 제공)의 `default` 키를 사용. 따로 넣을 필요 없음.
- 암호화 키 교체/재설정 (키를 화면에 표시하지 않음, 기록해 둘 필요 없음):
  ```powershell
  $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $k = [Convert]::ToBase64String($b)
  npx.cmd supabase secrets set --remote=oxzdevufwrspjlwsqeea "DOOR_CODE_KEY=$k"
  Remove-Variable b, k
  ```
  키를 바꾸면 처리 중인 요청의 기존 공동현관 비밀번호는 복호화 불가 (배달 완료 시 어차피 삭제되는 값).

---

## 5. 진행 상황

- [x] GitHub 저장소 2개 생성 (web public / app private)
- [x] Supabase 서울 프로젝트 생성, 스키마 실행, RLS 동작 확인
- [x] pg_cron 1년 경과 데이터 자동 삭제 등록
- [x] keep-alive 워크플로 (수동 실행으로 동작 확인)
- [x] 지점 등록: 청주복대영조점 (`cheongju-bokdae-youngjo`) — publishable 키로 조회 확인
- [x] 점주 계정 생성 + `store_members` 연결 (청주복대영조점 owner 1명, 확인 완료)
  - 결정: 가짜 도메인(`아이디@pickup.example.com`) 대신 **점주의 실제 이메일**로 계정 생성 → 비밀번호 분실 시 메일로 재설정 가능.
    따라서 앱 로그인은 **이메일 + 비밀번호**. (점주 이메일은 개인정보라 저장소에 기록하지 않음)
- [x] Edge Function `submit-pickup`: 수거 요청 접수 — 배포 및 테스트 완료 (검증 오류/스팸 함정/CORS/정상 접수)
  - 입력 검증, 공동현관 비밀번호 AES-GCM 암호화(키 `DOOR_CODE_KEY` 는 Supabase secret), secret 키로 INSERT
  - 호출: `POST https://oxzdevufwrspjlwsqeea.supabase.co/functions/v1/submit-pickup`
    body `{store_slug, customer_name, customer_phone, address, item_count, door_code?, note?, privacy_agreed: true, website: ""}`
    (`website` 는 화면에 숨긴 스팸 함정 칸 — 비어 있어야 저장됨). 성공 201 `{ok:true}`, 실패 4xx/5xx `{error:"한국어 메시지"}`
- [x] `submit-pickup` 에 점주 앱 Expo 푸시 발송 추가 (배포 완료), 하나라도 접수되면 `notified_at` 기록, `DeviceNotRegistered` 토큰 삭제
  - [ ] (선택) `notified_at` 이 null 인 요청 재발송
  - **푸시 내용에 고객 이름·주소·전화번호를 넣지 말 것** ("새 수거 요청이 접수되었습니다" 정도). 푸시는 Expo/Google 서버를
    거치므로 개인정보를 넣으면 처리방침에 위탁·국외이전 고지가 추가로 필요해짐.
- [x] 고객의 삭제 요구 처리: 점주가 소속 지점 요청을 삭제할 수 있는 RLS 정책 `requests_member_delete` (schema.sql) + 앱 '요청 삭제'
- [x] Edge Function `reveal-door-code`: 점주가 공동현관 비밀번호 보기
  - 점주 로그인 토큰으로 조회 → RLS 가 소속 지점 확인. `DOOR_CODE_KEY` 로 복호화. (배포: `functions deploy reveal-door-code`)
- [x] 고객용 웹 화면 (`index.html`, `app.js`, `style.css`, `privacy.html`, `404.html` — 빌드 도구 없음)
  - 첫 화면: 지점명 + 버튼 3개(지점 안내 / 전화 하기 / 수거 요청) + 요금 안내. 수거 요청은 `#request` 화면(뒤로가기 동작)
  - 주소 입력: 카카오(다음) 우편번호 서비스(무료, 키 없음) + 상세주소. 스크립트 실패 시 직접 입력으로 전환
    스크립트는 반드시 `t1.kakaocdn.net` 에서 로드 (`t1.daumcdn.net` 은 2027년부터 종료 — kakao-postcode/kakao-postcode-QnA#1562)
  - 개인정보 수집·이용 동의(목적/항목/보유 1년/거부권/위탁) + 처리방침 페이지 `privacy.html?store={slug}`
  - `/{slug}` 경로: Pages 에 없는 경로 → `404.html` 이 `?store={slug}` 로 보내고 `app.js` 가 주소창을 `/{slug}` 로 복원
  - 요금/결제 안내 문구는 코드가 아닌 DB `stores.fee_notice`, `stores.payment_notice` 에서 관리 (Table Editor 에서 수정, 비우면 숨김)
    가격 정보는 저장소에 적지 않는다.
  - 로컬 미리보기: 저장소 폴더에서 `python -m http.server 8000` → http://127.0.0.1:8000/?store=cheongju-bokdae-youngjo
- [x] GitHub Pages 활성화 (main 브랜치 루트) — https://biny0715.github.io/cleantopia-pickup-web/cheongju-bokdae-youngjo
- [x] 지점 QR 코드 (사용자가 직접 제작, 링크 = 위 Pages 주소)
  - **저장소 이름·GitHub 계정 이름을 바꾸면 QR 이 깨진다.** 바꾸지 말 것.
- [x] 점주 앱 1차 (Expo SDK 58, Expo Router, `cleantopia-pickup-app`)
  - 로그인(이메일+비밀번호), 메인(위: '수거 요청' 카드만 / 아래: 전체 목록 표, 칼럼 눌러 정렬, 당겨서 새로고침), 상세(전화·문자·네이버지도, 상태 변경,
    공동현관 비밀번호 보기, 삭제), 엑셀(CSV) 내보내기(공동현관 비밀번호 제외, 수식 실행 방지, 임시파일 즉시 삭제)
  - 개발 실행: `npm install` → `npx expo start` (Windows PowerShell 은 `npx.cmd`) → 폰의 Expo Go 앱으로 QR 스캔
  - 검증: `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform android`
- [x] 점주 앱 2차: 푸시 알림 코드 (`src/lib/push.ts`) — 로그인 시 권한 요청 + 토큰을 `push_tokens` 에 저장, 알림 누르면 상세로 이동,
      로그아웃 시 토큰 삭제. Android 채널 id `pickup` (submit-pickup 의 channelId 와 동일해야 함)
  - Expo 프로젝트: `@biny0715/cleantopia-pickup-app` (projectId 는 app.json `extra.eas.projectId`)
  - Firebase 프로젝트 `cleantopia-pickup`, Android 앱 `com.biny0715.cleantopiapickup`. `google-services.json` 은 저장소에 커밋(공개 식별자).
  - **FCM V1 서비스 계정 키(비밀)** 는 저장소에 두지 않고 expo.dev → Credentials → Android → FCM V1 service account key 에만 업로드.
    잃어버리면 Firebase → 프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성 후 다시 업로드.
  - Expo Go(안드로이드)에서는 원격 푸시가 안 됨 → APK 로 테스트
  - 알림을 눌러 앱이 열릴 때 빈 화면 문제: 로그인 확인 전에 상세로 이동해서 생김.
    → `_layout.tsx` 는 내비게이터를 항상 렌더링하고 시작 화면(splash)을 로그인 확인까지 유지,
      `push.ts` 는 목록 화면이 뜬 뒤(`setListMounted`)에 상세로 이동
- [x] 점주 앱 3차 (DB: `supabase/migrations/20261208_delivery_memo.sql` 실행 완료)
  - 상세: '배달 형태' 점포 방문 / 배달(기본) → 대면·문 앞·기타 → 배달 시간(선택, 날짜+오전/오후 시:분). 바꾸는 즉시 저장
  - 상세: 메모 (입력을 멈추면 자동 저장, 저장 버튼 없음)
  - 메인 위쪽 탭: 수거 요청 / 수거 예약 / 배달 예정. 배달 시간 빠른 순, 시간 미정이 맨 앞
  - (DB: `supabase/migrations/20261208_pickup_method.sql`) 상세: '배달 형태' → **'배달 방법'** 으로 이름 변경, **'수거 방법'** 추가.
    수거 방법은 상태가 '수거 예약', 배달 방법은 '배달 예정' 일 때만 보인다. 수거 방법은 바로 대면·문 앞·기타.
    방법을 고르면 시간(선택) 아래에 **고객 안내 문자 보내기** — 문자 앱이 받는 사람·내용이 채워진 채로 열림(보내기는 점주가 직접).
    문구는 `src/lib/pickup.ts` 의 `customerSms` ("OOO님, 크린토피아 OO점입니다. / 12월 9일(수) 오후 3시에 문 앞으로 세탁물이 배달될 예정입니다. / 감사합니다.")
    메인 '수거 예약' 탭은 수거 시간 순.
  - 메인·상세 화면 위 **글자 크기 − / +** (100~160%, 5단계). 고른 값은 기기에 저장.
    스타일은 `src/lib/zoom.ts` 의 `zoomStyles((z) => ({ fontSize: z(16) }))` 로 만들고 컴포넌트 안에서 훅으로 호출.
    새 화면/컴포넌트를 만들 때도 크기 숫자는 `z()` 로 감쌀 것. 공통 스타일은 `useUi()`.
  - 앱 아이콘: Google Material Symbols `dry_cleaning` (Apache 2.0), 파란 바탕(#1a6fd1)에 흰색.
    `assets/` 의 icon / android-icon-* / splash-icon / favicon PNG. 크린토피아 상표·로고는 쓰지 않음.
- [ ] 점주 앱 배포: APK 빌드 (Expo 클라우드, 앱 서명 키는 Expo 서버에 보관) → 점주(안드로이드) 폰에 직접 설치. Play 스토어 등록은 하지 않음
  ```powershell
  cd <...>\cleantopia-pickup-app
  npx.cmd eas-cli@latest build --platform android --profile preview   # 완료되면 설치 링크/QR 이 나옴
  ```
  - [ ] 실제 폰에서 알림 수신 테스트
- [x] 카톡·문자 링크 미리보기 (Open Graph): `cheongju-bokdae-youngjo/index.html` + `og.png` (1200×630)
  - `/{slug}` 는 원래 404.html 이 처리하는데 미리보기 수집기는 404 응답을 무시한다 → 지점마다 실제 폴더(200)를 두고 og 태그를 넣었다. 사람은 바로 `?store=` 로 이동.
  - **지점을 추가하면** 같은 폴더를 하나 더 만든다 (index.html 의 지점명/주소 2곳 수정, og.png 새로 생성, manifest.webmanifest 의 name 수정).
  - 카톡은 미리보기를 캐시한다. 바꾼 뒤 안 바뀌면 Kakao Developers 의 '공유 디버거'에서 해당 URL 캐시 초기화.
- [x] 고객 웹 '홈 화면에 추가' 버튼 (첫 화면 요금 안내와 처리방침 사이, 휴대폰에서만 보임, 홈 화면에서 연 경우 숨김)
  - 안드로이드(Chrome·삼성 인터넷): `beforeinstallprompt` 로 설치 창. 안 되면 메뉴 안내. 카카오톡 안 브라우저는 `kakaotalk://web/openExternal` 로 기본 브라우저 열기
  - 아이폰: 웹이 직접 추가할 수 없어 공유 버튼 → '홈 화면에 추가' 안내 (앱 안 브라우저는 'Safari로 열기' 안내)
  - 파일: 지점별 `{slug}/manifest.webmanifest`(app.js 가 연결), `icons/`(앱 아이콘과 같은 그림), `sw.js`(설치 조건용, 캐시 안 함)
  - 홈 화면 이름: 안드로이드 `short_name`, 아이폰 index.html 의 `apple-mobile-web-app-title` = "크린토피아 수거"
- [x] 결제 방법 (DB: `supabase/migrations/20261209_payment_method.sql`)
  - 고객 웹: 수량 다음에 카드 / 현금 / 송금 (필수). `submit-pickup` 이 검사 후 `payment_method` 에 저장 → **함수 재배포 필요**
  - 점주 앱: 상세 '결제' 줄, CSV '결제 방법' 칸. 이전 요청은 빈 값.
  - 요청사항 안내 문구: "세탁물 종류, 고가 의류, 이염, 파손 유무 등"
  - 배포 순서: SQL 실행 → `npx.cmd supabase functions deploy submit-pickup` (SQL 전에 함수를 올리면 접수가 실패함)
- [x] 앱 자동 업데이트 (EAS Update, `expo-updates`). 앱을 켤 때·다시 볼 때 새 버전을 받아 "지금 적용?" 을 묻는다 (`src/lib/updates.ts`).
  - **화면·기능(JS) 변경만** — APK 재설치 없이 배포:
    ```powershell
    npx.cmd eas-cli@latest update --channel preview --platform android --environment preview --message "변경 내용"
    ```
  - **APK 를 새로 만들어 설치해야 하는 변경**: 네이티브 코드가 있는 패키지 추가/업그레이드, app.json 의 이름·아이콘·권한·plugins, Expo SDK 업그레이드.
    이때는 app.json `version` 을 올리고(예: 1.0.0 → 1.1.0) APK 빌드 후 직접 설치. `runtimeVersion` 정책이 `appVersion` 이라
    업데이트는 같은 version 의 APK 에만 전달된다 (다른 version 의 APK 에 잘못된 업데이트가 가지 않게).
  - PowerShell 에서 실행할 것 (Git Bash 에서는 'C:\Program Files' 경로 공백 때문에 실패함). 먼저 커밋해 두면 대시보드에 커밋이 기록된다.
  - 자동 업데이트는 이 기능이 들어간 APK (2026-12-09 빌드) 부터 동작. Expo Go·개발 실행에서는 동작하지 않음.
- [x] 휴지통 (DB: `supabase/migrations/20261209_trash.sql`) — '요청 삭제' 대신 `deleted_at` 기록
  - 상세 '휴지통으로 이동' → 메인 목록·탭·CSV 에서 빠짐. 메인 목록 맨 아래 '휴지통 (N)' → 휴지통 화면(`src/app/trash.tsx`)에서 복원 / 영구 삭제
  - 30일 지나면 매일 파기 작업(`purge_old_pickup_requests`, pg_cron 'purge-pickups')이 완전히 삭제
  - 고객이 삭제를 요청하면 휴지통에서 '영구 삭제' (즉시 파기)
- [ ] 비밀번호 재설정: 현재는 관리자가 Supabase 대시보드에서 처리 (앱 내 재설정 없음)
