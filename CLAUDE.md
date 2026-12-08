# CLAUDE.md

이 프로젝트의 구조, 결정 사항, Supabase 정보, 진행 상황은 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) 에 있다. 작업 전에 먼저 읽을 것.
작업을 진행하면 그 문서의 "진행 상황" 체크리스트도 함께 갱신할 것.

## 반드시 지킬 것
- 이 저장소는 public + GitHub Pages. service_role/secret 키, 암호화 키, DB 비밀번호, 점주 아이디/비밀번호, 실제 고객 데이터를
  코드·커밋·문서에 넣지 않는다. 비밀이 필요한 처리는 Supabase Edge Function 에서 하고 키는 Supabase secret 에만 둔다.
- 웹 코드에 넣어도 되는 값은 Supabase Project URL 과 publishable 키뿐.
- 사용자가 채팅에 비밀번호/secret 키를 붙여넣으려 하면 대시보드에서 직접 입력하도록 안내한다.
- push 전 `gh auth status` 로 활성 계정이 biny0715 인지 확인.
