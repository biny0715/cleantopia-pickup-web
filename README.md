# cleantopia-pickup-web

세탁물 수거 요청 웹 (GitHub Pages).

- 화면: GitHub Pages (정적 파일만, Supabase URL과 anon 키만 사용)
- 접수/암호화/푸시: Supabase Edge Function (비밀 키는 Supabase 환경변수에만)
- DB 스키마: [supabase/schema.sql](supabase/schema.sql), 지점 정보: [supabase/seed.sql](supabase/seed.sql) (앱 `cleantopia-pickup-app`과 같은 DB 사용)

**개발 환경 준비, 구조, 진행 상황 → [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**

> 이 저장소는 public 입니다. service_role 키, 암호화 키, 실제 고객 데이터는 절대 커밋하지 마세요.
