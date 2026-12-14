// 배송관리 표 "상품 메모"(순수 모듈, 문의 12/14 + sy A안 확정 2026-12-14).
// 메모 1개의 열쇠 = (viewerKey, productKey):
//   viewerKey  = ViewerSummary.key(정규화 계정ID, 없으면 닉네임),
//   productKey = 합친 줄 열쇠(lib/deliveryGroup.ts productGroupKey) — 상품명이 같으면 룰렛 세트(33/330 등)가 달라도 하나,
//                정가만 따로("f@@이름" / "r@@이름").
// 그래서 같은 시청자가 같은 상품을 또 받아도 메모는 그 줄을 따라간다(후원 한 건마다 나뉘지 않는다).
// 시청자 메모(viewer_notes)는 그대로 — 시청자 전체에 대한 포괄 메모, 상품 메모는 "이 상품"에 대한 메모.
// 저장은 audit_logs action="product_note_updated" 이벤트를 쌓고, 열쇠별 최신 1건이 현재 메모다(DB 구조 변경 없음).
// 최신 1건이 빈 메모(글 없음 + 사진 0장)면 지운 것.
// 10/4 의 줄 메모(feat/item-memo, 후원 한 건 단위·미배포)를 이 단위로 바꿔 다시 만든 것.

export const PRODUCT_NOTE_ACTION = "product_note_updated";
export const MAX_PRODUCT_NOTE_LEN = 2000;
export const MAX_PRODUCT_NOTE_IMAGES = 5;
export const MAX_PRODUCT_NOTE_VIEWER_KEY_LEN = 200;
export const MAX_PRODUCT_NOTE_PRODUCT_KEY_LEN = 400;
const MAX_PRODUCT_NOTE_IMAGE_URL_LEN = 2000;

export type ProductNote = {
  viewerKey: string;
  productKey: string;
  noteText: string;
  images: string[];
  updatedAt?: string;
};

// 화면·서버가 같은 글자로 만드는 열쇠.
export function productNoteKey(viewerKey: string, productKey: string): string {
  return `${viewerKey}\u0000${productKey}`;
}

function cleanImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const u of raw) {
    if (typeof u !== "string") continue;
    if (u.length === 0 || u.length > MAX_PRODUCT_NOTE_IMAGE_URL_LEN) continue;
    if (!/^https?:\/\//i.test(u)) continue;
    out.push(u);
    if (out.length >= MAX_PRODUCT_NOTE_IMAGES) break;
  }
  return out;
}

const PRODUCT_KEY_RE = /^[rf]@@[\s\S]+$/;

export function isEmptyProductNote(n: { noteText: string; images?: string[] }): boolean {
  return n.noteText.trim() === "" && (n.images?.length ?? 0) === 0;
}

// 저장 요청 본문 검증. 열쇠는 화면이 만든 값과 글자 그대로 맞아야 하므로 다듬지 않고(trim 금지) 검사만 한다.
export function sanitizeProductNoteInput(
  body: unknown,
): { ok: true; value: Omit<ProductNote, "updatedAt"> } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "요청 형식이 올바르지 않아요." };
  }
  const rec = body as Record<string, unknown>;
  const viewerKey = typeof rec.viewerKey === "string" ? rec.viewerKey : "";
  const productKey = typeof rec.productKey === "string" ? rec.productKey : "";
  if (viewerKey.trim() === "") return { ok: false, error: "시청자 열쇠(viewerKey)가 비어 있어요." };
  if (!PRODUCT_KEY_RE.test(productKey)) return { ok: false, error: "상품 열쇠(productKey)가 올바르지 않아요." };
  if (viewerKey.length > MAX_PRODUCT_NOTE_VIEWER_KEY_LEN) return { ok: false, error: "시청자 열쇠가 너무 길어요." };
  if (productKey.length > MAX_PRODUCT_NOTE_PRODUCT_KEY_LEN) return { ok: false, error: "상품 열쇠가 너무 길어요." };
  if (typeof rec.noteText !== "string") return { ok: false, error: "메모 글(noteText)이 필요해요." };
  return {
    ok: true,
    value: {
      viewerKey,
      productKey,
      noteText: rec.noteText.slice(0, MAX_PRODUCT_NOTE_LEN),
      images: cleanImages(rec.images),
    },
  };
}

function timeMs(iso: string | undefined): number {
  if (typeof iso !== "string" || iso === "") return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

// 열쇠별 created_at 최신 1건. 시각이 같으면 뒤에 온 행이 이긴다(서버는 created_at,id 오름차순으로 읽는다).
// 빈 메모(지운 표식)는 결과에서 뺀다 — 상품 메모는 비교할 옛 메모가 없어 지운 표식을 남길 이유가 없다.
// payload 형태가 틀린 행은 버린다.
export function latestProductNotes(rows: Array<{ payload: unknown; created_at: string }>): ProductNote[] {
  const latest = new Map<string, { note: ProductNote; ms: number }>();
  for (const row of Array.isArray(rows) ? rows : []) {
    const payload = row?.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
    const rec = payload as Record<string, unknown>;
    const viewerKey = typeof rec.viewerKey === "string" ? rec.viewerKey : "";
    const productKey = typeof rec.productKey === "string" ? rec.productKey : "";
    if (!viewerKey || !PRODUCT_KEY_RE.test(productKey)) continue;
    if (typeof rec.noteText !== "string") continue;
    const createdAt = typeof row.created_at === "string" ? row.created_at : "";
    const ms = timeMs(createdAt);
    const key = productNoteKey(viewerKey, productKey);
    const cur = latest.get(key);
    if (cur && cur.ms > ms) continue;
    latest.set(key, {
      ms,
      note: {
        viewerKey,
        productKey,
        noteText: rec.noteText.slice(0, MAX_PRODUCT_NOTE_LEN),
        images: cleanImages(rec.images),
        ...(createdAt ? { updatedAt: createdAt } : {}),
      },
    });
  }
  return [...latest.values()].map((v) => v.note).filter((n) => !isEmptyProductNote(n));
}

// 표 줄 미리보기: 줄바꿈·연속 공백을 한 칸으로, 앞에서 maxChars 글자(넘치면 …). 이모지가 반쪽으로 잘리지 않게 코드포인트 단위.
export function productNotePreview(text: string, maxChars = 40): string {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const limit = Math.max(1, Math.floor(maxChars));
  const chars = Array.from(flat);
  return chars.length <= limit ? flat : `${chars.slice(0, limit).join("").trimEnd()}…`;
}
