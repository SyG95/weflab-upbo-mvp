// 배송관리(FinalDeliveryView) "탭 골라 보기" + "조건에 맞는 미완료 모두 완료" — 표시·초안 계산 전용 순수 함수.
// 문의(12/14): 역팬처럼 한 번에 보내는 업보를 시청자마다 찾아 완료 누르기 힘들다 / 방셀a·b 탭만 모아 보고 싶다.
// 저장은 하지 않는다. 화면은 여기서 고른 줄을 초안으로 바꾸고, 사람이 "저장"을 눌러야 운영 DB 에 반영된다.

export type TabRow = {
  v: { key: string; fanId: string };
  ref: { tab?: number; quantity: number };
  alloc: { allocated: number; state: 'done' | 'part' | 'pending' };
  aKey: string;
};
export type TabDef = { key: string; label: string };

// 탭이 없는 조각(팬 화면에 안 보이는 기록 — 보관한 룰렛 등)의 열쇠. 팬 탭 열쇠(룰렛 id·__fixed__·__other__·past:*·custom:*)와 겹치지 않는다.
export const NO_TAB = '__notab__';

// 조각의 탭 고유 열쇠. ref.tab 은 같은 응답의 탭 목록 자리 — 선택은 순번이 아니라 이 열쇠로 들고 있어야
// 새로 불러와 목록이 바뀌어도 고른 탭이 다른 탭으로 옮겨 가지 않는다(독립 검토 12/14).
export const tabKeyOf = (r: TabRow, tabs: ReadonlyArray<TabDef>): string =>
  (typeof r.ref.tab === 'number' ? tabs[r.ref.tab]?.key : undefined) ?? NO_TAB;

// 고른 탭이 없으면 전부, 있으면 고른 탭의 줄만.
export const inTabs = (r: TabRow, selected: ReadonlySet<string>, tabs: ReadonlyArray<TabDef>): boolean =>
  selected.size === 0 || selected.has(tabKeyOf(r, tabs));

export type TabChip = { key: string; label: string; total: number; remain: number };

// 탭 버튼 목록 — 팬 탭 순서 그대로, 실제 줄이 있는 탭만. 맨 뒤에 "탭 없음"(있을 때만).
// 숫자는 넘겨준 줄(지금 달)의 합. 탭이 하나뿐이면(탭 없음 제외) 고를 일이 없으니 빈 목록.
export function listTabChips(rows: TabRow[], tabs: ReadonlyArray<TabDef>): TabChip[] {
  const sums = new Map<string, { total: number; remain: number }>();
  for (const r of rows) {
    const k = tabKeyOf(r, tabs);
    const cur = sums.get(k) ?? { total: 0, remain: 0 };
    cur.total += r.ref.quantity;
    cur.remain += r.ref.quantity - r.alloc.allocated;
    sums.set(k, cur);
  }
  const chips: TabChip[] = [];
  for (const t of tabs) {
    const s = sums.get(t.key);
    if (s && !chips.some((c) => c.key === t.key)) chips.push({ key: t.key, label: t.label, ...s });
  }
  const none = sums.get(NO_TAB);
  if (chips.length < 2 && !(chips.length === 1 && none)) return [];
  if (none) chips.push({ key: NO_TAB, label: '탭 없음', ...none });
  return chips;
}

// 실제로 쓰는 선택 = 고른 것 ∩ 지금 보이는 탭 버튼. 버튼 줄이 숨거나(그 달엔 탭 하나뿐) 고른 탭이 목록에서 빠지면
// 그 선택은 쓰지 않는다 — 화면에 안 보이는 조건으로 표가 비거나 일괄 완료가 열리지 않게(독립 검토 12/14).
export function effectiveTabSelection(selected: ReadonlySet<string>, chips: ReadonlyArray<TabChip>): Set<string> {
  return new Set([...selected].filter((k) => chips.some((c) => c.key === k)));
}

// 검색어가 일괄 완료 범위를 "좁힌" 것으로 치는 최소 길이 — 한 글자("1" 등)는 사실상 전부라 치지 않는다.
export const MIN_BULK_SEARCH_LEN = 2;

export type BulkPlan<R extends TabRow> = {
  // 완료로 바꿀 줄(각 줄의 전체 수량으로).
  changes: Array<{ r: R; n: number }>;
  viewers: number;
  quantity: number;
  // 계정ID 없는 시청자의 미완료 줄 — 처리 수량이 저장되지 않아 뺀다(줄마다 "ID 필요"와 같은 규칙).
  skippedNoId: number;
};

// 지금 조건(달·탭·상품·검색·상태)에 맞는 줄 중 미완료(배송 중·일부 완료)만 골라 전부 완료로 바꾸는 계획.
// 이미 완료인 줄은 건드리지 않는다(완료 시각이 새로 찍히지 않게).
export function planBulkComplete<R extends TabRow>(rows: R[]): BulkPlan<R> {
  const changes: Array<{ r: R; n: number }> = [];
  const viewers = new Set<string>();
  let quantity = 0;
  let skippedNoId = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.aKey)) continue;
    seen.add(r.aKey);
    if (r.alloc.allocated >= r.ref.quantity) continue;
    if (!r.v.fanId.trim()) {
      skippedNoId += 1;
      continue;
    }
    changes.push({ r, n: r.ref.quantity });
    viewers.add(r.v.key);
    quantity += r.ref.quantity - r.alloc.allocated;
  }
  return { changes, viewers: viewers.size, quantity, skippedNoId };
}
