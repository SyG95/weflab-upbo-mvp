import { getStreamerRowBySlug, setViewerNameMode } from "@/lib/upboSupabase";
import { jsonError, jsonOk, readJson } from "@/lib/upboRoute";
import { requireSheetAdmin } from "@/lib/sheetAdminAuth";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ streamerSlug: string }> };

// 시청자 이름 표시 방식(off=바꾸지 않음(기본) / manual=직접 정한 이름만 / auto=최근 닉네임 자동).
// 이 시트에만 적용된다. 표시 전용 — 원본 닉네임·판정·집계는 건드리지 않는다.
export async function POST(request: Request, context: RouteContext) {
  try {
    const { streamerSlug } = await context.params;
    await requireSheetAdmin(streamerSlug);
    const streamer = await getStreamerRowBySlug(streamerSlug);

    const body = await readJson<{ mode?: unknown }>(request);
    if (body.mode !== "off" && body.mode !== "manual" && body.mode !== "auto") {
      const error = new Error("mode must be off, manual or auto");
      (error as Error & { status?: number }).status = 400;
      throw error;
    }
    const saved = await setViewerNameMode(streamer, body.mode);
    return jsonOk({ ok: true, viewerNameMode: saved });
  } catch (error) {
    return jsonError(error);
  }
}
