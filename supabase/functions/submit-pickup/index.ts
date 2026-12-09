// 고객 수거 요청 접수. 고객용 웹(GitHub Pages)에서 로그인 없이 호출한다.
// - 입력 검증 → 지점 확인 → 공동현관 비밀번호 AES-GCM 암호화 → pickup_requests INSERT (secret 키, RLS 우회)
// - 저장 후 해당 지점 점주들의 앱으로 푸시 알림 (Expo Push Service). 알림 문구에 고객 정보는 넣지 않는다.
// - 필요한 Supabase secret: DOOR_CODE_KEY (base64 로 인코딩한 32바이트 키)
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://biny0715.github.io";
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/; // 로컬 개발용

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin === ALLOWED_ORIGIN || (origin !== null && LOCAL_ORIGIN.test(origin));
  return {
    "Access-Control-Allow-Origin": allowed ? origin! : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Vary": "Origin",
  };
}

function secretKey(): string {
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const key = keys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new Error("secret key not available");
  return key;
}

const b64encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const b64decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// 저장 형식: "v1:<iv base64>:<암호문 base64>"
async function encryptDoorCode(plain: string): Promise<string> {
  const raw = b64decode(Deno.env.get("DOOR_CODE_KEY") ?? "");
  if (raw.length !== 32) throw new Error("DOOR_CODE_KEY must be 32 bytes (base64)");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)),
  );
  return `v1:${b64encode(iv)}:${b64encode(ct)}`;
}

// 점주 앱(push.ts)의 CHANNEL_ID 와 같아야 한다
const PUSH_CHANNEL = "pickup";

// 지점 점주들의 기기로 알림 발송. 실패해도 접수는 성공으로 처리한다 (notified_at 이 null 로 남음).
// deno-lint-ignore no-explicit-any
async function notifyStore(db: any, storeId: string, requestId: string): Promise<void> {
  const { data: members } = await db.from("store_members").select("user_id").eq("store_id", storeId);
  const userIds = (members ?? []).map((m: { user_id: string }) => m.user_id);
  if (userIds.length === 0) return;
  const { data: tokens } = await db.from("push_tokens").select("token").in("user_id", userIds);
  if (!tokens?.length) return;

  const messages = tokens.map((t: { token: string }) => ({
    to: t.token,
    title: "새 수거 요청",
    body: "새 수거 요청이 접수되었습니다. 앱에서 확인해 주세요.",
    data: { id: requestId },
    sound: "default",
    priority: "high",
    channelId: PUSH_CHANNEL,
  }));
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
  });
  const tickets: { status: string; details?: { error?: string } }[] = (await res.json()).data ?? [];

  // 앱 삭제 등으로 더 이상 유효하지 않은 토큰은 정리
  const dead = tickets.flatMap((t, i) => (t.details?.error === "DeviceNotRegistered" ? [messages[i].to] : []));
  if (dead.length) await db.from("push_tokens").delete().in("token", dead);

  if (tickets.some((t) => t.status === "ok")) {
    await db.from("pickup_requests").update({ notified_at: new Date().toISOString() }).eq("id", requestId);
  } else {
    console.error("push not delivered:", tickets.map((t) => t.details?.error ?? t.status).join(","));
  }
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

type Input = {
  store_slug: string;
  customer_name: string;
  customer_phone: string;
  address: string;
  item_count: number;
  payment_method: string;
  door_code: string;
  note: string;
};

// 오류면 고객에게 보여줄 메시지(string), 정상이면 정리된 값
function validate(body: Record<string, unknown>): Input | string {
  const v: Input = {
    store_slug: str(body.store_slug),
    customer_name: str(body.customer_name),
    customer_phone: str(body.customer_phone).replace(/\D/g, ""),
    address: str(body.address),
    item_count: Number(body.item_count),
    payment_method: str(body.payment_method),
    door_code: str(body.door_code),
    note: str(body.note),
  };
  if (!/^[a-z0-9-]{1,60}$/.test(v.store_slug)) return "지점 정보가 올바르지 않습니다.";
  if (v.customer_name.length < 1 || v.customer_name.length > 30) return "이름을 1~30자로 입력해 주세요.";
  if (!/^01[016789][0-9]{7,8}$/.test(v.customer_phone)) return "휴대폰 번호를 확인해 주세요.";
  if (v.address.length < 1 || v.address.length > 200) return "주소를 1~200자로 입력해 주세요.";
  if (!Number.isInteger(v.item_count) || v.item_count < 1 || v.item_count > 200) return "수량을 1~200 사이로 입력해 주세요.";
  if (!["card", "cash", "transfer"].includes(v.payment_method)) return "결제 방법을 선택해 주세요.";
  if (v.door_code.length > 50) return "공동현관 비밀번호가 너무 깁니다.";
  if (v.note.length > 500) return "요청사항은 500자 이내로 입력해 주세요.";
  if (body.privacy_agreed !== true) return "개인정보 수집·이용에 동의해 주세요.";
  return v;
}

Deno.serve(async (req) => {
  const headers = { ...corsHeaders(req.headers.get("Origin")), "Content-Type": "application/json" };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { error: "허용되지 않은 요청입니다." });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "요청 형식이 올바르지 않습니다." });
  }

  // 스팸 봇 함정: 화면에 보이지 않는 website 칸이 채워져 있으면 저장하지 않고 성공처럼 응답
  if (str(body.website) !== "") return reply(200, { ok: true });

  const input = validate(body);
  if (typeof input === "string") return reply(400, { error: input });

  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
      auth: { persistSession: false },
    });

    const { data: store, error: storeErr } = await db
      .from("stores").select("id").eq("slug", input.store_slug).eq("is_active", true).maybeSingle();
    if (storeErr) throw storeErr;
    if (!store) return reply(404, { error: "지점을 찾을 수 없습니다." });

    const { data: created, error: insertErr } = await db.from("pickup_requests").insert({
      store_id: store.id,
      customer_name: input.customer_name,
      customer_phone: input.customer_phone,
      address: input.address,
      item_count: input.item_count,
      payment_method: input.payment_method,
      door_code_enc: input.door_code ? await encryptDoorCode(input.door_code) : null,
      note: input.note || null,
      privacy_agreed_at: new Date().toISOString(),
    }).select("id").single();
    if (insertErr) throw insertErr;

    try {
      await notifyStore(db, store.id, created.id);
    } catch (e) {
      console.error("notify failed:", e instanceof Error ? e.message : String(e));
    }

    return reply(201, { ok: true });
  } catch (e) {
    // 로그에 고객 정보가 남지 않도록 오류 메시지만 기록
    console.error("submit-pickup failed:", e instanceof Error ? e.message : (e as { message?: string }).message);
    return reply(500, { error: "접수 중 오류가 발생했습니다. 잠시 후 다시 시도하거나 지점으로 연락해 주세요." });
  }
});
