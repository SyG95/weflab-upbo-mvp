// 배송관리 시청자별 표의 "같은 상품 합친 줄" — 표시·입력 배분 전용 순수 함수(테스트 대상).
// 장부(delivery_progress)·배정 힌트 저장 규칙은 바꾸지 않는다. 합친 줄에 넣은 완료 수량을
// 낱개 줄(후원 조각)별 수량으로 나눠 주기만 하고, 실제 반영은 기존 낱개 수정 경로가 한다.

export type GroupableRow = {
  aKey: string;
  it: { itemName: string; amountRangeLabel?: string };
  ref: { quantity: number; recordedAtMs?: number | null };
  alloc: { allocated: number };
};

// 상품 묶음 키 — 상단 상품별 합계 칩(summarizeProducts)과 같은 규칙:
// 룰렛 금액(555·888 등)이 달라도 상품명이 같으면 한 묶음, 정가만 따로.
export function productGroupKey(r: GroupableRow): string {
  return `${r.it.amountRangeLabel === '정가' ? 'f' : 'r'}@@${r.it.itemName}`;
}

// 들어온 줄 순서를 그대로 지키며 상품별로 묶는다(묶음 순서 = 묶음의 첫 줄이 나온 자리).
// 표는 이미 "미완료 오래된 순 → 완료 최근 순"으로 정렬돼 오므로, 가장 밀린 상품이 위로 온다.
export function groupRowsByProduct<R extends GroupableRow>(rows: R[]): Array<{ key: string; rows: R[] }> {
  const map = new Map<string, R[]>();
  for (const r of rows) {
    const k = productGroupKey(r);
    const arr = map.get(k);
    if (arr) arr.push(r);
    else map.set(k, [r]);
  }
  return [...map].map(([key, rs]) => ({ key, rows: rs }));
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// 오래된 순(시각 없는 조각은 맨 뒤, 동률은 aKey) — 장부 FIFO(allocateDeliveryToRefs)와 같은 방향.
function oldestFirstIndex(rows: GroupableRow[]): number[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const am = a.r.ref.recordedAtMs ?? Number.POSITIVE_INFINITY;
      const bm = b.r.ref.recordedAtMs ?? Number.POSITIVE_INFINITY;
      return am === bm ? compareText(a.r.aKey, b.r.aKey) : am < bm ? -1 : 1;
    })
    .map((x) => x.i);
}

// 합친 줄에 완료 수량 requested 를 넣었을 때 낱개 줄별 새 완료 수량(입력 순서와 같은 자리).
// 지금 값에서 "달라진 만큼만" 움직인다 — 낱개로 골라 둔 완료를 갈아엎지 않기 위해:
//  · 늘리면: 오래된 줄부터 빈자리를 채운다.
//  · 줄이면: 최근 줄부터 완료를 푼다(가장 밀린 것의 완료가 마지막까지 남는다).
export function planGroupCounts(rows: GroupableRow[], requested: number): number[] {
  const next = rows.map((r) => Math.max(0, Math.min(r.ref.quantity, Math.trunc(r.alloc.allocated))));
  const total = rows.reduce((n, r) => n + Math.max(0, r.ref.quantity), 0);
  const current = next.reduce((n, x) => n + x, 0);
  const target = Number.isFinite(requested) ? Math.max(0, Math.min(total, Math.trunc(requested))) : current;
  const order = oldestFirstIndex(rows);
  if (target > current) {
    let left = target - current;
    for (const i of order) {
      if (left <= 0) break;
      const room = rows[i].ref.quantity - next[i];
      if (room <= 0) continue;
      const take = Math.min(room, left);
      next[i] += take;
      left -= take;
    }
  } else if (target < current) {
    let left = current - target;
    for (const i of [...order].reverse()) {
      if (left <= 0) break;
      const take = Math.min(next[i], left);
      next[i] -= take;
      left -= take;
    }
  }
  return next;
}
