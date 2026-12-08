// 시청자 "표시 이름" 계산 (순수 함수 — DB·JSX 의존 없음, node --test 로 검증).
//
// 배경(깡총총 건의 2026-12-08): 한 계정의 기록은 계정ID로 묶이지만, 묶음의 이름은 먼저 잡힌 기록의
// 닉네임을 그대로 써서 닉네임을 자주 바꾸는 시청자는 옛 이름으로 보였다(깡총총 122계정 중 26계정이
// 닉네임 2가지 이상, 12계정은 보이는 이름 ≠ 가장 최근 닉네임).
//
// 규칙(우선순위):
//   1) 스트리머가 직접 정한 이름(계정ID별)
//   2) 그 계정의 가장 최근 후원 기록 닉네임 — 수집된 기록이 먼저이고, 스트리머가 손으로 넣은
//      기록(수동기록·교환으로 생긴 기록)의 닉네임은 수집된 기록이 하나도 없을 때만 쓴다
//   3) 원래 넘어온 이름(양도로만 받은 사람처럼 기록이 없는 계정)
// 계정ID가 없는 기록은 닉네임이 곧 묶음 열쇠라서 절대 바꾸지 않는다.
// 원본(upbo_entries.fan_nickname)은 건드리지 않는다 — 화면에 그릴 때만 바꿔 보여 준다.

import { entryRecordedAt, normalizeAccountId, type ViewerHolding } from "./api";

export const MAX_VIEWER_DISPLAY_NAME_LEN = 24;

// 이 기능은 시트(스트리머)별로 켜야만 동작한다(sy 2026-12-09: 모두 적용이 아니라 원하는 사람만).
//   off    — 기본. 이름을 전혀 바꾸지 않는다(이 기능이 생기기 전과 똑같이 보인다).
//   manual — 스트리머가 직접 정한 시청자만 그 이름으로. 나머지는 그대로.
//   auto   — 직접 정한 이름 > 가장 최근 닉네임. 닉네임을 바꾼 시청자가 자동으로 최근 이름으로 보인다.
export type ViewerNameMode = "off" | "manual" | "auto";
export const DEFAULT_VIEWER_NAME_MODE: ViewerNameMode = "off";
export const VIEWER_NAME_MODE_ACTION = "viewer_name_mode_updated";

export function normalizeViewerNameMode(raw: unknown): ViewerNameMode {
  return raw === "manual" || raw === "auto" ? raw : DEFAULT_VIEWER_NAME_MODE;
}

// 계정ID(겉 괄호 벗긴 값) → 스트리머가 정한 이름. 빈 문자열은 "정한 이름 없음".
export type ViewerDisplayNames = Record<string, string>;

export type ViewerNameSource = {
  fanId?: string | null;
  fanNickname?: string | null;
  sourceKey?: string | null;
  donateTimeText?: string | null;
  createdAt?: string | null;
};

// 저장·표시 전에 공통으로 거치는 정리: 줄바꿈·제어문자 제거, 공백 뭉침 1칸, 앞뒤 공백 제거, 길이 제한.
// 길이는 글자(코드포인트) 기준 — 이모지가 반쪽으로 잘리지 않게 한다.
export function sanitizeViewerDisplayName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...cleaned].slice(0, MAX_VIEWER_DISPLAY_NAME_LEN).join("").trim();
}

// audit_logs payload 등 바깥에서 온 값을 안전한 지도로 바꾼다(모양이 아니면 버린다).
export function sanitizeViewerDisplayNames(raw: unknown): ViewerDisplayNames {
  const out: ViewerDisplayNames = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = normalizeAccountId(key);
    const name = sanitizeViewerDisplayName(value);
    if (id && name) out[id] = name;
  }
  return out;
}

// 저장소(audit_logs)에 쌓인 "이름 바꿈" 기록을 계정ID별 최신 1건으로 접는다.
// 입력은 최신 순(created_at desc). 처음 만난 계정ID가 그 계정의 최신 값이고, 빈 이름은 "지움"이다.
export const VIEWER_DISPLAY_NAME_ACTION = "viewer_display_name_updated";

export function foldViewerDisplayNameEdits(payloadsNewestFirst: readonly unknown[]): ViewerDisplayNames {
  const out: ViewerDisplayNames = {};
  const seen = new Set<string>();
  for (const payload of payloadsNewestFirst) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
    const p = payload as { fanId?: unknown; displayName?: unknown };
    const id = normalizeAccountId(typeof p.fanId === "string" ? p.fanId : "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = sanitizeViewerDisplayName(p.displayName);
    if (name) out[id] = name;
  }
  return out;
}

export type ViewerNameIndex = {
  // 화면에 보일 이름. 계정ID가 없으면 fallback 을 그대로 돌려준다.
  nameOf(fanId: string | null | undefined, fallback: string | null | undefined): string;
  // 그 계정으로 기록된 적 있는 닉네임 전부(최근 순, 중복 없음). 검색·"기록된 닉네임" 안내용.
  aliasesOf(fanId: string | null | undefined): readonly string[];
  // 스트리머가 직접 정한 이름(없으면 "").
  customOf(fanId: string | null | undefined): string;
};

const EMPTY: readonly string[] = Object.freeze([]);

type NameCandidate = { name: string; typed: boolean; ms: number; created: number };

