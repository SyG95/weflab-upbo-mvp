// 배송관리(FinalDeliveryView) "탭 골라 보기" + "조건에 맞는 미완료 모두 완료" — 표시·초안 계산 전용 순수 함수.
// 문의(12/14): 역팬처럼 한 번에 보내는 업보를 시청자마다 찾아 완료 누르기 힘들다 / 방셀a·b 탭만 모아 보고 싶다.
// 저장은 하지 않는다. 화면은 여기서 고른 줄을 초안으로 바꾸고, 사람이 "저장"을 눌러야 운영 DB 에 반영된다.

export type TabRow = {
  v: { key: string; fanId: string };
  ref: { tab?: number; quantity: number };
  alloc: { allocated: number; state: 'done' | 'part' | 'pending' };
  aKey: string;
};

// 탭이 없는 조각(팬 화면에 안 보이는 기록 — 보관한 룰렛 등)의 열쇠.
export const NO_TAB = 'none';

export const tabKeyOf = (r: TabRow): string => (typeof r.ref.tab === 'number' ? String(r.ref.tab) : NO_TAB);

// 고른 탭이 없으면 전부, 있으면 고른 탭의 줄만.
export const inTabs = (r: TabRow, selected: ReadonlySet<string>): boolean => selected.size === 0 || selected.has(tabKeyOf(r));

export type TabChip = { key: string; label: string; total: number; remain: number };

// 탭 버튼 목록 — 팬 화면 탭 순서 그대로, 실제 줄이 있는 탭만. 맨 뒤에 "탭 없음"(있을 때만).
// 숫자는 넘겨준 줄(지금 달)의 합. 탭이 하나뿐이면(탭 없음 제외) 고를 일이 없으니 빈 목록.
export function listTabChips(rows: TabRow[], tabs: ReadonlyArray<{ label: string }>): TabChip[] {
  const sums = new Map<string, { total: number; remain: number }>();
  for (const r of rows) {
    const k = tabKeyOf(r);
    const cur = sums.get(k) ?? { total: 0, remain: 0 };
    cur.total += r.ref.quantity;
    cur.remain += r.ref.quantity - r.alloc.allocated;
    sums.set(k, cur);
  }
  const chips: TabChip[] = [];
  tabs.forEach((t, i) => {
    const s = sums.get(String(i));
    if (s) chips.push({ key: String(i), label: t.label, ...s });
  });
  const none = sums.get(NO_TAB);
  if (chips.length < 2 && !(chips.length === 1 && none)) return [];
  if (none) chips.push({ key: NO_TAB, label: '탭 없음', ...none });
  return chips;
}

export type BulkPlan<R extends TabRow> = {
  // 완료로 바꿀 줄(각 줄의 전체 수량으로).
  changes: Array<{ r: R; n: number }>;
  viewers: number;
  quantity: number;
  // 계정ID 없는 시청자의 미완료 줄 — 처리 수량이 저장되지 않아 뺀다(줄마다 "ID 필요"와 같은 규칙).
  skippedNoId: number;
};

// 지금 조건(달·탭·검색·상태)에 맞는 줄 중 미완료(배송 중·일부 완료)만 골라 전부 완료로 바꾸는 계획.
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
