// 배송관리 탭 골라 보기 + 조건에 맞는 미완료 모두 완료(lib/deliveryTabBulk) — 문의 12/14.
// 핵심 보장: ① 탭 목록은 팬 탭 순서·실제 줄 있는 탭만, 탭 하나뿐이면 안 보임  ② 여러 탭 함께 고르기
//           ③ 선택은 순번이 아니라 탭 고유 열쇠 — 목록이 바뀌어도 다른 탭으로 안 옮겨 감
//           ④ 안 보이는 탭 선택은 쓰지 않음  ⑤ 일괄 완료는 미완료만·계정ID 없는 줄 제외·같은 줄 두 번 안 셈
import {
  NO_TAB,
  effectiveTabSelection,
  inTabs,
  listTabChips,
  planBulkComplete,
  tabKeyOf,
  type TabRow,
} from '../lib/deliveryTabBulk';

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
const ids = (rs: TabRow[]) => rs.map((r) => r.aKey.split('@@')[2]);

const tabs = [
  { key: 'rid-yeok', label: '역팬' },
  { key: 'rid-a', label: '방셀A' },
  { key: 'rid-b', label: '방셀B' },
  { key: 'rid-song', label: '노래' },
];
const rows = [
  row('a', 'aa', 0, 2, 0, 'e1'), // 역팬
  row('b', 'bb', 0, 1, 1, 'e2'), // 역팬 완료
  row('a', 'aa', 1, 3, 1, 'e3'), // 방셀A 일부
  row('c', 'cc', 2, 1, 0, 'e4'), // 방셀B
  row('d', '', 0, 1, 0, 'e5'), // 역팬 — 계정ID 없음
  row('a', 'aa', undefined, 1, 0, 'e6'), // 탭 없음(보관 룰렛)
];

// ── 탭 열쇠 ──
assertEq(tabKeyOf(rows[0], tabs), 'rid-yeok', '순번 → 탭 고유 열쇠');
assertEq(tabKeyOf(rows[5], tabs), NO_TAB, '탭 없는 조각 → 탭 없음');
assertEq(tabKeyOf(row('z', 'zz', 9, 1, 0, 'e9'), tabs), NO_TAB, '목록 밖 순번 → 탭 없음(엉뚱한 탭으로 안 감)');

// ── 탭 목록 ──
assertEq(
  listTabChips(rows, tabs).map((c) => [c.key, c.label, c.total, c.remain]),
  [
    ['rid-yeok', '역팬', 4, 3],
    ['rid-a', '방셀A', 3, 2],
    ['rid-b', '방셀B', 1, 1],
    [NO_TAB, '탭 없음', 1, 1],
  ],
  '팬 탭 순서 그대로·줄 없는 탭(노래) 빠짐·탭 없음은 맨 뒤',
);
assertEq(listTabChips([rows[0], rows[1]], tabs), [], '탭 하나뿐이면 고를 일 없음 → 빈 목록');
assertEq(listTabChips([rows[5]], tabs), [], '탭 없음만 있으면 빈 목록');
assertEq(listTabChips([rows[0], rows[5]], tabs).length, 2, '탭 하나 + 탭 없음 → 둘 다 보임');
assertEq(listTabChips([], tabs), [], '줄 없음 → 빈 목록');

// ── 여러 탭 함께 고르기 ──
const sel = new Set(['rid-a', 'rid-b']);
assertEq(ids(rows.filter((r) => inTabs(r, sel, tabs))), ['e3', 'e4'], '방셀A+B 만');
assertEq(rows.filter((r) => inTabs(r, new Set(), tabs)).length, rows.length, '고른 탭 없음 = 전부');
assertEq(ids(rows.filter((r) => inTabs(r, new Set([NO_TAB]), tabs))), ['e6'], '탭 없음만');

// ── 목록이 바뀌어도 고른 탭이 다른 탭으로 안 옮겨 감(독립 검토 12/14) ──
// 새로 불러와 앞의 "역팬" 탭이 사라지고 순번이 하나씩 당겨진 경우: 같은 기록이 이제 순번 1 → 여전히 방셀B.
const tabsAfter = [tabs[1], tabs[2]];
const rowsAfter = [row('a', 'aa', 0, 3, 1, 'e3'), row('c', 'cc', 1, 1, 0, 'e4')];
assertEq(ids(rowsAfter.filter((r) => inTabs(r, new Set(['rid-b']), tabsAfter))), ['e4'], '방셀B 선택은 방셀B 그대로');

// ── 안 보이는 탭 선택은 쓰지 않음 ──
const chips = listTabChips(rows, tabs);
assertEq([...effectiveTabSelection(new Set(['rid-a', 'rid-song']), chips)], ['rid-a'], '줄 없는 탭(노래) 선택은 버림');
assertEq([...effectiveTabSelection(new Set(['rid-a']), [])], [], '탭 버튼 줄이 숨으면 선택도 비움');

// ── 일괄 완료 계획 ──
const yeok = rows.filter((r) => inTabs(r, new Set(['rid-yeok']), tabs));
const plan = planBulkComplete(yeok);
assertEq(plan.changes.map((c) => [ids([c.r])[0], c.n]), [['e1', 2]], '역팬: 미완료만 전체 수량으로, 완료 줄·ID 없는 줄 제외');
assertEq([plan.viewers, plan.quantity, plan.skippedNoId], [1, 2, 1], '역팬: 1명·2개·ID 없음 1건');

const bang = planBulkComplete(rows.filter((r) => inTabs(r, sel, tabs)));
assertEq(bang.changes.map((c) => [ids([c.r])[0], c.n]), [['e3', 3], ['e4', 1]], '방셀: 일부 완료 줄은 남은 만큼 채워 전체 수량으로');
assertEq([bang.viewers, bang.quantity], [2, 3], '방셀: 2명·남은 3개(일부 완료분 1개 빼고)');

assertEq(planBulkComplete([rows[0], rows[0]]).changes.length, 1, '같은 줄이 두 번 와도 한 번만');
assertEq(planBulkComplete([rows[1]]).changes.length, 0, '이미 완료 → 바꿀 것 없음');
assertEq(planBulkComplete([]), { changes: [], viewers: 0, quantity: 0, skippedNoId: 0 }, '빈 입력');

console.log(`delivery-tab-bulk: ${passed} checks passed`);
