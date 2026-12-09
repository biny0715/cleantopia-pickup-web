// 고객용 수거 요청 화면.
// 공개용 값만 사용한다 (Project URL, publishable 키). 비밀 키는 절대 여기에 넣지 말 것.
const SUPABASE_URL = "https://oxzdevufwrspjlwsqeea.supabase.co";
const SUPABASE_KEY = "sb_publishable_hBeMuEyLX0sdg2WNHe13dw_RVC2PHVa";

// GitHub Pages 에서는 https://biny0715.github.io/cleantopia-pickup-web/ 아래에서 서비스된다.
const BASE = location.hostname.endsWith("github.io")
  ? "/" + location.pathname.split("/")[1] + "/"
  : "/";

// 지점 주소: BASE/{slug}. 404.html 이 BASE?store={slug} 로 보내면 주소창을 다시 BASE/{slug} 로 바꾼다.
function currentSlug() {
  const fromQuery = new URLSearchParams(location.search).get("store");
  if (fromQuery) {
    history.replaceState(null, "", BASE + fromQuery);
    return fromQuery;
  }
  return decodeURIComponent(location.pathname.slice(BASE.length)).replace(/\/$/, "");
}

function show(viewId) {
  for (const el of document.querySelectorAll("[data-view]")) el.hidden = el.id !== viewId;
  window.scrollTo(0, 0);
}

async function loadStore(slug) {
  const url = `${SUPABASE_URL}/rest/v1/stores?slug=eq.${encodeURIComponent(slug)}&select=slug,name,naver_map_url,phone,fee_notice,payment_notice`;
  const res = await fetch(url, { headers: { apikey: SUPABASE_KEY } });
  if (!res.ok) throw new Error(`store fetch failed: ${res.status}`);
  return (await res.json())[0] ?? null;
}

function renderStore(store) {
  document.title = `${store.name} 세탁물 수거 요청`;
  for (const el of document.querySelectorAll("[data-store-name]")) el.textContent = store.name;
  for (const el of document.querySelectorAll("[data-map-link]")) {
    if (store.naver_map_url) el.href = store.naver_map_url; else el.hidden = true;
  }
  for (const el of document.querySelectorAll("[data-call-link]")) {
    if (store.phone) el.href = "tel:" + store.phone.replace(/[^0-9+]/g, ""); else el.hidden = true;
  }
  for (const el of document.querySelectorAll("[data-store-phone]")) el.textContent = store.phone || "지점 매장";
  // 요금/결제 안내 문구는 지점별로 DB(stores)에서 관리. 비어 있으면 숨김.
  const notices = { "[data-fee-notice]": store.fee_notice, "[data-payment-notice]": store.payment_notice };
  for (const [sel, text] of Object.entries(notices)) {
    for (const el of document.querySelectorAll(sel)) { el.textContent = text ?? ""; el.hidden = !text; }
  }
  for (const el of document.querySelectorAll("[data-notice-box]")) el.hidden = !store.fee_notice && !store.payment_notice;
  for (const el of document.querySelectorAll("[data-privacy-link]")) {
    el.href = `${BASE}privacy.html?store=${encodeURIComponent(store.slug)}`;
  }
}

// 카카오(다음) 우편번호 서비스: 무료, API 키 불필요. 스크립트를 못 불러오면 직접 입력으로 전환.
function setupAddress(form) {
  const base = form.elements.address_base;
  const detail = form.elements.address_detail;
  const layer = document.getElementById("addr-layer");
  const embed = document.getElementById("addr-embed");

  const open = () => {
    if (!window.daum?.Postcode) {
      base.readOnly = false;
      base.placeholder = "도로명 주소를 입력해 주세요";
      base.focus();
      return;
    }
    embed.innerHTML = "";
    layer.hidden = false;
    new daum.Postcode({
      width: "100%",
      height: "100%",
      oncomplete(d) {
        const addr = d.userSelectedType === "J" ? d.jibunAddress : d.roadAddress;
        base.value = d.buildingName && d.apartment === "Y" ? `${addr} (${d.buildingName})` : addr;
        layer.hidden = true;
        detail.focus();
      },
    }).embed(embed, { autoClose: false });
  };

  base.addEventListener("click", () => { if (base.readOnly) open(); });
  document.getElementById("addr-search").addEventListener("click", open);
  document.getElementById("addr-close").addEventListener("click", () => { layer.hidden = true; });
}

