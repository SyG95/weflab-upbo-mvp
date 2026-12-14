// 룰렛 탭 맨 앞 "전체" 칩(prependAllRouletteTab, 2026-12-14 sy "전체 칩을 넣되 선택지로") — 켜짐/꺼짐·정가 분리·기본 선택.
import test from "node:test";
import assert from "node:assert/strict";
import { prependAllRouletteTab } from "../lib/fanRouletteView";
import { selectVisibleFanTabs } from "../lib/fanVisibleTabs";

type P = { key: string; label: string; members: string[] };
const part = (key: string, ...members: string[]): P => ({ key, label: key, members });
const makeAll = (ns: P[]): P => ({ key: "__all__", label: "전체", members: ns.flatMap((p) => p.members) });

test("끔: 입력과 같은 목록(새 배열)", () => {
  const parts = [part("named:0", "a"), part("named:1", "b")];
  const out = prependAllRouletteTab(parts, false, makeAll);
  assert.deepEqual(out, parts);
  assert.notEqual(out, parts);
});

test("켬 + 룰렛 둘 이상: 맨 앞에 전체, 나머지 순서 그대로", () => {
  const parts = [part("named:0", "a"), part("named:1", "b"), part("named:2", "c")];
  const out = prependAllRouletteTab(parts, true, makeAll);
  assert.deepEqual(out.map((p) => p.key), ["__all__", "named:0", "named:1", "named:2"]);
  assert.deepEqual(out[0].members, ["a", "b", "c"]);
});

test("정가는 전체에 넣지 않고 따로 남긴다, 기타는 합친다", () => {
  const parts = [part("named:0", "a"), part("__other__", "o"), part("__fixed__", "f")];
  const out = prependAllRouletteTab(parts, true, makeAll);
  assert.deepEqual(out.map((p) => p.key), ["__all__", "named:0", "__other__", "__fixed__"]);
  assert.deepEqual(out[0].members, ["a", "o"]);
});

test("합칠 룰렛이 하나뿐이면(정가만 곁들임) 전체 칩을 만들지 않는다", () => {
  const parts = [part("named:0", "a"), part("__fixed__", "f")];
  assert.deepEqual(prependAllRouletteTab(parts, true, makeAll).map((p) => p.key), ["named:0", "__fixed__"]);
  assert.deepEqual(prependAllRouletteTab([part("named:0", "a")], true, makeAll).map((p) => p.key), ["named:0"]);
  assert.deepEqual(prependAllRouletteTab([], true, makeAll), []);
});

test("팬이 탭을 안 고르고 들어오면 전체가 골라지고, 고른 룰렛은 그대로 유지", () => {
  const g = (key: string, n: number) => ({ key, viewers: Array.from({ length: n }, () => ({ items: [1] })) });
  const groups = [g("__all__", 3), g("named:0", 2), g("named:1", 1)];
  assert.equal(selectVisibleFanTabs(groups).activeGroup?.key, "__all__");
  assert.equal(selectVisibleFanTabs(groups, "named:1").activeGroup?.key, "named:1");
  // 전체 칩을 끈 뒤 옛 주소(?rtab=__all__)로 와도 첫 룰렛으로 돌아간다.
  assert.equal(selectVisibleFanTabs(groups.slice(1), "__all__").activeGroup?.key, "named:0");
});
