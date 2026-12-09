// '홈 화면에 추가' 기능은 뺐다. 그때 이 서비스 워커가 등록된 휴대폰에서 스스로 등록을 해제하게 남겨 둔 파일.
// 한두 달 뒤(2027-02 이후) 지워도 된다.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", () => self.registration.unregister());