function setupForm(slug) {
  const form = document.getElementById("pickup-form");
  const submit = form.querySelector('button[type="submit"]');
  const errorBox = form.querySelector(".error");
  const count = form.elements.item_count;

  for (const btn of form.querySelectorAll("[data-step]")) {
    btn.addEventListener("click", () => {
      const next = (parseInt(count.value, 10) || 1) + Number(btn.dataset.step);
      count.value = Math.min(200, Math.max(1, next));
    });
  }

  setupAddress(form);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    const f = form.elements;
    // readonly 칸은 브라우저 required 검사에서 빠지므로 직접 확인
    if (!f.address_base.value.trim()) {
      errorBox.textContent = "주소 검색으로 수거 주소를 입력해 주세요.";
      errorBox.hidden = false;
      f.address_base.scrollIntoView({ block: "center" });
      return;
    }
    if (!form.reportValidity()) return;

    const payload = {
      store_slug: slug,
      customer_name: f.customer_name.value,
      customer_phone: f.customer_phone.value,
      address: `${f.address_base.value.trim()} ${f.address_detail.value.trim()}`,
      item_count: parseInt(f.item_count.value, 10),
      payment_method: f.payment_method.value,
      door_code: f.door_code.value,
      note: f.note.value,
      privacy_agreed: f.privacy_agreed.checked,
      website: f.website.value,
    };

    submit.disabled = true;
    submit.textContent = "접수 중…";
    errorBox.hidden = true;
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/submit-pickup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "접수 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      form.reset();
      history.replaceState(null, "", BASE + slug); // 완료 후 뒤로가기로 폼이 다시 열리지 않게
      show("done");
    } catch (err) {
      errorBox.textContent = err instanceof TypeError
        ? "인터넷 연결을 확인한 뒤 다시 시도해 주세요."
        : err.message;
      errorBox.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = "수거 요청하기";
    }
  });

  document.getElementById("to-home").addEventListener("click", () => show("home"));
}

// ---------- 홈 화면에 추가 ----------
// 안드로이드(Chrome·삼성 인터넷): 브라우저가 주는 설치 창을 버튼으로 띄운다.
// 아이폰: 웹페이지가 직접 추가할 수 없어서 공유 버튼 → '홈 화면에 추가' 안내를 보여 준다.
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });
window.addEventListener("appinstalled", () => {
  for (const el of document.querySelectorAll("[data-add-home]")) el.hidden = true;
});

