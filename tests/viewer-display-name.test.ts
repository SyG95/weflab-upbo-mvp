// 시청자 표시 이름 규칙(lib/viewerDisplayName.ts) 검증.
// 배경: 깡총총 건의 2026-12-08 — 닉네임을 자주 바꾸는 시청자가 옛 이름으로 보여 헷갈린다.
// 규칙: 직접 정한 이름 > 가장 최근 닉네임 > 원래 이름. 계정ID 없는 기록은 절대 안 바꾼다.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_VIEWER_DISPLAY_NAME_LEN,
  applyViewerNamesToHoldings,
  buildViewerNameIndex,
  foldViewerDisplayNameEdits,
  normalizeViewerNameMode,
  sanitizeViewerDisplayName,
  sanitizeViewerDisplayNames,
  suggestViewerAccountId,
  viewerMatchesQuery,
  type ViewerDisplayNames,
  type ViewerNameSource,
} from "../lib/viewerDisplayName";
import type { ViewerHolding } from "../lib/api";

// 아래 규칙 테스트 대부분은 "최근 닉네임 자동"(auto)을 켠 시트 기준이다.
const autoIndex = (entries: readonly ViewerNameSource[], custom?: ViewerDisplayNames | null) =>
  buildViewerNameIndex(entries, custom, "auto");

const e = (fanId: string, fanNickname: string, donateTimeText: string, createdAt = "", sourceKey = "") => ({
  fanId,
  fanNickname,
  donateTimeText,
  createdAt,
  sourceKey,
});

test("가장 최근 후원 기록의 닉네임이 이름이 된다(입력 순서와 무관)", () => {
  const index = autoIndex([
    e("aaa", "옛이름", "2026-10-01 10:00:00"),
    e("aaa", "새이름", "2026-12-04 17:56:00"),
    e("aaa", "중간이름", "2026-11-01 10:00:00"),
  ]);
  assert.equal(index.nameOf("aaa", "옛이름"), "새이름");
  assert.deepEqual(index.aliasesOf("aaa"), ["새이름", "중간이름", "옛이름"]);
});

test("후원 시각이 같으면 나중에 만들어진 기록의 닉네임", () => {
  const index = autoIndex([
    e("aaa", "나중", "2026-12-04 17:56:00", "2026-12-06T04:37:00Z"),
    e("aaa", "먼저", "2026-12-04 17:56:00", "2026-12-05T06:17:00Z"),
  ]);
  assert.equal(index.nameOf("aaa", "x"), "나중");
});

test("직접 정한 이름이 최근 닉네임보다 우선하고, 비우면 최근 닉네임으로 돌아간다", () => {
  const entries = [e("aaa", "옛이름", "2026-10-01 10:00:00"), e("aaa", "새이름", "2026-12-04 17:56:00")];
  const withCustom = autoIndex(entries, { aaa: "총총이" });
  assert.equal(withCustom.nameOf("aaa", "옛이름"), "총총이");
  assert.equal(withCustom.customOf("aaa"), "총총이");
  const cleared = autoIndex(entries, { aaa: "" });
  assert.equal(cleared.nameOf("aaa", "옛이름"), "새이름");
  assert.equal(cleared.customOf("aaa"), "");
});

test("계정ID가 없는 기록은 이름을 절대 바꾸지 않는다", () => {
  const index = autoIndex(
    [e("", "닉만있음", "2026-12-01 10:00:00"), e("", "닉만있음2", "2026-12-02 10:00:00")],
    { "": "엉뚱한이름", 닉만있음: "닉네임을 열쇠로 넣어도" },
  );
  assert.equal(index.nameOf("", "닉만있음"), "닉만있음");
  assert.equal(index.nameOf(null, "닉만있음"), "닉만있음");
  assert.equal(index.nameOf(undefined, undefined), "");
  assert.deepEqual(index.aliasesOf(""), []);
});

test("괄호째 저장된 옛 계정ID와 깨끗한 계정ID는 같은 사람", () => {
  const index = autoIndex(
    [e("(aaa)", "옛이름", "2026-06-28 10:00:00"), e("aaa", "새이름", "2026-12-01 10:00:00")],
    { "(aaa)": "정한이름" },
  );
  assert.equal(index.nameOf("(aaa)", "옛이름"), "정한이름");
  assert.equal(index.nameOf("aaa", "옛이름"), "정한이름");
  assert.deepEqual(index.aliasesOf("(aaa)"), ["새이름", "옛이름"]);
});

