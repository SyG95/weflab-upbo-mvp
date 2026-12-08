import { getStreamerRowBySlug, setViewerDisplayName, viewerNameModeForStreamer } from "@/lib/upboSupabase";
import { jsonError, jsonOk, readJson } from "@/lib/upboRoute";
import { requireSheetAdmin } from "@/lib/sheetAdminAuth";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ streamerSlug: string }> };

const badRequest = (message: string) => {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 400;
  return error;
};

// 시청자 "시트에 보일 이름" 저장. 원본 닉네임은 바꾸지 않고 표시만 바꾼다(빈 값 = 지움).
// 관리자 로그인 세션(스트리머별 비밀번호)으로 인증한다 — 시청자 메모·숨기기와 같은 문.
export async function POST(request: Request, context: RouteContext) {
  try {
    const { streamerSlug } = await context.params;
    await requireSheetAdmin(streamerSlug);
    const streamer = await getStreamerRowBySlug(streamerSlug);

    const body = await readJson<{ fanId?: unknown; displayName?: unknown }>(request);
    if (typeof body.fanId !== "string" || !body.fanId.trim() || body.fanId.length > 100) {
      throw badRequest("fanId is required");
    }
    if (typeof body.displayName !== "string" || body.displayName.length > 200) {
      throw badRequest("displayName must be a string");
    }
    // 이 기능을 켠 시트에서만 이름을 정할 수 있다(꺼진 시트에 안 보이는 이름이 쌓였다가 켤 때 튀어나오지 않게).
    if ((await viewerNameModeForStreamer(streamer.id)) === "off") {
      const error = new Error("이 시트는 '시청자 이름 표시'가 꺼져 있어요. 설정에서 먼저 켜 주세요.");
      (error as Error & { status?: number }).status = 409;
      throw error;
    }
    const saved = await setViewerDisplayName(streamer, { fanId: body.fanId, displayName: body.displayName });
    return jsonOk({ ok: true, viewerDisplayName: saved });
  } catch (error) {
    return jsonError(error);
  }
}