const SHARE_ICON = '<svg aria-hidden="true" viewBox="0 -960 960 960" width="20" height="20"><path fill="currentColor" d="M240-40q-33 0-56.5-23.5T160-120v-440q0-33 23.5-56.5T240-640h80q17 0 28.5 11.5T360-600q0 17-11.5 28.5T320-560h-80v440h480v-440h-80q-17 0-28.5-11.5T600-600q0-17 11.5-28.5T640-640h80q33 0 56.5 23.5T800-560v440q0 33-23.5 56.5T720-40H240Zm200-727-36 36q-12 12-28 11.5T348-732q-11-12-11.5-28t11.5-28l104-104q12-12 28-12t28 12l104 104q11 11 11 27.5T612-732q-12 12-28.5 12T555-732l-35-35v407q0 17-11.5 28.5T480-320q-17 0-28.5-11.5T440-360v-407Z"/></svg>';
const GUIDES = {
  ios: `<ol><li>화면 아래(아이패드는 위)의 ${SHARE_ICON} <b>공유 버튼</b>을 누르세요.</li>
        <li>목록에서 <b>'홈 화면에 추가'</b>를 누르세요. 안 보이면 목록을 위로 올려 보세요.</li>
        <li>오른쪽 위 <b>'추가'</b>를 누르면 끝입니다.</li></ol>`,
  iosInApp: `<p>이 앱 안의 화면에서는 추가할 수 없습니다.<br>메뉴에서 <b>'Safari로 열기'</b>를 누른 뒤, 열린 화면에서 이 버튼을 다시 눌러 주세요.</p>`,
  android: `<ol><li>브라우저 오른쪽 위(또는 아래)의 메뉴 <b>⋮</b> 또는 <b>☰</b> 를 누르세요.</li>
        <li><b>'홈 화면에 추가'</b> 또는 <b>'앱 설치'</b>를 누르세요.</li></ol>`,
  androidInApp: `<p>이 앱 안의 화면에서는 추가할 수 없습니다.<br>메뉴에서 <b>'다른 브라우저로 열기'</b>를 누른 뒤, 열린 화면에서 이 버튼을 다시 눌러 주세요.</p>`,
};

function setupAddHome(slug) {
  const btn = document.querySelector("[data-add-home]");
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (standalone || !(isIOS || isAndroid)) return; // 이미 홈 화면에서 연 경우, PC

  // 지점별 설치 정보(이름·아이콘·시작 주소): {slug}/manifest.webmanifest
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = `${BASE}${slug}/manifest.webmanifest`;
  document.head.append(link);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register(`${BASE}sw.js`).catch(() => {});

  const dialog = document.querySelector("[data-add-home-guide]");
  const showGuide = (key) => {
    dialog.querySelector("[data-guide-body]").innerHTML = GUIDES[key];
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
  };

  btn.hidden = false;
  btn.addEventListener("click", async () => {
    if (installPrompt) {
      const p = installPrompt;
      installPrompt = null; // 한 번만 쓸 수 있다
      p.prompt();
      if ((await p.userChoice).outcome === "accepted") btn.hidden = true;
      return;
    }
    // 카카오톡 안의 브라우저: 기본 브라우저로 열어 준다 (거기서 다시 누르면 됨)
    if (/KAKAOTALK/i.test(ua)) {
      location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(location.href);
      return;
    }
    if (isIOS) return showGuide(/Safari\//.test(ua) ? "ios" : "iosInApp"); // 앱 안 브라우저는 'Safari/' 표시가 없다
    showGuide(/; wv\)/.test(ua) ? "androidInApp" : "android");
  });
}

// 첫 화면(버튼 3개) ↔ 수거 요청 화면. #request 로 구분해서 휴대폰 뒤로가기가 동작하게 한다.
function route() {
  show(location.hash === "#request" ? "request" : "home");
}

(async function main() {
  // privacy.html 은 실제 파일이라 ?store= 를 그대로 쓴다 (주소창 변경 없음)
  const isPrivacy = document.body.dataset.page === "privacy";
  const slug = isPrivacy ? new URLSearchParams(location.search).get("store") ?? "" : currentSlug();
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return show("notfound");
  try {
    const store = await loadStore(slug);
    if (!store) return show("notfound");
    renderStore(store);
    if (isPrivacy) {
      document.title = `${store.name} 개인정보 처리방침`;
      for (const el of document.querySelectorAll("[data-back-link]")) el.href = BASE + store.slug;
      return show("policy");
    }
    setupForm(slug);
    setupAddHome(slug);
    window.addEventListener("hashchange", route);
    route();
  } catch {
    document.querySelector("#notfound h1").textContent = "잠시 후 다시 시도해 주세요";
    document.querySelector("#notfound p").textContent = "지점 정보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.";
    show("notfound");
  }
})();