test("기록이 없는 계정(양도로만 받은 사람)은 넘어온 이름 그대로", () => {
  const index = autoIndex([e("aaa", "새이름", "2026-12-01 10:00:00")]);
  assert.equal(index.nameOf("zzz", "받은사람"), "받은사람");
});

test("닉네임이 빈 기록은 최근 닉네임 후보에서 뺀다", () => {
  const index = autoIndex([e("aaa", "이름있음", "2026-10-01 10:00:00"), e("aaa", "  ", "2026-12-04 10:00:00")]);
  assert.equal(index.nameOf("aaa", ""), "이름있음");
});

test("이름 정리: 줄바꿈·제어문자·보이지 않는 방향 문자 제거, 공백 1칸, 길이 제한", () => {
  assert.equal(sanitizeViewerDisplayName("  총총\n이\t "), "총총 이");
  assert.equal(sanitizeViewerDisplayName("a\u202eb\u200bc"), "a b c");
  assert.equal(sanitizeViewerDisplayName(123), "");
  assert.equal(sanitizeViewerDisplayName(null), "");
  const long = sanitizeViewerDisplayName("가".repeat(100));
  assert.equal([...long].length, MAX_VIEWER_DISPLAY_NAME_LEN);
  // 이모지가 반쪽으로 잘리지 않는다.
  const emoji = sanitizeViewerDisplayName("💛".repeat(100));
  assert.equal([...emoji].length, MAX_VIEWER_DISPLAY_NAME_LEN);
  assert.ok(!emoji.includes("\ufffd"));
});

test("바깥에서 온 지도는 모양이 아니면 버리고, 빈 이름·빈 계정ID는 뺀다", () => {
  assert.deepEqual(sanitizeViewerDisplayNames(null), {});
  assert.deepEqual(sanitizeViewerDisplayNames(["a"]), {});
  assert.deepEqual(sanitizeViewerDisplayNames({ "(aaa)": " 이름 ", bbb: "", "": "x", ccc: 3 }), { aaa: "이름" });
});

test("보유 현황에 적용하면 이름만 바뀌고 묶음 열쇠·계정ID·내용은 그대로", () => {
  const holdings: ViewerHolding[] = [
    { key: "aaa", ownerId: "aaa", ownerName: "옛이름", items: [], maxProb: 1, total: 2 },
    { key: "닉만있음", ownerId: "", ownerName: "닉만있음", items: [], maxProb: 1, total: 1 },
  ];
  const index = autoIndex([e("aaa", "새이름", "2026-12-01 10:00:00")], { 닉만있음: "바뀌면안됨" });
  const out = applyViewerNamesToHoldings(holdings, index);
  assert.equal(out[0].ownerName, "새이름");
  assert.equal(out[0].key, "aaa");
  assert.equal(out[0].ownerId, "aaa");
  assert.equal(out[0].total, 2);
  assert.equal(out[1], holdings[1]);
  assert.equal(holdings[0].ownerName, "옛이름");
});

test("검색은 보이는 이름·계정ID·옛 닉네임 모두로 찾는다", () => {
  const index = autoIndex(
    [e("aaa", "옛이름", "2026-10-01 10:00:00"), e("aaa", "새이름", "2026-12-01 10:00:00")],
    { aaa: "총총이" },
  );
  assert.ok(viewerMatchesQuery(index, "aaa", "총총이", "총총"));
  assert.ok(viewerMatchesQuery(index, "aaa", "총총이", "옛이"));
  assert.ok(viewerMatchesQuery(index, "aaa", "총총이", "새이"));
  assert.ok(viewerMatchesQuery(index, "aaa", "총총이", "aa"));
  assert.ok(!viewerMatchesQuery(index, "aaa", "총총이", "없는말"));
  assert.ok(viewerMatchesQuery(index, "", "닉만있음", "닉만"));
});

