// '홈 화면에 추가'(설치)가 가능하도록 하는 최소 서비스 워커.
// 아무것도 캐시하지 않는다 → 항상 최신 화면, 오프라인 기능 없음.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {}); // 일부 브라우저(삼성 인터넷 등)는 fetch 처리기가 있어야 설치를 제안한다
