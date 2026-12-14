// 배송관리 상품 메모(lib/productNote) — 문의 12/14 + sy A안(시청자 × 상품 하나에 1개).
// 핵심 보장: ① 열쇠 = 시청자 × 합친 줄 상품 열쇠(productGroupKey 와 같은 글자)  ② 입력 검증(열쇠 형식·길이·글 필수)
//           ③ 열쇠별 최신 1건, 빈 메모 = 지움  ④ 미리보기 자르기
import {
  MAX_PRODUCT_NOTE_LEN,
  isEmptyProductNote,
  latestProductNotes,
  productNoteKey,
  productNotePreview,
  sanitizeProductNoteInput,
} from '../lib/productNote';
import { productGroupKey } from '../lib/deliveryGroup';

let passed = 0;
function assertEq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
  passed += 1;
}

// ── 열쇠: 합친 줄 열쇠와 같은 규칙(세트 달라도 하나, 정가만 따로) ──
const row = (itemName: string, amountRangeLabel?: string) => ({ aKey: 'x', it: { itemName, amountRangeLabel }, ref: { quantity: 1 }, alloc: { allocated: 0 } });
assertEq(productGroupKey(row('방셀', '33')), productGroupKey(row('방셀', '330')), '세트 다른 같은 상품 = 같은 열쇠');
assertEq(productGroupKey(row('방셀', '정가')) !== productGroupKey(row('방셀', '33')), true, '정가는 따로');
assertEq(productNoteKey('a', 'r@@방셀') !== productNoteKey('b', 'r@@방셀'), true, '시청자가 다르면 다른 메모');

// ── 입력 검증 ──
const ok = sanitizeProductNoteInput({ viewerKey: 'jcjhchoi', productKey: 'r@@👑A 방셀', noteText: '헤어 B', images: ['https://x/a.png', 'ftp://no', 3] });
assertEq(ok, { ok: true, value: { viewerKey: 'jcjhchoi', productKey: 'r@@👑A 방셀', noteText: '헤어 B', images: ['https://x/a.png'] } }, '정상 입력·http(s) 사진만');
assertEq(sanitizeProductNoteInput({ viewerKey: ' ', productKey: 'r@@a', noteText: '' }).ok, false, '시청자 열쇠 빈 값 거절');
assertEq(sanitizeProductNoteInput({ viewerKey: 'a', productKey: 'a', noteText: '' }).ok, false, '상품 열쇠 형식 아님 거절');
assertEq(sanitizeProductNoteInput({ viewerKey: 'a', productKey: 'r@@', noteText: '' }).ok, false, '상품 이름 없음 거절');
assertEq(sanitizeProductNoteInput({ viewerKey: 'a', productKey: 'f@@정가 700개' }).ok, false, '글(noteText) 없음 거절');
assertEq(sanitizeProductNoteInput([]).ok, false, '배열 거절');
assertEq(sanitizeProductNoteInput({ viewerKey: 'a'.repeat(201), productKey: 'r@@a', noteText: '' }).ok, false, '긴 시청자 열쇠 거절');
const long = sanitizeProductNoteInput({ viewerKey: 'a', productKey: 'r@@a', noteText: 'x'.repeat(MAX_PRODUCT_NOTE_LEN + 50) });
assertEq(long.ok && long.value.noteText.length, MAX_PRODUCT_NOTE_LEN, '긴 글은 상한까지 자름');
assertEq(
  sanitizeProductNoteInput({ viewerKey: 'a', productKey: 'r@@a', noteText: '', images: Array(9).fill('https://x/i.png') }).ok,
  true,
  '사진 많아도 받음(상한까지)',
);

// ── 최신 1건·지우기 ──
const rows = [
  { created_at: '2026-12-14T01:00:00Z', payload: { viewerKey: 'a', productKey: 'r@@방셀', noteText: '첫 메모', images: [] } },
  { created_at: '2026-12-14T02:00:00Z', payload: { viewerKey: 'a', productKey: 'r@@방셀', noteText: '고친 메모', images: [] } },
  { created_at: '2026-12-14T01:30:00Z', payload: { viewerKey: 'b', productKey: 'r@@방셀', noteText: '지울 메모', images: [] } },
  { created_at: '2026-12-14T03:00:00Z', payload: { viewerKey: 'b', productKey: 'r@@방셀', noteText: '  ', images: [] } },
  { created_at: '2026-12-14T03:00:00Z', payload: { viewerKey: 'c', productKey: 'f@@정가 700개', noteText: '', images: ['https://x/p.png'] } },
  { created_at: '2026-12-14T04:00:00Z', payload: { viewerKey: 'c', productKey: 'bad', noteText: '버림' } },
  { created_at: '2026-12-14T04:00:00Z', payload: 'not-object' },
  { created_at: '2026-12-14T04:00:00Z', payload: { viewerKey: 'd', productKey: 'r@@x' } },
];
const latest = latestProductNotes(rows);
assertEq(
  latest.map((n) => [n.viewerKey, n.productKey, n.noteText, n.images.length]),
  [
    ['a', 'r@@방셀', '고친 메모', 0],
    ['c', 'f@@정가 700개', '', 1],
  ],
  '최신만·빈 메모로 지운 b 는 빠짐·사진만 있는 메모는 남음·형식 틀린 행 버림',
);
assertEq(latestProductNotes([...rows].reverse()).length, 2, '입력 순서가 달라도 같은 개수');
assertEq(latestProductNotes([...rows].reverse()).find((n) => n.viewerKey === 'a')?.noteText, '고친 메모', '역순 입력에도 최신 시각이 이김');
assertEq(
  latestProductNotes([
    { created_at: '2026-12-14T05:00:00Z', payload: { viewerKey: 'e', productKey: 'r@@x', noteText: '먼저' } },
    { created_at: '2026-12-14T05:00:00Z', payload: { viewerKey: 'e', productKey: 'r@@x', noteText: '나중' } },
  ])[0].noteText,
  '나중',
  '같은 시각이면 뒤에 온 행',
);
assertEq(latestProductNotes(null as unknown as []), [], '입력이 배열 아님 → 빈 목록');
assertEq([isEmptyProductNote({ noteText: ' \n' }), isEmptyProductNote({ noteText: '', images: ['u'] })], [true, false], '빈 메모 판정');

// ── 미리보기 ──
assertEq(productNotePreview('헤어  B\n의상 A'), '헤어 B 의상 A', '줄바꿈·연속 공백 접기');
assertEq(productNotePreview('가나다라마바', 3), '가나다…', '넘치면 …');
assertEq(productNotePreview('😀😀😀😀', 2), '😀😀…', '이모지 반쪽 안 자름');
assertEq(productNotePreview('   '), '', '공백만 → 빈 문자열');

console.log(`product-note: ${passed} checks passed`);