test("이름 바꿈 기록은 계정ID별 최신 1건만 남고, 최신이 빈 이름이면 지워진 것", () => {
  const folded = foldViewerDisplayNameEdits([
    { fanId: "aaa", displayName: "최신" },
    { fanId: "bbb", displayName: "" },
    { fanId: "(aaa)", displayName: "옛값" },
    { fanId: "bbb", displayName: "지우기 전" },
    { fanId: "ccc", displayName: "  그대로  " },
    { fanId: "", displayName: "계정ID 없음" },
    null,
    "문자열",
    { fanId: 3, displayName: "숫자 ID" },
  ]);
  assert.deepEqual(folded, { aaa: "최신", ccc: "그대로" });
});

test("0을 안 채운 날짜 원문도 실제 시간 순서로 비교한다(문자열 비교 아님)", () => {
  const index = autoIndex([
    e("aaa", "구월", "2026-9-30 10:00"),
    e("aaa", "시월", "2026-10-01 09:00:00"),
  ]);
  assert.equal(index.nameOf("aaa", "x"), "시월");
});

test("손으로 넣은 기록(수동기록·교환)의 닉네임은 수집된 기록이 있으면 최근이어도 이름이 되지 않는다", () => {
  const index = autoIndex([
    e("aaa", "수집닉", "2026-10-01 09:00:00", "2026-10-01T00:05:00Z", "r:abc"),
    e("aaa", "손으로적음", "2026-12-08 09:00:00", "2026-12-08T00:05:00Z", "manual:1"),
    e("aaa", "교환닉", "", "2026-12-08T01:00:00Z", "exchange:2"),
  ]);
  assert.equal(index.nameOf("aaa", "x"), "수집닉");
  // 검색·안내용 목록에는 전부 남는다.
  assert.deepEqual([...index.aliasesOf("aaa")].sort(), ["교환닉", "손으로적음", "수집닉"].sort());
});

test("수집된 기록이 하나도 없으면 손으로 넣은 기록 중 가장 최근 닉네임(날짜 없는 것은 만든 시각으로)", () => {
  const index = autoIndex([
    e("aaa", "옛수동", "", "2026-08-01T00:00:00Z", "manual:1"),
    e("aaa", "새수동", "", "2026-12-01T00:00:00Z", "manual:2"),
  ]);
  assert.equal(index.nameOf("aaa", "x"), "새수동");
});

test("계정ID를 숨긴 시트의 팬 검색은 옛 닉네임으로 찾지 않는다", () => {
  const index = autoIndex(
    [e("aaa", "옛이름", "2026-10-01 10:00:00"), e("aaa", "새이름", "2026-12-01 10:00:00")],
    {},
  );
  assert.ok(viewerMatchesQuery(index, "aaa", "새이름", "옛이", true));
  assert.ok(!viewerMatchesQuery(index, "aaa", "새이름", "옛이", false));
  assert.ok(viewerMatchesQuery(index, "aaa", "새이름", "새이", false));
});

test("쿠폰 계정 자동 찾기: 지금 이름이 먼저, 옛 닉네임은 그다음", () => {
  const s = [
    { fanId: "aaa", fanNickname: "지금A", current: true },
    { fanId: "aaa", fanNickname: "별빛", current: false },
    { fanId: "bbb", fanNickname: "별빛", current: true },
  ];
  // "별빛"은 A의 옛 닉네임이자 B의 지금 이름 — 지금 이름인 B를 고른다.
  assert.deepEqual(suggestViewerAccountId(s, "별빛"), { accountId: "bbb", ambiguous: false });
  assert.deepEqual(suggestViewerAccountId(s, "지금A"), { accountId: "aaa", ambiguous: false });
  assert.deepEqual(suggestViewerAccountId(s, "없는이름"), { accountId: "", ambiguous: false });
});

