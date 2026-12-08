// 점주 앱에서 공동현관 비밀번호를 복호화해서 보여준다.
// 권한 확인은 RLS 에 맡긴다: 호출한 점주의 로그인 토큰으로 조회하므로, 소속 지점의 요청이 아니면 행이 보이지 않는다.
// - 필요한 Supabase secret: DOOR_CODE_KEY (submit-pickup 과 같은 키)
import { createClient } from "npm:@supabase/supabase-js@2";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function publishableKey(): string {
  const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
  const key = keys.default ?? Deno.env.get("SUPABASE_ANON_KEY");
  if (!key) throw new Error("publishable key not available");
  return key;
}

// 저장 형식: "v1:<iv base64>:<암호문 base64>" (submit-pickup 참고)
async function decryptDoorCode(stored: string): Promise<string> {
  const [version, iv, ct] = stored.split(":");
  if (version !== "v1" || !iv || !ct) throw new Error("unknown door code format");
  const key = await crypto.subtle.importKey("raw", b64decode(Deno.env.get("DOOR_CODE_KEY") ?? ""), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64decode(iv) }, key, b64decode(ct));
  return new TextDecoder().decode(plain);
}

Deno.serve(async (req) => {
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  if (req.method !== "POST") return reply(405, { error: "허용되지 않은 요청입니다." });
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return reply(401, { error: "로그인이 필요합니다." });

  const body = await req.json().catch(() => ({}));
  if (typeof body.id !== "string" || !UUID.test(body.id)) return reply(400, { error: "요청 정보가 올바르지 않습니다." });

  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, publishableKey(), {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    });
    const { data, error } = await db.from("pickup_requests").select("door_code_enc").eq("id", body.id).maybeSingle();
    if (error) return reply(401, { error: "로그인이 필요합니다." }); // 잘못되거나 만료된 토큰
    if (!data?.door_code_enc) return reply(404, { error: "공동현관 비밀번호가 없습니다." });
    return reply(200, { door_code: await decryptDoorCode(data.door_code_enc) });
  } catch (e) {
    console.error("reveal-door-code failed:", e instanceof Error ? e.message : String(e));
    return reply(500, { error: "확인 중 오류가 발생했습니다." });
  }
});