// 시각은 원문 문자열이 아니라 기록 시각(ms)으로 비교한다 — "2026-9-30"처럼 0을 안 채운 원문이나
// 날짜 없는 수동기록이 섞여도 순서가 틀어지지 않게(lib/api.ts entryRecordedAt 와 같은 값).
function candidateOf(e: ViewerNameSource, name: string): NameCandidate {
  const sourceKey = String(e.sourceKey ?? "");
  const at = entryRecordedAt({
    sourceKey,
    donateTimeText: e.donateTimeText ?? undefined,
    createdAt: e.createdAt ?? undefined,
  });
  const created = e.createdAt ? Date.parse(e.createdAt) : NaN;
  return {
    name,
    typed: sourceKey.startsWith("manual:") || sourceKey.startsWith("exchange:"),
    ms: at.ms ?? Number.NEGATIVE_INFINITY,
    created: Number.isNaN(created) ? Number.NEGATIVE_INFINITY : created,
  };
}

// 수집된 기록 먼저 → 최근 순 → 같은 시각이면 나중에 만들어진 기록 먼저.
function byRecency(a: NameCandidate, b: NameCandidate): number {
  if (a.typed !== b.typed) return a.typed ? 1 : -1;
  if (a.ms !== b.ms) return a.ms < b.ms ? 1 : -1;
  if (a.created !== b.created) return a.created < b.created ? 1 : -1;
  return 0;
}

// 꺼진 시트용: 아무것도 바꾸지 않는 색인(이름 그대로, 옛 닉네임·정한 이름 없음).
const IDENTITY_INDEX: ViewerNameIndex = Object.freeze({
  nameOf: (_fanId: string | null | undefined, fallback: string | null | undefined) => String(fallback ?? ""),
  aliasesOf: () => EMPTY,
  customOf: () => "",
});

export function buildViewerNameIndex(
  entries: readonly ViewerNameSource[],
  customNames: ViewerDisplayNames | null | undefined,
  // 꼭 넘긴다 — 빠뜨린 호출이 조용히 모든 시트의 이름을 바꾸는 일이 없게 기본값을 두지 않는다.
  mode: ViewerNameMode,
): ViewerNameIndex {
  if (mode === "off") return IDENTITY_INDEX;
  const useRecent = mode === "auto";
  const custom = sanitizeViewerDisplayNames(customNames ?? {});
  const byId = new Map<string, NameCandidate[]>();
  for (const e of entries) {
    const id = normalizeAccountId(e.fanId);
    const name = String(e.fanNickname ?? "").trim();
    if (!id || !name) continue;
    const list = byId.get(id);
    const item = candidateOf(e, name);
    if (list) list.push(item);
    else byId.set(id, [item]);
  }
  const aliases = new Map<string, readonly string[]>();
  for (const [id, list] of byId) {
    list.sort(byRecency);
    aliases.set(id, [...new Set(list.map((x) => x.name))]);
  }
  return {
    nameOf(fanId, fallback) {
      const fb = String(fallback ?? "");
      const id = normalizeAccountId(fanId);
      if (!id) return fb;
      return custom[id] || (useRecent ? aliases.get(id)?.[0] : "") || fb;
    },
    aliasesOf(fanId) {
      const id = normalizeAccountId(fanId);
      return (id && aliases.get(id)) || EMPTY;
    },
    customOf(fanId) {
      const id = normalizeAccountId(fanId);
      return (id && custom[id]) || "";
    },
  };
}

// 보유 현황 묶음의 이름만 바꾼 새 배열. 묶음 열쇠(key)·계정ID·내용은 그대로다.
export function applyViewerNamesToHoldings(holdings: readonly ViewerHolding[], index: ViewerNameIndex): ViewerHolding[] {
  return holdings.map((h) => {
    const name = index.nameOf(h.ownerId, h.ownerName);
    return name === h.ownerName ? h : { ...h, ownerName: name };
  });
}

// 검색: 보이는 이름·계정ID로 찾고, withAliases 일 때만 그 계정으로 기록된 옛 닉네임으로도 찾는다.
// 팬 화면에서 계정ID를 숨긴 시트는 withAliases=false — 옛 닉네임을 넣으면 지금 이름이 나오는 식으로
// "옛 닉네임 ↔ 지금 이름" 연결이 새로 드러나지 않게 한다. needle 은 이미 소문자로 바꾼 값.
export function viewerMatchesQuery(
  index: ViewerNameIndex,
  fanId: string | null | undefined,
  shownName: string | null | undefined,
  needle: string,
  withAliases = true,
): boolean {
  if (!needle) return true;
  if (String(fanId ?? "").toLowerCase().includes(needle)) return true;
  if (String(shownName ?? "").toLowerCase().includes(needle)) return true;
  return withAliases && index.aliasesOf(fanId).some((a) => a.toLowerCase().includes(needle));
}

// 쿠폰 장부의 "닉네임으로 계정ID 자동 찾기" 후보. current=false 는 옛 닉네임(지금 보이는 이름 아님).
export type ViewerSuggestion = { fanId: string; fanNickname: string; current?: boolean };

// 닉네임에 맞는 계정ID를 고른다. 지금 보이는 이름이 먼저이고, 없을 때만 옛 닉네임을 본다.
// 같은 이름에 계정이 둘 이상 걸리면 고르지 않는다(ambiguous) — 엉뚱한 계정에 쌓이는 것보다
// 스트리머가 계정ID를 직접 적는 편이 안전하다.
export function suggestViewerAccountId(
  suggestions: readonly ViewerSuggestion[],
  nickname: string,
): { accountId: string; ambiguous: boolean } {
  const pick = (wantCurrent: boolean) => {
    const ids = new Map<string, string>();
    for (const s of suggestions) {
      if (!s.fanId || s.fanNickname !== nickname) continue;
      if ((s.current !== false) !== wantCurrent) continue;
      ids.set(normalizeAccountId(s.fanId), s.fanId);
    }
    return [...ids.values()];
  };
  for (const ids of [pick(true), pick(false)]) {
    if (ids.length === 1) return { accountId: ids[0], ambiguous: false };
    if (ids.length > 1) return { accountId: "", ambiguous: true };
  }
  return { accountId: "", ambiguous: false };
}
