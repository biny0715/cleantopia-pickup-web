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
    window.addEventListener("hashchange", route);
    route();
  } catch {
    document.querySelector("#notfound h1").textContent = "잠시 후 다시 시도해 주세요";
    document.querySelector("#notfound p").textContent = "지점 정보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.";
    show("notfound");
  }
})();
