'use client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { AggItem, ViewerSummary } from '../../lib/api';
import { monthLabel as fanMonthLabel } from '../../lib/designPreview';
// 배송관리(관리자)의 월 이름은 그대로 "기타" — 팬 화면 월 축만 "날짜 없음"으로 바뀌었다(2026-09-21 B1, 불변 조건 4).
const monthLabel = (m: string) => (m === 'etc' ? '기타' : fanMonthLabel(m));
import { resolveBucketId } from '../../lib/deliveryPeriod';
import { AGE_OLD_DAYS, ageDaysFrom } from '../../lib/deliveryAge';
import { splitMonthGroups, summarizeProducts } from '../../lib/deliverySummary';
import { groupRowsByProduct, planGroupCounts, productGroupKey } from '../../lib/deliveryGroup';
import { soopStationUrl } from '../../lib/soopStation';
import { productNoteKey, productNotePreview, type ProductNote } from '../../lib/productNote';
import { MIN_BULK_SEARCH_LEN, NO_TAB, effectiveTabSelection, inTabs, listTabChips, planBulkComplete, type TabDef } from '../../lib/deliveryTabBulk';
import s from './FinalDelivery.module.css';

export type FinalDeliveryRow = {
  v: ViewerSummary;
  it: AggItem;
  ref: NonNullable<AggItem['refs']>[number];
  alloc: { allocated: number; state: 'done' | 'part' | 'pending'; doneAt: string | null };
  aKey: string;
};

type PeopleSort = 'overdue' | 'remaining' | 'name';
// 상품 메모 창을 열 대상(시청자 × 상품). productKey = 합친 줄 열쇠(productGroupKey).
export type ProductNoteTarget = {
  viewerKey: string;
  productKey: string;
  who: string;
  fanId: string;
  productName: string;
  isFixed: boolean;
};
// 시청자별 표 "같은 상품 합쳐 보기"(sy 12/14) — 켜고 끈 값은 그 브라우저에만 기억(운영 DB 쓰기 없음).
const MERGE_STORAGE_KEY = 'upbo-delivery-merge-products';
// 탭 목록 기본값 — 매번 새 배열이 되지 않게 모듈 상수(탭 버튼 계산이 그릴 때마다 다시 돌지 않게).
const NO_TABS: ReadonlyArray<TabDef> = [];

// 시각 출처 배지 — 후원 원문 시각(donate)은 배지 없음.
const KIND_BADGE: Record<string, { label: string; title: string } | undefined> = {
  manual: { label: '수동', title: '수동기록 — 원문 후원 시각이 없어 기록 생성 시각' },
  manual_dated: { label: '수동', title: '수동기록 — 위플랩 원문이 아니라 스트리머가 적은 후원 날짜' },
  exchange: { label: '교환', title: '교환으로 받은 기록 — 교환된 시각이라 실제 대기 기간보다 짧아 보일 수 있어요' },
  created: { label: '반영', title: '원문 후원 시각을 해석하지 못해 시트 반영 시각' },
};

// Use identical ordering in Node and browser, including equal-date rows.
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const monthOf = (r: FinalDeliveryRow) =>
  resolveBucketId({ mode: 'monthly', cutoffs: [] }, r.ref.recordedAtMs ?? null, r.ref.recordedKind ?? null).replace(/^m:/, '');
const dayOf = (r: FinalDeliveryRow) =>
  monthOf(r) === 'etc' ? '기타' : new Date((r.ref.recordedAtMs ?? 0) + 9 * 3600000).toISOString().slice(0, 10);
const qty = (rs: FinalDeliveryRow[]) => rs.reduce((n, r) => n + r.ref.quantity, 0);
const done = (rs: FinalDeliveryRow[]) => rs.reduce((n, r) => n + r.alloc.allocated, 0);
const isPending = (r: FinalDeliveryRow) => r.alloc.state !== 'done';
// 시각 없는 조각(기타)은 어느 방향이든 맨 뒤.
const tsOf = (r: FinalDeliveryRow) => (typeof r.ref.recordedAtMs === 'number' ? r.ref.recordedAtMs : null);
const oldestFirst = (a: FinalDeliveryRow, b: FinalDeliveryRow) => {
  const ta = tsOf(a), tb = tsOf(b);
  if (ta === null || tb === null) return ta === tb ? compareText(a.aKey, b.aKey) : ta === null ? 1 : -1;
  return ta - tb || compareText(a.aKey, b.aKey);
};
const newestFirst = (a: FinalDeliveryRow, b: FinalDeliveryRow) => {
  const ta = tsOf(a), tb = tsOf(b);
  if (ta === null || tb === null) return ta === tb ? compareText(a.aKey, b.aKey) : ta === null ? 1 : -1;
  return tb - ta || compareText(a.aKey, b.aKey);
};
// 처리 대기열 순서: 미완료(오래된 순) → 완료(최근 순). 포로미 "오래된 업보부터" + 완료분은 최근 보낸 것 확인용.
// isPend 는 "이번 세션에 손댄 줄은 아직 미완료 자리에 둔다" 같은 예외를 끼워 넣기 위한 판정 함수.
const makeQueueOrder = (isPend: (r: FinalDeliveryRow) => boolean) => (a: FinalDeliveryRow, b: FinalDeliveryRow) => {
  const pa = isPend(a), pb = isPend(b);
  if (pa !== pb) return pa ? -1 : 1;
  return pa ? oldestFirst(a, b) : newestFirst(a, b);
};
function groups(rs: FinalDeliveryRow[], key: (r: FinalDeliveryRow) => string) {
  const m = new Map<string, FinalDeliveryRow[]>();
  for (const r of rs) {
    const k = key(r);
    const arr = m.get(k);
    if (arr) arr.push(r);
    else m.set(k, [r]);
  }
  return [...m];
}
// 시청자 한 묶음의 "가장 밀린" 미완료 조각 경과일(시각 있는 조각 기준). 미완료가 없으면 null.
function oldestPendingDays(rs: FinalDeliveryRow[], nowMs: number, isPend: (r: FinalDeliveryRow) => boolean = isPending): number | null {
  let oldest: number | null = null;
  for (const r of rs) {
    if (!isPend(r)) continue;
    const t = tsOf(r);
    if (t !== null && (oldest === null || t < oldest)) oldest = t;
  }
  return oldest === null ? null : ageDaysFrom(oldest, nowMs);
}

