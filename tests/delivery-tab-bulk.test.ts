// 배송관리 탭 골라 보기 + 조건에 맞는 미완료 모두 완료(lib/deliveryTabBulk) — 문의 12/14.
// 핵심 보장: ① 탭 목록은 팬 탭 순서·실제 줄 있는 탭만, 탭 하나뿐이면 안 보임  ② 여러 탭 함께 고르기
//           ③ 일괄 완료는 미완료만(완료 줄은 안 건드림)·계정ID 없는 줄은 빼고 센다  ④ 같은 줄 두 번 안 셈
import { NO_TAB, inTabs, listTabChips, planBulkComplete, tabKeyOf, type TabRow } from '../lib/deliveryTabBulk';

let passed = 0;
function assertEq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
  passed += 1;
}

const row = (vKey: string, fanId: string, tab: number | undefined, quantity: number, allocated: number, entry: string): TabRow => ({
  v: { key: vKey, fanId },
  ref: { ...(tab === undefined ? {} : { tab }), quantity },
  alloc: { allocated, state: allocated >= quantity ? 'done' : allocated > 0 ? 'part' : 'pending' },
  aKey: `${vKey}@@x@@${entry}`,
});

const tabs = [{ label: '역팬' }, { label: '방셀A' }, { label: '방셀B' }, { label: '노래' }];
const rows = [
  row('a', 'aa', 0, 2, 0, 'e1'), // 역팬
  row('b', 'bb', 0, 1, 1, 'e2'), // 역팬 완료
  row('a', 'aa', 1, 3, 1, 'e3'), // 방셀A 일부
  row('c', 'cc', 2, 1, 0, 'e4'), // 방셀B
  row('d', '', 0, 1, 0, 'e5'), // 역팬 — 계정ID 없음
  row('a', 'aa', undefined, 1, 0, 'e6'), // 탭 없음(보관 룰렛)
];

// ── 탭 목록 ──
assertEq(tabKeyOf(rows[0]), '0', '탭 순번 → 열쇠');
assertEq(tabKeyOf(rows[5]), NO_TAB, '탭 없는 조각 → none');
assertEq(
  listTabChips(rows, tabs).map((c) => [c.key, c.label, c.total, c.remain]),
  [
    ['0', '역팬', 4, 3],
    ['1', '방셀A', 3, 2],
    ['2', '방셀B', 1, 1],
    ['none', '탭 없음', 1, 1],
  ],
  '팬 탭 순서 그대로·줄 없는 탭(노래) 빠짐·탭 없음은 맨 뒤',
);
assertEq(listTabChips([rows[0], rows[1]], tabs), [], '탭 하나뿐이면 고를 일 없음 → 빈 목록');
assertEq(listTabChips([rows[5]], tabs), [], '탭 없음만 있으면 빈 목록');
assertEq(listTabChips([rows[0], rows[5]], tabs).length, 2, '탭 하나 + 탭 없음 → 둘 다 보임');
assertEq(listTabChips([], tabs), [], '줄 없음 → 빈 목록');

// ── 여러 탭 함께 고르기 ──
const sel = new Set(['1', '2']);
assertEq(rows.filter((r) => inTabs(r, sel)).map((r) => r.aKey.split('@@')[2]), ['e3', 'e4'], '방셀A+B 만');
assertEq(rows.filter((r) => inTabs(r, new Set())).length, rows.length, '고른 탭 없음 = 전부');
assertEq(rows.filter((r) => inTabs(r, new Set([NO_TAB]))).map((r) => r.aKey.split('@@')[2]), ['e6'], '탭 없음만');

// ── 일괄 완료 계획 ──
const yeok = rows.filter((r) => inTabs(r, new Set(['0'])));
const plan = planBulkComplete(yeok);
assertEq(plan.changes.map((c) => [c.r.aKey.split('@@')[2], c.n]), [['e1', 2]], '역팬: 미완료만 전체 수량으로, 완료 줄·ID 없는 줄 제외');
assertEq([plan.viewers, plan.quantity, plan.skippedNoId], [1, 2, 1], '역팬: 1명·2개·ID 없음 1건');

const bang = planBulkComplete(rows.filter((r) => inTabs(r, sel)));
assertEq(bang.changes.map((c) => [c.r.aKey.split('@@')[2], c.n]), [['e3', 3], ['e4', 1]], '방셀: 일부 완료 줄은 남은 만큼 채워 전체 수량으로');
assertEq([bang.viewers, bang.quantity], [2, 3], '방셀: 2명·남은 3개(일부 완료분 1개 빼고)');

assertEq(planBulkComplete([rows[0], rows[0]]).changes.length, 1, '같은 줄이 두 번 와도 한 번만');
assertEq(planBulkComplete([rows[1]]).changes.length, 0, '이미 완료 → 바꿀 것 없음');
assertEq(planBulkComplete([]), { changes: [], viewers: 0, quantity: 0, skippedNoId: 0 }, '빈 입력');

console.log(`delivery-tab-bulk: ${passed} checks passed`);