test("쿠폰 계정 자동 찾기: 같은 이름에 계정이 둘 이상이면 고르지 않는다", () => {
  const sameCurrent = [
    { fanId: "aaa", fanNickname: "별빛", current: true },
    { fanId: "bbb", fanNickname: "별빛", current: true },
  ];
  assert.deepEqual(suggestViewerAccountId(sameCurrent, "별빛"), { accountId: "", ambiguous: true });
  const sameOld = [
    { fanId: "aaa", fanNickname: "옛별빛", current: false },
    { fanId: "bbb", fanNickname: "옛별빛", current: false },
    { fanId: "", fanNickname: "옛별빛", current: true },
  ];
  assert.deepEqual(suggestViewerAccountId(sameOld, "옛별빛"), { accountId: "", ambiguous: true });
  // 같은 계정이 괄호 유무로 두 번 실려도 한 계정으로 센다. current 표시가 없는 옛 모양은 지금 이름으로 본다.
  const dup = [
    { fanId: "(aaa)", fanNickname: "별빛" },
    { fanId: "aaa", fanNickname: "별빛" },
  ];
  assert.equal(suggestViewerAccountId(dup, "별빛").ambiguous, false);
});

// ── 시트별 켬/끔(sy 2026-12-09: 모두 적용이 아니라 원하는 사람만) ──

test("꺼진 시트(기본)는 아무것도 바꾸지 않는다 — 정해 둔 이름·최근 닉네임이 있어도", () => {
  const entries = [e("aaa", "옛이름", "2026-10-01 10:00:00"), e("aaa", "새이름", "2026-12-04 17:56:00")];
  const index = buildViewerNameIndex(entries, { aaa: "정한이름" }, "off");
  assert.equal(index.nameOf("aaa", "옛이름"), "옛이름");
  assert.deepEqual(index.aliasesOf("aaa"), []);
  assert.equal(index.customOf("aaa"), "");
  // 옛 닉네임으로는 안 찾아진다(보이는 이름·계정ID로만) — 이 기능이 생기기 전과 같은 검색.
  assert.equal(viewerMatchesQuery(index, "aaa", "옛이름", "새이름"), false);
  assert.equal(viewerMatchesQuery(index, "aaa", "옛이름", "옛이름"), true);
  const holdings = [{ key: "aaa", ownerId: "aaa", ownerName: "옛이름", items: [] }] as unknown as ViewerHolding[];
  assert.equal(applyViewerNamesToHoldings(holdings, index)[0], holdings[0]);
});

test("'내가 정한 시청자만'(manual): 정한 사람만 바뀌고 나머지는 최근 닉네임이 있어도 그대로", () => {
  const entries = [
    e("aaa", "옛이름", "2026-10-01 10:00:00"),
    e("aaa", "새이름", "2026-12-04 17:56:00"),
    e("bbb", "비옛", "2026-10-01 10:00:00"),
    e("bbb", "비새", "2026-12-04 17:56:00"),
  ];
  const index = buildViewerNameIndex(entries, { aaa: "정한이름" }, "manual");
  assert.equal(index.nameOf("aaa", "옛이름"), "정한이름");
  assert.equal(index.nameOf("bbb", "비옛"), "비옛");
  // 고를 수 있게 기록된 닉네임 목록은 준다(최근 순).
  assert.deepEqual(index.aliasesOf("bbb"), ["비새", "비옛"]);
  assert.equal(index.customOf("aaa"), "정한이름");
});

test("설정값이 없거나 모양이 이상하면 꺼짐(off)", () => {
  assert.equal(normalizeViewerNameMode(undefined), "off");
  assert.equal(normalizeViewerNameMode("on"), "off");
  assert.equal(normalizeViewerNameMode(true), "off");
  assert.equal(normalizeViewerNameMode("manual"), "manual");
  assert.equal(normalizeViewerNameMode("auto"), "auto");
});

test("manual: 이름은 정한 사람만 바뀌지만, 옛 닉네임 검색은 켠 시트 전체에 된다(의도)", () => {
  const entries = [e("bbb", "비옛", "2026-10-01 10:00:00"), e("bbb", "비새", "2026-12-04 17:56:00")];
  const index = buildViewerNameIndex(entries, {}, "manual");
  const holdings = [{ key: "bbb", ownerId: "bbb", ownerName: "비옛", items: [] }] as unknown as ViewerHolding[];
  assert.equal(applyViewerNamesToHoldings(holdings, index)[0], holdings[0]);
  assert.equal(viewerMatchesQuery(index, "bbb", "비옛", "비새"), true);
  assert.equal(viewerMatchesQuery(index, "bbb", "비옛", "비새", false), false);
});