// 합친 줄 완료 수량 입력칸. 치는 동안의 글자는 칸이 따로 들고 있는다 — 빈 칸(지우고 새로 치는 중간)을
// 0 으로 받으면 묶음 전체가 풀렸다가 오래된 순으로 다시 채워져 낱개로 골라 둔 완료·완료 시각이 바뀌고,
// 빈 칸을 무시만 하면 칸이 옛 값으로 되돌아가 "2"를 쳐도 "12"가 된다(독립 검토 + 미러 실측 12/14).
// 숫자가 들어 있을 때만 반영하고, 칸을 벗어나면 실제 값으로 되돌린다.
function GroupCountInput({
  value,
  max,
  disabled,
  label,
  className,
  onCommit,
}: {
  value: number;
  max: number;
  disabled: boolean;
  label: string;
  className?: string;
  onCommit: (n: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      className={className}
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      step={1}
      value={text ?? String(value)}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === '') return;
        const n = Number(raw);
        if (Number.isFinite(n)) onCommit(Math.max(0, Math.min(max, Math.trunc(n))));
      }}
      onBlur={() => setText(null)}
    />
  );
}

export default function FinalDeliveryView({
  rows,
  initialMonth,
  disabled,
  onChange,
  onChangeMany,
  onNote,
  noteLabel = '메모',
  design = 'final',
  tabs = NO_TABS,
  productNotes,
  onProductNote,
}: {
  // 상품 메모(열쇠 = productNoteKey(viewerKey, productKey)). onProductNote 가 없으면(운영 저장값 로딩 중·실패) 메모 칸을 그리지 않는다.
  productNotes?: Record<string, ProductNote>;
  onProductNote?: (t: ProductNoteTarget) => void;
  // 메모 버튼 글자 — 시청자 이름 표시를 켠 시트는 "메모·이름"(DeliveryManager 가 정해 준다).
  noteLabel?: string;
  design?: string;
  // 팬 화면 탭 목록(순서 그대로). 줄 조각의 ref.tab 이 이 목록의 자리 — "탭 골라 보기"용(문의 12/14).
  tabs?: ReadonlyArray<{ key: string; label: string }>;
  rows: FinalDeliveryRow[];
  initialMonth: string;
  disabled: boolean;
  onChange: (r: FinalDeliveryRow, n: number) => void;
  // 합친 줄 입력 — 여러 낱개 줄을 한 번에(같은 장부 줄은 반드시 한 번에 고쳐야 앞 변경을 덮어쓰지 않는다).
  onChangeMany: (changes: Array<{ r: FinalDeliveryRow; n: number }>) => void;
  onNote: (v: ViewerSummary) => void;
}) {
  const [month, setMonth] = useState(initialMonth);
  const [view, setView] = useState<'viewers' | 'days' | 'sheet'>('viewers');
  const [search, setSearch] = useState('');
  // 고른 팬 탭(여러 개 가능, 빈 = 모든 탭). 이번 화면에서만 기억 — 저장값 없음.
  const [tabSel, setTabSel] = useState<Set<string>>(new Set());
  // 상품 칩을 눌러 고른 상품(sy 12/14 — 칩을 버튼으로). 모든 시청자에서 그 상품 줄만 남긴다. 이번 화면에서만 기억.
  const [productSel, setProductSel] = useState<{ key: string; name: string; isFixed: boolean } | null>(null);
  // "조건에 맞는 미완료 모두 완료" 확인 단계(한 번 더 눌러야 초안에 반영).
  const [bulkAsk, setBulkAsk] = useState(false);
  // 기본 = 미완료. 배송 화면의 일은 "남은 것"이라 잔여 0 시청자를 목록에서 뺀다(전체 상태는 선택).
  const [status, setStatus] = useState('pending');
  // 이번 세션에 손댄 줄(aKey) — 미완료 필터에서도 저장 전까지 자리 유지(완료 누르는 순간 줄이 사라져
  // 입력 포커스가 끊기고 되돌릴 대상이 없어지는 문제 방지). 상태·월·검색을 바꾸면 비운다.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [peopleSort, setPeopleSort] = useState<PeopleSort>('overdue');
  const [viewer, setViewer] = useState('');
  const [review, setReview] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [unreviewed, setUnreviewed] = useState(false);
  // 같은 상품 합쳐 보기(기본 켬) + 펼친 묶음(시청자 키·상품 키). 끄면 예전처럼 후원 한 건 = 한 줄.
  const [merge, setMerge] = useState(true);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(MERGE_STORAGE_KEY);
    } catch {
      saved = null; // 저장소를 못 쓰는 브라우저는 기본값(합쳐 보기)
    }
    // 브라우저 저장소는 화면을 그린 뒤에만 읽을 수 있어 여기서 한 번 상태를 맞춘다.
    if (saved === '0') setMerge(false);
  }, []);
  const changeMerge = (on: boolean) => {
    setMerge(on);
    try {
      window.localStorage.setItem(MERGE_STORAGE_KEY, on ? '1' : '0');
    } catch {
      /* 기억만 못 할 뿐 화면은 바뀐다 */
    }
  };
  const toggleOpen = (key: string) =>
    setOpened((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  // 완료된 달(잔여 0) 버튼은 기본 숨김(포로미 2026-09-22). 토글로 펼침 — 저장값 없이 이번 화면에서만.
  const [showDoneMonths, setShowDoneMonths] = useState(false);
  // 경과일 기준 시각 — 세션 고정(DeliveryManager 와 동일 관례).
  const [nowMs] = useState(() => Date.now());
  const currentYear = new Date(nowMs + 9 * 3600000).getUTCFullYear();

  const refined = design.startsWith('ref-');
  const reviewView = view === 'sheet' || (refined && view === 'days');
  // 탭 버튼 숫자 = 지금 달의 전체 줄(탭 고르기 전) 기준 잔여.
  const tabChips = useMemo(
    () => listTabChips(rows.filter((r) => month === 'all' || monthOf(r) === month), tabs),
    [rows, month, tabs],
  );
  // 실제로 쓰는 탭 선택 = 고른 것 중 지금 버튼으로 보이는 것만(버튼이 숨으면 선택도 쓰지 않는다).
  const activeTabs = useMemo(() => effectiveTabSelection(tabSel, tabChips), [tabSel, tabChips]);
  // 탭·상품을 고르면 달 버튼 숫자·잔여 합계도 그 기준으로 바뀐다(보이는 표와 숫자가 어긋나지 않게).
  const tabRows = useMemo(
    () =>
      activeTabs.size || productSel
        ? rows.filter((r) => inTabs(r, activeTabs, tabs) && (!productSel || productGroupKey(r) === productSel.key))
        : rows,
    [rows, activeTabs, tabs, productSel],
  );
  const monthGroups = useMemo(
    () => groups(tabRows, monthOf).sort(([a], [b]) => (a === 'etc' ? 1 : b === 'etc' ? -1 : compareText(a, b))),
    [tabRows],
  );
  // 잔여 0 달은 hidden — 단 지금 보고 있는 달은 절대 숨기지 않는다(마지막 건 완료·저장 순간 버튼이 사라지지 않게).
  const { shown: shownMonths, hidden: hiddenMonths } = useMemo(() => splitMonthGroups(monthGroups, month), [monthGroups, month]);
  const monthRows = useMemo(() => tabRows.filter((r) => month === 'all' || monthOf(r) === month), [tabRows, month]);
  const filtered = useMemo(
    () =>
      monthRows.filter(
        (r) =>
          (!search || `${r.v.fanNickname} ${r.v.fanId} ${r.it.itemName}${r.v.aliases?.length ? ` ${r.v.aliases.join(" ")}` : ""}`.toLowerCase().includes(search.toLowerCase())) &&
          (status === 'all' || touched.has(r.aKey) || (status === 'pending' ? isPending(r) : !isPending(r))) &&
          (!(reviewView && review && unreviewed) || !checked.has(r.aKey)),
      ),
    [monthRows, search, status, touched, reviewView, review, unreviewed, checked],
  );
  // 이번 세션에 손댄 줄은 완료로 바꿔도 자리를 지킨다(줄·시청자가 목록 아래로 튀어 입력 포커스가 끊기지 않게).
  // 저장·필터 변경 뒤 다시 계산되면 그때 완료 자리로 내려간다.
  const pendingOrTouched = useMemo(() => (r: FinalDeliveryRow) => isPending(r) || touched.has(r.aKey), [touched]);
  // 시청자별·시트 = 대기열 순서, 월별 기록(날짜 구분선) = 날짜 오름차순 한 줄기(기타는 맨 뒤 묶음).
  const queueRows = useMemo(() => [...filtered].sort(makeQueueOrder(pendingOrTouched)), [filtered, pendingOrTouched]);
  const ledgerRows = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        const ea = dayOf(a) === '기타', eb = dayOf(b) === '기타';
        if (ea !== eb) return ea ? 1 : -1;
        return oldestFirst(a, b);
      }),
    [filtered],
  );
  const viewers = useMemo(
    () =>
      groups(queueRows, (r) => r.v.key)
        .map(([id, rs]) => ({
          id,
          rs,
          nick: rs[0].v.fanNickname || rs[0].v.fanId,
          remain: qty(rs) - done(rs),
          doneQty: done(rs),
          age: oldestPendingDays(rs, nowMs),
          // 정렬 키는 "손댄 줄=아직 미완료" 기준 — 완료 누른 시청자가 목록 아래로 튀지 않게.
          sortRemain: rs.reduce((n, r) => n + (touched.has(r.aKey) ? r.ref.quantity : r.ref.quantity - r.alloc.allocated), 0),
          sortAge: oldestPendingDays(rs, nowMs, pendingOrTouched),
        }))
        .sort((a, b) => {
          if (peopleSort === 'name') return compareText(a.nick, b.nick);
          if (peopleSort === 'remaining') return b.sortRemain - a.sortRemain || compareText(a.nick, b.nick);
          // overdue: 오래 밀린 시청자 먼저, 미완료 없는 시청자는 뒤로.
          if (a.sortAge !== b.sortAge) return a.sortAge === null ? 1 : b.sortAge === null ? -1 : b.sortAge - a.sortAge;
          return b.sortRemain - a.sortRemain || compareText(a.nick, b.nick);
        }),
    [queueRows, peopleSort, nowMs, touched, pendingOrTouched],
  );
  const selected = viewers.find((p) => p.id === viewer) ?? viewers[0];
  // 옛 시청자별 목록의 "방송국 ↗" 와 같은 링크. 계정ID가 없으면 null → 그리지 않는다.
  const stationUrl = selected ? soopStationUrl(selected.rs[0].v.fanId) : null;
  // 선택한 시청자의 상품별 요약(여올 2026-09-24) — 아래 표에 보이는 줄(selected.rs)을 그대로 합산하므로
  // 달·검색·상태 필터와 항상 같이 움직인다. 미완료 보기면 잔여, 완료 보기면 완료 수량을 앞에 세운다.
  const productChips = useMemo(() => (selected ? summarizeProducts(selected.rs) : []), [selected]);
  // 선택한 시청자가 목록에서 사라지면(필터·검색·저장) 선택을 비워 첫 시청자로 돌아간다.
  // 폴백(viewers[0])을 state 에 확정하지는 않는다 — 운영 저장값 로딩 전 임시 목록의 1번을 굳혀 버리는 경합 방지.
  useEffect(() => {
    if (viewer && !viewers.some((p) => p.id === viewer)) setViewer('');
  }, [viewers, viewer]);
  const changeMonth = (m: string) => {
    setMonth(m);
    setTouched(new Set());
    setBulkAsk(false);
    const p = new URLSearchParams(window.location.search);
    p.set('month', m);
    window.history.replaceState(null, '', `${window.location.pathname}?${p}`);
  };
  const changeStatus = (v: string) => {
    setStatus(v);
    setTouched(new Set());
    setBulkAsk(false);
  };
  const changeSearch = (v: string) => {
    setSearch(v);
    setTouched(new Set());
    setBulkAsk(false);
  };
  // 탭 버튼: 누를 때마다 켜고 끈다(여러 개 함께). "모든 탭"(null)은 고른 것을 비운다.
  const toggleTab = (key: string | null) => {
    setTabSel((prev) => {
      if (key === null) return new Set();
      // 지금 안 보이는 탭에 남은 옛 선택은 버리고 시작한다(다른 달로 갔다 와도 숨은 선택이 되살아나지 않게).
      const next = effectiveTabSelection(prev, tabChips);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setTouched(new Set());
    setBulkAsk(false);
  };
  // 상품 칩: 누르면 그 상품만, 다시 누르면(또는 툴바의 ✕) 풀린다.
  const toggleProduct = (c: { key: string; name: string; isFixed: boolean } | null) => {
    setProductSel((prev) => (c === null || prev?.key === c.key ? null : c));
    setTouched(new Set());
    setBulkAsk(false);
  };
  // 일괄 완료는 탭·상품·검색(2글자 이상)으로 범위를 좁혔을 때만 — 조건 없이 "전부 완료"를 누르는 사고를 막는다.
  const searchNarrows = search.trim().length >= MIN_BULK_SEARCH_LEN;
  const narrowed = activeTabs.size > 0 || productSel !== null || searchNarrows;
  const bulkPlan = useMemo(() => planBulkComplete(narrowed ? filtered : []), [narrowed, filtered]);
  const bulkScopeText = [
    monthLabel(month),
    ...(activeTabs.size ? [tabChips.filter((c) => activeTabs.has(c.key)).map((c) => c.label).join(' · ')] : []),
    ...(productSel ? [`${productSel.name}${productSel.isFixed ? '(정가)' : ''}`] : []),
    ...(searchNarrows ? [`검색 "${search.trim()}"`] : []),
  ].join(' · ');
  const applyBulk = () => {
    setBulkAsk(false);
    if (!bulkPlan.changes.length) return;
    onChangeMany(bulkPlan.changes);
    setTouched((prev) => {
      const next = new Set(prev);
      for (const c of bulkPlan.changes) next.add(c.r.aKey);
      return next;
    });
  };
  const edit = (r: FinalDeliveryRow, n: number) => {
    onChange(r, n);
    setTouched((prev) => (prev.has(r.aKey) ? prev : new Set(prev).add(r.aKey)));
  };
  // 합친 줄에 완료 수량을 넣으면 늘린 만큼은 오래된 줄부터, 줄인 만큼은 최근 줄부터(planGroupCounts).
  // 묶음의 줄은 모두 "손댄 줄"로 표시해 미완료 보기에서도 저장 전까지 자리를 지킨다.
  const editGroup = (rs: FinalDeliveryRow[], n: number) => {
    const counts = planGroupCounts(rs, n);
    const changes = rs.flatMap((r, i) => (counts[i] !== r.alloc.allocated ? [{ r, n: counts[i] }] : []));
    if (!changes.length) return;
    onChangeMany(changes);
    setTouched((prev) => {
      const next = new Set(prev);
      for (const r of rs) next.add(r.aKey);
      return next;
    });
  };
  // 날짜 칸: 시각이 있으면 출처(후원 원문/수동/교환/반영)와 무관하게 날짜를 보여주고 출처만 배지로 구분한다.
  // (옛 시청자별 목록과 같은 규칙. "날짜 미확인"은 시각 자체가 없는 조각만.) 월 묶음(기타)은 그대로 둔다.
  const dateText = (r: FinalDeliveryRow) => {
    const t = tsOf(r);
    if (t === null) return '날짜 미확인';
    const d = new Date(t + 9 * 3600000).toISOString().slice(0, 10);
    return d.slice(0, 4) === String(currentYear) ? d.slice(5).replace('-', '.') : d.replaceAll('-', '.');
  };
  const kindBadge = (r: FinalDeliveryRow) => KIND_BADGE[r.ref.recordedKind ?? 'donate'];
  const rowAge = (r: FinalDeliveryRow) => {
    const t = tsOf(r);
    return isPending(r) && t !== null ? ageDaysFrom(t, nowMs) : null;
  };

  // 상품 메모 칸(상품 이름 옆 빈자리) — 메모가 있으면 앞부분을, 없으면 옅은 "+ 메모" 를 보여 주고 누르면 메모 창.
  const productNoteEl = (r: FinalDeliveryRow) => {
    // 운영 저장값을 못 불러왔으면(기존 메모를 모르는 상태) 그리지 않는다 — 빈 칸에 새로 써서 기존 메모를 덮지 않게.
    // 상품명이 비면 열쇠가 서버 검사에 걸리므로 그리지 않는다.
    if (!onProductNote || !r.it.itemName) return null;
    const productKey = productGroupKey(r);
    const note = productNotes?.[productNoteKey(r.v.key, productKey)];
    const preview = note ? productNotePreview(note.noteText, 28) || `사진 ${note.images.length}장` : '';
    const who = r.v.fanNickname || r.v.fanId;
    return (
      <button
        type="button"
        className={note ? s.pnoteOn : s.pnote}
        title={note ? note.noteText || '사진 메모' : '이 상품에 메모 달기'}
        aria-label={`${who} ${r.it.itemName} 상품 메모${note ? ` — ${preview}` : ' 달기'}`}
        onClick={(e) => {
          e.stopPropagation();
          onProductNote({
            viewerKey: r.v.key,
            productKey,
            who,
            fanId: r.v.fanId,
            productName: r.it.itemName,
            isFixed: r.it.amountRangeLabel === '정가',
          });
        }}
      >
        {note ? preview : '+ 메모'}
      </button>
    );
  };

  // 낱개 줄(후원 한 건). child = 합친 줄을 펼쳤을 때 그 아래 들여 보이는 줄.
  const rowEl = (r: FinalDeliveryRow, showViewer: boolean, child = false) => {
    const age = rowAge(r);
    return (
      <tr key={r.aKey} data-entry={r.ref.entryId} data-state={r.alloc.state} className={child ? s.childRow : undefined}>
        {reviewView && review && (
          <td>
            <input
              type="checkbox"
              aria-label={`${r.v.fanNickname} ${r.it.itemName} 검토 표시`}
              checked={checked.has(r.aKey)}
              onChange={(e) =>
                setChecked((prev) => {
                  const n = new Set(prev);
                  if (e.target.checked) n.add(r.aKey);
                  else n.delete(r.aKey);
                  return n;
                })
              }
            />
          </td>
        )}
        <td className={s.when}>
          {dateText(r)}
          {kindBadge(r) && (
            <span className={s.kind} title={kindBadge(r)?.title}>
              {kindBadge(r)?.label}
            </span>
          )}
          {age !== null && (
            <em className={s.age} data-old={age >= AGE_OLD_DAYS || undefined} title="후원일부터 오늘까지(그날=1일째)">
              {age}일째
            </em>
          )}
        </td>
        {showViewer && (
          <td>
            {r.v.fanNickname || r.v.fanId}
            <small>{r.v.fanId}</small>
          </td>
        )}
        <td className={s.product}>
          {r.it.itemName}
          <span className={s.tag}>{r.it.amountRangeLabel || '분류 없음'}</span>
          {/* 펼친 낱개 줄은 위 합친 줄과 같은 메모라 다시 그리지 않는다. */}
          {!child && productNoteEl(r)}
        </td>
        <td>{r.ref.quantity}</td>
        <td>
          <input
            className={s.count}
            type="number"
            inputMode="numeric"
            min={0}
            max={r.ref.quantity}
            step={1}
            value={r.alloc.allocated}
            disabled={disabled || !r.v.fanId.trim()}
            aria-label={`${r.v.fanNickname} ${r.it.itemName} ${dateText(r)} 완료 수량`}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) edit(r, Math.max(0, Math.min(r.ref.quantity, Math.trunc(n))));
            }}
          />
        </td>
        <td className={r.alloc.allocated < r.ref.quantity ? s.remaining : undefined}>{r.ref.quantity - r.alloc.allocated}</td>
        <td>
          <button
            className={r.alloc.state === 'done' ? s.done : s.pending}
            disabled={disabled || !r.v.fanId.trim()}
            onClick={() => edit(r, r.alloc.state === 'done' ? 0 : r.ref.quantity)}
            aria-label={`${r.v.fanNickname} ${r.it.itemName} ${dateText(r)} ${r.alloc.state === 'done' ? '배송 중으로 변경' : '완료 처리'}`}
          >
            {r.alloc.state === 'done' ? '완료 ✓' : r.alloc.state === 'part' ? '일부 완료' : '배송 중'}
          </button>
          {!r.v.fanId.trim() && <small>ID 필요</small>}
        </td>
      </tr>
    );
  };
  // 합친 줄(같은 시청자·같은 상품). 날짜·경과일 = 묶음에서 가장 오래된 것, 수량·완료·잔여 = 합계.
  // 완료 입력·상태 버튼은 editGroup(늘리면 오래된 줄부터, 줄이면 최근 줄부터)으로 낱개 줄에 나눠 넣는다.
  const groupEl = (key: string, rs: FinalDeliveryRow[], showViewer: boolean) => {
    const openKey = `${rs[0].v.key}\u0000${key}`;
    const isOpen = opened.has(openKey);
    const oldest = [...rs].sort(oldestFirst)[0];
    const total = qty(rs);
    const doneN = done(rs);
    const state = doneN >= total && total > 0 ? 'done' : doneN > 0 ? 'part' : 'pending';
    const age = oldestPendingDays(rs, nowMs);
    const labels = [...new Set(rs.map((r) => r.it.amountRangeLabel || '분류 없음'))].join(' · ');
    const name = rs[0].it.itemName;
    const who = rs[0].v.fanNickname;
    const locked = disabled || !rs[0].v.fanId.trim();
    return (
      <Fragment key={openKey}>
        <tr data-group={rs.length} data-state={state} data-open={isOpen || undefined} className={s.groupRow}>
          {reviewView && review && <td />}
          <td className={s.when}>
            {dateText(oldest)}
            {age !== null && (
              <em className={s.age} data-old={age >= AGE_OLD_DAYS || undefined} title="이 상품 중 가장 오래 밀린 후원부터 오늘까지(그날=1일째)">
                {age}일째
              </em>
            )}
          </td>
          {showViewer && (
            <td>
              {who || rs[0].v.fanId}
              <small>{rs[0].v.fanId}</small>
            </td>
          )}
          <td className={s.product}>
            <button
              type="button"
              className={s.groupToggle}
              aria-expanded={isOpen}
              title={isOpen ? '낱개 줄 접기' : `후원 ${rs.length}건 낱개로 펼치기`}
              onClick={() => toggleOpen(openKey)}
            >
              <span className={s.groupCaret} aria-hidden="true">
                {isOpen ? '▾' : '▸'}
              </span>
              {name}
              <span className={s.groupCount}>{rs.length}건</span>
            </button>
            <span className={s.tag}>{labels}</span>
            {productNoteEl(rs[0])}
          </td>
          <td>{total}</td>
          <td>
            <GroupCountInput
              className={s.count}
              value={doneN}
              max={total}
              disabled={locked}
              label={`${who} ${name} 합계 완료 수량(오래된 후원부터 채움)`}
              onCommit={(n) => editGroup(rs, n)}
            />
          </td>
          <td className={doneN < total ? s.remaining : undefined}>{total - doneN}</td>
          <td>
            <button
              className={state === 'done' ? s.done : s.pending}
              disabled={locked}
              onClick={() => editGroup(rs, state === 'done' ? 0 : total)}
              aria-label={`${who} ${name} ${rs.length}건 ${state === 'done' ? '모두 배송 중으로 변경' : '모두 완료 처리'}`}
            >
              {state === 'done' ? '완료 ✓' : state === 'part' ? '일부 완료' : '배송 중'}
            </button>
            {!rs[0].v.fanId.trim() && <small>ID 필요</small>}
          </td>
        </tr>
        {isOpen && rs.map((r) => rowEl(r, showViewer, true))}
      </Fragment>
    );
  };
  const table = (rs: FinalDeliveryRow[], showViewer = true, byDay = false, grouped = false) => (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <colgroup>
          {reviewView && review && <col style={{ width: 42 }} />}
          <col className={s.whenCol} />
          {showViewer && <col style={{ width: 125 }} />}
          <col />
          {[52, 62, 52, 90].map((w, i) => (
            <col key={i} style={{ width: w }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {reviewView && review && <th>검토</th>}
            <th>후원일</th>
            {showViewer && <th>시청자</th>}
            <th>상품</th>
            <th>수량</th>
            <th>완료</th>
            <th>잔여</th>
            <th>배송 상태</th>
          </tr>
        </thead>
        <tbody>
          {grouped
            ? groupRowsByProduct(rs).map((g) => (g.rows.length === 1 ? rowEl(g.rows[0], showViewer) : groupEl(g.key, g.rows, showViewer)))
            : rs.map((r, i) => (
                <Fragment key={r.aKey}>
                  {byDay && (i === 0 || dayOf(rs[i - 1]) !== dayOf(r)) && (
                    <tr className={s.dateDivider}>
                      <th colSpan={(showViewer ? 7 : 6) + (reviewView && review ? 1 : 0)}>
                        {dayOf(r).replaceAll('-', '.')}
                        <span>{rs.filter((x) => dayOf(x) === dayOf(r)).length}건</span>
                      </th>
                    </tr>
                  )}
                  {rowEl(r, showViewer)}
                </Fragment>
              ))}
        </tbody>
      </table>
    </div>
  );
  const monthButton = (m: string, rs: FinalDeliveryRow[]) => (
    <button key={m} aria-pressed={month === m} onClick={() => changeMonth(m)}>
      {monthLabel(m)}
      <small>{qty(rs)}개</small>
    </button>
  );
  const viewTabs = refined
    ? ([['viewers', '시청자별 목록'], ['days', '월별 기록']] as const)
    : ([['viewers', '시청자별 목록'], ['days', '월별 · 일별 기록'], ['sheet', '시트 보기']] as const);

  return (
    <div className={s.workspace}>
      <nav className={s.views} aria-label="관리 보기">
        {viewTabs.map(([id, label]) => (
          <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>
            {label}
          </button>
        ))}
      </nav>
      <nav className={s.months} aria-label="발생 월 선택">
        {monthButton('all', tabRows)}
        {(showDoneMonths ? monthGroups : shownMonths).map(([m, rs]) => monthButton(m, rs))}
        {month !== 'all' && !monthGroups.some(([m]) => m === month) && monthButton(month, [])}
        {hiddenMonths.length > 0 && (
          <button
            type="button"
            className={s.monthsMore}
            aria-pressed={showDoneMonths}
            title="남은 배송이 0인 달은 기본으로 숨겨요. 기록은 그대로 있어요."
            onClick={() => setShowDoneMonths((v) => !v)}
          >
            {showDoneMonths ? '완료된 달 접기' : `완료된 달 ${hiddenMonths.length}개 보기`}
          </button>
        )}
      </nav>
      {tabChips.length > 0 && (
        <nav className={`${s.months} ${s.tabs}`} aria-label="팬 탭 골라 보기">
          <span className={s.tabsLabel} title="룰렛·정가·지난 룰렛으로 나눈 탭이에요(팬 화면이 탭을 나눌 때와 같은 기준). 여러 개를 눌러 함께 볼 수 있어요.">
            탭
          </span>
          <button type="button" aria-pressed={activeTabs.size === 0} onClick={() => toggleTab(null)}>
            모든 탭
          </button>
          {tabChips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={activeTabs.has(c.key)}
              title={c.key === NO_TAB ? '팬 화면에 안 보이는 기록(보관한 룰렛 등)' : `${c.label} — 남은 ${c.remain}개 / 전체 ${c.total}개`}
              onClick={() => toggleTab(c.key)}
            >
              {c.label}
              <small>{c.remain > 0 ? `남은 ${c.remain}` : '완료'}</small>
            </button>
          ))}
        </nav>
      )}
      <div className={s.toolbar}>
        <input
          type="search"
          aria-label="시청자 또는 상품 검색"
          placeholder="시청자 · 아이디 · 상품 검색"
          value={search}
          onChange={(e) => changeSearch(e.target.value)}
        />
        {productSel && (
          <button
            type="button"
            className={s.productSel}
            onClick={() => toggleProduct(null)}
            title="상품 고르기 풀기"
            aria-label={`${productSel.name} 만 보기 풀기`}
          >
            상품: {productSel.name}
            {productSel.isFixed ? ' (정가)' : ''} <span aria-hidden="true">✕</span>
          </button>
        )}
        <select aria-label="배송 상태 필터" value={status} onChange={(e) => changeStatus(e.target.value)}>
          <option value="pending">미완료</option>
          <option value="done">완료</option>
          <option value="all">전체 상태</option>
        </select>
        {view === 'viewers' && (
          <select aria-label="시청자 정렬" value={peopleSort} onChange={(e) => setPeopleSort(e.target.value as PeopleSort)}>
            <option value="overdue">오래 밀린 순</option>
            <option value="remaining">잔여 많은 순</option>
            <option value="name">이름순</option>
          </select>
        )}
        {view === 'viewers' && (
          <label className={s.mergeToggle} title="끄면 후원 한 건마다 한 줄로 보여요. 이 브라우저에 기억돼요.">
            <input type="checkbox" checked={merge} disabled={disabled} onChange={(e) => changeMerge(e.target.checked)} /> 같은 상품 합쳐 보기
          </label>
        )}
        <span>
          {monthLabel(month)} · {qty(monthRows)}개 <span className={s.muted}>중</span> 잔여 <b>{qty(monthRows) - done(monthRows)}</b>
        </span>
      </div>
      {narrowed && bulkPlan.changes.length > 0 && (
        <div className={s.bulk} role="group" aria-label="조건에 맞는 미완료 한꺼번에 완료">
          {!bulkAsk ? (
            <>
              <span>
                지금 조건({bulkScopeText})의 미완료 <b>{bulkPlan.viewers}명 · {bulkPlan.quantity}개</b>
              </span>
              <button type="button" className={s.bulkBtn} disabled={disabled} onClick={() => setBulkAsk(true)}>
                모두 완료로 바꾸기
              </button>
            </>
          ) : (
            <>
              <span>
                <b>{bulkPlan.viewers}명 · {bulkPlan.quantity}개</b>({bulkPlan.changes.length}건)를 완료로 바꿔요.
                {bulkPlan.skippedNoId > 0 ? ` 계정ID 없는 ${bulkPlan.skippedNoId}건은 빼요.` : ''} 아래 «저장»을 눌러야 반영되고, 저장 전엔 «되돌리기»로 취소할 수 있어요.
              </span>
              <button type="button" className={s.bulkBtn} disabled={disabled} onClick={applyBulk}>
                완료로 바꾸기
              </button>
              <button type="button" className={s.bulkCancel} onClick={() => setBulkAsk(false)}>
                취소
              </button>
            </>
          )}
        </div>
      )}
      {reviewView && (
        <div className={s.review}>
          <label>
            <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} /> 검토 표시
          </label>
          {review && (
            <>
              <label>
                <input type="checkbox" checked={unreviewed} onChange={(e) => setUnreviewed(e.target.checked)} /> 미검토만
              </label>
              <span>현재 화면 확인용 · 배송 상태와 별개 · 새로고침 시 초기화</span>
            </>
          )}
        </div>
      )}
      {!filtered.length ? (
        <p className={s.empty}>
          {status === 'pending' && monthRows.length > 0
            ? `남은 배송이 없어요 — ${monthLabel(month)} ${qty(monthRows)}개 모두 완료.`
            : '이 조건에 해당하는 기록이 없습니다.'}
          {status !== 'all' && (
            <>
              {' '}
              <button type="button" className={s.emptyAction} onClick={() => changeStatus('all')}>
                전체 상태 보기
              </button>
            </>
          )}
        </p>
      ) : view === 'viewers' ? (
        <div className={s.split}>
          <nav className={s.people} aria-label="시청자 색인">
            {viewers.map((p) => (
              <button key={p.id} aria-pressed={selected?.id === p.id} data-old={p.age !== null && p.age >= AGE_OLD_DAYS ? 'true' : undefined} onClick={() => setViewer(p.id)}>
                <span className={s.who}>
                  <span className={s.nick}>{p.nick}</span>
                  <small>{p.rs[0].v.fanId}</small>
                </span>
                <span className={s.nums}>
                  <b>{status === 'done' ? p.doneQty : p.remain}</b>
                  <small>{p.age !== null ? `${p.age}일째` : status === 'done' || p.remain === 0 ? '완료' : '날짜 미확인'}</small>
                </span>
              </button>
            ))}
          </nav>
          <section className={s.detail}>
            {selected && (
              <>
                <header className={s.personHead}>
                  <div>
                    <h3>{selected.rs[0].v.fanNickname}</h3>
                    <small>
                      {selected.rs[0].v.fanId} · {monthLabel(month)}
                    </small>
                  </div>
                  <div className={s.personActions}>
                    <button disabled={disabled} onClick={() => onNote(selected.rs[0].v)}>
                      {noteLabel}
                    </button>
                    {stationUrl && (
                      <a
                        href={stationUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={`${selected.rs[0].v.fanNickname || selected.rs[0].v.fanId} 방송국 열기 (새 탭)`}
                      >
                        방송국 ↗
                      </a>
                    )}
                  </div>
                </header>
                {productChips.length > 0 && (
                  <ul
                    className={s.chips}
                    aria-label={`${selected.rs[0].v.fanNickname || selected.rs[0].v.fanId} 상품별 ${status === 'done' ? '완료' : '남은'} 수량 — 아래 표 기준`}
                  >
                    {productChips.map((c) => (
                      <li key={c.key}>
                        <button
                          type="button"
                          className={s.chip}
                          aria-pressed={productSel?.key === c.key}
                          title={`총 ${c.total} · 완료 ${c.done} · 잔여 ${c.remain} — ${productSel?.key === c.key ? '다시 누르면 모든 상품' : '누르면 모든 시청자의 이 상품만'}`}
                          onClick={() => toggleProduct({ key: c.key, name: c.name, isFixed: c.isFixed })}
                        >
                          <span>{c.name}</span>
                          {c.isFixed && <span className={s.chipTag}>정가</span>}
                          <b>{status === 'done' ? c.done : c.remain}</b>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {table(selected.rs, false, false, merge)}
              </>
            )}
          </section>
        </div>
      ) : view === 'days' && refined ? (
        table(ledgerRows, true, design === 'ref-c' || design === 'ref-u')
      ) : view === 'days' ? (
        <div className={s.days}>
          {groups(ledgerRows, dayOf).map(([day, rs]) => (
            <details key={`${month}:${day}`} open className={s.day}>
              <summary>
                <strong>{day === '기타' ? '날짜 미확인' : day.replaceAll('-', '.')}</strong>
                <span>
                  {rs.length}건 · {qty(rs)}개 <b>잔여 {qty(rs) - done(rs)}</b>
                </span>
              </summary>
              {table(rs)}
            </details>
          ))}
        </div>
      ) : (
        table(queueRows)
      )}
      <p className={s.foot}>
        후원 발생일 · 한국 시간 기준. 완료 수량은 현재 처리 결과입니다. 보기나 월을 바꿔도 입력한 변경은 유지되며, 아래 저장을 눌러 반영합니다.
      </p>
    </div>
  );
}
