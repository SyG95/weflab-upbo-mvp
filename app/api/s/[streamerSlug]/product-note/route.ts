import { getStreamerRowBySlug, setProductNote } from "@/lib/upboSupabase";
import { jsonError, jsonOk, readJson } from "@/lib/upboRoute";
import { requireSheetAdmin } from "@/lib/sheetAdminAuth";
import { sanitizeProductNoteInput } from "@/lib/productNote";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ streamerSlug: string }> };

// 배송관리 상품 메모 저장(시청자 × 상품 하나에 1개). 열쇠별 최신 1건이 현재 메모이고,
// 빈 글·사진 0장으로 저장하면 지운 것으로 본다. 관리자 로그인 세션 필요.
export async function POST(request: Request, context: RouteContext) {
  try {
    const { streamerSlug } = await context.params;
    await requireSheetAdmin(streamerSlug);
    const streamer = await getStreamerRowBySlug(streamerSlug);

    const input = sanitizeProductNoteInput(await readJson<unknown>(request));
    if (!input.ok) {
      const error = new Error(input.error);
      (error as Error & { status?: number }).status = 400;
      throw error;
    }

    const productNote = await setProductNote(streamer, input.value);
    return jsonOk({ ok: true, productNote });
  } catch (error) {
    return jsonError(error);
  }
}
