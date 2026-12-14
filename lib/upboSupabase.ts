import { parseCustomTheme, customThemeIsSafe, type CustomTheme } from "./customTheme";
import crypto from "node:crypto";

import { WARDROBE_PARTS } from "./wardrobeShared";
import type { WardrobeItem, WardrobeState, WardrobeTheme } from "./wardrobeShared";
import { DELIVERY_PERIOD_DEFAULT, sanitizeDeliveryPeriodConfig } from "./deliveryPeriod";
import type { DeliveryPeriodConfig } from "./deliveryPeriod";
import { normalizeSheetFont } from "./sheetFonts";
import {
  filterEntriesByCatalogUsage,
  jaccardStrings,
  normalizeAccountId,
  normalizeFanAxisPrefs,
  normalizeFanDeliveryReflect,
  normalizeFanLayout,
  type CatalogGroup,
  type FanAxisPrefs,
  type FanDeliveryReflect,
  type FanLayout,
  type RouletteConfigEntry,
  type FanTabLabelEntry,
  type FanTabLabels,
  type FanFixedTabMode,
  type FanTabOrderItem,
  type SignatureDetail,
  type WeflabLinkInfo,
  type ViewerHolding,
  type Catalog,
  type ItemEvent,
  type UpboEntry,
} from "./api";
import {
  isMissionSettlementType,
  buildBatchSummary,
  applyThresholdOverrides,
  buildSpecialItemRuleCandidates,
  buildUpboEntry,
  cleanText,
  cleanThresholdOverrides,
  cleanSheetTitle,
  normalizeCatalogCapture,
  normalizeName,
  normalizeResultCapture,
  reconcileResults,
  toNumber,
  type ThresholdOverrides,
  type CatalogCapture,
  type ModifierState,
  type NormalizedCatalogItem,
  type NormalizedResult,
  type ReconcileDecision,
  type ResultCapture,
  type SpecialItemRule,
} from "./upboCore";
import type { JudgeRules } from "./upboCore";
import {
  collectDonationTimeCandidates,
  collectRejudgeCandidates,
  type ApproxInsertSource,
  type DonationTimeRow,
  type RejudgeSourceBatch,
} from "./rejudge";
import { approxCursorOf, compareApproxCursor, isInsertableApproxRow, type ApproxCursor } from "./rejudgeApplySelection";
import {
  APPROX_ORIGIN_KIND,
  APPROX_PLAN_VERSION,
  REJUDGE_APPROX_PLANNED_ACTION,
  REJUDGE_APPROX_REVERT_PLANNED_ACTION,
  REVERT_BLOCK_TEXT,
  approxOriginNote,
  approxOriginOf,
  classifyRevertTargets,
  recheckRevertTargets,
  type RevertClassified,
  type RevertClassifyInput,
} from "./rejudgeRevert";
import {
  buildJudgeHistory,
  DONATION_TIME_AUDIT_ACTIONS,
  fanUsageByVersionLikeState,
  judgeInputFingerprint,
  type UsageEngine,
} from "./judgeInputsAt";
import type { ManualOverlapEntry } from "./manualOverlap";
import { FEATURE_FLAGS_ACTION, mergeFeatureFlags, normalizeFeatureFlags, type UpboFeatureFlags } from "./featureFlags";
import {
  MISSING_CANDIDATE_POLICY_ACTION,
  MISSING_PREVIEW_SNAPSHOT_ACTION,
  SUSPECT_NUMBER_MAX_THRESHOLD,
  countSuspects,
  foldMissingCandidatePolicies,
  missingKindKey,
  sumSuspectCounts,
  withSuspectCount,
} from "./missingCandidate";
import { buildAliasCandidates, cleanAliasMap, type ItemAliasMap } from "./itemAlias";
import { isThemeId } from "./themes";
import { normalizeNoticeFont } from "./noticeFonts";
import { parseDonateTime } from "./donationEvents";
import { cleanManualTabHint, storableManualTabHint, type ManualTabHint } from "./manualTabHint";
import { normalizeFanRevealScope, type FanRevealScope } from "./fanRevealScope";
import {
  VIEWER_DISPLAY_NAME_ACTION,
  VIEWER_NAME_MODE_ACTION,
  foldViewerDisplayNameEdits,
  normalizeViewerNameMode,
  sanitizeViewerDisplayName,
  type ViewerDisplayNames,
  type ViewerNameMode,
} from "./viewerDisplayName";
import { planCouponViewerMerge, type CouponMergeMove } from "./couponMerge";
import {
  THRESHOLD_PERCENT_ACTION,
  parseThresholdHistoryRow,
  thresholdChangeToRecord,
  type ThresholdPercentChange,
} from "./thresholdHistory";
import {
  COUPON_AUTO_NOTE_PREFIX,
  couponLinkCheckFromHistory,
  parseAutoAccrualNote,
  splitAccrualIntoEvents,
  splitAccrualsByTruncation,
  type AccrualPart,
  type CouponLinkSnapshot,
  type TruncatedAccrualMark,
  type UncertainAccrualRow,
} from "./couponNotes";
import {
  isFixedPeriodExpired,
  judgeFixedPeriod,
  type FixedPriceJudgeEntry,
} from "./fixedPricePeriod";
import { PRODUCT_NOTE_ACTION, latestProductNotes, type ProductNote } from "./productNote";
import {
  collectedVersionLine,
  extensionInfoNotes,
  extensionScreenSummary,
  knownKeysFromRawRows,
  latestCollectedVersions,
  mergeExtensionConfig,
  normalizeExtensionConfig,
  normalizeHeartbeat,
  trafficLight,
  type CollectedExtensionVersion,
  type ExtensionConfig,
  type ExtensionLight,
  type ExtensionStatus,
  type HeartbeatPayload,
} from "./extensionStatus";

type Json = unknown;

type StreamerRow = {
  id: string;
  slug: string;
  display_name: string;
  threshold_percent: number;
  site_title?: string | null;
  sheet_name?: string | null;
  poster_image_url?: string | null;
  accent_color?: string | null;
  custom_theme?: CustomTheme | null;
  created_at?: string;
  updated_at?: string;
};

type CatalogRow = {
  id: string;
  streamer_id: string;
  version: number;
  display_name?: string | null;
  amount_set_label?: string | null;
  source_url?: string | null;
  captured_at?: string | null;
  group_count?: number | null;
  item_count?: number | null;
  probability_sums?: Json;
  warnings?: Json;
  groups: Json;
  items: Json;
  raw?: Json;
  created_at?: string;
};

type BatchRow = {
  id: string;
  streamer_id: string;
  catalog_version: number;
  threshold_percent: number;
  source_url?: string | null;
  captured_at?: string | null;
  applied_at?: string;
  summary: Json;
  entry_count: number;
};

type UpboEntryRow = {
  id: string;
  streamer_id: string;
  source_key: string;
  batch_id?: string | null;
  catalog_version?: number | null;
  status: string;
  fan_nickname?: string | null;
  fan_id?: string | null;
  item_name: string;
  probability?: number | null;
  donate_time_text?: string | null;
  donation_type?: string | null;
  donation_amount?: number | null;
  donation_amount_text?: string | null;
  catalog_group_index?: number | null;
  amount_range_label?: string | null;
  roulette_index?: number | null;
  roulette_total?: number | null;
  raw_text?: string | null;
  public_note?: string;
  admin_note?: string;
  created_at?: string;
  updated_at?: string;
  raw_import_id?: string | null;
  current_owner_name?: string | null;
  current_owner_id?: string | null;
  current_item_name?: string | null;
  quantity_original?: number | null;
  quantity_current?: number | null;
};

type ViewerNoteRow = {
  id?: string;
  streamer_id?: string;
  fan_id: string;
  fan_nickname_snapshot?: string | null;
  note_text: string;
  created_at?: string;
  updated_at?: string;
};

type DeliveryProgressRow = {
  id?: string;
  streamer_id?: string;
  fan_id: string;
  fan_nickname_snapshot?: string | null;
  item_key: string;
  item_name: string;
  probability?: number | null;
  amount_range_label?: string | null;
  processed_count: number;
  created_at?: string;
  updated_at?: string;
};

type RawImportRow = {
  id?: string;
  streamer_id?: string;
  type?: string;
  batch_id?: string | null;
  catalog_version?: number | null;
  captured_at?: string | null;
  saved_at?: string | null;
  raw: Json;
};

type ItemEventRow = {
  id?: string;
  upbo_entry_id: string;
  streamer_id: string;
  event_type: string;
  actor_type: string;
  actor_id?: string | null;
  before_json?: unknown;
  after_json?: unknown;
  quantity_delta?: number | null;
  reason?: string | null;
  memo?: string | null;
  approval_status?: string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at?: string;
};

const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TABLE_PREFIX = process.env.UPBO_TABLE_PREFIX || "";

function tableName(name: string): string {
  return `${TABLE_PREFIX}${name}`;
}

function assertSupabaseEnv() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
}

// 검증 대시보드가 "환경 설정 필요" 상태를 구분하기 위한 읽기 전용 헬퍼.
export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

type ApplyPersistenceSummary = {
  totalResults?: number;
  recordCount?: number;
  effectiveRecordCount?: number;
  ignoreCount?: number;
  duplicateCount?: number;
  needsReviewCount?: number;
  modifierCount?: number;
  multiplierAppliedCount?: number;
};

function positiveCount(value: unknown): boolean {
  const count = Number(value ?? 0);
  return Number.isFinite(count) && count > 0;
}

// "공식 반영 이력"으로 남길 필요가 있는 apply인지 판단한다.
// 전부 duplicate/ignore인 재스캔은 upbo_entries에는 변화가 없고, raw_imports/import_batches만
// 불필요하게 커지므로 no-op으로 처리한다. 단 needs_review / modifier / multiplier는
// 운영 검증 또는 미래 상태에 의미가 있으므로 반드시 보존한다.
export function shouldPersistApplyResult(summary: ApplyPersistenceSummary): boolean {
  return (
    positiveCount(summary.recordCount) ||
    positiveCount(summary.needsReviewCount) ||
    positiveCount(summary.modifierCount) ||
    positiveCount(summary.multiplierAppliedCount)
  );
}

function normalizeModifierStateForCompare(state: ModifierState) {
  const pendingEntries = Object.entries(state.pendingByViewer || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => [
      key,
      {
        multiplier: Number(value?.multiplier || 1),
        sourceKeys: Array.isArray(value?.sourceKeys) ? value.sourceKeys : [],
      },
    ]);
  return {
    pendingByViewer: pendingEntries,
    processedSourceKeys: Array.isArray(state.processedSourceKeys) ? state.processedSourceKeys : [],
  };
}

function modifierStateChanged(before: ModifierState, after: ModifierState): boolean {
  return JSON.stringify(normalizeModifierStateForCompare(before)) !== JSON.stringify(normalizeModifierStateForCompare(after));
}

function encodeQuery(value: string): string {
  return encodeURIComponent(value).replace(/%2C/g, ",");
}

async function supabaseFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  assertSupabaseEnv();
  const headers = new Headers(init.headers);
  headers.set("apikey", SUPABASE_SERVICE_ROLE_KEY!);
  headers.set("authorization", `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`);
  if (!headers.has("content-type") && init.body) headers.set("content-type", "application/json");
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase ${res.status}: ${text || res.statusText}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

// 행 개수만 필요할 때(HEAD + count=exact, 본문 전송 없음). 데이터 리셋 미리보기용.
async function supabaseCount(path: string): Promise<number> {
  assertSupabaseEnv();
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    method: "HEAD",
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY!,
      authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      prefer: "count=exact",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Supabase ${res.status}: ${res.statusText}`);
  }
  const total = Number((res.headers.get("content-range") || "").split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}

// ★운영 Supabase(PostgREST)는 요청당 최대 1,000행만 돌려준다(max-rows, 2026-09-11 실측: limit=5000 을
// 붙여도 1,000행). 그 이상이 필요한 목록은 "키셋 커서"로 페이지를 이어 받는다 — 마지막 행의 정렬 키 값을
// 다음 페이지의 필터로 쓰므로, 순회 도중 앞쪽 행이 지워지거나(수동기록 삭제·되돌리기) 새 행이 끼어들어도
// 건너뜀·중복이 없다(offset 방식의 약점). path 에는 order/limit/offset 을 넣지 말 것(여기서 붙인다).
// keys 의 열은 select 에 포함돼야 하고(값을 읽어 커서를 만든다) 마지막 키는 유일해야 한다(id 권장).
// 커서 문법(PostgREST): desc 2키 = or=(k1.lt.v1,and(k1.eq.v1,k2.lt.v2)), asc 는 gt.
export type PageKey = { column: string; dir: "asc" | "desc" };
export const PAGE_CREATED_ASC: PageKey[] = [{ column: "created_at", dir: "asc" }, { column: "id", dir: "asc" }];
export const PAGE_CREATED_DESC: PageKey[] = [{ column: "created_at", dir: "desc" }, { column: "id", dir: "desc" }];
// 페이지 크기: 운영 max-rows(1,000)에 맞추되 env 로 낮춰 커서 분기를 실데이터로 검증할 수 있게 한다.
const SUPABASE_PAGE = Math.max(1, Math.floor(Number(process.env.UPBO_SUPABASE_PAGE || 1000)));
const SUPABASE_MAX_PAGES = 5_000; // 무한 루프 방지용 상한(1,000행 페이지면 500만 행). 도달하면 조용히 자르지 않고 throw.
export function keysetCursorFilter(keys: PageKey[], last: Record<string, unknown>): string {
  const values = keys.map((k) => last[k.column]);
  if (values.some((v) => v === null || v === undefined)) {
    // 정렬 키가 null 이면 커서를 만들 수 없고, 조용히 일부만 돌려주면 "기록 실종"이 된다(적대 리뷰 2026-09-11).
    // 정렬 키 열(created_at/applied_at/saved_at/id)은 스키마상 NOT NULL 이라 실제로는 오지 않아야 한다 — 오면 크게 실패.
    throw new Error(`[supabaseFetchAll] 정렬 키에 null: ${keys.map((k) => `${k.column}=${String(last[k.column])}`).join(", ")}`);
  }
  const enc = (v: unknown) => encodeURIComponent(String(v));
  const branches: string[] = [];
  keys.forEach((k, i) => {
    const op = k.dir === "desc" ? "lt" : "gt";
    const eqs = keys.slice(0, i).map((e, j) => `${e.column}.eq.${enc(values[j])}`);
    const cmp = `${k.column}.${op}.${enc(values[i])}`;
    branches.push(eqs.length ? `and(${[...eqs, cmp].join(",")})` : cmp);
  });
  return `or=(${branches.join(",")})`;
}
// 한 페이지 + (첫 페이지에서만) 전체 건수. 전체 건수는 Prefer: count=exact 의 content-range 에서 읽는다.
async function supabaseFetchPage<T>(path: string, wantCount: boolean): Promise<{ rows: T[]; total: number | null }> {
  assertSupabaseEnv();
  const headers = new Headers({ apikey: SUPABASE_SERVICE_ROLE_KEY!, authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` });
  if (wantCount) headers.set("prefer", "count=exact");
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { headers, cache: "no-store" });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text || res.statusText}`);
  const totalRaw = (res.headers.get("content-range") || "").split("/")[1];
  const total = totalRaw && totalRaw !== "*" && Number.isFinite(Number(totalRaw)) ? Number(totalRaw) : null;
  return { rows: (text ? JSON.parse(text) : []) as T[], total };
}
export async function supabaseFetchAll<T extends Record<string, unknown>>(path: string, keys: PageKey[]): Promise<T[]> {
  const joiner = path.includes("?") ? "&" : "?";
  const order = keys.map((k) => `${k.column}.${k.dir}`).join(",");
  const out: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  let total: number | null = null;
  for (let page = 0; page < SUPABASE_MAX_PAGES; page += 1) {
    // 종료 판정은 "서버 상한이 정확히 1,000"이라는 가정에 기대지 않는다(적대 리뷰 2026-09-11): 첫 페이지에서 받은
    // 전체 건수에 도달했거나, 빈 페이지가 오면 끝. 건수를 못 받으면 빈 페이지까지 읽는다.
    const res = await supabaseFetchPage<T>(`${path}${joiner}${cursor ? `${cursor}&` : ""}order=${order}&limit=${SUPABASE_PAGE}`, page === 0);
    if (page === 0) total = res.total;
    const chunk = res.rows;
    if (chunk.length === 0) return out;
    for (const row of chunk) {
      const id = typeof row?.id === "string" ? row.id : null;
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      out.push(row);
    }
    if (total !== null && out.length >= total) return out;
    cursor = keysetCursorFilter(keys, chunk[chunk.length - 1]);
  }
  throw new Error(`[supabaseFetchAll] 페이지 상한 도달: ${path.slice(0, 80)}`);
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function makeExtensionToken(): string {
  return `upbo_ext_${crypto.randomBytes(24).toString("base64url")}`;
}

// 관리자 API(스트리머 생성·데이터 초기화·확프 토큰 발급) Bearer 검사.
// env 가 없으면 거부한다(fail-closed, 2026-10-27). 예전엔 env 가 없으면 그냥 통과했다 —
// Preview 처럼 토큰을 깜빡한 배포에서 위 API 가 인증 없이 열리는 구멍이었다.
export function assertAdminToken(authHeader: string | null) {
  const expected = process.env.UPBO_ADMIN_TOKEN;
  if (!expected) {
    const error = new Error("admin API disabled: UPBO_ADMIN_TOKEN is not set");
    (error as Error & { status?: number }).status = 503;
    throw error;
  }
  const actual = bearerToken(authHeader);
  // 길이·내용 비교 시간을 일정하게: 해시끼리 timingSafeEqual.
  const same = crypto.timingSafeEqual(tokenHashBuffer(actual), tokenHashBuffer(expected));
  if (!actual || !same) {
    const error = new Error("invalid admin token");
    (error as Error & { status?: number }).status = 401;
    throw error;
  }
}

function tokenHashBuffer(value: string): Buffer {
  return crypto.createHash("sha256").update(value).digest();
}

export function bearerToken(authHeader: string | null): string {
  const match = String(authHeader || "").match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function toSlug(value: string): string {
  const slug = String(value || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(slug)) {
    throw new Error("slug must be 2-63 chars: lowercase letters, numbers, underscore or hyphen");
  }
  return slug;
}

function mapStreamer(row: StreamerRow) {
  return {
    slug: row.slug,
    displayName: row.display_name,
    settings: {
      thresholdPercent: Number(row.threshold_percent ?? 2),
      siteTitle: row.site_title ?? undefined,
      sheetName: row.sheet_name ?? undefined,
      posterImageUrl: row.poster_image_url ?? undefined,
      accentColor: row.accent_color ?? undefined,
      customTheme: row.custom_theme ?? null,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCatalog(row: CatalogRow) {
  return {
    version: row.version,
    displayName: row.display_name ?? undefined,
    amountSetLabel: row.amount_set_label ?? undefined,
    sourceUrl: row.source_url ?? undefined,
    capturedAt: row.captured_at ?? undefined,
    groupCount: row.group_count ?? undefined,
    itemCount: row.item_count ?? undefined,
    probabilitySums: row.probability_sums ?? [],
    warnings: row.warnings ?? [],
    groups: row.groups ?? [],
    items: row.items ?? [],
  };
}

function mapBatch(row: BatchRow) {
  return {
    id: row.id,
    catalogVersion: row.catalog_version,
    thresholdPercent: Number(row.threshold_percent),
    sourceUrl: row.source_url ?? undefined,
    capturedAt: row.captured_at ?? undefined,
    appliedAt: row.applied_at,
    summary: row.summary,
    entryCount: row.entry_count,
  };
}

function mapEntry(row: UpboEntryRow, streamerSlug: string) {
  let metadata: { multiplier?: number; effectiveCount?: number; modifierSourceKeys?: string[]; tabHint?: unknown } = {};
  try {
    metadata = row.admin_note ? JSON.parse(row.admin_note) : {};
  } catch {
    metadata = {};
  }
  // 수동기록 탭 힌트(2026-09-21 직접 입력 → 2026-09-29 표 상품 포함). 모양이 아니면 undefined(= 힌트 없음).
  // 팬 화면은 힌트가 있으면 표 버전과 무관하게 먼저 본다(resolveHoldingTabRid). 자동수집 행엔 이 키가 없다.
  const manualTabHint = cleanManualTabHint(metadata.tabHint) ?? undefined;
  return {
    id: row.id,
    streamerSlug,
    sourceKey: row.source_key,
    batchId: row.batch_id ?? "",
    catalogVersion: row.catalog_version ?? undefined,
    status: row.status,
    fanNickname: row.fan_nickname ?? "",
    // 2026-06-28 초기 수집분의 "(id)" 형태를 겉 괄호 제거로 통일(원본 row는 불변).
    fanId: normalizeAccountId(row.fan_id),
    itemName: row.item_name,
    probability: Number(row.probability ?? 0),
    donateTimeText: row.donate_time_text ?? "",
    donationType: row.donation_type ?? "",
    donationAmount: row.donation_amount ?? undefined,
    donationAmountText: row.donation_amount_text ?? "",
    catalogGroupIndex: row.catalog_group_index ?? undefined,
    amountRangeLabel: row.amount_range_label ?? "",
    rouletteIndex: Number(row.roulette_index ?? 0),
    rouletteTotal: Number(row.roulette_total ?? 0),
    rawText: row.raw_text ?? "",
    multiplier: Number(metadata.multiplier ?? 1),
    effectiveCount: Number(metadata.effectiveCount ?? 1),
    modifierSourceKeys: Array.isArray(metadata.modifierSourceKeys) ? metadata.modifierSourceKeys : [],
    manualTabHint,
    publicNote: row.public_note ?? "",
    adminNote: row.admin_note ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    currentOwnerName: row.current_owner_name ?? null,
    currentOwnerId: row.current_owner_id ?? null,
    currentItemName: row.current_item_name ?? null,
    quantityOriginal: row.quantity_original ?? null,
    quantityCurrent: row.quantity_current ?? null,
  };
}

function isMissingTableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("PGRST205") ||
    message.includes("42P01") ||
    message.includes("Could not find the table") ||
    message.includes("schema cache")
  );
}

// upbo_item_events row → lib/api.ts 의 ItemEvent 형태로 매핑.
// beforeJson/afterJson 은 객체일 때만 통과시키고 그 외엔 null 로 정규화한다.
function jsonObjectOrNull(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function mapItemEvent(row: ItemEventRow) {
  return {
    id: row.id ?? "",
    upboEntryId: row.upbo_entry_id,
    eventType: row.event_type,
    actorType: row.actor_type,
    actorId: row.actor_id ?? null,
    beforeJson: jsonObjectOrNull(row.before_json),
    afterJson: jsonObjectOrNull(row.after_json),
    quantityDelta: row.quantity_delta ?? null,
    reason: row.reason ?? null,
    memo: row.memo ?? null,
    approvalStatus: row.approval_status ?? "not_required",
    approvedBy: row.approved_by ?? null,
    approvedAt: row.approved_at ?? null,
    createdAt: row.created_at,
  };
}

function mapViewerNote(row: ViewerNoteRow) {
  return {
    fanId: normalizeAccountId(row.fan_id),
    fanNickname: row.fan_nickname_snapshot ?? "",
    noteText: row.note_text ?? "",
    updatedAt: row.updated_at,
  };
}

function mapDeliveryProgress(row: DeliveryProgressRow) {
  return {
    fanId: normalizeAccountId(row.fan_id),
    fanNickname: row.fan_nickname_snapshot ?? "",
    itemKey: row.item_key,
    itemName: row.item_name,
    probability: row.probability === null || row.probability === undefined ? undefined : Number(row.probability),
    amountRangeLabel: row.amount_range_label ?? "",
    processedCount: Number(row.processed_count ?? 0),
    updatedAt: row.updated_at,
  };
}

function payloadObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function payloadString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === "string" ? value : "";
}

function payloadNumber(payload: Record<string, unknown>, key: string): number {
  const value = payload[key];
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

function isNewer(candidate?: string, current?: string): boolean {
  if (!current) return true;
  if (!candidate) return false;
  return Date.parse(candidate) >= Date.parse(current);
}

function mergeViewerNotes(
  base: ReturnType<typeof mapViewerNote>[],
  extra: ReturnType<typeof mapViewerNote>[],
) {
  const merged = new Map<string, ReturnType<typeof mapViewerNote>>();
  for (const note of [...base, ...extra]) {
    const current = merged.get(note.fanId);
    if (!current || isNewer(note.updatedAt, current.updatedAt)) merged.set(note.fanId, note);
  }
  return Array.from(merged.values());
}

function mergeDeliveryProgress(
  base: ReturnType<typeof mapDeliveryProgress>[],
  extra: ReturnType<typeof mapDeliveryProgress>[],
) {
  const merged = new Map<string, ReturnType<typeof mapDeliveryProgress>>();
  for (const item of [...base, ...extra]) {
    const key = `${item.fanId}@@${item.itemKey}`;
    const current = merged.get(key);
    if (!current || isNewer(item.updatedAt, current.updatedAt)) merged.set(key, item);
  }
  return Array.from(merged.values()).filter((item) => item.processedCount > 0);
}

async function getStreamerRow(slug: string): Promise<StreamerRow | null> {
  const safeSlug = toSlug(slug);
  const rows = await supabaseFetch<StreamerRow[]>(
    `/${tableName("streamers")}?slug=eq.${encodeQuery(safeSlug)}&select=*&limit=1`,
  );
  return rows[0] ?? null;
}

async function requireStreamer(slug: string): Promise<StreamerRow> {
  const row = await getStreamerRow(slug);
  if (!row) {
    const error = new Error("streamer not found");
    (error as Error & { status?: number }).status = 404;
    throw error;
  }
  return row;
}

export async function upsertStreamer(input: {
  slug: string;
  displayName?: string;
  thresholdPercent?: number;
}) {
  const slug = toSlug(input.slug);
  const threshold = input.thresholdPercent === undefined ? 2 : Number(input.thresholdPercent);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
    throw new Error("thresholdPercent must be a number between 0 and 100");
  }
  // 기준% 이력용 "이전 값". 이 경로는 기존 슬러그도 덮어쓰므로(기준이 기본값 2로 바뀔 수 있음) 이력을 남긴다.
  const existing = await getStreamerRow(slug);
  const rows = await supabaseFetch<StreamerRow[]>(`/${tableName("streamers")}?on_conflict=slug`, {
    method: "POST",
    headers: { prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      slug,
      display_name: input.displayName || slug,
      threshold_percent: threshold,
      updated_at: new Date().toISOString(),
    }),
  });
  // 운영 콘솔·관리 API 경로는 이력 기록이 실패해도 생성·저장 자체는 성공시킨다(다음 설정 저장이 흔적을 메운다).
  try {
    await recordThresholdPercentChange(rows[0], {
      before: existing ? Number(existing.threshold_percent) : null,
      after: threshold,
      source: "admin_upsert",
      actor: "operator",
    });
  } catch (error) {
    console.warn("[threshold history] admin_upsert record failed:", (error as Error).message);
  }
  return mapStreamer(rows[0]);
}

// 표시 이름만 변경(운영 콘솔 전용). 슬러그(주소)·임계값·토큰·PIN·수집 연결은 건드리지 않는다.
export async function renameStreamer(slug: string, displayName: string) {
  const streamer = await requireStreamer(slug);
  const name = String(displayName || "").trim();
  if (!name) throw new Error("표시 이름이 비어 있습니다.");
  const rows = await supabaseFetch<StreamerRow[]>(
    `/${tableName("streamers")}?id=eq.${streamer.id}`,
    {
      method: "PATCH",
      headers: { prefer: "return=representation" },
      body: JSON.stringify({ display_name: name }),
    },
  );
  return mapStreamer(rows[0]);
}

// 스트리머 완전 삭제(온보딩 콘솔 전용, 되돌릴 수 없음). streamers row 하나를 지우면
// FK on delete cascade 로 tokens/catalogs/import_batches/upbo_entries/raw_imports/audit_logs/
// viewer_notes/delivery_progress/item_events 가 전부 함께 삭제된다(2026-06-28/29 마이그레이션 기준).
// Storage 의 쇼케이스 이미지 파일은 남는다(참조만 끊김, 무해).
export async function deleteStreamer(slug: string): Promise<void> {
  const streamer = await requireStreamer(slug);
  await supabaseFetch(`/${tableName("streamers")}?id=eq.${streamer.id}`, {
    method: "DELETE",
    headers: { prefer: "return=minimal" },
  });
}

// ── 스트리머 데이터 리셋(범위 선택, 온보딩 콘솔 전용) ──────────────────────
// deleteStreamer(계정 통삭제)와 달리 계정·테마(streamers.accent_color)·확장 토큰은
// 남기고 데이터만 비운다. 2026-07-17 리루리 수동 리셋(런북)을 기능화한 것.
// ★audit_logs 는 감사 이력이 아니라 설정 저장소를 겸하므로(비번 2종·위플랩 링크·화면 설정)
//   streamer_id 통삭제 금지 — "남길 action 화이트리스트" 방식으로만 지운다.
// ★REST 순차 호출이라 트랜잭션이 아님: 중간 실패 시 일부만 지워질 수 있다.
//   모든 삭제가 멱등이라 같은 범위로 재실행하면 나머지가 마저 지워진다.
export type ResetScope = {
  roulette: boolean; // 룰렛결과: item_events+entries+raw_imports(results)+batches+배수 대기
  donations: boolean; // 후원집계: donation_events
  catalogs: boolean; // 확률표: catalogs+raw_imports(catalog)+사용 설정
  coupons: boolean; // 쿠폰 장부: balances+events (쿠폰 "종류" 정의는 화면 설정·상태 쪽)
  screenState: boolean; // 화면 설정·상태: audit_logs 에서 화이트리스트 밖 전부
  pins: boolean; // 비밀번호 2종+위플랩 링크까지(지우면 마스터/전역 기본값으로 폴백)
};

export type ResetCount = { key: string; label: string; count: number };

// 리셋 후에도 남아야 하는 "열쇠·연결선"과 리셋 이력 자체.
// 기준% 변경 이력은 "그때 기준" 판정 재료라 화면 설정 리셋에서도 남긴다(2026-10-25 sy R6).
const RESET_KEEP_ACTIONS = [
  "sheet_admin_pin_updated",
  "donation_admin_pin_updated",
  "weflab_link_updated",
  "data_reset",
  THRESHOLD_PERCENT_ACTION,
];
const RESET_PIN_ACTIONS = ["sheet_admin_pin_updated", "donation_admin_pin_updated", "weflab_link_updated"];

export function hasResetScope(scope: ResetScope): boolean {
  return (
    scope.roulette || scope.donations || scope.catalogs || scope.coupons || scope.screenState || scope.pins
  );
}

type ResetTarget = { key: string; label: string; query: (streamerId: string) => string };

// 삭제 순서 고정: upbo_entries 가 raw_imports(raw_import_id)를 참조하므로
// item_events → entries → raw_imports → batches 순이어야 FK 오류가 없다.
function resetTargets(scope: ResetScope): ResetTarget[] {
  const targets: ResetTarget[] = [];
  if (scope.roulette) {
    targets.push(
      {
        key: "item_events",
        label: "운영 이벤트(양도·교환 등)",
        query: (sid) => `/${tableName("upbo_item_events")}?streamer_id=eq.${sid}`,
      },
      {
        key: "entries",
        label: "룰렛결과(업보 기록)",
        query: (sid) => `/${tableName("upbo_entries")}?streamer_id=eq.${sid}`,
      },
    );
  }
  // 원본 백업은 룰렛(results)/확률표(catalog) 타입이 섞여 있어 범위에 맞춰 나눠 지운다.
  const rawFilter =
    scope.roulette && scope.catalogs ? "" : scope.roulette ? "&type=eq.results" : scope.catalogs ? "&type=eq.catalog" : null;
  if (rawFilter !== null) {
    targets.push({
      key: "raw_imports",
      label: "원본 백업",
      query: (sid) => `/${tableName("raw_imports")}?streamer_id=eq.${sid}${rawFilter}`,
    });
  }
  if (scope.roulette) {
    targets.push({
      key: "batches",
      label: "반영 이력",
      query: (sid) => `/${tableName("import_batches")}?streamer_id=eq.${sid}`,
    });
  }
  if (scope.catalogs) {
    targets.push({
      key: "catalogs",
      label: "확률표",
      query: (sid) => `/${tableName("catalogs")}?streamer_id=eq.${sid}`,
    });
  }
  if (scope.donations) {
    targets.push({
      key: "donations",
      label: "후원집계",
      query: (sid) => `/${tableName("donation_events")}?streamer_id=eq.${sid}`,
    });
  }
  if (scope.coupons) {
    targets.push(
      {
        key: "coupon_events",
        label: "쿠폰 이력",
        query: (sid) => `/${tableName("coupon_events")}?streamer_id=eq.${sid}`,
      },
      {
        key: "coupon_balances",
        label: "쿠폰 잔액",
        query: (sid) => `/${tableName("coupon_balances")}?streamer_id=eq.${sid}`,
      },
    );
  }
  if (scope.screenState) {
    targets.push({
      key: "screen_state",
      label: "화면 설정·상태(배너·레이아웃·특수룰 등)",
      query: (sid) =>
        `/${tableName("audit_logs")}?streamer_id=eq.${sid}&action=not.in.(${RESET_KEEP_ACTIONS.join(",")})`,
    });
  } else {
    // 화면 설정은 남기더라도, 지운 데이터에서 파생된 상태는 같이 비워야 화면이 안 꼬인다.
    const laneActions = [
      ...(scope.roulette ? ["modifier_state"] : []),
      ...(scope.catalogs ? ["catalog_usage_updated"] : []),
    ];
    if (laneActions.length) {
      targets.push({
        key: "lane_state",
        label: "관련 파생 상태(배수 대기 등)",
        query: (sid) => `/${tableName("audit_logs")}?streamer_id=eq.${sid}&action=in.(${laneActions.join(",")})`,
      });
    }
  }
  if (scope.pins) {
    targets.push({
      key: "pins",
      label: "비밀번호·위플랩 링크",
      query: (sid) => `/${tableName("audit_logs")}?streamer_id=eq.${sid}&action=in.(${RESET_PIN_ACTIONS.join(",")})`,
    });
  }
  return targets;
}

// 삭제될 건수만 조회(아무것도 지우지 않음). 실행 전 확인 단계용.
export async function previewStreamerReset(
  slug: string,
  scope: ResetScope,
): Promise<{ slug: string; items: ResetCount[]; total: number }> {
  const streamer = await requireStreamer(slug);
  const items: ResetCount[] = [];
  for (const target of resetTargets(scope)) {
    const count = await supabaseCount(`${target.query(streamer.id)}&select=id`);
    items.push({ key: target.key, label: target.label, count });
  }
  return { slug: streamer.slug, items, total: items.reduce((sum, item) => sum + item.count, 0) };
}

export async function executeStreamerReset(
  slug: string,
  scope: ResetScope,
): Promise<{ slug: string; items: ResetCount[]; total: number }> {
  const streamer = await requireStreamer(slug);
  const items: ResetCount[] = [];
  for (const target of resetTargets(scope)) {
    const count = await supabaseCount(`${target.query(streamer.id)}&select=id`);
    await supabaseFetch(target.query(streamer.id), {
      method: "DELETE",
      headers: { prefer: "return=minimal" },
    });
    items.push({ key: target.key, label: target.label, count });
  }
  const total = items.reduce((sum, item) => sum + item.count, 0);
  // 리셋 이력은 화이트리스트에 포함돼 있어 다음 리셋에도 남는다(무엇을 언제 지웠는지 추적).
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "data_reset",
      actor: "admin_console",
      payload: { scope, items, total },
    }),
  });
  return { slug: streamer.slug, items, total };
}

export async function createExtensionToken(slug: string, label = "") {
  const streamer = await requireStreamer(slug);
  const value = makeExtensionToken();
  const rows = await supabaseFetch<Array<{ id: string; role: string; label?: string; created_at: string }>>(
    `/${tableName("streamer_tokens")}`,
    {
      method: "POST",
      headers: { prefer: "return=representation" },
      body: JSON.stringify({
        streamer_id: streamer.id,
        token_hash: tokenHash(value),
        role: "extension_write",
        label,
      }),
    },
  );
  const token = rows[0];
  return {
    streamerSlug: streamer.slug,
    token: {
      id: token.id,
      role: token.role,
      label: token.label,
      createdAt: token.created_at,
      value,
    },
  };
}

export async function resolveExtensionToken(rawToken: string): Promise<StreamerRow> {
  if (!rawToken) {
    const error = new Error("extension token required");
    (error as Error & { status?: number }).status = 401;
    throw error;
  }
  const rows = await supabaseFetch<Array<{ streamer_id: string }>>(
    `/${tableName("streamer_tokens")}?token_hash=eq.${tokenHash(rawToken)}&role=eq.extension_write&revoked_at=is.null&select=streamer_id&limit=1`,
  );
  const token = rows[0];
  if (!token) {
    const error = new Error("invalid extension token");
    (error as Error & { status?: number }).status = 401;
    throw error;
  }
  const streamers = await supabaseFetch<StreamerRow[]>(`/${tableName("streamers")}?id=eq.${token.streamer_id}&select=*&limit=1`);
  if (!streamers[0]) throw new Error("token streamer not found");
  return streamers[0];
}

// 스트리머 전체 운영 이벤트(양도/교환/취소/완료 등) 읽기. 보유 현황 계산용.
// item_events 테이블이 아직 없으면 빈 배열로 안전하게 폴백한다.
async function getAllItemEvents(streamerId: string): Promise<ReturnType<typeof mapItemEvent>[]> {
  try {
    // limit=20000 은 운영에서 1,000행에서 잘린다(max-rows) → 페이지 순회로 전량.
    const rows = await supabaseFetchAll<ItemEventRow>(
      `/${tableName("upbo_item_events")}?streamer_id=eq.${streamerId}&select=*`,
      PAGE_CREATED_ASC,
    );
    return rows.map(mapItemEvent);
  } catch (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
}

// getStreamerState 팬 설정 오버레이 병합용 프리페치 형태. 각 설정 헬퍼는 이 배열을 받으면
// 개별 audit_logs 왕복을 건너뛰고 rows[0].payload 를 기존과 동일하게 파싱한다.
type OverlayPrefetch = Array<{ payload: Record<string, unknown> | null; created_at?: string }>;

// 개별 "action별 최신 1건"(select=payload&order=created_at.desc&limit=1) 조회를 한 번의
// audit_logs 쿼리로 병합할 대상 action 목록. 전부 스트리머가 수동 편집하는 저빈도 설정이라
// 히스토리가 얕고, in.(...)&order=created_at.desc(무제한)로 받아 action별 첫 행(=최신)을 뽑아도
// 개별 limit=1 조회와 동일한 행을 준다. modifier_state 는 apply 마다 append 되는 고빈도라 제외.
const OVERLAY_LATEST_ACTIONS = [
  "signature_counts_updated",
  "roulette_config_updated",
  "fan_display_updated",
  "product_colors_updated",
  "fan_reveal_updated",
  "fan_id_privacy_updated",
  "coupon_tab_label_updated",
  "sheet_title_updated",
  "fan_layout_updated",
  "admin_ui_prefs_updated",
  "fan_tab_labels_updated",
  "weflab_link_updated",
  "sheet_font_updated",
  "threshold_overrides_updated",
  "fan_axis_updated",
  "viewer_name_mode_updated",
] as const;

type OverlayLatestRow = { action: string; payload: Record<string, unknown> | null; created_at: string };

export async function getStreamerState(slug: string) {
  const streamer = await requireStreamer(slug);
  // 싱가포르 Supabase ↔ 미국 Vercel 왕복 지연이 크므로 streamer.id 만 있으면 되는 쿼리는
  // 전부 한 번에 병렬로 묶는다. specialRuleOverrides/modifierState 는 catalog 가 필요 없어
  // 앞 병렬 묶음에 합쳐 순차 왕복을 줄인다(buildSpecialItemRuleCandidates 는 동기 계산).
  // 팬 설정 오버레이(OVERLAY_LATEST_ACTIONS)는 개별 limit=1 조회 9회를 한 번의 in.(...) 쿼리로
  // 합쳐 받아, 아래에서 action별 최신 1건으로 갈라 각 헬퍼에 주입한다(파싱은 기존과 동일).
  // ★조회 다이어트(2026-09-11, 팬 페이지 1회 전송량 채루 822KB→약 1/4 목표, 화면·판정 불변):
  //  - catalogs: 옛 버전은 groups 만(items·raw 제외 — 화면은 groups 와 건수 열만 쓴다), 최신 1버전만 전체.
  //  - import_batches: 화면은 "마지막 반영 시각"(최신 1건)만 쓴다 → limit=1.
  //  - upbo_entries: limit=5000 은 운영에서 1,000행에서 잘렸다(max-rows) → 페이지 순회로 전량.
  //  - modifier_state: 팬·관리 화면은 두배권 대기 명단만 쓴다(처리 열쇠 5,000개 목록은 판정 전용) → JSON 경로 select.
  const [catalogsSlim, catalogLatestRows, batches, entries, itemEvents, ruleOverrides, modifierState, usageByVersion, fixedPriceNotes, archivedFanAt, deliveryProgress, overlayRows] = await Promise.all([
    supabaseFetch<CatalogRow[]>(
      `/${tableName("catalogs")}?streamer_id=eq.${streamer.id}&select=${CATALOG_SLIM_COLUMNS}&order=version.asc`,
    ),
    supabaseFetch<CatalogRow[]>(
      `/${tableName("catalogs")}?streamer_id=eq.${streamer.id}&select=*&order=version.desc&limit=1`,
    ),
    supabaseFetch<BatchRow[]>(
      `/${tableName("import_batches")}?streamer_id=eq.${streamer.id}&select=*&order=applied_at.desc&limit=1`,
    ),
    supabaseFetchAll<UpboEntryRow>(
      `/${tableName("upbo_entries")}?streamer_id=eq.${streamer.id}&select=*`,
      PAGE_CREATED_DESC,
    ),
    getAllItemEvents(streamer.id),
    specialRuleOverrides(streamer.id),
    latestPendingModifierState(streamer.id),
    catalogUsageByVersion(streamer.id),
    fixedPriceNotesForStreamer(streamer.id),
    archivedFanAtForStreamer(streamer.id),
    getDeliveryProgress(streamer.id),
    supabaseFetch<OverlayLatestRow[]>(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=in.(${OVERLAY_LATEST_ACTIONS.join(",")})&select=action,payload,created_at&order=created_at.desc`,
    ),
  ]);
  // 옛 버전 행(groups 만)에 최신 1버전 전체 행을 끼워 넣는다 — mapCatalog 결과는 items 가 [] 인 옛 버전만 다르다.
  const catalogs = mergeCatalogRows(catalogsSlim, catalogLatestRows[0]);
  // desc 정렬이므로 action별 처음 만난 행 = 최신 1건. 개별 limit=1 조회와 동일.
  const overlayLatest = new Map<string, OverlayLatestRow>();
  for (const row of overlayRows) {
    if (!overlayLatest.has(row.action)) overlayLatest.set(row.action, row);
  }
  const overlayPick = (action: string): OverlayPrefetch => {
    const r = overlayLatest.get(action);
    return r ? [{ payload: r.payload, created_at: r.created_at }] : [];
  };
  const [signatureCounts, signatureDetails, fanFixedTabMode, rouletteConfig, fanDeliveryReflect, productColors, fanReveal, fanIdHidden, couponTabLabel, sheetTitle, fanLayout, adminUiPrefs, fanTabLabels, weflabLink, thresholdOverrides, fanAxisPrefs] = await Promise.all([
    latestSignatureCounts(streamer.id, overlayPick("signature_counts_updated")),
    latestSignatureDetails(streamer.id, overlayPick("signature_counts_updated")),
    latestFanFixedTabMode(streamer.id, overlayPick("signature_counts_updated")),
    rouletteConfigForStreamer(streamer.id, overlayPick("roulette_config_updated")),
    fanDeliveryReflectForStreamer(streamer.id, overlayPick("fan_display_updated")),
    productColorsForStreamer(streamer.id, overlayPick("product_colors_updated")),
    fanRevealConfigForStreamer(streamer.id, overlayPick("fan_reveal_updated")),
    fanIdHiddenForStreamer(streamer.id, overlayPick("fan_id_privacy_updated")),
    couponTabLabelForStreamer(streamer.id, overlayPick("coupon_tab_label_updated")),
    sheetTitleForStreamer(streamer.id, overlayPick("sheet_title_updated")),
    fanLayoutForStreamer(streamer.id, overlayPick("fan_layout_updated")),
    adminUiPrefsForStreamer(streamer.id, overlayPick("admin_ui_prefs_updated")),
    fanTabLabelsForStreamer(streamer.id, overlayPick("fan_tab_labels_updated")),
    weflabLinkForStreamer(streamer.id, overlayPick("weflab_link_updated")),
    latestThresholdOverrides(streamer.id, overlayPick("threshold_overrides_updated")),
    fanAxisPrefsForStreamer(streamer.id, overlayPick("fan_axis_updated")),
  ]);
  const sheetFontKey = sheetFontKeyFromOverlay(overlayPick("sheet_font_updated"));
  const viewerNameMode = viewerNameModeFromOverlay(overlayPick(VIEWER_NAME_MODE_ACTION));
  // 정한 이름 기록은 이 기능을 켠 시트에서만 읽는다 — 꺼진 시트(기본)는 조회 수·전송량이 종전과 같다.
  // 표시 전용이라 이 조회가 실패해도 화면은 뜬다(그때는 정한 이름 없이 보임).
  const viewerDisplayNames: ViewerDisplayNames =
    viewerNameMode === "off"
      ? {}
      : await viewerDisplayNamesForStreamer(streamer.id).catch((error): ViewerDisplayNames => {
          console.error("[viewer-display-names] 조회 실패 — 정한 이름 없이 표시", error);
          return {};
        });
  const currentCatalogVersion = catalogs.reduce((max, row) => Math.max(max, row.version), 0) || null;
  const currentCatalog = catalogs.find((row) => row.version === currentCatalogVersion) ?? catalogs.at(-1);
  // 현재 버전의 유효 사용설정을 "직전 버전 → 내용 기준 승계"까지 반영해 덮어쓴다.
  // 화면 표시·교환후보 계산이 판정과 같은 값을 쓰도록 단일 소스로 맞춘다.
  if (currentCatalogVersion != null) {
    const groupsByVersion: Record<number, CatalogGroup[]> = {};
    for (const c of catalogs) groupsByVersion[c.version] = (c.groups as CatalogGroup[]) ?? [];
    usageByVersion[currentCatalogVersion] = computeEffectiveOverrides(
      currentCatalogVersion,
      groupsByVersion[currentCatalogVersion] ?? [],
      usageByVersion,
      groupsByVersion,
    );
  }
  // 후보 목록은 판정과 같은 "사용여부 적용 후" 상품으로 만든다 — 사용 안 함 칸은 itemEnabled=false 로 표시만 하고
  // 두배권 적용 여부는 status(두배권 맞음)만 본다(reconcileResults 의 modifierIgnoresUsage 와 같은 규칙, sy 2026-10-01).
  const specialItemRules = currentCatalog
    ? buildSpecialItemRuleCandidates(
        applyCatalogUsage(
          (currentCatalog.items as NormalizedCatalogItem[]) || [],
          (currentCatalogVersion != null ? usageByVersion[currentCatalogVersion] : undefined) ?? {},
        ),
        ruleOverrides,
      )
    : [];
  return {
    ...mapStreamer(streamer),
    catalogs: catalogs.map(mapCatalog),
    currentCatalogVersion,
    specialItemRules,
    modifierState,
    importBatches: batches.map(mapBatch),
    upboEntries: entries.map((entry) => mapEntry(entry, streamer.slug)),
    itemEvents,
    catalogUsageByVersion: usageByVersion,
    signatureCounts,
    signatureDetails,
    fanFixedTabMode,
    fixedPriceNotes,
    archivedFanIds: Object.keys(archivedFanAt),
    archivedFanAt,
    // 꺼진 시트(기본)에는 정한 이름을 싣지 않는다 — 화면이 이 기능이 생기기 전과 똑같다.
    viewerNameMode,
    viewerDisplayNames,
    rouletteConfig,
    deliveryProgress,
    fanDeliveryReflect,
    fanAxisPrefs,
    productColors,
    fanRevealEnabled: fanReveal.enabled,
    fanRevealScope: fanReveal.scope,
    fanIdHidden,
    couponTabLabel,
    sheetTitle,
    fanLayout,
    adminUiPrefs,
    fanTabLabels,
    thresholdOverrides,
    weflabLink,
    sheetFontKey,
  };
}

export type AdminDashboardRawResult = {
  batchId: string | null;
  capturedAt?: string | null;
  savedAt?: string | null;
  raw: Json;
};

// 검증 대시보드 전용 읽기 소스. SELECT만 수행한다(쓰기/재판정 없음).
// raw_imports(results) 원본을 batch_id와 함께 돌려준다 — catalog_version은 batch에서 매칭해야 한다.
export async function getAdminDashboardSource(slug: string) {
  const streamer = await requireStreamer(slug);
  const [catalogs, batches, entries, rawResultRows] = await Promise.all([
    supabaseFetch<CatalogRow[]>(
      `/${tableName("catalogs")}?streamer_id=eq.${streamer.id}&select=*&order=version.asc`,
    ),
    // 검증실 전용: 배치·기록·원본 전량이 필요하다 → 1,000행 max-rows 를 넘기기 위해 페이지 순회(2026-09-11).
    supabaseFetchAll<BatchRow>(
      `/${tableName("import_batches")}?streamer_id=eq.${streamer.id}&select=*`,
      [{ column: "applied_at", dir: "asc" }, { column: "id", dir: "asc" }],
    ),
    supabaseFetchAll<UpboEntryRow>(
      `/${tableName("upbo_entries")}?streamer_id=eq.${streamer.id}&select=*`,
      PAGE_CREATED_DESC,
    ),
    supabaseFetchAll<RawImportRow & { id?: string }>(
      `/${tableName("raw_imports")}?streamer_id=eq.${streamer.id}&type=eq.results&select=id,batch_id,captured_at,saved_at,raw`,
      [{ column: "saved_at", dir: "asc" }, { column: "id", dir: "asc" }],
    ),
  ]);
  const currentCatalogVersion = catalogs.reduce((max, row) => Math.max(max, row.version), 0) || null;
  const currentCatalog = catalogs.find((row) => row.version === currentCatalogVersion) ?? catalogs.at(-1);
  const specialItemRules = currentCatalog
    ? await specialRulesForCatalog(streamer.id, (currentCatalog.items as NormalizedCatalogItem[]) || [])
    : [];
  return {
    streamer: mapStreamer(streamer),
    currentCatalogVersion,
    catalogs: catalogs.map(mapCatalog),
    batches: batches.map(mapBatch),
    entries: entries.map((entry) => mapEntry(entry, streamer.slug)),
    specialItemRules,
    rawResults: rawResultRows.map((row): AdminDashboardRawResult => ({
      batchId: row.batch_id ?? null,
      capturedAt: row.captured_at,
      savedAt: row.saved_at,
      raw: row.raw ?? {},
    })),
  };
}

export type AdminStreamerIndexRow = {
  slug: string;
  displayName: string;
  thresholdPercent: number;
  updatedAt?: string;
  batchCount: number;
  lastAppliedAt?: string;
  recordSum: number;
  needsReviewSum: number;
  // 확프 원격 스위치(되읽기 등) — 설정 이벤트가 없으면 기본값(전부 꺼짐). 하트비트 유무와 무관하게 늘 있다.
  extensionConfig: ExtensionConfig;
  // 확프 하트비트(0.4.0+) 신호등. 하트비트 기록이 없으면(옛 확프) undefined → 목록은 옛 신선도 점을 쓴다.
  extension?: {
    updatedAt: string;
    clientVersion?: string;
    light: ExtensionLight;
    config: ExtensionConfig;
    screenSummary: string;
    // 색과 무관한 참고 정보(되읽기 중단됨 / 시드 실패: …)
    notes: string[];
  };
  // 수집 원본 기준 확프 버전 한 줄. 하트비트가 없거나 수집 기록보다 뒤처졌을 때만 있다.
  collectedVersionLine?: string;
};

// 수집 원본에 실린 확프 버전(스트리머별 최신 1건). 목록 보강용이라 실패하거나 늦으면 없이 뜬다(5초 제한).
// 최근 14일로 범위를 묶어 표가 커져도 원본 JSON 을 읽는 양이 늘지 않게 하고, 그 안의 최신 1,000건(max-rows)만 본다.
// 2026-11-08 실측: 1,000건 ≈ 8일치, 응답 약 130KB. 그보다 오래 저장이 없는 스트리머는 표시하지 않는다.
async function getCollectedVersionMap(): Promise<Map<string, CollectedExtensionVersion>> {
  try {
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const rows = await supabaseFetch<Array<{ streamer_id: string; saved_at: string; client_version: string | null }>>(
      `/${tableName("raw_imports")}?type=eq.results&saved_at=gte.${since}&select=streamer_id,saved_at,client_version:raw->>clientVersion&order=saved_at.desc&limit=1000`,
      { signal: AbortSignal.timeout(5000) },
    );
    return latestCollectedVersions(rows);
  } catch (error) {
    console.warn("[admin index] collected extension versions unavailable:", (error as Error).message);
    return new Map();
  }
}

// import_batches 전 스트리머 합산 조회를 "받은 게 없을 때까지" offset 으로 나눠 받는다.
// 한 번에 limit 만 요청하면 Supabase 서버의 1회 응답 상한(Max rows)에서 조용히 잘려,
// 오래된 순 정렬상 최신 배치부터 사라지고 목록 신호등(최근 동기화)이 옛날로 굳는 버그가 있었다.
// 상한 값이 얼마든(500이든 1000이든) chunk 길이만큼 offset 을 전진시키므로 전량 수신이 보장된다.
// 오래된 순(asc) 유지 이유: 순회 중 새 배치가 들어와도 끝에 추가될 뿐이라 중복·누락이 없다.
async function fetchAllImportBatchRows(): Promise<Array<{ streamer_id: string; applied_at?: string; summary: Json }>> {
  const rows: Array<{ streamer_id: string; applied_at?: string; summary: Json }> = [];
  const PAGE = 1000;
  const MAX_PAGES = 100; // 폭주 방지 상한. 도달해도 오래된 쪽부터 채워져 있어 신호등만은 부정확해질 수 있으니 여유 있게 잡는다.
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const chunk = await supabaseFetch<Array<{ streamer_id: string; applied_at?: string; summary: Json }>>(
      `/${tableName("import_batches")}?select=streamer_id,applied_at,summary&order=applied_at.asc&offset=${rows.length}&limit=${PAGE}`,
    );
    if (!chunk.length) break;
    rows.push(...chunk);
  }
  return rows;
}

// 운영자 목록 화면용 읽기 전용 집계. streamers 1쿼리 + import_batches 전량 페이지 순회를 JS에서 합친다.
// 확프 신호등: 하트비트 상태 전량 1쿼리 + 원격 스위치 이벤트 1쿼리 + 수집 버전 1쿼리(스트리머별 추가 조회 없음).
// options.collectedVersions=false: 수집 버전 줄을 쓰지 않는 호출자(방문자 목록)는 그 조회를 건너뛴다.
export async function getAdminStreamerIndex(
  options: { collectedVersions?: boolean } = {},
): Promise<AdminStreamerIndexRow[]> {
  const { collectedVersions = true } = options;
  const [streamers, batches, statusMap, configMap, collectedMap] = await Promise.all([
    supabaseFetch<StreamerRow[]>(
      `/${tableName("streamers")}?select=id,slug,display_name,threshold_percent,updated_at&order=updated_at.desc&limit=1000`,
    ),
    fetchAllImportBatchRows(),
    getExtensionStatusMap(),
    getExtensionConfigMap(),
    collectedVersions ? getCollectedVersionMap() : Promise.resolve(new Map<string, CollectedExtensionVersion>()),
  ]);
  const now = new Date();
  const agg = new Map<string, { batchCount: number; lastAppliedAt?: string; recordSum: number; needsReviewSum: number }>();
  for (const b of batches) {
    const cur = agg.get(b.streamer_id) ?? { batchCount: 0, lastAppliedAt: undefined, recordSum: 0, needsReviewSum: 0 };
    cur.batchCount += 1;
    if (b.applied_at && (!cur.lastAppliedAt || b.applied_at > cur.lastAppliedAt)) cur.lastAppliedAt = b.applied_at;
    const s = (b.summary ?? {}) as Record<string, unknown>;
    cur.recordSum += Number(s.recordCount ?? 0) || 0;
    cur.needsReviewSum += Number(s.needsReviewCount ?? 0) || 0;
    agg.set(b.streamer_id, cur);
  }
  return streamers.map((r) => {
    const a = agg.get(r.id);
    const config = configMap.get(r.id) ?? normalizeExtensionConfig(null);
    const status = statusMap.get(r.id);
    return {
      slug: r.slug,
      displayName: r.display_name,
      thresholdPercent: Number(r.threshold_percent ?? 2),
      updatedAt: r.updated_at,
      batchCount: a?.batchCount ?? 0,
      lastAppliedAt: a?.lastAppliedAt,
      recordSum: a?.recordSum ?? 0,
      needsReviewSum: a?.needsReviewSum ?? 0,
      extensionConfig: config,
      extension: status
        ? {
            updatedAt: status.updatedAt,
            clientVersion: status.clientVersion || undefined,
            // 목록은 스트리머별 원본 조회를 하지 않는다(serverNewestCaptureAt 없음).
            light: trafficLight({ status, now, serverNewestCaptureAt: undefined }),
            config,
            screenSummary: extensionScreenSummary(status.payload),
            notes: extensionInfoNotes(status.payload),
          }
        : undefined,
      collectedVersionLine: collectedVersionLine(collectedMap.get(r.id), status?.updatedAt),
    };
  });
}

export async function setStreamerSettings(slug: string, settings: { thresholdPercent?: number }) {
  const streamer = await requireStreamer(slug);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  let threshold: number | null = null;
  if (settings.thresholdPercent !== undefined) {
    threshold = Number(settings.thresholdPercent);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      throw new Error("thresholdPercent must be a number between 0 and 100");
    }
    patch.threshold_percent = threshold;
  }
  const rows = await supabaseFetch<StreamerRow[]>(`/${tableName("streamers")}?id=eq.${streamer.id}`, {
    method: "PATCH",
    headers: { prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  const saved = mapStreamer(rows[0]).settings;
  if (threshold !== null) {
    // 값은 이미 저장됐다. 이력 기록이 실패하면 성공으로 답하지 않는다 — 다시 저장하면 흔적 규칙으로 메워진다.
    try {
      await recordThresholdPercentChange(streamer, {
        before: Number(streamer.threshold_percent),
        after: threshold,
        source: "settings",
        actor: "sheet_admin",
      });
    } catch (error) {
      throw new ThresholdHistoryWriteError(saved, (error as Error).message);
    }
  }
  return saved;
}

// ---------- 전역 기준% 변경 이력(audit_logs action=threshold_percent_updated) ----------
// 판정 로직은 lib/thresholdHistory.ts. 팬 페이지 오버레이(OVERLAY_LATEST_ACTIONS)에는 넣지 않는다 —
// 관리자·판정 재료 전용이라 팬 핫패스에 실을 이유가 없다. 화면 설정 리셋에서도 남긴다(RESET_KEEP_ACTIONS).
export class ThresholdHistoryWriteError extends Error {
  readonly code = "HISTORY_WRITE_FAILED";
  readonly settings: ReturnType<typeof mapStreamer>["settings"];
  constructor(settings: ReturnType<typeof mapStreamer>["settings"], detail: string) {
    super(`threshold saved but history write failed: ${detail}`);
    this.name = "ThresholdHistoryWriteError";
    this.settings = settings;
  }
}

async function latestThresholdPercentRow(streamerId: string): Promise<{ hasHistory: boolean; latestAfter: number | null }> {
  const rows = await supabaseFetch<Array<{ created_at?: string; payload?: unknown }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${THRESHOLD_PERCENT_ACTION}&select=payload,created_at&order=created_at.desc&limit=1`,
  );
  const latest = rows[0] ? parseThresholdHistoryRow(rows[0]) : null;
  return { hasHistory: rows.length > 0, latestAfter: latest ? latest.after : null };
}

// 남길 줄이 있을 때만 1줄 추가(규칙은 thresholdChangeToRecord). 남긴 줄을 돌려준다(없으면 null).
export async function recordThresholdPercentChange(
  streamer: Pick<StreamerRow, "id">,
  input: { before: number | null; after: number; source: "settings" | "admin_upsert"; actor: string },
): Promise<ThresholdPercentChange | null> {
  const { hasHistory, latestAfter } = await latestThresholdPercentRow(streamer.id);
  const change = thresholdChangeToRecord({
    hasHistory,
    latestAfter,
    before: input.before !== null && Number.isFinite(input.before) ? input.before : null,
    after: input.after,
    source: input.source,
  });
  if (!change) return null;
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: THRESHOLD_PERCENT_ACTION,
      actor: input.actor,
      payload: change,
    }),
  });
  return change;
}

// 스트리머 테마 프리셋 저장. 기존 extension 토큰으로 인증된 streamer 에 한해 호출된다.
// accent_color 칸을 프리셋 id 저장용으로 재사용한다(스키마 변경 없음).
export async function setStreamerTheme(streamer: StreamerRow, theme: string, custom?: unknown) {
  const value = String(theme || "").trim();
  if (value && !isThemeId(value)) {
    throw new Error("unknown theme preset");
  }
  const parsed = parseCustomTheme(custom);
  if (parsed && !customThemeIsSafe(parsed)) throw new Error("Background and card need compatible brightness for readable text");
  const rows = await supabaseFetch<StreamerRow[]>(`/${tableName("streamers")}?id=eq.${streamer.id}`, {
    method: "PATCH",
    headers: { prefer: "return=representation" },
    body: JSON.stringify({ ...(custom !== undefined ? {custom_theme:parsed} : {}), accent_color: value || null, updated_at: new Date().toISOString() }),
  });
  return mapStreamer(rows[0]).settings;
}

// 팬 업보시트 "쇼케이스(홍보)" 상태. 배너/포스터 2장/공지문구를 audit_logs 에 스냅샷으로 저장한다.
// DB 스키마를 새로 만들지 않고 modifier_state 와 같은 "최신 1건 조회" 패턴을 재사용한다.
export type ShowcaseState = {
  bannerUrl: string | null;
  posterUrls: [string | null, string | null, string | null, string | null, string | null];
  // 배너/포스터 클릭 시 이동할 링크(http/https 만). 없으면 null(클릭 안 됨).
  bannerLink: string | null;
  posterLinks: [string | null, string | null, string | null, string | null, string | null];
  noticeText: string;
  // 공지 전용 폰트 키(빈값=기본). noticeFonts 화이트리스트로만 정규화됨.
  noticeFont: string;
  updatedAt?: string;
};

// 링크 정규화: 빈값은 null. http/https 붙어 있으면 그대로, 스킴 없으면 https:// 자동으로 붙인다.
// (팬 화면에서 새 탭으로 열리므로 http/https 로만 강제)
export function cleanShowcaseLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s.replace(/^\/+/, "")}`;
  return s.slice(0, 500);
}

// slug 로 스트리머를 찾은 뒤 audit_logs 에서 showcase_updated 최신 1건을 읽어 반환한다.
// 저장된 적이 없으면 null.
export async function getShowcaseBySlug(slug: string): Promise<ShowcaseState | null> {
  const streamer = await getStreamerRow(slug);
  if (!streamer) return null;
  const rows = await supabaseFetch<Array<{ payload: { showcase?: ShowcaseState } | null; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=eq.showcase_updated&select=payload,created_at&order=created_at.desc&limit=1`,
  );
  const showcase = rows[0]?.payload?.showcase;
  if (!showcase) return null;
  return {
    bannerUrl: showcase.bannerUrl ?? null,
    // 과거(포스터 2칸 시절) 저장분도 안전하게 읽히도록 세 번째 칸은 null 로 채운다.
    posterUrls: [
      showcase.posterUrls?.[0] ?? null,
      showcase.posterUrls?.[1] ?? null,
      showcase.posterUrls?.[2] ?? null,
      showcase.posterUrls?.[3] ?? null,
      showcase.posterUrls?.[4] ?? null,
    ],
    bannerLink: cleanShowcaseLink(showcase.bannerLink),
    posterLinks: [
      cleanShowcaseLink(showcase.posterLinks?.[0]),
      cleanShowcaseLink(showcase.posterLinks?.[1]),
      cleanShowcaseLink(showcase.posterLinks?.[2]),
      cleanShowcaseLink(showcase.posterLinks?.[3]),
      cleanShowcaseLink(showcase.posterLinks?.[4]),
    ],
    noticeText: showcase.noticeText ?? "",
    noticeFont: normalizeNoticeFont(showcase.noticeFont),
    updatedAt: rows[0]?.created_at,
  };
}

// 쇼케이스 상태를 audit_logs 에 새 스냅샷으로 남긴다(append-only, 최신 1건이 현재 상태).
export async function setShowcase(streamer: StreamerRow, state: ShowcaseState): Promise<ShowcaseState> {
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "showcase_updated",
      actor: "extension",
      payload: { showcase: state },
    }),
  });
  return state;
}

let showcaseBucketEnsured = false;

// storage REST API 는 /rest/v1 이 아니라 /storage/v1 을 쓰므로 supabaseFetch 를 재사용하지 않고
// 별도 fetch 헬퍼로 작성한다(같은 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 사용).
async function storageFetch(path: string, init: RequestInit = {}): Promise<Response> {
  assertSupabaseEnv();
  const headers = new Headers(init.headers);
  headers.set("apikey", SUPABASE_SERVICE_ROLE_KEY!);
  headers.set("authorization", `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`);
  return fetch(`${SUPABASE_URL}/storage/v1${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}

function showcaseBucketName(): string {
  return process.env.UPBO_ASSET_BUCKET || "upbo-alpha-assets";
}

// 쇼케이스 이미지용 스토리지 버킷이 없으면 만든다. 요청당 1회만 시도하고,
// 이미 존재하는 경우(409 또는 "already exists"/"Duplicate" 응답)는 성공으로 간주한다.
async function ensureShowcaseBucket(): Promise<void> {
  if (showcaseBucketEnsured) return;
  showcaseBucketEnsured = true;
  const bucket = showcaseBucketName();
  const res = await storageFetch("/bucket", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: bucket, name: bucket, public: true }),
  });
  if (res.ok || res.status === 409) return;
  const text = await res.text();
  if (text.includes("already exists") || text.includes("Duplicate")) return;
  throw new Error(`Supabase storage bucket ${res.status}: ${text || res.statusText}`);
}

const SHOWCASE_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

// 쇼케이스 이미지(배너/포스터 2장)를 Supabase Storage 에 업로드하고 공개 URL을 반환한다.
export async function uploadShowcaseImage(
  slug: string,
  slot: "banner" | "poster0" | "poster1" | "poster2" | "poster3" | "poster4",
  file: { bytes: ArrayBuffer; contentType: string },
): Promise<string> {
  const ext = SHOWCASE_IMAGE_EXTENSIONS[file.contentType];
  if (!ext) {
    throw new Error("unsupported image content type");
  }
  await ensureShowcaseBucket();
  const bucket = showcaseBucketName();
  const path = `showcase/${slug}/${slot}-${Date.now()}.${ext}`;
  const res = await storageFetch(`/object/${bucket}/${path}`, {
    method: "POST",
    headers: {
      "content-type": file.contentType,
      "x-upsert": "true",
    },
    body: file.bytes,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase storage upload ${res.status}: ${text || res.statusText}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
}

// 메모(시청자/정가) 첨부 이미지 업로드. 쇼케이스와 같은 공개 버킷을 재사용한다(관리자 전용 경로).
export async function uploadMemoImage(
  slug: string,
  file: { bytes: ArrayBuffer; contentType: string },
): Promise<string> {
  const ext = SHOWCASE_IMAGE_EXTENSIONS[file.contentType];
  if (!ext) {
    throw new Error("unsupported image content type");
  }
  await ensureShowcaseBucket();
  const bucket = showcaseBucketName();
  const path = `memo/${slug}/${crypto.randomBytes(8).toString("hex")}-${Date.now()}.${ext}`;
  const res = await storageFetch(`/object/${bucket}/${path}`, {
    method: "POST",
    headers: { "content-type": file.contentType, "x-upsert": "true" },
    body: file.bytes,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase storage upload ${res.status}: ${text || res.statusText}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
}

// ── 옷장(의상) 탭 ──────────────────────────────────────────────────────────────
// 판만 제공, 업로드·운영은 스트리머 몫(sy 확정 2026-08-04). 상태는 쇼케이스와 동일하게
// audit_logs 이벤트(action=wardrobe_updated, 최신 1건=현재 상태)로 저장 — 새 테이블 없음.
// 이미지는 쇼케이스 공개 버킷의 wardrobe/{slug}/ 경로를 쓴다.
// 타입·상수는 클라이언트도 쓰므로 lib/wardrobeShared.ts 에 분리(couponAggregate 선례) —
// 기존 import 호환을 위해 여기서 재수출한다(타입 import 는 파일 상단).

export { WARDROBE_MAX_ITEMS, WARDROBE_PARTS } from "./wardrobeShared";
export type { WardrobeItem, WardrobePart, WardrobeState, WardrobeTheme } from "./wardrobeShared";

function normalizeWardrobeItem(raw: Partial<WardrobeItem> | undefined, flexible = false): WardrobeItem | null {
  if (!raw?.id || !raw.url) return null;
  return {
    id: String(raw.id),
    url: String(raw.url),
    name: typeof raw.name === "string" ? raw.name : "",
    themeId: typeof raw.themeId === "string" ? raw.themeId : "",
    // 목록에 없는 값(손상·구버전)만 의상으로 폴백 — 새 파츠(눈색·악세서리)를 뭉개지 않는다.
    part: raw.part && (WARDROBE_PARTS as readonly string[]).includes(raw.part) ? raw.part : flexible && raw.part === "" ? "" : "outfit",
    month: typeof raw.month === "string" ? raw.month : "",
    memo: typeof raw.memo === "string" ? raw.memo : "",
    hidden: raw.hidden === true,
    publishedAt: typeof raw.publishedAt === "string" ? raw.publishedAt : null,
    order: Number.isFinite(raw.order) ? Number(raw.order) : 0,
    setId: typeof raw.setId === "string" ? raw.setId : "",
    variant: typeof raw.variant === "string" ? raw.variant : "",
    featured: raw.featured === true,
    thumbUrl: typeof raw.thumbUrl === "string" ? raw.thumbUrl : "",
    ...(typeof raw.uploadRequestId === "string" ? { uploadRequestId: raw.uploadRequestId } : {}),
  };
}

// slug 로 스트리머를 찾은 뒤 audit_logs 에서 wardrobe_updated 최신 1건을 읽어 반환한다.
// 저장된 적이 없으면 null. 과거 저장분 필드 누락은 기본값으로 안전하게 채운다.
export async function getWardrobeBySlug(slug: string): Promise<WardrobeState | null> {
  const streamer = await getStreamerRow(slug);
  if (!streamer) return null;
  const rows = await supabaseFetch<Array<{ id: string; payload: { wardrobe?: WardrobeState } | null; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=eq.wardrobe_updated&select=id,payload,created_at&order=created_at.desc&limit=1`,
  );
  const wardrobe = rows[0]?.payload?.wardrobe;
  if (!wardrobe) return null;
  const themes = (wardrobe.themes ?? [])
    .filter((t): t is WardrobeTheme => Boolean(t?.id && typeof t.name === "string"))
    .map((t) => ({ id: String(t.id), name: String(t.name) }));
  const items = (wardrobe.items ?? [])
    .map((raw) => normalizeWardrobeItem(raw, wardrobe.schemaVersion === 2))
    .filter((i): i is WardrobeItem => i !== null);
  return { themes, items, revision: rows[0]?.id ?? null,
    ...(wardrobe.schemaVersion === 2 ? { schemaVersion: 2 as const } : {}),
    ...(wardrobe.settings ? { settings: wardrobe.settings } : {}),
  };
}

// 옷장 상태를 audit_logs 에 새 스냅샷으로 남긴다(append-only, 최신 1건이 현재 상태).
export async function setWardrobe(streamer: StreamerRow, state: WardrobeState): Promise<WardrobeState> {
  const { revision, ...payload } = state;
  const result = await supabaseFetch<{ conflict?: boolean; revision?: string }>(`/rpc/${tableName("save_wardrobe")}`, {
    method: "POST",
    body: JSON.stringify({ p_streamer_id: streamer.id, p_expected_revision: revision ?? null, p_state: payload }),
  });
  if (result.conflict) {
    const error = new Error("다른 창에서 옷장이 변경됐어요. 새로고침 후 다시 시도해 주세요.");
    (error as Error & { status: number }).status = 409;
    throw error;
  }
  state.revision = result.revision ?? null;
  return state;
}

// 옷장 이미지 업로드. 쇼케이스와 같은 공개 버킷의 wardrobe/ 경로를 쓴다(관리자 전용 경로).
export async function uploadWardrobeImage(
  slug: string,
  file: { bytes: ArrayBuffer; contentType: string },
): Promise<string> {
  const ext = SHOWCASE_IMAGE_EXTENSIONS[file.contentType];
  if (!ext) {
    throw new Error("unsupported image content type");
  }
  await ensureShowcaseBucket();
  const bucket = showcaseBucketName();
  const path = `wardrobe/${slug}/${crypto.randomBytes(8).toString("hex")}-${Date.now()}.${ext}`;
  const res = await storageFetch(`/object/${bucket}/${path}`, {
    method: "POST",
    headers: { "content-type": file.contentType, "x-upsert": "true" },
    body: file.bytes,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase storage upload ${res.status}: ${text || res.statusText}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
}

// 옷장 항목 삭제 시 스토리지 파일도 함께 정리(모범 노력 — 실패해도 항목 삭제는 진행).
// 우리 버킷의 wardrobe/ 공개 URL만 지운다(다른 경로/외부 URL 은 건드리지 않음).
export async function deleteWardrobeImages(urls: string[]): Promise<number> {
  const bucket = showcaseBucketName();
  const prefix = `${SUPABASE_URL}/storage/v1/object/public/${bucket}/`;
  let deleted = 0;
  for (const url of urls) {
    if (!url.startsWith(prefix)) continue;
    const path = url.slice(prefix.length);
    if (!path.startsWith("wardrobe/")) continue;
    try {
      const res = await storageFetch(`/object/${bucket}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prefixes: [path] }),
      });
      if (res.ok) deleted += 1;
    } catch {
      // 파일 정리는 부가 작업 — 상태 저장을 막지 않는다.
    }
  }
  return deleted;
}

async function viewerNotesFromAuditLogs(streamerId: string) {
  const rows = await supabaseFetch<Array<{ payload: unknown; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.viewer_note_updated&select=payload,created_at&order=created_at.asc&limit=5000`,
  );
  const latest = new Map<string, ReturnType<typeof mapViewerNote>>();
  for (const row of rows) {
    const payload = payloadObject(row.payload);
    const fanId = payloadString(payload, "fanId");
    if (!fanId) continue;
    latest.set(fanId, {
      fanId,
      fanNickname: payloadString(payload, "fanNickname"),
      noteText: payloadString(payload, "noteText"),
      updatedAt: row.created_at,
    });
  }
  return Array.from(latest.values());
}

// ── 배송 처리 이력(audit_logs 폴백 레인) ─────────────────────────────────────
// 운영엔 delivery_progress 테이블이 없어 저장이 delivery_progress_updated 이벤트로 append 된다.
// 원래는 팬 페이지를 열 때마다 이 이벤트를 "처음부터 전부" 읽어 접었다(채루 152건·3.4MB, 게다가 1,000행
// max-rows 에 걸리면 최신분이 잘림). 2026-09-11 체크포인트 도입: 같은 접기 함수가 만든 답을
// delivery_progress_checkpoint 이벤트 한 장으로 남기고, 읽을 때는 "체크포인트 + 그 뒤 이벤트"만 접는다.
// 정확성 근거 = fold(all) === fold(rest, fold(prefix)) (순수 함수 성질, tests/query-diet.test.ts).
// 되돌리기 = 체크포인트 이벤트 삭제(없으면 자동으로 전량 접기).
type DeliveryProgressItem = ReturnType<typeof mapDeliveryProgress>;
type DeliveryEventRow = { id?: string; payload: unknown; created_at: string };
const DELIVERY_CHECKPOINT_ACTION = "delivery_progress_checkpoint";
// 체크포인트 이후 저장 이벤트가 이 개수 이상 쌓이면 저장 직후 새 체크포인트를 남긴다(읽기 비용 상한).
const DELIVERY_CHECKPOINT_EVERY = Math.max(2, Math.floor(Number(process.env.UPBO_DELIVERY_CHECKPOINT_EVERY || 50)));

function parseDeliveryItem(rawItem: unknown, fallbackUpdatedAt: string): DeliveryProgressItem | null {
  const item = payloadObject(rawItem);
  const fanId = normalizeAccountId(payloadString(item, "fanId"));
  const itemKey = payloadString(item, "itemKey");
  if (!fanId || !itemKey) return null;
  return {
    fanId,
    fanNickname: payloadString(item, "fanNickname"),
    itemKey,
    itemName: payloadString(item, "itemName"),
    probability: payloadNumber(item, "probability"),
    amountRangeLabel: payloadString(item, "amountRangeLabel"),
    processedCount: Math.max(0, Math.floor(payloadNumber(item, "processedCount"))),
    updatedAt: payloadString(item, "updatedAt") || fallbackUpdatedAt,
  };
}

// 이벤트를 시간순으로 접는다. initial = 체크포인트가 담은 상태(항목별 updatedAt 포함). 같은 키는 뒤가 이긴다.
// 이벤트 항목의 updatedAt 은 항상 그 이벤트의 created_at(기존 동작 그대로 — 항목 안의 updatedAt 은 무시).
export function foldDeliveryEvents(
  rows: Array<{ payload: unknown; created_at: string }>,
  initial: DeliveryProgressItem[] = [],
): DeliveryProgressItem[] {
  const latest = new Map<string, DeliveryProgressItem>();
  for (const item of initial) latest.set(`${item.fanId}@@${item.itemKey}`, item);
  for (const row of rows) {
    const payload = payloadObject(row.payload);
    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    for (const rawItem of rawItems) {
      const parsed = parseDeliveryItem(rawItem, row.created_at);
      if (!parsed) continue;
      latest.set(`${parsed.fanId}@@${parsed.itemKey}`, { ...parsed, updatedAt: row.created_at });
    }
  }
  return Array.from(latest.values()).filter((item) => item.processedCount > 0);
}

type DeliveryCheckpoint = { coversThrough: string; items: DeliveryProgressItem[]; createdAt: string };

async function latestDeliveryCheckpoint(streamerId: string): Promise<DeliveryCheckpoint | null> {
  const rows = await supabaseFetch<Array<{ payload: unknown; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${DELIVERY_CHECKPOINT_ACTION}&select=payload,created_at&order=created_at.desc&limit=1`,
  );
  const row = rows[0];
  if (!row) return null;
  const payload = payloadObject(row.payload);
  const coversThrough = payloadString(payload, "coversThrough");
  if (!coversThrough) return null;
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: DeliveryProgressItem[] = [];
  for (const rawItem of rawItems) {
    const parsed = parseDeliveryItem(rawItem, row.created_at);
    if (parsed) items.push(parsed);
  }
  return { coversThrough, items, createdAt: row.created_at };
}

function deliveryEventsPath(streamerId: string, since: string | null): string {
  const sinceFilter = since ? `&created_at=gt.${encodeURIComponent(since)}` : "";
  return `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.delivery_progress_updated${sinceFilter}&select=id,payload,created_at`;
}

// 체크포인트 이후를 읽을 때 coversThrough 보다 DELIVERY_CHECKPOINT_OVERLAP_MS 만큼 앞부터 읽는다.
// 이유: 체크포인트가 이벤트를 읽은 뒤에 커밋된(그러나 created_at 은 그보다 이른) 저장이 있으면 그 이벤트가
// 체크포인트에도 없고 "이후" 필터에도 안 걸려 사라진다(Codex 적대 리뷰 2026-09-11). 겹치는 구간의 이벤트를
// 시간순으로 다시 접는 것은 멱등이다 — 체크포인트는 이미 그 이벤트들을 반영한 상태이고, 같은 순서로 다시
// 적용하면 키별 마지막 값이 그대로다(tests/query-diet.test.ts "겹침 창 재적용 멱등").
const DELIVERY_CHECKPOINT_OVERLAP_MS = 60_000;
export function overlapSince(coversThrough: string): string {
  const ms = Date.parse(coversThrough);
  return Number.isFinite(ms) ? new Date(ms - DELIVERY_CHECKPOINT_OVERLAP_MS).toISOString() : coversThrough;
}

async function deliveryProgressFromAuditLogs(streamerId: string) {
  const checkpoint = await latestDeliveryCheckpoint(streamerId);
  const since = checkpoint ? overlapSince(checkpoint.coversThrough) : null;
  const rows = await supabaseFetchAll<DeliveryEventRow>(deliveryEventsPath(streamerId, since), PAGE_CREATED_ASC);
  return foldDeliveryEvents(rows, checkpoint?.items ?? []);
}

// 체크포인트 한 장 기록: 이벤트 전량을 접은 답 + 어디까지 접었는지(coversThrough=마지막 이벤트 created_at).
// 기록 직전 "coversThrough 이하 이벤트 수"를 다시 세어 접은 수와 다르면(사이에 끼어든 이벤트) 기록하지 않는다.
export async function writeDeliveryCheckpoint(
  streamerId: string,
): Promise<{ written: boolean; eventCount: number; itemCount: number; coversThrough: string | null; reason?: string }> {
  const rows = await supabaseFetchAll<DeliveryEventRow>(deliveryEventsPath(streamerId, null), PAGE_CREATED_ASC);
  if (rows.length === 0) return { written: false, eventCount: 0, itemCount: 0, coversThrough: null, reason: "no-events" };
  const items = foldDeliveryEvents(rows);
  const coversThrough = rows[rows.length - 1].created_at;
  const recount = await supabaseCount(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.delivery_progress_updated&created_at=lte.${encodeURIComponent(coversThrough)}&select=id`,
  );
  if (recount !== rows.length) {
    return { written: false, eventCount: rows.length, itemCount: items.length, coversThrough, reason: `recount-mismatch:${recount}` };
  }
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamerId,
      action: DELIVERY_CHECKPOINT_ACTION,
      actor: "system",
      payload: { version: 1, coversThrough, eventCount: rows.length, items },
    }),
  });
  return { written: true, eventCount: rows.length, itemCount: items.length, coversThrough };
}

// 저장 직후 호출: 마지막 체크포인트 이후 이벤트가 DELIVERY_CHECKPOINT_EVERY 이상이면 새 체크포인트를 남긴다.
// 실패해도 저장 결과에는 영향 없음(읽기는 항상 옛 방식으로 폴백 가능).
async function maybeCompactDeliveryCheckpoint(streamerId: string): Promise<void> {
  try {
    const checkpoint = await latestDeliveryCheckpoint(streamerId);
    const sinceFilter = checkpoint ? `&created_at=gt.${encodeURIComponent(checkpoint.coversThrough)}` : "";
    const pending = await supabaseCount(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.delivery_progress_updated${sinceFilter}&select=id`,
    );
    if (pending >= DELIVERY_CHECKPOINT_EVERY) await writeDeliveryCheckpoint(streamerId);
  } catch (error) {
    console.warn("[delivery-checkpoint] compaction skipped:", error instanceof Error ? error.message : String(error));
  }
}

// opts.productNotes=false: 상품 메모를 읽지 않는다(관리자 대시보드처럼 배송 숫자만 쓰는 곳 — 불필요한 읽기와,
// 메모 읽기 실패에 배송 숫자까지 끌려가는 일을 막는다).
export async function getOperatorState(slug: string, opts: { productNotes?: boolean } = {}) {
  const streamer = await requireStreamer(slug);
  const [viewerNotes, deliveryProgress, deliveryAssignments, deliveryPeriod, productNotes] = await Promise.all([
    getViewerNotes(streamer.id),
    getDeliveryProgress(streamer.id),
    getDeliveryAssignments(streamer.id),
    getDeliveryPeriodConfig(streamer.id),
    opts.productNotes === false ? Promise.resolve([] as ProductNote[]) : getProductNotes(streamer.id),
  ]);
  // productNotes = 배송관리 상품 메모(관리자 전용) — 공개 경로(getStreamerState)에는 싣지 않는다.
  return { viewerNotes, deliveryProgress, deliveryAssignments, deliveryPeriod, productNotes };
}

// ---------- 배송관리 상품 메모(시청자 × 상품 하나에 1개, 관리자 전용, 문의 12/14) ----------
// audit_logs action=product_note_updated 이벤트를 쌓고 (viewerKey, productKey)별 최신 1건이 현재 메모(lib/productNote.ts).
// DB 구조 변경 없음(정가 메모·옷장 탭과 같은 audit_logs 패턴). 운영 max-rows(1,000)에 잘리지 않게 키셋 페이지로 전량을 읽는다.
// 조회 실패는 [] 로 삼키지 않는다 — "메모 없음"으로 보이면 빈 칸에 새로 써서 기존 메모를 덮는다(ops-state 로드 실패로 드러난다).
// ★ OVERLAY_LATEST_ACTIONS 에 넣지 않는다(팬 페이지 핫패스·공개 state 와 무관한 관리자 전용 읽기).
async function getProductNotes(streamerId: string): Promise<ProductNote[]> {
  const rows = await supabaseFetchAll<{ id?: string; payload: unknown; created_at: string }>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${PRODUCT_NOTE_ACTION}&select=id,payload,created_at`,
    PAGE_CREATED_ASC,
  );
  return latestProductNotes(rows);
}

export async function setProductNote(
  streamer: StreamerRow,
  value: Omit<ProductNote, "updatedAt">,
): Promise<ProductNote> {
  const images = cleanMemoImages(value.images);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: PRODUCT_NOTE_ACTION,
      actor: "operator",
      payload: {
        viewerKey: value.viewerKey,
        productKey: value.productKey,
        noteText: value.noteText,
        images,
      },
    }),
  });
  return { ...value, images, updatedAt: new Date().toISOString() };
}

// 시청자 메모 첨부 이미지(fanId별 최신 1건). 텍스트 메모(viewer_notes 테이블)와는 별도 오버레이.
async function viewerNoteImagesForStreamer(streamerId: string): Promise<Map<string, string[]>> {
  const rows = await supabaseFetch<Array<{ payload: { fanId?: unknown; images?: unknown } | null; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.viewer_note_images_updated&select=payload,created_at&order=created_at.desc&limit=5000`,
  );
  const latest = new Map<string, string[]>();
  for (const row of rows) {
    const fanId = normalizeAccountId(typeof row.payload?.fanId === "string" ? row.payload.fanId : "");
    if (!fanId || latest.has(fanId)) continue; // desc → 처음 만난 것이 최신
    latest.set(fanId, cleanMemoImages(row.payload?.images));
  }
  return latest;
}

export async function setViewerNoteImages(
  streamer: StreamerRow,
  fanId: string,
  images: string[],
): Promise<string[]> {
  const clean = cleanMemoImages(images);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "viewer_note_images_updated",
      actor: "operator",
      payload: { fanId: normalizeAccountId(fanId), images: clean },
    }),
  });
  return clean;
}

async function getViewerNotes(streamerId: string) {
  const imagesByFan = await viewerNoteImagesForStreamer(streamerId).catch(() => new Map<string, string[]>());
  let notes: ReturnType<typeof mapViewerNote>[];
  try {
    const rows = await supabaseFetch<ViewerNoteRow[]>(
      `/${tableName("viewer_notes")}?streamer_id=eq.${streamerId}&select=*&order=updated_at.desc&limit=5000`,
    );
    notes = mergeViewerNotes(rows.map(mapViewerNote), await viewerNotesFromAuditLogs(streamerId));
  } catch (error) {
    if (!isMissingTableError(error)) throw error;
    notes = await viewerNotesFromAuditLogs(streamerId);
  }
  // 텍스트 메모에 이미지 배열을 붙이고, 이미지만 있는 시청자도 항목으로 추가한다.
  const byFan = new Map<string, ReturnType<typeof mapViewerNote> & { noteImages: string[] }>();
  for (const n of notes) byFan.set(n.fanId, { ...n, noteImages: imagesByFan.get(n.fanId) ?? [] });
  for (const [fanId, images] of imagesByFan) {
    if (images.length && !byFan.has(fanId)) {
      byFan.set(fanId, { fanId, fanNickname: "", noteText: "", updatedAt: undefined, noteImages: images });
    }
  }
  return [...byFan.values()];
}

async function getDeliveryProgress(streamerId: string) {
  try {
    const rows = await supabaseFetch<DeliveryProgressRow[]>(
      `/${tableName("delivery_progress")}?streamer_id=eq.${streamerId}&select=*&order=updated_at.desc&limit=5000`,
    );
    return mergeDeliveryProgress(rows.map(mapDeliveryProgress), await deliveryProgressFromAuditLogs(streamerId));
  } catch (error) {
    if (isMissingTableError(error)) return deliveryProgressFromAuditLogs(streamerId);
    throw error;
  }
}

export async function saveViewerNote(
  slug: string,
  input: { fanId: string; fanNickname?: string; noteText?: string },
) {
  const streamer = await requireStreamer(slug);
  const fanId = String(input.fanId || "").trim();
  if (!fanId) throw new Error("fanId is required");
  const now = new Date().toISOString();
  const row: ViewerNoteRow = {
    streamer_id: streamer.id,
    fan_id: fanId,
    fan_nickname_snapshot: String(input.fanNickname || ""),
    note_text: String(input.noteText || ""),
    updated_at: now,
  };
  try {
    const rows = await supabaseFetch<ViewerNoteRow[]>(`/${tableName("viewer_notes")}?on_conflict=streamer_id,fan_id`, {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(row),
    });
    return mapViewerNote(rows[0]);
  } catch (error) {
    if (!isMissingTableError(error)) throw error;
    await supabaseFetch(`/${tableName("audit_logs")}`, {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({
        streamer_id: streamer.id,
        action: "viewer_note_updated",
        actor: "operator",
        payload: {
          fanId,
          fanNickname: row.fan_nickname_snapshot,
          noteText: row.note_text,
        },
      }),
    });
    return {
      fanId,
      fanNickname: row.fan_nickname_snapshot ?? "",
      noteText: row.note_text,
      updatedAt: now,
    };
  }
}

export async function saveDeliveryProgress(
  slug: string,
  input: {
    items: Array<{
      fanId: string;
      fanNickname?: string;
      itemKey: string;
      itemName: string;
      probability?: number;
      amountRangeLabel?: string;
      processedCount: number;
    }>;
  },
) {
  const streamer = await requireStreamer(slug);
  const now = new Date().toISOString();
  const rows: DeliveryProgressRow[] = (input.items || [])
    .map((item) => ({
      streamer_id: streamer.id,
      fan_id: String(item.fanId || "").trim(),
      fan_nickname_snapshot: String(item.fanNickname || ""),
      item_key: String(item.itemKey || ""),
      item_name: String(item.itemName || ""),
      probability: item.probability === undefined ? null : Number(item.probability),
      amount_range_label: String(item.amountRangeLabel || ""),
      processed_count: Math.max(0, Math.floor(Number(item.processedCount || 0))),
      updated_at: now,
    }))
    .filter((item) => item.fan_id && item.item_key && item.item_name);

  if (rows.length === 0) return { saved: 0 };

  // diff 저장: 값이 실제로 바뀐 행만 upsert 해 updated_at 이 "그 항목이 마지막으로 바뀐 시각"이 되게
  // 한다(항목별 완료 시각의 근거, DELIVERY_PROGRESS_TS_CUTOFF 이후분). 기준은 테이블 단독 GET 이
  // 아니라 getDeliveryProgress(정규화 병합+audit 폴백 포함) — 테이블 없는 레인·레거시 괄호 ID 행도
  // 같은 눈으로 비교한다. 부수 효과: 없던 항목의 0 행은 만들지 않는다(0-행 적치 중단).
  // 조회가 실패하면 diff 없이 기존 전량 저장으로 강등한다(저장이 죽는 것보다 낫다).
  let toWrite = rows;
  try {
    const existing = await getDeliveryProgress(streamer.id);
    const keyOf = (fanId: string, itemKey: string) => `${normalizeAccountId(fanId)}@@${itemKey}`;
    const byKey = new Map(existing.map((e) => [keyOf(e.fanId, e.itemKey), e]));
    toWrite = rows.filter((row) => {
      const cur = byKey.get(keyOf(row.fan_id, row.item_key));
      if (!cur) return row.processed_count > 0;
      // 비교는 수량만 — 닉네임을 넣으면 안 된다. 팬 닉네임은 방송마다 바뀌어(채루 실측: 282행 중
      // 118행 불일치) 첫 저장에서 절반이 "변경"으로 다시 찍히고, 그 행들의 updated_at 이 전부
      // 저장 시각으로 덮여 가짜 완료 시각이 된다. 트레이드오프: 닉네임 스냅샷은 수량이 바뀔 때만
      // 갱신된다(검증실 닉네임 열이 다소 낡을 수 있음 — 감수, 2026-08-26 미러 실측으로 확정).
      return cur.processedCount !== row.processed_count;
    });
  } catch (error) {
    // 전량 저장 강등은 "테이블 없는 레인"(목업 등)에서만. 일시 조회 실패(타임아웃 등)에 강등하면
    // 전 행 updated_at 이 now 로 덮여 컷오프 이후의 가짜 완료 시각이 대량 생긴다 — 그 경우는
    // 저장 실패로 돌려 재시도를 유도한다(클라이언트에 실패 메시지 흐름 이미 있음).
    if (!isMissingTableError(error)) throw error;
    toWrite = rows;
  }

  if (toWrite.length === 0) return { saved: 0 };

  try {
    await supabaseFetch(`/${tableName("delivery_progress")}?on_conflict=streamer_id,fan_id,item_key`, {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(toWrite),
    });
  } catch (error) {
    if (!isMissingTableError(error)) throw error;
    await supabaseFetch(`/${tableName("audit_logs")}`, {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({
        streamer_id: streamer.id,
        action: "delivery_progress_updated",
        actor: "operator",
        payload: {
          items: toWrite.map((row) => ({
            fanId: row.fan_id,
            fanNickname: row.fan_nickname_snapshot ?? "",
            itemKey: row.item_key,
            itemName: row.item_name,
            probability: row.probability,
            amountRangeLabel: row.amount_range_label ?? "",
            processedCount: row.processed_count,
          })),
        },
      }),
    });
    // 이벤트가 쌓이면 체크포인트로 접어 둔다(읽기 비용 상한). 실패는 저장 결과에 영향 없음.
    await maybeCompactDeliveryCheckpoint(streamer.id);
  }
  return { saved: toWrite.length };
}

// ── 시트 보기(B뷰) 배정 메모: "어느 후원 건을 완료로 쳤는지" ─────────────────────────
// 수량 장부(delivery_progress)가 항상 진실이고 이 배열은 힌트(표시 보정용)다.
// 저장 방식은 옷장(wardrobe_updated)과 동일한 audit_logs 스냅샷 append + 최신 1건 읽기.
// ★ OVERLAY_LATEST_ACTIONS 에 절대 넣지 않는다 — 그 배치는 팬 페이지 핫패스에서 대상 action 의
//   전체 히스토리를 내려받는 구조라, 이 배열이 실리면 팬 열람마다 수백 KB 를 끌어온다.
//   읽기는 관리자 전용 ops-state(getOperatorState)에서만, 전용 limit=1 쿼리로 한다.
const DELIVERY_ASSIGNMENT_ACTION = "delivery_assignment_updated";
const MAX_DELIVERY_ASSIGNMENTS = 8000;

export type DeliveryAssignmentRow = {
  entryId: string;
  ownerKey: string;
  itemKey: string;
  doneCount: number;
  doneAt: string;
};

function cleanDeliveryAssignments(value: unknown): DeliveryAssignmentRow[] {
  if (!Array.isArray(value)) return [];
  const out: DeliveryAssignmentRow[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    // 필드별 길이 상한(저장소 검증 관례) — audit_logs 한 행·ops-state 응답이 무한정 부풀지 않게.
    const entryId = typeof rec.entryId === "string" ? rec.entryId.trim().slice(0, 200) : "";
    const ownerKey = typeof rec.ownerKey === "string" ? rec.ownerKey.trim().slice(0, 200) : "";
    const itemKey = typeof rec.itemKey === "string" ? rec.itemKey.slice(0, 400) : "";
    const doneCount = Math.floor(Number(rec.doneCount));
    // doneAt: 해석 가능한 시각만 인정. ""(빈 문자열)은 "시각 미상의 기존 완료 고정(pin)"으로 유효 —
    // FIFO 재배치를 막는 힌트로 쓰이고 화면에는 "수량 기준"으로 표시된다.
    const doneAtRaw = typeof rec.doneAt === "string" ? rec.doneAt.slice(0, 40) : "";
    const doneAt = doneAtRaw && !Number.isNaN(Date.parse(doneAtRaw)) ? doneAtRaw : "";
    if (!entryId || !ownerKey || !itemKey) continue;
    if (!Number.isFinite(doneCount) || doneCount <= 0) continue;
    out.push({ entryId, ownerKey, itemKey, doneCount, doneAt });
    if (out.length >= MAX_DELIVERY_ASSIGNMENTS) break;
  }
  return out;
}

async function getDeliveryAssignments(streamerId: string): Promise<DeliveryAssignmentRow[]> {
  // 일시 오류를 [] 로 삼키면 안 된다 — 클라이언트가 "배정 없음" 기준으로 저장해 서버 스냅샷을
  // 통째로 덮어(기존 완료 시각 힌트 전부 유실) 버린다. 테이블 없는 레인만 빈 배열, 나머지는 실패 전파.
  let rows: Array<{ payload: { assignments?: unknown } | null }>;
  try {
    rows = await supabaseFetch(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${DELIVERY_ASSIGNMENT_ACTION}&select=payload&order=created_at.desc&limit=1`,
    );
  } catch (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  return cleanDeliveryAssignments(rows[0]?.payload?.assignments);
}

export async function setDeliveryAssignments(
  slug: string,
  assignments: unknown,
): Promise<{ saved: number }> {
  const streamer = await requireStreamer(slug);
  const clean = cleanDeliveryAssignments(assignments);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: DELIVERY_ASSIGNMENT_ACTION,
      actor: "operator",
      payload: { assignments: clean },
    }),
  });
  return { saved: clean.length };
}

// 배송관리 "묶음(기간) 보기" 설정 — 표시 전용 오버레이(장부·판정 불변).
// delivery_assignment 관례를 그대로 따른다: 관리자 전용 읽기(ops-state)라 OVERLAY_LATEST_ACTIONS
// 에는 절대 넣지 않고, 전용 limit=1 쿼리로 최신 1건=현재 설정을 읽는다.
const DELIVERY_PERIOD_ACTION = "delivery_period_updated";

async function getDeliveryPeriodConfig(streamerId: string): Promise<DeliveryPeriodConfig> {
  // 일시 오류를 기본값으로 삼키면 안 된다 — 클라이언트가 "설정 없음" 기준으로 저장해 스트리머의
  // 마감선을 통째로 덮을 수 있다. 테이블 없는 레인만 기본값, 나머지는 실패 전파(배정과 동일 원칙).
  let rows: Array<{ payload: { config?: unknown } | null }>;
  try {
    rows = await supabaseFetch(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${DELIVERY_PERIOD_ACTION}&select=payload&order=created_at.desc&limit=1`,
    );
  } catch (error) {
    if (isMissingTableError(error)) return { ...DELIVERY_PERIOD_DEFAULT };
    throw error;
  }
  if (!rows[0]?.payload) return { ...DELIVERY_PERIOD_DEFAULT };
  return sanitizeDeliveryPeriodConfig(rows[0].payload.config);
}

export async function setDeliveryPeriodConfig(
  slug: string,
  config: unknown,
): Promise<DeliveryPeriodConfig> {
  const streamer = await requireStreamer(slug);
  const clean = sanitizeDeliveryPeriodConfig(config);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: DELIVERY_PERIOD_ACTION,
      actor: "operator",
      payload: { config: clean },
    }),
  });
  return clean;
}

async function latestCatalog(streamerId: string): Promise<CatalogRow> {
  const row = await latestCatalogOrNull(streamerId);
  if (!row) throw new Error("catalog is required before importing results");
  return row;
}

// 링크로 처음 등록하는 스트리머는 기존 캡처가 아직 없을 수 있다(정상) — 그 경우 null.
export async function latestCatalogOrNull(streamerId: string): Promise<CatalogRow | null> {
  const rows = await supabaseFetch<CatalogRow[]>(
    `/${tableName("catalogs")}?streamer_id=eq.${streamerId}&select=*&order=version.desc&limit=1`,
  );
  return rows[0] ?? null;
}

// 룰렛표 "내용 지문" — 금액대 + 상품명 + 확률만 본다. 위플랩 on/off 상태는 제외한다
// (우리 오버레이가 on/off를 소유하므로 위플랩에서 껐다 켰다 해도 같은 표로 취급).
// 그룹·상품 순서에 무관하도록 정렬해서 합친다.
export function catalogContentFingerprint(
  groups:
    | ReadonlyArray<{
        amountRangeLabel?: string | null;
        items?: ReadonlyArray<{ itemName?: string; probability?: number | string | null }>;
      }>
    | undefined,
): string {
  return (groups ?? [])
    .map((g) => {
      const items = (g.items ?? [])
        .map((it) => `${String(it.itemName ?? "")}::${String(it.probability ?? "")}`)
        .sort();
      return `${String(g.amountRangeLabel ?? "")}||${items.join("|")}`;
    })
    .sort()
    .join("##");
}

export async function saveCatalogForStreamer(streamer: StreamerRow, capture: CatalogCapture) {
  const catalog = normalizeCatalogCapture(capture);
  // 직전(최신) 버전과 내용 지문이 같으면 새 버전을 만들지 않고 재사용한다(중복 캡처 차단).
  // 내용이 실제로 바뀐 경우에만 새 버전이 생기고, on/off 설정은 내용 기준으로 자동 승계된다(Phase 1).
  const latestRows = await supabaseFetch<CatalogRow[]>(
    `/${tableName("catalogs")}?streamer_id=eq.${streamer.id}&select=*&order=version.desc&limit=1`,
  );
  const latest = latestRows[0] ?? null;
  const reuse =
    latest != null &&
    catalogContentFingerprint((latest.groups as CatalogGroup[]) ?? []) ===
      catalogContentFingerprint(catalog.groups);
  const version = reuse ? latest!.version : (latest?.version ?? 0) + 1;

  let saved: CatalogRow;
  if (reuse) {
    saved = latest!;
  } else {
    const rows = await supabaseFetch<CatalogRow[]>(`/${tableName("catalogs")}`, {
      method: "POST",
      headers: { prefer: "return=representation" },
      body: JSON.stringify({
        streamer_id: streamer.id,
        version,
        source_url: catalog.sourceUrl,
        captured_at: catalog.capturedAt,
        group_count: catalog.groupCount,
        item_count: catalog.itemCount,
        probability_sums: catalog.probabilitySums,
        warnings: catalog.warnings,
        groups: catalog.groups,
        items: catalog.items,
        raw: catalog.raw,
      }),
    });
    saved = rows[0];
  }

  // 원본 증거(raw_imports)는 재사용이든 새 버전이든 항상 남긴다 — 수집 이력은 증거로 보존.
  await supabaseFetch(`/${tableName("raw_imports")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      type: "catalog",
      catalog_version: version,
      captured_at: catalog.capturedAt,
      raw: capture,
    }),
  });
  return mapCatalog(saved);
}

async function existingSourceKeys(streamerId: string): Promise<Set<string>> {
  // limit=10000 은 운영에서 1,000행에서 잘린다(max-rows). 중복 삽입 자체는 DB unique(streamer_id,source_key)+
  // on_conflict 가 막지만, 판정 요약(record/duplicate 수)이 어긋나므로 전량을 페이지 순회로 읽는다.
  const rows = await supabaseFetchAll<{ id?: string; source_key: string; created_at?: string }>(
    `/${tableName("upbo_entries")}?streamer_id=eq.${streamerId}&select=id,source_key,created_at`,
    PAGE_CREATED_ASC,
  );
  return new Set(rows.map((row) => row.source_key));
}

async function specialRuleOverrides(streamerId: string): Promise<SpecialItemRule[]> {
  const rows = await supabaseFetch<Array<{ payload: { rule?: SpecialItemRule } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.special_item_rule&select=payload,created_at&order=created_at.asc&limit=1000`,
  );
  const latest = new Map<string, SpecialItemRule>();
  for (const row of rows) {
    const rule = row.payload?.rule;
    if (rule?.ruleKey) latest.set(rule.ruleKey, rule);
  }
  return [...latest.values()];
}

async function specialRulesForCatalog(streamerId: string, catalogItems: NormalizedCatalogItem[]): Promise<SpecialItemRule[]> {
  return buildSpecialItemRuleCandidates(catalogItems, await specialRuleOverrides(streamerId));
}

// 팬·관리 화면용: 두배권 "대기 명단"만 읽는다(JSON 경로 select). 처리 열쇠 목록(최대 5,000개, 행당 40~70KB)은
// 판정(apply/preview)에서만 필요하고 화면은 안 쓴다 — 페이지 로드 전송량을 줄이기 위한 분리(2026-09-11).
async function latestPendingModifierState(streamerId: string): Promise<ModifierState> {
  const rows = await supabaseFetch<Array<{ pending: unknown }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.modifier_state&select=pending:payload->modifierState->pendingByViewer&order=created_at.desc&limit=1`,
  );
  const pending = rows[0]?.pending;
  const pendingByViewer =
    pending && typeof pending === "object" && !Array.isArray(pending)
      ? (pending as ModifierState["pendingByViewer"])
      : {};
  return { pendingByViewer, processedSourceKeys: [] };
}

// 팬·관리 화면용 카탈로그 슬림 조회: 옛 버전은 groups 까지만(items·raw 제외). 화면은 groups 와 건수 열만 쓰고,
// items 는 최신 1버전(특수규칙 후보 계산)에서만 필요하다. raw 는 화면 어디서도 안 읽는다.
const CATALOG_SLIM_COLUMNS =
  "id,streamer_id,version,display_name,amount_set_label,source_url,captured_at,group_count,item_count,probability_sums,warnings,groups";
export function mergeCatalogRows(slimRows: CatalogRow[], latestFull: CatalogRow | undefined): CatalogRow[] {
  return slimRows.map((row) =>
    latestFull && row.version === latestFull.version
      ? latestFull
      : ({ ...row, items: row.items ?? [], raw: row.raw ?? null } as CatalogRow),
  );
}

async function latestModifierState(streamerId: string): Promise<ModifierState> {
  const rows = await supabaseFetch<Array<{ payload: { modifierState?: ModifierState } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.modifier_state&select=payload,created_at&order=created_at.desc&limit=1`,
  );
  return rows[0]?.payload?.modifierState || { pendingByViewer: {}, processedSourceKeys: [] };
}

async function saveModifierState(streamerId: string, modifierState: ModifierState) {
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamerId,
      action: "modifier_state",
      actor: "system",
      payload: { modifierState },
    }),
  });
}

export async function setSpecialItemRule(
  slug: string,
  input: { ruleKey: string; status: "confirmed" | "rejected" | "candidate"; multiplier?: number },
) {
  const streamer = await requireStreamer(slug);
  const catalog = await latestCatalog(streamer.id);
  const items = ((catalog.items as NormalizedCatalogItem[]) || []);
  const existingRules = await specialRulesForCatalog(streamer.id, items);
  const current = existingRules.find((rule) => rule.ruleKey === input.ruleKey);
  if (!current) throw new Error("special rule candidate not found in current catalog");
  const rule: SpecialItemRule = {
    ...current,
    status: input.status,
    multiplier: Math.max(2, Number(input.multiplier || current.multiplier || 2)),
  };
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "special_item_rule",
      actor: "admin",
      payload: { rule },
    }),
  });
  return rule;
}

// ---------- 룰렛확률표 사용여부(on/off) 오버레이 ----------
// 캡처(원본)는 불변으로 두고 "우리 사이트가 이 룰렛/상품을 쓸지"만 audit_logs 에 얹는다.
// 키: "g{groupIndex}" = 룰렛(그룹) 단위, "g{groupIndex}-i{sortOrder}" = 상품 단위.
// 설정은 특정 catalogVersion 에 고정된다(내용이 다르면 별개 룰렛 — 2026-07-02 설계 결정,
// docs/roulette-usage-overlay-design.md). 자동 승계 없음, 가져오기는 관리 화면의 명시적 버튼.

export type CatalogUsageOverrides = Record<string, boolean>;

const CATALOG_USAGE_KEY_RE = /^g\d+(-i\d+)?$/;

export function isValidCatalogUsageKey(key: string): boolean {
  return CATALOG_USAGE_KEY_RE.test(key);
}

function cleanCatalogUsageOverrides(raw: unknown): CatalogUsageOverrides {
  const cleaned: CatalogUsageOverrides = {};
  if (!raw || typeof raw !== "object") return cleaned;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidCatalogUsageKey(key) && typeof value === "boolean") cleaned[key] = value;
  }
  return cleaned;
}

// 특정 카탈로그 버전의 최신 사용여부 오버라이드. 없으면 빈 객체(=전부 위플랩 캡처 값 따름).
export async function latestCatalogUsage(streamerId: string, catalogVersion: number): Promise<CatalogUsageOverrides> {
  const rows = await supabaseFetch<Array<{ payload: { overrides?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.catalog_usage_updated&payload->>catalogVersion=eq.${catalogVersion}&select=payload&order=created_at.desc&limit=1`,
  );
  return cleanCatalogUsageOverrides(rows[0]?.payload?.overrides);
}

// 버전별 최신 오버라이드 묶음(관리 화면용 — 현재 표 표시 + "이전 표에서 가져오기" 매칭).
export async function catalogUsageByVersion(streamerId: string): Promise<Record<number, CatalogUsageOverrides>> {
  const rows = await supabaseFetch<
    Array<{ payload: { catalogVersion?: unknown; overrides?: unknown } | null; created_at: string }>
  >(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.catalog_usage_updated&select=payload,created_at&order=created_at.desc&limit=200`,
  );
  const byVersion: Record<number, CatalogUsageOverrides> = {};
  for (const row of rows) {
    const version = Number(row.payload?.catalogVersion);
    if (!Number.isFinite(version) || byVersion[version] !== undefined) continue; // 버전당 최신 1건
    byVersion[version] = cleanCatalogUsageOverrides(row.payload?.overrides);
  }
  return byVersion;
}

// 사용여부 오버라이드 저장(append-only 새 스냅샷, 전체 교체 방식).
export async function setCatalogUsage(
  streamer: StreamerRow,
  catalogVersion: number,
  overrides: CatalogUsageOverrides,
): Promise<{ catalogVersion: number; overrides: CatalogUsageOverrides }> {
  const cleaned = cleanCatalogUsageOverrides(overrides);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "catalog_usage_updated",
      actor: "extension",
      payload: { catalogVersion, overrides: cleaned },
    }),
  });
  return { catalogVersion, overrides: cleaned };
}

// 오버라이드를 캡처 상품 목록에 적용해 "효과적 enabled"를 계산한다.
// 우선순위: 상품 키 > 그룹 키 > 위플랩 캡처 값. 오버라이드가 없으면 원본 배열을 그대로
// 반환한다(=기존 판정과 100% 동일 보장, 회귀 기준). reconcileResults 자체는 수정하지 않는다.
export function applyCatalogUsage(
  items: NormalizedCatalogItem[],
  overrides: CatalogUsageOverrides,
): NormalizedCatalogItem[] {
  if (Object.keys(overrides).length === 0) return items;
  return items.map((item) => {
    const itemValue = overrides[`g${item.groupIndex}-i${item.sortOrder}`];
    const groupValue = overrides[`g${item.groupIndex}`];
    const effective = itemValue ?? groupValue ?? item.enabled;
    return effective === item.enabled ? item : { ...item, enabled: effective };
  });
}

// ---------- 사용여부 오버라이드: 버전 → "룰렛 내용" 승계 ----------
// 위플랩표가 새 버전으로 들어와도 sy가 정한 on/off가 "같은 룰렛"이면 자동으로 따라오게 한다.
// 저장 키는 그대로(g{groupIndex} / g{groupIndex}-i{sortOrder})지만, 버전이 갈릴 때 직전 버전의
// 설정을 상품 지문(내용) 기준으로 현재 버전 키로 번역해 이어붙인다. 판정 엔진·스키마·수집 경로는
// 건드리지 않는다(오버레이 층만). 승계할 이전 설정이 없으면 빈 객체라 기존 판정과 100% 동일.

function cuGroupItemNames(g: CatalogGroup): string[] {
  return [...new Set((g.items ?? []).map((it) => it.itemName).filter(Boolean))];
}
function cuGroupLabel(g: CatalogGroup): string {
  if (g.amountRangeLabel) return g.amountRangeLabel;
  return g.amountMin === g.amountMax ? `${g.amountMin}` : `${g.amountMin}~${g.amountMax}`;
}

// source 버전의 인덱스 키 오버라이드를 target 버전의 인덱스 키로 "내용 기준" 번역한다.
// 규칙은 앱의 기존 매칭과 동일: 그룹=상품 지문 자카드 ≥ 0.5, 상품=(금액대라벨::상품명) 정확 일치.
export function carryOverridesByContent(
  sourceGroups: CatalogGroup[],
  sourceOverrides: CatalogUsageOverrides,
  targetGroups: CatalogGroup[],
): CatalogUsageOverrides {
  const out: CatalogUsageOverrides = {};
  const srcByIndex = new Map<number, CatalogGroup>();
  sourceGroups.forEach((g) => srcByIndex.set(g.groupIndex, g));
  const targetItemKey = new Map<string, string>();
  targetGroups.forEach((g) => {
    (g.items ?? []).forEach((it, idx) => {
      targetItemKey.set(`${cuGroupLabel(g)}::${it.itemName}`, `g${g.groupIndex}-i${it.sortOrder ?? idx}`);
    });
  });
  for (const [key, value] of Object.entries(sourceOverrides)) {
    const m = key.match(/^g(\d+)(?:-i(\d+))?$/);
    if (!m) continue;
    const srcGroup = srcByIndex.get(Number(m[1]));
    if (!srcGroup) continue;
    if (m[2] === undefined) {
      // 그룹(룰렛) 단위: 상품 지문(자카드 ≥ 0.5) 후보 중 "같은 금액대 라벨"을 최우선으로 고른다.
      // "같은 상품·다른 확률" 표가 여럿이면 지문이 전부 동점이라, 라벨 없이 고르면
      // 엉뚱한 표(마지막 인덱스)에 꺼짐이 몰리는 오매핑이 난다(나월 v7→v8 실사고).
      // 라벨 일치가 없으면 지문 단독 1등만 승계하고, 동점이 남으면 승계하지 않는다(오매핑 방지).
      const srcNames = cuGroupItemNames(srcGroup);
      const scored = targetGroups
        .map((tg) => ({ tg, score: jaccardStrings(srcNames, cuGroupItemNames(tg)) }))
        .filter((x) => x.score >= 0.5)
        .sort((a, b) => b.score - a.score);
      const sameLabel = scored.filter((x) => cuGroupLabel(x.tg) === cuGroupLabel(srcGroup));
      const pick =
        sameLabel[0] ??
        (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)
          ? scored[0]
          : undefined);
      if (pick) out[`g${pick.tg.groupIndex}`] = value;
      continue;
    }
    // 상품 단위: sortOrder(없으면 인덱스)로 source 상품을 찾고 (라벨::이름)으로 target 키를 찾는다.
    const iOrder = Number(m[2]);
    const items = srcGroup.items ?? [];
    const found = items.map((it, idx) => ({ it, idx })).find(({ it, idx }) => (it.sortOrder ?? idx) === iOrder);
    if (!found) continue;
    const tk = targetItemKey.get(`${cuGroupLabel(srcGroup)}::${found.it.itemName}`);
    if (tk) out[tk] = value;
  }
  return out;
}

// target 버전의 유효 오버라이드.
//  - 그 버전에 저장본이 있으면(빈 저장 포함) 그 저장본이 전부다 — 저장은 "전체 교체" 방식이고
//    관리 화면은 승계분까지 통째로 담아 저장하므로, 밑에 승계를 다시 깔면 "위플랩 원본값으로
//    되돌린 키"(저장본에서 빠진 키)가 옛 버전 꺼짐으로 새로고침마다 되살아난다(사용 토글 풀림 버그).
//  - 저장본이 아직 없으면 직전 최신 버전에서 내용 기준 승계. 그것도 없으면 빈 객체(기존 판정과 동일).
export function computeEffectiveOverrides(
  targetVersion: number,
  targetGroups: CatalogGroup[],
  usageByVersion: Record<number, CatalogUsageOverrides>,
  groupsByVersion: Record<number, CatalogGroup[]>,
): CatalogUsageOverrides {
  const own = usageByVersion[targetVersion];
  if (own !== undefined) return own;
  const priorVersions = Object.keys(usageByVersion)
    .map(Number)
    .filter((v) => Number.isFinite(v) && v < targetVersion && Object.keys(usageByVersion[v] ?? {}).length > 0)
    .sort((a, b) => b - a);
  for (const pv of priorVersions) {
    const sourceGroups = groupsByVersion[pv];
    if (!sourceGroups) continue;
    return carryOverridesByContent(sourceGroups, usageByVersion[pv], targetGroups); // 가장 최신 직전 버전 1개에서만 승계.
  }
  return {};
}

// 판정용: 특정 카탈로그의 유효 오버라이드를 DB에서 조합한다(내용 기준 승계 포함).
async function resolveCatalogUsageForCatalog(
  streamerId: string,
  targetCatalog: CatalogRow,
): Promise<CatalogUsageOverrides> {
  const usageByVersion = await catalogUsageByVersion(streamerId);
  // 승계 대상(현재보다 낮은, 설정 있는 버전)이 없으면 기존 경로와 동일 — 이전 카탈로그 로드 생략.
  const hasPrior = Object.keys(usageByVersion)
    .map(Number)
    .some((v) => Number.isFinite(v) && v < targetCatalog.version && Object.keys(usageByVersion[v] ?? {}).length > 0);
  if (!hasPrior) return usageByVersion[targetCatalog.version] ?? {};
  const rows = await supabaseFetch<Array<{ version: number; groups: Json }>>(
    `/${tableName("catalogs")}?streamer_id=eq.${streamerId}&select=version,groups&order=version.asc`,
  );
  const groupsByVersion: Record<number, CatalogGroup[]> = {};
  for (const r of rows) groupsByVersion[r.version] = (r.groups as CatalogGroup[]) ?? [];
  return computeEffectiveOverrides(
    targetCatalog.version,
    (targetCatalog.groups as CatalogGroup[]) ?? [],
    usageByVersion,
    groupsByVersion,
  );
}

// ---------- 룰렛표(금액대)별 기준확률 오버레이 — 저장/조회 ----------
// 전역 기준확률(streamers.threshold_percent)은 그대로 두고, "이 금액대 룰렛표는 기준 몇 %"
// 예외만 audit_logs 에 얹는다(action=threshold_overrides_updated, append-only 최신 1건이 현재값).
// 키 = 금액대 라벨(amountRangeLabel) — catalogVersion 에 안 묶여서 새 캡처가 와도 같은
// 금액대면 자동 유지된다. 순수 계산(clean/apply)은 upboCore 에 있다(판정 계약과 한몸).

export async function latestThresholdOverrides(
  streamerId: string,
  prefetched?: OverlayPrefetch,
): Promise<ThresholdOverrides> {
  const rows =
    prefetched ??
    (await supabaseFetch<Array<{ payload: { overrides?: unknown } | null }>>(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.threshold_overrides_updated&select=payload&order=created_at.desc&limit=1`,
    ));
  return cleanThresholdOverrides((rows[0]?.payload as { overrides?: unknown } | null)?.overrides);
}

// 저장(append-only 새 스냅샷, 전체 교체 방식 — catalog_usage 와 동일 규약).
export async function setThresholdOverrides(
  streamer: StreamerRow,
  overrides: unknown,
): Promise<ThresholdOverrides> {
  const cleaned = cleanThresholdOverrides(overrides);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "threshold_overrides_updated",
      actor: "sheet_admin",
      payload: { overrides: cleaned },
    }),
  });
  return cleaned;
}

// ---------- 시트 관리자 비밀번호(스트리머별) ----------
// 전역 env PIN(UPBO_SHEET_ADMIN_PIN) 대신 스트리머별 비밀번호를 쓴다. 스키마 변경 없이
// audit_logs 오버레이(action=sheet_admin_pin_updated)에 "비밀번호 해시"만 최신 1건으로 저장한다.
// 원문 비밀번호는 어디에도 저장하지 않는다. (해시 계산/검증은 lib/sheetAdminAuth.ts 담당)

// 이 스트리머에 저장된 관리자 비밀번호 해시. 없으면 null(=아직 개별 비번 미설정).
export async function getSheetAdminPinHash(slug: string): Promise<string | null> {
  const streamer = await getStreamerRow(slug);
  if (!streamer) return null;
  const rows = await supabaseFetch<Array<{ payload: { pinHash?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=eq.sheet_admin_pin_updated&select=payload&order=created_at.desc&limit=1`,
  );
  const hash = rows[0]?.payload?.pinHash;
  return typeof hash === "string" && hash.length > 0 ? hash : null;
}

// 스트리머별 관리자 비밀번호 해시 저장(append-only 새 스냅샷, 최신 1건이 현재 값).
export async function setSheetAdminPinHash(slug: string, pinHash: string): Promise<void> {
  const streamer = await requireStreamer(slug);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "sheet_admin_pin_updated",
      actor: "operator",
      payload: { pinHash },
    }),
  });
}

// 세션 인증(requireSheetAdmin) 통과 후 대상 스트리머 row 를 얻는 용도. 없으면 404.
export async function getStreamerRowBySlug(slug: string): Promise<StreamerRow> {
  return requireStreamer(slug);
}

// ---------- 확프 페어링(비밀번호 교환) 시도 기록 ----------
// 스키마 변경 없이 audit_logs 를 재사용한다(sheet_admin_pin_updated 등과 동일 패턴).
// 성공/실패 "여부"만 남기고 비밀번호 원문·해시는 payload 에 절대 넣지 않는다.
// 시도제한(무차별 대입 방어)은 인메모리 카운터가 불가능한 서버리스 환경이라
// 이 append-only 기록을 슬러그별로 세어 판정한다(정책/상수는 lib/extensionPairing.ts).

// 페어링 시도 1건 기록. outcome 만 action 으로 구분하고 payload 는 {slug, at} 뿐이다.
export async function recordExtensionPairAttempt(
  streamerId: string,
  outcome: "ok" | "failed",
  slug: string,
): Promise<void> {
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamerId,
      action: outcome === "ok" ? "extension_pair_ok" : "extension_pair_failed",
      actor: "extension",
      payload: { slug, at: new Date().toISOString() },
    }),
  });
}

// 시도제한 판정용 조회. sinceIso 이후의 성공/실패 audit 를 시간순(asc)으로 반환한다.
// (판정 로직은 lib/extensionPairing.ts 가 담당 — 여기선 순수 읽기만.)
export async function getRecentExtensionPairAudits(
  streamerId: string,
  sinceIso: string,
): Promise<Array<{ action: string; created_at: string }>> {
  return supabaseFetch<Array<{ action: string; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=in.(extension_pair_failed,extension_pair_ok)&created_at=gte.${encodeQuery(sinceIso)}&select=action,created_at&order=created_at.asc&limit=200`,
  );
}

// ---------- 수동기록(manual entry) ----------
// 위플랩 자동수집과 무관하게, 스트리머가 룰렛확률표+시청자계정으로 직접 넣는 업보 기록.
// 정가기록과 동일하게 upbo_entries 에 직접 insert 하되 source_key 를 "manual:..."로 둔다.
// - 고유 source_key라 확장 재수집(upsert)에도 안 지워진다.
// - 팬 화면/배송/양도·교환은 전부 이 entry를 자동수집분과 "동등하게" 다룬다.
// - 진짜 삭제(행 제거)는 source_key가 manual:* 인 것만 허용(원본/raw 기록 보호).
export type ManualEntryInput = {
  fanId: string;
  fanNickname: string;
  itemName: string;
  probability: number;
  amountRangeLabel?: string;
  catalogGroupIndex?: number | null;
  catalogVersion?: number | null;
  count: number;
  // 스트리머가 적은 후원 날짜(KST "YYYY-MM-DD HH:MM", 검증은 route 에서). 없거나 "" 이면 옛 수동기록과 동일(날짜 모름).
  donateTimeText?: string;
  // 상품을 넣을 팬 탭 힌트(2026-09-21 직접 입력 → 2026-09-29 표 상품 포함). other/null 이면 admin_note 에 키를 넣지 않는다
  // (= 상품이 정한 탭). 정제(cleanManualTabHint)는 route 에서 끝내고 온다.
  tabHint?: ManualTabHint | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function clampCount(n: unknown): number {
  return Math.max(1, Math.min(9999, Math.floor(Number(n) || 1)));
}

// 수동기록 admin_note(JSON 메타: effectiveCount·tabHint·exchangeGroupId …) 병합 — 순수.
// 예전 updateManualEntryCount 는 `{effectiveCount}` 로 통째로 덮어써서 다른 키가 사라졌다(코덱스 2026-09-18 지적).
// 기존 문자열이 JSON 이 아니거나 객체가 아니면 {} 에서 시작하고, patch 의 undefined 값은 그 키를 지운다.
export function mergeManualAdminNote(existing: string | null, patch: Record<string, unknown>): string {
  let base: Record<string, unknown> = {};
  try {
    const parsed: unknown = existing ? JSON.parse(existing) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) base = parsed as Record<string, unknown>;
  } catch {
    base = {};
  }
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete out[key];
    else out[key] = value;
  }
  return JSON.stringify(out);
}

// 수동기록(manual:*) 한 행의 admin_note 를 읽어 병합한 뒤 PATCH. 행이 없으면(다른 사람 기록·이미 삭제) 아무것도 안 한다 —
// 예전 PATCH 도 0행 갱신으로 조용히 끝났다(동작 유지). 읽기→쓰기 사이의 동시 수정은 나중 쓰기가 이기지만
// 각자 자기 키만 얹으므로 통째 덮어쓰기보다 잃는 범위가 좁다.
async function patchManualAdminNote(
  streamer: StreamerRow,
  entryId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  if (!UUID_RE.test(entryId)) throw new Error("invalid entry id");
  const filter = `/${tableName("upbo_entries")}?id=eq.${entryId}&streamer_id=eq.${streamer.id}&source_key=like.manual:*`;
  const rows = await supabaseFetch<Array<Pick<UpboEntryRow, "admin_note">>>(`${filter}&select=admin_note&limit=1`);
  const row = rows[0];
  if (!row) return;
  await supabaseFetch(filter, {
    method: "PATCH",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      admin_note: mergeManualAdminNote(row.admin_note ?? null, patch),
      updated_at: new Date().toISOString(),
    }),
  });
}

export async function createManualEntry(streamer: StreamerRow, input: ManualEntryInput): Promise<void> {
  const now = new Date().toISOString();
  const count = clampCount(input.count);
  const tabHint = storableManualTabHint(input.tabHint);
  await supabaseFetch(`/${tableName("upbo_entries")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      streamer_id: streamer.id,
      source_key: `manual:${crypto.randomUUID()}`,
      batch_id: null,
      catalog_version: input.catalogVersion ?? null,
      status: "pending",
      fan_nickname: input.fanNickname ?? "",
      fan_id: normalizeAccountId(input.fanId),
      item_name: input.itemName,
      probability: Number(input.probability) || 0,
      donate_time_text: input.donateTimeText ?? "",
      donation_type: "manual",
      catalog_group_index: input.catalogGroupIndex ?? null,
      amount_range_label: input.amountRangeLabel ?? "",
      roulette_index: 0,
      roulette_total: 0,
      raw_text: "",
      public_note: "",
      // effectiveCount 는 admin_note JSON 에서 읽는다(mapEntry 규칙과 동일). tabHint 는 직접 입력 탭 힌트(있을 때만).
      admin_note: JSON.stringify(tabHint ? { effectiveCount: count, tabHint } : { effectiveCount: count }),
      raw_import_id: null,
      created_at: now,
      updated_at: now,
    }),
  });
}

// 수동기록 개수 수정. source_key manual:* 만 대상(자동/원본 기록은 절대 안 건드림).
// admin_note 는 통째로 덮지 않고 effectiveCount 키만 병합한다 — tabHint 등 다른 키가 살아남는다(2026-09-21).
export async function updateManualEntryCount(streamer: StreamerRow, entryId: string, count: number): Promise<void> {
  await patchManualAdminNote(streamer, entryId, { effectiveCount: clampCount(count) });
}

// 수동기록 탭 바꾸기(2026-09-21 직접 입력 → 2026-09-29 표 상품 포함 전면 개방). null/other = 키 삭제
// (= 힌트 없음: 표 상품은 상품이 정한 탭, 표에 없는 상품은 "표에 없음"). source_key manual:* 만 대상,
// effectiveCount 등 다른 키는 그대로. 팬 화면은 힌트가 있으면 표 버전과 무관하게 힌트를 먼저 본다(resolveHoldingTabRid).
export async function updateManualEntryTab(
  streamer: StreamerRow,
  entryId: string,
  hint: ManualTabHint | null,
): Promise<void> {
  await patchManualAdminNote(streamer, entryId, { tabHint: storableManualTabHint(hint) });
}

// 여러 수동기록의 탭을 한 번에(2026-09-29, 루빗 "추석 한정 탭으로 몰린 10건"). admin_note 는 행마다 다르므로
// (effectiveCount 등) 한 번 읽어 각 행에 tabHint 만 병합해 PATCH 한다 — 읽기 1회 + 행 수만큼 PATCH(동시 5개).
// manual:* 이 아닌 id·다른 스트리머 id·정가 줄은 읽기 필터에서 빠져 건너뛴다. 돌려주는 값 = 실제 갱신한 행 수.
// 중간에 하나가 실패하면 앞선 행은 이미 바뀐 상태로 오류가 난다 — 같은 값을 다시 쓰는 재시도는 안전하다(멱등).
const BULK_TAB_CONCURRENCY = 5;
export async function updateManualEntriesTab(
  streamer: StreamerRow,
  entryIds: string[],
  hint: ManualTabHint | null,
): Promise<number> {
  const ids = [...new Set(entryIds)];
  for (const id of ids) {
    if (!UUID_RE.test(id)) throw new Error("invalid entry id");
  }
  if (ids.length === 0) return 0;
  const base =
    `/${tableName("upbo_entries")}?streamer_id=eq.${streamer.id}&source_key=like.manual:*` +
    `&amount_range_label=neq.${encodeURIComponent("정가")}`;
  const rows = await supabaseFetch<Array<Pick<UpboEntryRow, "id" | "admin_note">>>(
    `${base}&id=in.(${ids.join(",")})&select=id,admin_note&limit=${ids.length}`,
  );
  const stored = storableManualTabHint(hint);
  const now = new Date().toISOString();
  let updated = 0;
  for (let i = 0; i < rows.length; i += BULK_TAB_CONCURRENCY) {
    const chunk = rows.slice(i, i + BULK_TAB_CONCURRENCY);
    await Promise.all(
      chunk.map((row) =>
        supabaseFetch(`${base}&id=eq.${row.id}`, {
          method: "PATCH",
          headers: { prefer: "return=minimal" },
          body: JSON.stringify({
            admin_note: mergeManualAdminNote(row.admin_note ?? null, { tabHint: stored }),
            updated_at: now,
          }),
        }),
      ),
    );
    updated += chunk.length;
  }
  return updated;
}

// 수동기록 후원 날짜 수정(붙이기/바꾸기/지우기=""). source_key manual:* 만 대상 — donate_time_text·updated_at 만
// 바꾸고 admin_note(개수)는 건드리지 않는다. 옛 수동기록은 스트리머가 여기로 날짜를 붙일 때만 바뀐다(sy 2026-09-20).
export async function updateManualEntryDate(
  streamer: StreamerRow,
  entryId: string,
  donateTimeText: string,
): Promise<void> {
  if (!UUID_RE.test(entryId)) throw new Error("invalid entry id");
  await supabaseFetch(
    `/${tableName("upbo_entries")}?id=eq.${entryId}&streamer_id=eq.${streamer.id}&source_key=like.manual:*`,
    {
      method: "PATCH",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({
        donate_time_text: donateTimeText,
        updated_at: new Date().toISOString(),
      }),
    },
  );
}

// "그날 표": beforeIso(exclusive) 이전에 캡처된 룰렛표 중 최대 버전 1건을 슬림(version·captured_at·groups)으로.
// 그 전 캡처가 없으면 최소 버전. 캡처가 하나도 없으면 null. latestVersion 은 현재 활성 버전(=최대 버전,
// getStreamerState 의 currentCatalogVersion 과 같은 규칙) — 호출부가 "현재 표와 같음" 을 판단한다.
// 관리자 on-demand 전용(수동기록 폼) — 팬 경로에서는 부르지 않는다.
export async function catalogSlimAtOrBefore(
  streamerId: string,
  beforeIso: string,
): Promise<{ version: number; capturedAt: string | null; groups: unknown; latestVersion: number } | null> {
  const select = "version,captured_at,groups";
  const base = `/${tableName("catalogs")}?streamer_id=eq.${streamerId}`;
  const [latestRows, atRows] = await Promise.all([
    supabaseFetch<Array<{ version: number }>>(`${base}&select=version&order=version.desc&limit=1`),
    supabaseFetch<Array<Pick<CatalogRow, "version" | "captured_at" | "groups">>>(
      `${base}&captured_at=lt.${encodeURIComponent(beforeIso)}&select=${select}&order=version.desc&limit=1`,
    ),
  ]);
  const latestVersion = latestRows[0]?.version;
  if (latestVersion === undefined) return null;
  const row =
    atRows[0] ??
    (await supabaseFetch<Array<Pick<CatalogRow, "version" | "captured_at" | "groups">>>(
      `${base}&select=${select}&order=version.asc&limit=1`,
    ))[0];
  if (!row) return null;
  return { version: row.version, capturedAt: row.captured_at ?? null, groups: row.groups, latestVersion };
}

// 수동기록 삭제(행 제거). source_key manual:* 만 대상 — 자동수집/원본은 물리삭제 금지.
export async function deleteManualEntry(streamer: StreamerRow, entryId: string): Promise<void> {
  if (!UUID_RE.test(entryId)) throw new Error("invalid entry id");
  await supabaseFetch(
    `/${tableName("upbo_entries")}?id=eq.${entryId}&streamer_id=eq.${streamer.id}&source_key=like.manual:*`,
    { method: "DELETE", headers: { prefer: "return=minimal" } },
  );
}

// ---------- N:M 번들 교환 ----------
// "움짤프사 2 + 프릴로미 1 → 방셀 2 + 움짤수제 1"처럼 주는 묶음과 받는 묶음의
// 상품 종류·수량을 자유롭게 지정하는 교환(스트리머별 활용 방식이 달라 비율을 못 박지 않음).
// - 주는 쪽: 기존 exchange 이벤트를 재사용하되 after_json 에 exchangeOut 표시(스키마 무변경).
//   보유 계산(computeHoldings)은 이 표시가 있으면 "변신" 대신 "나감"으로 접는다(레거시 교환은 기존 동작).
// - 받는 쪽: 수동기록 선례대로 upbo_entries 신규 행(source_key "exchange:<groupId>:<n>") —
//   팬 화면/배송/재교환에 자동수집분과 동등 참여. 원본 당첨 기록은 불변.
// - 이벤트마다 gave/received 요약을 중복 저장해 이력에서 그룹ID로 묶어 한 건으로 보여준다.

export type ExchangeBundleInput = {
  viewer: { fanId: string; fanNickname: string };
  gives: Array<{ entryId: string; quantity: number; itemName: string }>;
  receives: Array<{
    itemName: string;
    probability?: number;
    amountRangeLabel?: string;
    catalogGroupIndex?: number | null;
    quantity: number;
  }>;
  catalogVersion?: number | null;
  reason?: string;
};

// 교환 저장/되돌리기 응답에 실어 보내는 쿠폰 자동 처리 결과.
// null = 매핑 미설정 등으로 패스 자체를 건너뜀. error = 교환은 성공했지만 쿠폰 처리만 실패.
export type ExchangeCouponResult =
  | { accrued: number; totalDelta: number }
  | { revoked: number; totalDelta: number }
  | { error: string }
  | null;

export async function recordExchangeBundle(
  slug: string,
  input: ExchangeBundleInput,
): Promise<{ exchangeGroupId: string; coupon: ExchangeCouponResult }> {
  const streamer = await requireStreamer(slug);
  const bad = (message: string) => {
    const error = new Error(message);
    (error as Error & { status?: number }).status = 400;
    return error;
  };
  if (!Array.isArray(input.gives) || input.gives.length === 0 || input.gives.length > 100) {
    throw bad("주는 상품이 비어 있거나 너무 많아요(최대 100건).");
  }
  if (!Array.isArray(input.receives) || input.receives.length === 0 || input.receives.length > 50) {
    throw bad("받을 상품을 1개 이상 골라 주세요(최대 50종).");
  }
  for (const g of input.gives) {
    if (!UUID_RE.test(String(g.entryId))) throw bad("주는 기록 id가 올바르지 않아요.");
    const n = Number(g.quantity);
    if (!Number.isInteger(n) || n < 1 || n > 9999) throw bad("주는 수량이 올바르지 않아요.");
  }
  for (const r of input.receives) {
    if (!String(r.itemName ?? "").trim()) throw bad("받을 상품 이름이 비어 있어요.");
    const n = Number(r.quantity);
    if (!Number.isInteger(n) || n < 1 || n > 9999) throw bad("받을 수량이 올바르지 않아요.");
  }

  // 주는 기록이 전부 이 스트리머 것인지 한 번에 확인(남의 시트 기록 조작 방지).
  const giveIds = [...new Set(input.gives.map((g) => g.entryId))];
  const owned = await supabaseFetch<Array<{ id: string }>>(
    `/${tableName("upbo_entries")}?streamer_id=eq.${streamer.id}&id=in.(${giveIds.join(",")})&select=id`,
  );
  if (owned.length !== giveIds.length) throw bad("주는 기록을 찾지 못했어요. 화면을 새로고침해 주세요.");

  const exchangeGroupId = crypto.randomUUID();
  const now = new Date().toISOString();
  const reason = String(input.reason ?? "").trim() || null;

  // 이력 표기용 요약(상품명 기준 합산).
  const gaveSummary = (() => {
    const m = new Map<string, number>();
    for (const g of input.gives) {
      const name = String(g.itemName ?? "").trim() || "(상품)";
      m.set(name, (m.get(name) ?? 0) + Number(g.quantity));
    }
    return [...m.entries()].map(([itemName, quantity]) => ({ itemName, quantity }));
  })();
  const receivedSummary = input.receives.map((r) => ({
    itemName: String(r.itemName).trim(),
    quantity: Number(r.quantity),
  }));

  // 1) 주는 쪽: exchange 이벤트 배치 insert (조각이 장부에서 나감).
  await supabaseFetch(`/${tableName("upbo_item_events")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify(
      input.gives.map((g) => ({
        upbo_entry_id: g.entryId,
        streamer_id: streamer.id,
        event_type: "exchange",
        actor_type: "operator",
        before_json: { currentItemName: String(g.itemName ?? "").trim() || null },
        after_json: {
          exchangeOut: true,
          exchangeGroupId,
          gave: gaveSummary,
          received: receivedSummary,
          // 이력 표시용: 교환 당사자(현재 보유자). 원본 당첨자와 다를 수 있다(양도받은 조각).
          viewerId: normalizeAccountId(input.viewer.fanId),
          viewerName: String(input.viewer.fanNickname ?? "").trim(),
        },
        quantity_delta: Number(g.quantity),
        reason,
        approval_status: "not_required",
        created_at: now,
      })),
    ),
  });

  // 2) 받는 쪽: 신규 entries 배치 insert (수동기록과 같은 형태, source_key만 exchange:).
  await supabaseFetch(`/${tableName("upbo_entries")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify(
      input.receives.map((r, i) => ({
        id: crypto.randomUUID(),
        streamer_id: streamer.id,
        source_key: `exchange:${exchangeGroupId}:${i}`,
        batch_id: null,
        catalog_version: input.catalogVersion ?? null,
        status: "pending",
        fan_nickname: String(input.viewer.fanNickname ?? "").trim(),
        fan_id: normalizeAccountId(input.viewer.fanId),
        item_name: String(r.itemName).trim(),
        probability: Number(r.probability) || 0,
        donate_time_text: "",
        donation_type: "exchange",
        catalog_group_index: typeof r.catalogGroupIndex === "number" ? r.catalogGroupIndex : null,
        amount_range_label: r.amountRangeLabel ?? "",
        roulette_index: 0,
        roulette_total: 0,
        raw_text: "",
        public_note: "",
        // effectiveCount 는 admin_note JSON 에서 읽는다(mapEntry 규칙과 동일).
        admin_note: JSON.stringify({ effectiveCount: clampCount(r.quantity), exchangeGroupId }),
        raw_import_id: null,
        created_at: now,
        updated_at: now,
      })),
    ),
  });

  // 쿠폰 자동 적립(교환 유입분) — 룰렛 수집 반영(applyResults)의 조각 2와 같은 격리 패스.
  // 받은 상품이 쿠폰 연결 상품이면 당첨과 동일하게 적립한다(created_by="auto",
  // note 참조키 = 받은 entry 의 source_key). ★안전: 여기서 무슨 일이 나도 위의 교환 저장은
  // 영향받지 않는다 — 실패는 coupon:{ error } 로 표기만 하고 절대 throw 하지 않는다.
  // sourceKey 가 방금 만든 UUID 기반이라 과거 적립과 겹칠 수 없어 2차 방어(autoAccrualIndex)는 생략.
  let coupon: ExchangeCouponResult = null;
  try {
    const sourceMap = await couponSourceMapForStreamer(streamer.id);
    if (sourceMap.length > 0) {
      const couponItems = await couponItemsForStreamer(streamer.id);
      const decisions = input.receives.map((r, i) =>
        exchangeReceiveToDecision({
          itemName: String(r.itemName).trim(),
          quantity: Number(r.quantity),
          fanId: input.viewer.fanId,
          fanNickname: input.viewer.fanNickname,
          sourceKey: `exchange:${exchangeGroupId}:${i}`,
        }),
      );
      const accruals = computeCouponAccruals(decisions, sourceMap, couponItems);
      coupon =
        accruals.length > 0
          ? await accrueCouponsForRecords(streamer, accruals)
          : { accrued: 0, totalDelta: 0 };
    }
  } catch (err) {
    coupon = { error: err instanceof Error ? err.message : String(err) };
  }

  return { exchangeGroupId, coupon };
}

// 번들 교환 되돌리기: 준 조각의 수량을 복구(보상 이벤트)하고, 받은 exchange:<groupId> 기록을 삭제한다.
// - 준 쪽 복구 = admin_adjustment + after_json.revertOf(kind restore) — 원본·기존 이벤트는 불변(append-only).
// - 받은 쪽 삭제 = 운영자 생성분(exchange:*)만 물리 삭제(수동기록 manual:* 삭제와 같은 선례). 원본은 못 지움.
// - 같은 묶음 이중 되돌리기는 revertOfGroupId 존재 검사로 차단.
export async function revertExchangeBundle(
  slug: string,
  exchangeGroupId: string,
): Promise<{ revertedCount: number; coupon: ExchangeCouponResult }> {
  const streamer = await requireStreamer(slug);
  if (!UUID_RE.test(exchangeGroupId)) {
    const error = new Error("교환 묶음 id가 올바르지 않아요.");
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  const gives = await supabaseFetch<
    Array<{ id: string; upbo_entry_id: string; quantity_delta: number | null }>
  >(
    `/${tableName("upbo_item_events")}?streamer_id=eq.${streamer.id}&event_type=eq.exchange&after_json->>exchangeGroupId=eq.${exchangeGroupId}&select=id,upbo_entry_id,quantity_delta`,
  );
  if (gives.length === 0) {
    const error = new Error("교환 기록을 찾지 못했어요.");
    (error as Error & { status?: number }).status = 404;
    throw error;
  }

  const already = await supabaseFetch<Array<{ id: string }>>(
    `/${tableName("upbo_item_events")}?streamer_id=eq.${streamer.id}&event_type=eq.admin_adjustment&after_json->>revertOfGroupId=eq.${exchangeGroupId}&select=id&limit=1`,
  );
  if (already.length > 0) {
    const error = new Error("이미 되돌린 교환이에요.");
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  const now = new Date().toISOString();
  await supabaseFetch(`/${tableName("upbo_item_events")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify(
      gives.map((g) => ({
        upbo_entry_id: g.upbo_entry_id,
        streamer_id: streamer.id,
        event_type: "admin_adjustment",
        actor_type: "operator",
        after_json: {
          revertOf: {
            kind: "restore",
            ...(g.quantity_delta != null ? { quantity: g.quantity_delta } : {}),
          },
          revertOfEventId: g.id,
          revertOfGroupId: exchangeGroupId,
        },
        quantity_delta: g.quantity_delta,
        reason: "번들 교환 되돌리기",
        approval_status: "not_required",
        created_at: now,
      })),
    ),
  });

  await supabaseFetch(
    `/${tableName("upbo_entries")}?streamer_id=eq.${streamer.id}&source_key=like.exchange:${exchangeGroupId}:*`,
    { method: "DELETE", headers: { prefer: "return=minimal" } },
  );

  // 자동 적립 회수 — 이 묶음으로 쌓인 쿠폰을 도로 뺀다(잔액 0 밑으로는 안 내려감).
  // 이중 실행은 위 revertOfGroupId 가드가 이미 막는다. ★안전: 실패해도 위의 수량 복구·기록
  // 삭제는 유효하며 coupon:{ error } 로 표기만 한다(교환 저장 때의 적립 패스와 같은 격리 규칙).
  let coupon: ExchangeCouponResult = null;
  try {
    coupon = await revokeCouponAccrualsForExchange(streamer, exchangeGroupId);
  } catch (err) {
    coupon = { error: err instanceof Error ? err.message : String(err) };
  }

  return { revertedCount: gives.length, coupon };
}

// ---------- 양도 기록 계정ID 보정 ----------
// 닉네임만 적고 계정ID를 안 넣어 같은 사람이 두 줄로 갈라진 옛 양도 기록을 고친다.
// 이벤트의 afterJson.currentOwnerId 만 채우면 보유 계산이 그 ID로 다시 묶어 자동 통합된다.
// (transfer 이벤트만 대상, 원본 upbo_entries·수량엔 영향 없음)
export async function setTransferOwnerId(
  streamer: StreamerRow,
  eventId: string,
  ownerId: string,
): Promise<void> {
  if (!UUID_RE.test(eventId)) throw new Error("invalid event id");
  const rows = await supabaseFetch<Array<{ after_json: unknown }>>(
    `/${tableName("upbo_item_events")}?id=eq.${eventId}&streamer_id=eq.${streamer.id}&event_type=eq.transfer&select=after_json&limit=1`,
  );
  const row = rows[0];
  if (!row) throw new Error("양도 기록을 찾지 못했어요.");
  const after =
    row.after_json && typeof row.after_json === "object" && !Array.isArray(row.after_json)
      ? { ...(row.after_json as Record<string, unknown>) }
      : {};
  after.currentOwnerId = normalizeAccountId(ownerId);
  await supabaseFetch(
    `/${tableName("upbo_item_events")}?id=eq.${eventId}&streamer_id=eq.${streamer.id}`,
    { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ after_json: after }) },
  );
}

// ---------- 정가기록(시그니처 후원) ----------
// 스트리머가 지정한 "시그니처 후원 갯수"와 일치하는 후원을 정가 업보로 기록한다.
// 룰렛 판정(reconcileResults)과 완전히 별개의 패스이며, 시그니처 갯수가 비어 있으면
// 아무것도 하지 않는다(기존 동작과 100% 동일). 설계: docs/fixed-price-records-design.md

const SIGNATURE_MAX_COUNTS = 100;

// 시그니처 갯수 설정(스트리머별 최신 1건). audit_logs 재활용 — 스키마 변경 없음.
export async function latestSignatureCounts(streamerId: string, prefetched?: OverlayPrefetch): Promise<number[]> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { counts?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.signature_counts_updated&select=payload&order=created_at.desc&limit=1`,
  );
  const raw = rows[0]?.payload?.counts;
  if (!Array.isArray(raw)) return [];
  const cleaned = raw
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n) && Number.isInteger(n) && n > 0)
    .slice(0, SIGNATURE_MAX_COUNTS);
  return [...new Set(cleaned)].sort((a, b) => a - b);
}

// 시그니처 갯수별 표시 정보(구성품·이미지) 상한. 수집 판정과 무관한 표시용 데이터.
const SIGNATURE_MAX_PARTS = 20;
const SIGNATURE_MAX_PART_LENGTH = 40;

const SIGNATURE_MAX_LABEL_LENGTH = 40;
const SIGNATURE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type RawSignatureDetail = {
  parts?: unknown;
  imageUrl?: unknown;
  kind?: unknown;
  label?: unknown;
  startAt?: unknown;
  endAt?: unknown;
};

// payload.details({ "<갯수>": { parts, imageUrl, kind, label, startAt, endAt } })를
// counts 에 있는 갯수만 골라 정리한다. 이미지 URL 은 우리 스토리지 시그 경로만 신뢰(외부 URL 주입 방지).
// kind 미지정(구버전)·잘못된 값 = "sig"(상시). sig 는 라벨·기간을 갖지 않는다.
// expired 는 읽기 시점 파생(endAt 경과 = «지난 정가») — 수집 제외는 기간 판정이, 목록 정리는 스트리머가.
function cleanSignatureDetails(raw: unknown, counts: number[]): SignatureDetail[] {
  if (!raw || typeof raw !== "object") return [];
  const countSet = new Set(counts);
  const imagePrefix = `${SUPABASE_URL}/storage/v1/object/public/${showcaseBucketName()}/signature/`;
  const out: SignatureDetail[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const count = Number(key);
    if (!Number.isInteger(count) || count <= 0 || !countSet.has(count)) continue;
    const v = (value && typeof value === "object" ? value : {}) as RawSignatureDetail;
    const parts = (Array.isArray(v.parts) ? v.parts : [])
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.trim().slice(0, SIGNATURE_MAX_PART_LENGTH))
      .filter(Boolean)
      .slice(0, SIGNATURE_MAX_PARTS);
    const imageUrl =
      typeof v.imageUrl === "string" && v.imageUrl.startsWith(imagePrefix) ? v.imageUrl : "";
    const kind = v.kind === "event" || v.kind === "server" ? v.kind : "sig";
    const label =
      kind === "sig" ? "" : typeof v.label === "string" ? v.label.trim().slice(0, SIGNATURE_MAX_LABEL_LENGTH) : "";
    const startAt =
      kind !== "sig" && typeof v.startAt === "string" && SIGNATURE_DATE_RE.test(v.startAt) ? v.startAt : "";
    const endAt =
      kind !== "sig" && typeof v.endAt === "string" && SIGNATURE_DATE_RE.test(v.endAt) ? v.endAt : "";
    // 상시(sig)면서 표시할 것도 없는 항목은 저장 의미가 없다(갯수만 동작 = counts 로 충분).
    if (kind === "sig" && parts.length === 0 && !imageUrl) continue;
    out.push({ count, parts, imageUrl, kind, label, startAt, endAt, expired: isFixedPeriodExpired(endAt) });
  }
  const kindOrder = { sig: 0, event: 1, server: 2 } as const;
  return out.sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || a.count - b.count);
}

// 갯수별 표시 정보 최신 1건 — signature_counts_updated 같은 행에서 읽는다(추가 쿼리 없음).
export async function latestSignatureDetails(
  streamerId: string,
  prefetched?: OverlayPrefetch,
): Promise<SignatureDetail[]> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { counts?: unknown; details?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.signature_counts_updated&select=payload&order=created_at.desc&limit=1`,
  );
  const payload = (rows[0]?.payload ?? {}) as { counts?: unknown; details?: unknown };
  const counts = Array.isArray(payload.counts)
    ? payload.counts.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
    : [];
  return cleanSignatureDetails(payload.details, counts);
}

export async function setSignatureCounts(
  streamer: StreamerRow,
  counts: number[],
  details?: Record<string, RawSignatureDetail>,
  fanFixedTabMode?: unknown,
): Promise<{ counts: number[]; details: SignatureDetail[]; fanFixedTabMode: FanFixedTabMode }> {
  const cleaned = [
    ...new Set(counts.filter((n) => Number.isFinite(n) && Number.isInteger(n) && n > 0)),
  ].sort((a, b) => a - b).slice(0, SIGNATURE_MAX_COUNTS);
  const cleanedDetails = cleanSignatureDetails(details ?? {}, cleaned);
  const mode: FanFixedTabMode = fanFixedTabMode === "subtabs" ? "subtabs" : "sections";
  // 교체·삭제로 안 쓰게 된 시그 이미지는 정리한다(모범 노력 — 실패해도 저장은 진행).
  const previous = await latestSignatureDetails(streamer.id).catch(() => [] as SignatureDetail[]);
  const keep = new Set(cleanedDetails.map((d) => d.imageUrl).filter(Boolean));
  const orphaned = previous.map((d) => d.imageUrl).filter((u) => u && !keep.has(u));
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "signature_counts_updated",
      actor: "extension",
      payload: {
        counts: cleaned,
        details: Object.fromEntries(
          cleanedDetails.map((d) => [
            String(d.count),
            { parts: d.parts, imageUrl: d.imageUrl, kind: d.kind, label: d.label, startAt: d.startAt, endAt: d.endAt },
          ]),
        ),
        fanFixedTabMode: mode,
      },
    }),
  });
  if (orphaned.length > 0) await deleteSignatureImages(orphaned).catch(() => 0);
  return { counts: cleaned, details: cleanedDetails, fanFixedTabMode: mode };
}

// 팬 정가 탭 표시 방식(스트리머 선택) — signature_counts_updated 같은 행에서 읽는다. 기본 sections.
export async function latestFanFixedTabMode(
  streamerId: string,
  prefetched?: OverlayPrefetch,
): Promise<FanFixedTabMode> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { fanFixedTabMode?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.signature_counts_updated&select=payload&order=created_at.desc&limit=1`,
  );
  const raw = (rows[0]?.payload as { fanFixedTabMode?: unknown } | null)?.fanFixedTabMode;
  return raw === "subtabs" ? "subtabs" : "sections";
}

// 정가 수집 판정용 설정: 등록된 전체 갯수 + (있으면) 기간. details 에 없는 갯수 = 상시(구버전 호환).
// 만료된 기간 항목도 그대로 둔다 — 기간 밖 후원은 judgeFixedPeriod 가 거르고, 기간 안 후원의
// "늦은 수집"은 스트리머가 «지난 정가»를 삭제하기 전까지 계속 인정된다(sy 규칙 ①②).
export async function latestFixedPriceJudgeConfig(streamerId: string): Promise<FixedPriceJudgeEntry[]> {
  const rows = await supabaseFetch<Array<{ payload: { counts?: unknown; details?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.signature_counts_updated&select=payload&order=created_at.desc&limit=1`,
  );
  const payload = (rows[0]?.payload ?? {}) as { counts?: unknown; details?: unknown };
  const counts = Array.isArray(payload.counts)
    ? [...new Set(payload.counts.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  const details = cleanSignatureDetails(payload.details, counts);
  const byCount = new Map(details.map((d) => [d.count, d]));
  return counts.map((count) => {
    const d = byCount.get(count);
    return { count, startAt: d?.startAt || undefined, endAt: d?.endAt || undefined };
  });
}

// 시그 이미지 업로드 — 옷장(uploadWardrobeImage)과 같은 버킷, signature/ 경로.
export async function uploadSignatureImage(
  slug: string,
  file: { bytes: ArrayBuffer; contentType: string },
): Promise<string> {
  const ext = SHOWCASE_IMAGE_EXTENSIONS[file.contentType];
  if (!ext) {
    throw new Error("unsupported image content type");
  }
  await ensureShowcaseBucket();
  const bucket = showcaseBucketName();
  const path = `signature/${slug}/${crypto.randomBytes(8).toString("hex")}-${Date.now()}.${ext}`;
  const res = await storageFetch(`/object/${bucket}/${path}`, {
    method: "POST",
    headers: { "content-type": file.contentType, "x-upsert": "true" },
    body: file.bytes,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase storage upload ${res.status}: ${text || res.statusText}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
}

// 시그 이미지 정리 — 우리 버킷의 signature/ 공개 URL 만 지운다(다른 경로/외부 URL 은 안 건드림).
export async function deleteSignatureImages(urls: string[]): Promise<number> {
  const bucket = showcaseBucketName();
  const prefix = `${SUPABASE_URL}/storage/v1/object/public/${bucket}/`;
  let deleted = 0;
  for (const url of urls) {
    if (!url.startsWith(prefix)) continue;
    const path = url.slice(prefix.length);
    if (!path.startsWith("signature/")) continue;
    try {
      const res = await storageFetch(`/object/${bucket}/${path}`, { method: "DELETE" });
      if (res.ok) deleted += 1;
    } catch {
      // 파일 정리는 부가 작업 — 저장을 막지 않는다.
    }
  }
  return deleted;
}

// 메모(시청자/정가) 첨부 이미지 최대 개수. 문자열 URL 배열만 저장한다.
export const MAX_MEMO_IMAGES = 5;

export function cleanMemoImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((u): u is string => typeof u === "string" && u.length > 0).slice(0, MAX_MEMO_IMAGES);
}

// 정가기록 전용 메모(배송관리에서 상품목록 수기 작성). 기록(entrySourceKey)별 최신 1건.
export type FixedPriceNote = { entrySourceKey: string; noteText: string; images?: string[]; updatedAt?: string };

export async function fixedPriceNotesForStreamer(streamerId: string): Promise<FixedPriceNote[]> {
  const rows = await supabaseFetch<
    Array<{ payload: { entrySourceKey?: unknown; noteText?: unknown; images?: unknown } | null; created_at: string }>
  >(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fixed_price_note_updated&select=payload,created_at&order=created_at.desc&limit=2000`,
  );
  const latest = new Map<string, FixedPriceNote>();
  for (const row of rows) {
    const key = typeof row.payload?.entrySourceKey === "string" ? row.payload.entrySourceKey : "";
    if (!key || latest.has(key)) continue; // desc 정렬이라 처음 만난 것이 최신
    latest.set(key, {
      entrySourceKey: key,
      noteText: typeof row.payload?.noteText === "string" ? row.payload.noteText : "",
      images: cleanMemoImages(row.payload?.images),
      updatedAt: row.created_at,
    });
  }
  return [...latest.values()];
}

export async function setFixedPriceNote(
  streamer: StreamerRow,
  entrySourceKey: string,
  noteText: string,
  images: string[] = [],
): Promise<FixedPriceNote> {
  const cleanImages = cleanMemoImages(images);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fixed_price_note_updated",
      actor: "operator",
      payload: { entrySourceKey, noteText, images: cleanImages },
    }),
  });
  return { entrySourceKey, noteText, images: cleanImages };
}

// ---------- 배송완료 시청자 보관(숨김) ----------
// "일괄삭제"는 물리 삭제가 아니라 보관 처리다: 원본 upbo_entries 는 불변(검증 재현의 근거),
// 관리자·팬 화면에서만 숨긴다. audit_logs 재활용 — 스키마 변경 없음, archived:false 로 복구 가능.

// 보관 처리된 시청자 fanId → 마지막으로 보관된 시각(ISO) 맵. 복구(archived:false)되면 제거된다.
// 이벤트를 시간순(asc)으로 재생하며 archived:true 는 시각을 갱신, false 는 삭제한다.
export async function archivedFanAtForStreamer(streamerId: string): Promise<Record<string, string>> {
  const rows = await supabaseFetch<
    Array<{ payload: { fanIds?: unknown; archived?: unknown } | null; created_at?: string }>
  >(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.viewer_archive_updated&select=payload,created_at&order=created_at.asc&limit=2000`,
  );
  const at: Record<string, string> = {};
  for (const row of rows) {
    const fanIds = Array.isArray(row.payload?.fanIds) ? row.payload.fanIds : [];
    const flag = row.payload?.archived === true;
    const ts = row.created_at ?? new Date().toISOString();
    for (const fanId of fanIds) {
      if (typeof fanId !== "string" || !fanId) continue;
      if (flag) at[fanId] = ts;
      else delete at[fanId];
    }
  }
  return at;
}

export async function archivedFanIdsForStreamer(streamerId: string): Promise<string[]> {
  return Object.keys(await archivedFanAtForStreamer(streamerId));
}

// ---------- 시청자 표시 이름 ----------
// 스트리머가 계정ID별로 정한 "시트에 보일 이름". 원본 닉네임(upbo_entries.fan_nickname)은 그대로 두고
// 화면에 그릴 때만 바꿔 보여 준다(lib/viewerDisplayName.ts). 저장은 audit_logs 에 한 줄씩 덧붙이고
// (스키마 변경 없음) 읽을 때 계정ID별 최신 1건으로 접는다. 빈 이름 = 지움(최근 닉네임으로 복귀).
export async function viewerDisplayNamesForStreamer(streamerId: string): Promise<ViewerDisplayNames> {
  const rows = await supabaseFetchAll<{ id: string; payload: Record<string, unknown> | null; created_at: string }>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${VIEWER_DISPLAY_NAME_ACTION}&select=id,payload,created_at`,
    PAGE_CREATED_DESC,
  );
  return foldViewerDisplayNameEdits(rows.map((row) => row.payload));
}

export async function setViewerDisplayName(
  streamer: StreamerRow,
  input: { fanId: string; displayName: string },
): Promise<{ fanId: string; displayName: string }> {
  const fanId = normalizeAccountId(input.fanId);
  if (!fanId) {
    const error = new Error("fanId is required");
    (error as Error & { status?: number }).status = 400;
    throw error;
  }
  const displayName = sanitizeViewerDisplayName(input.displayName);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: VIEWER_DISPLAY_NAME_ACTION,
      actor: "operator",
      payload: { fanId, displayName },
    }),
  });
  return { fanId, displayName };
}

// ---------- 시청자 이름 표시 방식(스트리머별 선택, 2026-12-09) ----------
// 기본 off = 이름을 바꾸지 않는다(이 기능이 생기기 전과 100% 동일). 켠 시트에서만 "직접 정한 이름"(manual)
// 또는 "가장 최근 닉네임 자동"(auto)이 적용된다. audit_logs 오버레이 최신 1건, OVERLAY_LATEST_ACTIONS 에
// 들어 있어 팬 페이지 쿼리 수 증가 0. 스키마 변경 없음. 끄더라도 정해 둔 이름 기록은 남아 다시 켜면 돌아온다.
function viewerNameModeFromOverlay(rows: OverlayPrefetch): ViewerNameMode {
  return normalizeViewerNameMode(rows[0]?.payload?.mode);
}

export async function viewerNameModeForStreamer(streamerId: string): Promise<ViewerNameMode> {
  const rows = await supabaseFetch<Array<{ payload: Record<string, unknown> | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${VIEWER_NAME_MODE_ACTION}&select=payload&order=created_at.desc&limit=1`,
  );
  return viewerNameModeFromOverlay(rows);
}

export async function setViewerNameMode(streamer: StreamerRow, mode: unknown): Promise<ViewerNameMode> {
  const clean = normalizeViewerNameMode(mode);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: VIEWER_NAME_MODE_ACTION,
      actor: "operator",
      payload: { mode: clean },
    }),
  });
  return clean;
}

export async function setViewerArchived(
  streamer: StreamerRow,
  fanIds: string[],
  archived: boolean,
): Promise<{ fanIds: string[]; archived: boolean }> {
  const cleaned = [...new Set(fanIds.filter((f) => typeof f === "string" && f.trim()))].slice(0, 500);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "viewer_archive_updated",
      actor: "extension",
      payload: { fanIds: cleaned, archived },
    }),
  });
  return { fanIds: cleaned, archived };
}

// ---------- 룰렛 관리(이름·사용/보관) ----------
// 스트리머가 룰렛에 붙인 이름과 보관(숨김) 상태를 audit_logs 오버레이에 최신 1건(entries 배열)으로
// 저장한다. 캡처(버전)가 아니라 "룰렛 내용(상품명 집합)"에 매다는 방식이라, 새 캡처가 들어와도
// 상품이 겹치는 같은 룰렛이면 이름·보관이 자동으로 상속된다(matchRouletteEntry). 스키마 변경 없음.

const ROULETTE_CONFIG_MAX = 200;
const ROULETTE_ITEMS_MAX = 200;

export async function rouletteConfigForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<RouletteConfigEntry[]> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { entries?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.roulette_config_updated&select=payload&order=created_at.desc&limit=1`,
  );
  const raw = rows[0]?.payload?.entries;
  if (!Array.isArray(raw)) return [];
  return sanitizeRouletteConfig(raw);
}

const ROULETTE_MEMBER_MAX = 50; // 한 룰렛에 담을 수 있는 멤버 그룹 상한

function cleanItemNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((s): s is string => typeof s === "string" && s.length > 0))].slice(
    0,
    ROULETTE_ITEMS_MAX,
  );
}

function sanitizeRouletteConfig(raw: unknown): RouletteConfigEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RouletteConfigEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== "object") continue;
    const rec = e as Record<string, unknown>;
    // 새 구조 groups: string[][] (멤버 그룹들). 구버전 items: string[] → [items] 로 하위호환.
    let groups: string[][] = [];
    if (Array.isArray(rec.groups)) {
      groups = rec.groups
        .map((g) => cleanItemNames(g))
        .filter((g) => g.length > 0)
        .slice(0, ROULETTE_MEMBER_MAX);
    } else if (Array.isArray(rec.items)) {
      const items = cleanItemNames(rec.items);
      if (items.length > 0) groups = [items];
    }
    if (groups.length === 0) continue;
    const nameRaw = typeof rec.name === "string" ? rec.name.trim().slice(0, 60) : "";
    const archived = rec.archived === true;
    const revealed = rec.revealed === true;
    // 이름·보관·공개도 없고 멤버 그룹이 1개뿐이면 저장 의미 없음(미분류와 동일) — 건너뛴다.
    if (!nameRaw && !archived && !revealed && groups.length < 2) continue;
    out.push({ groups, name: nameRaw || undefined, archived, revealed });
    if (out.length >= ROULETTE_CONFIG_MAX) break;
  }
  return out;
}

export async function setRouletteConfig(
  streamer: StreamerRow,
  entries: RouletteConfigEntry[],
): Promise<RouletteConfigEntry[]> {
  const cleaned = sanitizeRouletteConfig(entries);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "roulette_config_updated",
      actor: "operator",
      payload: { entries: cleaned },
    }),
  });
  return cleaned;
}

// ---------- 팬 탭 이름(팬 화면 룰렛 탭 표시 이름) ----------
// 이름을 묶음(rouletteConfig)이 아니라 "탭의 상품 지문"에 매단다(sy 확정 2026-07-08 — 묶기와 완전 분리).
// 묶음을 해제해도 이름은 남고, 같은 상품 구성의 탭이 다시 생기면 이름이 되살아난다.
// audit_logs 오버레이 최신 1건(action=fan_tab_labels_updated). 스키마 변경 없음.
const FAN_TAB_LABELS_MAX = 100;
const FAN_TAB_NAME_MAX = 30;
// "이전 표 · L" 탭 이름(팬 탭 되짚기, 2026-09-20): 키 = 금액대 라벨 L(40자 이하), 값 = 이름. 최대 50키.
const FAN_PAST_LABEL_KEY_MAX = 40;
const FAN_PAST_LABELS_MAX = 50;

function sanitizePastLabels(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    const key = rawKey.trim();
    if (!key || key.length > FAN_PAST_LABEL_KEY_MAX) continue;
    const value = typeof rawValue === "string" ? rawValue.trim().slice(0, FAN_TAB_NAME_MAX) : "";
    if (!value) continue;
    if (!(key in out)) count++;
    out[key] = value;
    if (count >= FAN_PAST_LABELS_MAX) break;
  }
  return count > 0 ? out : undefined;
}

export function sanitizeFanTabLabels(raw: unknown): FanTabLabels {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const entries: FanTabLabelEntry[] = [];
  if (Array.isArray(obj.entries)) {
    for (const e of obj.entries) {
      if (!e || typeof e !== "object") continue;
      const rec = e as Record<string, unknown>;
      const name = typeof rec.name === "string" ? rec.name.trim().slice(0, FAN_TAB_NAME_MAX) : "";
      if (!name) continue;
      const groups = Array.isArray(rec.groups)
        ? rec.groups
            .map((g) => cleanItemNames(g))
            .filter((g) => g.length > 0)
            .slice(0, ROULETTE_MEMBER_MAX)
        : [];
      if (groups.length === 0) continue;
      entries.push({ name, groups });
      if (entries.length >= FAN_TAB_LABELS_MAX) break;
    }
  }
  // 팬 탭 순서(드래그) — 이름과 같은 지문 방식. 정가/기타는 kind 로 각 1번만, 잘못된 항목은 버린다.
  const order: FanTabOrderItem[] = [];
  if (Array.isArray(obj.order)) {
    let seenFixed = false;
    let seenOther = false;
    for (const o of obj.order) {
      if (!o || typeof o !== "object") continue;
      const rec = o as Record<string, unknown>;
      if (rec.kind === "fixed") {
        if (!seenFixed) {
          order.push({ kind: "fixed" });
          seenFixed = true;
        }
        continue;
      }
      if (rec.kind === "other") {
        if (!seenOther) {
          order.push({ kind: "other" });
          seenOther = true;
        }
        continue;
      }
      if (rec.kind !== "tab") continue;
      const groups = Array.isArray(rec.groups)
        ? rec.groups
            .map((g) => cleanItemNames(g))
            .filter((g) => g.length > 0)
            .slice(0, ROULETTE_MEMBER_MAX)
        : [];
      if (groups.length === 0) continue;
      order.push({ kind: "tab", groups });
      if (order.length >= FAN_TAB_LABELS_MAX + 2) break;
    }
  }
  const fixedLabel =
    typeof obj.fixedLabel === "string" ? obj.fixedLabel.trim().slice(0, FAN_TAB_NAME_MAX) : "";
  const otherLabel =
    typeof obj.otherLabel === "string" ? obj.otherLabel.trim().slice(0, FAN_TAB_NAME_MAX) : "";
  const pastLabels = sanitizePastLabels(obj.pastLabels);
  return {
    entries,
    order: order.length > 0 ? order : undefined,
    fixedLabel: fixedLabel || undefined,
    otherLabel: otherLabel || undefined,
    ...(pastLabels ? { pastLabels } : {}),
  };
}

export async function fanTabLabelsForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<FanTabLabels> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { labels?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fan_tab_labels_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return sanitizeFanTabLabels(rows[0]?.payload?.labels);
}

export async function setFanTabLabels(streamer: StreamerRow, raw: unknown): Promise<FanTabLabels> {
  const clean = sanitizeFanTabLabels(raw);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fan_tab_labels_updated",
      actor: "operator",
      payload: { labels: clean },
    }),
  });
  return clean;
}

// ---------- 위플랩 공개 링크(스트리머별 룰렛표 수집 소스) ----------
// url 등록 + "지금 가져오기" 결과 메타(lastFetch*)를 audit_logs 오버레이 최신 1건에 저장한다.
// 부분 병합(url만 저장해도 lastFetch* 보존, 그 반대도 성립) — adminUiPrefs와 같은 안전장치.
const WEFLAB_LINK_URL_MAX = 300;

function sanitizeWeflabLinkInfo(raw: unknown): WeflabLinkInfo {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const url = typeof obj.url === "string" ? obj.url.trim().slice(0, WEFLAB_LINK_URL_MAX) : undefined;
  const lastFetchedAt = typeof obj.lastFetchedAt === "string" ? obj.lastFetchedAt : undefined;
  const lastModifiedText = typeof obj.lastModifiedText === "string" ? obj.lastModifiedText.slice(0, 60) : undefined;
  const lastTableCount = Number.isFinite(Number(obj.lastTableCount)) ? Number(obj.lastTableCount) : undefined;
  const lastItemCount = Number.isFinite(Number(obj.lastItemCount)) ? Number(obj.lastItemCount) : undefined;
  const lastOverlapWarning = obj.lastOverlapWarning === true ? true : undefined;
  return {
    ...(url ? { url } : {}),
    ...(lastFetchedAt ? { lastFetchedAt } : {}),
    ...(lastModifiedText ? { lastModifiedText } : {}),
    ...(lastTableCount !== undefined ? { lastTableCount } : {}),
    ...(lastItemCount !== undefined ? { lastItemCount } : {}),
    ...(lastOverlapWarning ? { lastOverlapWarning } : {}),
  };
}

export async function weflabLinkForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<WeflabLinkInfo> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { link?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.weflab_link_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return sanitizeWeflabLinkInfo(rows[0]?.payload?.link);
}

export async function setWeflabLinkInfo(streamer: StreamerRow, partial: unknown): Promise<WeflabLinkInfo> {
  const existing = await weflabLinkForStreamer(streamer.id);
  const p = (partial ?? {}) as Record<string, unknown>;
  const merged = sanitizeWeflabLinkInfo({
    url: p.url !== undefined ? p.url : existing.url,
    lastFetchedAt: p.lastFetchedAt !== undefined ? p.lastFetchedAt : existing.lastFetchedAt,
    lastModifiedText: p.lastModifiedText !== undefined ? p.lastModifiedText : existing.lastModifiedText,
    lastTableCount: p.lastTableCount !== undefined ? p.lastTableCount : existing.lastTableCount,
    lastItemCount: p.lastItemCount !== undefined ? p.lastItemCount : existing.lastItemCount,
    lastOverlapWarning: p.lastOverlapWarning !== undefined ? p.lastOverlapWarning : existing.lastOverlapWarning,
  });
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "weflab_link_updated",
      actor: "operator",
      payload: { link: merged },
    }),
  });
  return merged;
}

// ---------- 팬 화면 배송 반영 설정(스트리머별) ----------
// 배송관리에서 처리한 수량(delivery_progress)을 팬 화면에 어떻게 반영할지 스트리머별로 정한다.
// audit_logs 오버레이 최신 1건. 기본 off(반영 안 함) — 기존 동작과 100% 동일. 스키마 변경 없음.

export async function fanDeliveryReflectForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<FanDeliveryReflect> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { deliveryReflect?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fan_display_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeFanDeliveryReflect(rows[0]?.payload?.deliveryReflect);
}

export async function setFanDeliveryReflect(
  streamer: StreamerRow,
  mode: FanDeliveryReflect,
): Promise<FanDeliveryReflect> {
  const clean = normalizeFanDeliveryReflect(mode);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fan_display_updated",
      actor: "operator",
      payload: { deliveryReflect: clean },
    }),
  });
  return clean;
}

// ---------- 팬 화면 구분 축(스트리머별, 2026-09-21) ----------
// "언제"(월 레일)·"어느 룰렛"(룰렛 탭) 축을 팬 화면에 보일지. audit_logs 오버레이 최신 1건(fan_axis_updated,
// payload.axis). OVERLAY_LATEST_ACTIONS 에 들어 있어 팬 페이지 쿼리 수 증가 0. 기본 둘 다 켬 = 종전과 동일.

export async function fanAxisPrefsForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<FanAxisPrefs> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { axis?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fan_axis_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeFanAxisPrefs(rows[0]?.payload?.axis);
}

export async function setFanAxisPrefs(streamer: StreamerRow, prefs: unknown): Promise<FanAxisPrefs> {
  const clean = normalizeFanAxisPrefs(prefs);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fan_axis_updated",
      actor: "operator",
      payload: { axis: clean },
    }),
  });
  return clean;
}

// ---------- 상품 색상(팬 화면 하이라이트) ----------
// 상품명 → 팔레트 id("c1"~"c20") 맵을 audit_logs 오버레이 최신 1건으로 저장한다. 스키마 변경 없음.
const PRODUCT_COLORS_MAX = 500;
const PRODUCT_COLOR_ID_RE = /^c([1-9]|1[0-9]|20)$/;

export async function productColorsForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<Record<string, string>> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { colors?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.product_colors_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return sanitizeProductColors(rows[0]?.payload?.colors);
}

function sanitizeProductColors(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  let n = 0;
  for (const [name, id] of Object.entries(raw as Record<string, unknown>)) {
    if (n >= PRODUCT_COLORS_MAX) break;
    if (typeof name !== "string" || !name) continue;
    if (typeof id !== "string" || !PRODUCT_COLOR_ID_RE.test(id)) continue;
    out[name.slice(0, 200)] = id;
    n++;
  }
  return out;
}

export async function setProductColors(
  streamer: StreamerRow,
  colors: Record<string, string>,
): Promise<Record<string, string>> {
  const clean = sanitizeProductColors(colors);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "product_colors_updated",
      actor: "operator",
      payload: { colors: clean },
    }),
  });
  return clean;
}

// ---------- 시트 글씨체(디스플레이 폰트) ----------
// 스트리머가 고른 폰트 키 1개를 audit_logs 오버레이 최신 1건으로 저장한다. 스키마 변경 없음.
// 화이트리스트·정규화는 lib/sheetFonts.ts 단일 소스 — 모르는 값은 ""(현행 개구체)로 폴백.

function sheetFontKeyFromOverlay(rows: OverlayPrefetch): string {
  const payload = rows[0]?.payload as { fontKey?: unknown } | null | undefined;
  return normalizeSheetFont(payload?.fontKey);
}

// 후원집계 등 전체 상태가 필요 없는 화면용 경량 조회(요청 1회).
export async function getSheetFontKeyBySlug(slug: string): Promise<string> {
  const streamer = await requireStreamer(slug);
  const rows = await supabaseFetch<Array<{ payload: { fontKey?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=eq.sheet_font_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeSheetFont(rows[0]?.payload?.fontKey);
}

export async function setSheetFont(streamer: StreamerRow, fontKey: unknown): Promise<string> {
  const clean = normalizeSheetFont(fontKey);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "sheet_font_updated",
      actor: "operator",
      payload: { fontKey: clean },
    }),
  });
  return clean;
}

// ---------- 팬 화면 룰렛 확률표 공개 마스터 스위치 + 공개 범위 ----------
// 개별 룰렛 공개 여부는 roulette_config 의 revealed 플래그. 이건 전체 on/off 마스터 + 범위(target/all)다.
// 같은 fan_reveal_updated 오버레이 payload 에 {enabled, scope} 를 함께 둔다(2026-09-29 scope 추가, 없으면 target).
export type FanRevealConfig = { enabled: boolean; scope: FanRevealScope };

type FanRevealPayloadRow = { payload: Record<string, unknown> | null };

function fanRevealConfigOfRows(rows: FanRevealPayloadRow[]): FanRevealConfig {
  const payload = rows[0]?.payload;
  return { enabled: payload?.["enabled"] === true, scope: normalizeFanRevealScope(payload?.["scope"]) };
}

async function fanRevealRows(streamerId: string): Promise<FanRevealPayloadRow[]> {
  return supabaseFetch<FanRevealPayloadRow[]>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fan_reveal_updated&select=payload&order=created_at.desc&limit=1`,
  );
}

export async function fanRevealConfigForStreamer(
  streamerId: string,
  prefetched?: OverlayPrefetch,
): Promise<FanRevealConfig> {
  const rows: FanRevealPayloadRow[] = prefetched ?? (await fanRevealRows(streamerId));
  return fanRevealConfigOfRows(rows);
}

// 마스터·범위 중 온 것만 바꾸고 나머지는 최신 값을 유지해 한 줄로 다시 적는다(둘 다 같은 payload 에 살기 때문).
// 화면(FanRevealManager)은 잇단 저장이 서로를 덮지 않게 항상 둘 다 보낸다 — 한 키만 오는 경우는 직접 호출용.
export async function setFanRevealConfig(
  streamer: StreamerRow,
  patch: { enabled?: boolean; scope?: FanRevealScope },
): Promise<FanRevealConfig> {
  const current = fanRevealConfigOfRows(await fanRevealRows(streamer.id));
  const next: FanRevealConfig = {
    enabled: patch.enabled === undefined ? current.enabled : patch.enabled === true,
    scope: patch.scope === undefined ? current.scope : normalizeFanRevealScope(patch.scope),
  };
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fan_reveal_updated",
      actor: "operator",
      payload: next,
    }),
  });
  return next;
}

// ---------- 팬 화면 계정ID 숨기기 (스트리머별 선택) ----------
// 켜면 팬 화면 표(업보·획득 기록·쿠폰)에서 계정ID 열이 통째로 빠진다. 기본 off = 지금 그대로.
// 관리자 화면·검색·매칭은 항상 원문 ID를 쓴다(표시 전용). audit_logs 오버레이, 스키마 변경 없음.
export async function fanIdHiddenForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<boolean> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { enabled?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fan_id_privacy_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return rows[0]?.payload?.enabled === true;
}

export async function setFanIdHidden(streamer: StreamerRow, enabled: boolean): Promise<boolean> {
  const clean = enabled === true;
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fan_id_privacy_updated",
      actor: "operator",
      payload: { enabled: clean },
    }),
  });
  return clean;
}

// ---------- 팬 쿠폰 탭 이름 (스트리머별 선택) ----------
// 기본 "쿠폰". 스트리머가 자기 화폐 이름(꾸폰·마일리지 등)으로 바꾸면 팬 화면의 탭·표 머리글·
// 안내문이 따라간다. 표시 전용 — 데이터·집계·관리자 화면은 그대로 "쿠폰"이다.
// audit_logs 오버레이 최신 1건, 스키마 변경 없음. 빈 값 저장 = 기본으로 되돌리기.
export const COUPON_TAB_LABEL_MAX = 10;

export function cleanCouponTabLabel(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, COUPON_TAB_LABEL_MAX) : "";
}

export async function couponTabLabelForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<string> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { label?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.coupon_tab_label_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return cleanCouponTabLabel(rows[0]?.payload?.label);
}

export async function setCouponTabLabel(streamer: StreamerRow, label: unknown): Promise<string> {
  const clean = cleanCouponTabLabel(label);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "coupon_tab_label_updated",
      actor: "operator",
      payload: { label: clean },
    }),
  });
  return clean;
}

// ---------- 팬 대문 제목(스트리머별, 표시 전용) ----------
// 대문 h1 "{이름} 업보시트" 를 스트리머가 직접 정한 문구(이모지 포함)로 바꾼다. 표시 전용 —
// 브라우저 탭 제목·관리자 화면·옷장/후원 페이지·데이터는 그대로. audit_logs 오버레이 최신 1건,
// 스키마 변경 없음. 빈 값 저장 = 기본("{이름} 업보시트")으로 되돌리기. 정리 규칙은 upboCore.cleanSheetTitle.
export async function sheetTitleForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<string> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { title?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.sheet_title_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return cleanSheetTitle(rows[0]?.payload?.title);
}

export async function setSheetTitle(streamer: StreamerRow, title: unknown): Promise<string> {
  const clean = cleanSheetTitle(title);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "sheet_title_updated",
      actor: "operator",
      payload: { title: clean },
    }),
  });
  return clean;
}

// ---------- 팬 화면 블록 배치(포스터/확률표/공지 × 슬롯) ----------
// audit_logs 오버레이 최신 1건. 없으면 DEFAULT_FAN_LAYOUT(기존 배치)과 동일. 스키마 변경 없음.
export async function fanLayoutForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<FanLayout> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { layout?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.fan_layout_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeFanLayout(rows[0]?.payload?.layout);
}

export async function setFanLayout(streamer: StreamerRow, layout: unknown): Promise<FanLayout> {
  const clean = normalizeFanLayout(layout);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "fan_layout_updated",
      actor: "operator",
      payload: { layout: clean },
    }),
  });
  return clean;
}

// ---------- 관리자 화면 UI 오버레이(스트리머별) ----------
// 상위탭 순서(tabOrder)와 이름(tabLabels)을 스트리머가 직접 커스텀한다. audit_logs 오버레이라
// 스키마 변경 없음. 기본값 = 빈 오버레이 = 코드 기본 순서/이름 그대로(안 만지면 100% 무변화).
// 잘못된 값(문자열 아님/과다)은 정규화 단계에서 버려 사이트에 리스크가 새지 않게 막는다.
// collapsed = 스트리머가 접어둔 섹션 key 집합(접힌 것만 true 저장, 펼침이 기본).
// sectionOrder = 탭 안 섹션 순서(탭 id → 섹션 key 배열). 없으면 코드 기본 순서 그대로.
export type AdminUiPrefs = {
  tabOrder: string[];
  tabLabels: Record<string, string>;
  collapsed: Record<string, boolean>;
  sectionOrder: Record<string, string[]>;
};

function normalizeAdminUiPrefs(raw: unknown): AdminUiPrefs {
  const obj = (raw ?? {}) as { tabOrder?: unknown; tabLabels?: unknown; collapsed?: unknown; sectionOrder?: unknown };
  const tabOrder = Array.isArray(obj.tabOrder)
    ? [...new Set(obj.tabOrder.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 40))].slice(0, 40)
    : [];
  const tabLabels: Record<string, string> = {};
  if (obj.tabLabels && typeof obj.tabLabels === "object") {
    let count = 0;
    for (const [key, value] of Object.entries(obj.tabLabels as Record<string, unknown>)) {
      if (count >= 40) break;
      if (typeof key !== "string" || key.length > 40) continue;
      if (typeof value !== "string") continue;
      const label = value.trim().slice(0, 24);
      if (label) {
        tabLabels[key] = label;
        count += 1;
      }
    }
  }
  const collapsed: Record<string, boolean> = {};
  if (obj.collapsed && typeof obj.collapsed === "object") {
    let count = 0;
    for (const [key, value] of Object.entries(obj.collapsed as Record<string, unknown>)) {
      if (count >= 60) break;
      if (typeof key !== "string" || key.length === 0 || key.length > 60) continue;
      if (value === true) {
        collapsed[key] = true;
        count += 1;
      }
    }
  }
  const sectionOrder: Record<string, string[]> = {};
  if (obj.sectionOrder && typeof obj.sectionOrder === "object") {
    let count = 0;
    for (const [key, value] of Object.entries(obj.sectionOrder as Record<string, unknown>)) {
      if (count >= 20) break;
      if (typeof key !== "string" || key.length === 0 || key.length > 40) continue;
      if (!Array.isArray(value)) continue;
      const list = [
        ...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 60)),
      ].slice(0, 40);
      if (list.length > 0) {
        sectionOrder[key] = list;
        count += 1;
      }
    }
  }
  return { tabOrder, tabLabels, collapsed, sectionOrder };
}

export async function adminUiPrefsForStreamer(streamerId: string, prefetched?: OverlayPrefetch): Promise<AdminUiPrefs> {
  const rows = prefetched ?? await supabaseFetch<Array<{ payload: { prefs?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.admin_ui_prefs_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeAdminUiPrefs(rows[0]?.payload?.prefs);
}

// 부분 병합 저장: 넘어온 필드만 갱신하고 나머지는 기존값 유지.
// 탭 순서/이름 편집기와 접기/펴기가 서로의 저장을 덮지 않게 하는 핵심 안전장치.
export async function setAdminUiPrefs(streamer: StreamerRow, partial: unknown): Promise<AdminUiPrefs> {
  const existing = await adminUiPrefsForStreamer(streamer.id);
  const p = (partial ?? {}) as { tabOrder?: unknown; tabLabels?: unknown; collapsed?: unknown; sectionOrder?: unknown };
  const clean = normalizeAdminUiPrefs({
    tabOrder: p.tabOrder !== undefined ? p.tabOrder : existing.tabOrder,
    tabLabels: p.tabLabels !== undefined ? p.tabLabels : existing.tabLabels,
    collapsed: p.collapsed !== undefined ? p.collapsed : existing.collapsed,
    sectionOrder: p.sectionOrder !== undefined ? p.sectionOrder : existing.sectionOrder,
  });
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "admin_ui_prefs_updated",
      actor: "operator",
      payload: { prefs: clean },
    }),
  });
  return clean;
}

// 시그니처 갯수와 일치하는 후원(구독 제외)을 "후원 1건" 단위로 묶어 정가 후보를 만든다.
// 11연차처럼 한 후원이 여러 행으로 캡처돼도 후보는 1개만 나온다.
export type FixedPriceCandidate = {
  sourceKey: string;
  fanId: string;
  fanNickname: string;
  donateTimeText: string;
  donationType: string;
  donationAmount: number;
  donationAmountText: string;
  rawText: string;
};

// 정가 매칭에 필요한 후원 행의 최소 형태(룰렛 결과와 무관 — 순수 후원도 포함).
export type FixedPriceSourceRow = {
  fanId: string;
  fanNickname: string;
  donateTimeText: string;
  donationType: string;
  donationAmount: number | null;
  donationAmountText: string;
  rawText: string;
};

// 캡처의 "후원 행" 전부에서 정가 매칭용 행을 뽑는다(룰렛 결과 유무와 무관).
// 원본(아이코)의 PRICED_DONATION_CANDIDATE에 해당 — 룰렛을 안 돌린 순수 대형 후원을 여기서 잡는다.
// (기존엔 normalizeResultCapture의 results[]만 봐서 순수 후원이 통째로 누락됐다.)
export function donationRowsFromCapture(capture: ResultCapture): FixedPriceSourceRow[] {
  const rows = Array.isArray(capture?.rows) ? capture.rows : [];
  const pick = (obj: Record<string, unknown>, keys: string[]): unknown => {
    for (const k of keys) if (obj?.[k] !== undefined) return obj[k];
    return undefined;
  };
  const out: FixedPriceSourceRow[] = [];
  for (const row of rows) {
    const donationAmount = toNumber(
      pick(row, ["donationAmount", "donation_amount", "amount", "donationCount", "donation_count", "giftCount", "gift_count"]),
    );
    if (donationAmount === null) continue;
    out.push({
      fanId: cleanText(pick(row, ["fanId", "accountId", "fan_id"])),
      fanNickname: cleanText(pick(row, ["fanNickname", "nickname", "fan_nickname"])),
      donateTimeText: cleanText(pick(row, ["donateTimeText", "donationTime", "donate_time_text"])),
      donationType: cleanText(pick(row, ["donationType", "type", "donation_type"])),
      donationAmount,
      donationAmountText: cleanText(pick(row, ["donationAmountText", "donation_amount_text", "amountText", "amount_text", "giftText", "gift_text"])),
      rawText: cleanText(pick(row, ["rawText", "chatText", "text", "raw_text"])),
    });
  }
  return out;
}

export function buildFixedPriceCandidates(
  rows: FixedPriceSourceRow[],
  counts: Array<number | FixedPriceJudgeEntry>,
): FixedPriceCandidate[] {
  if (counts.length === 0) return [];
  // 숫자 배열(구버전·시그니처만)과 기간 포함 항목을 모두 받는다 — 숫자는 기간 없음(항상 수집)과 동일.
  const byCount = new Map<number, FixedPriceJudgeEntry>();
  for (const c of counts) {
    const entry = typeof c === "number" ? { count: c } : c;
    if (Number.isInteger(entry.count) && entry.count > 0 && !byCount.has(entry.count)) {
      byCount.set(entry.count, entry);
    }
  }
  const byDonation = new Map<string, FixedPriceCandidate>();
  for (const row of rows) {
    const amount = row.donationAmount;
    if (amount === null) continue;
    const judgeEntry = byCount.get(amount);
    if (!judgeEntry) continue;
    // 구독은 갯수 단위가 풍선이 아니라 개월이라 정가 매칭에서 제외한다.
    if ((row.donationType || "").includes("구독")) continue;
    // 미션 성공 정산 뭉치("대결/도전미션 별풍선 성공")는 계정 없는 모금 정산이라 정가가 될 수 없다 —
    // 갯수가 우연히 일치하면 미션명이 시청자로 둔갑한 유령 정가가 생긴다(포로미 실사고 2026-08-24).
    // 개인이 미션에 넣은 후원(타입에 "성공" 없음)은 기록을 유지한다 — 한 사람이 정가 갯수를 통째로
    // 쏘는 정당한 구매가 있어서(스트리머가 배송관리 "미션" 배지를 보고 판단·삭제).
    if (isMissionSettlementType(row.donationType)) continue;
    // 기간 한정(이벤트·서버) 정가: 위플랩에 찍힌 후원 시각이 기간 밖이면 제외(sy 확정 2026-08-09).
    // 시각 해석 실패도 제외(쿠폰 소급 선례) — 구제는 수동기록 "정가 시그니처" 옵션.
    if (judgeFixedPeriod(judgeEntry, row.donateTimeText) !== "in") continue;
    const fan = row.fanId || row.fanNickname;
    if (!fan) continue;
    const sourceKey = `fixed:${fan}:${row.donateTimeText}:${amount}`;
    if (byDonation.has(sourceKey)) continue;
    byDonation.set(sourceKey, {
      sourceKey,
      fanId: row.fanId,
      fanNickname: row.fanNickname,
      donateTimeText: row.donateTimeText,
      donationType: row.donationType,
      donationAmount: amount,
      donationAmountText: row.donationAmountText,
      rawText: row.rawText,
    });
  }
  return [...byDonation.values()];
}

// 정가 후보 중 아직 없는 것만 upbo_entries 에 기록한다. 반환값은 요약 카운트.
async function recordFixedPriceEntries(
  streamer: StreamerRow,
  candidates: FixedPriceCandidate[],
  knownSourceKeys: Set<string>,
): Promise<{ matched: number; recorded: number; duplicates: number }> {
  const fresh = candidates.filter((c) => !knownSourceKeys.has(c.sourceKey));
  if (fresh.length > 0) {
    const now = new Date().toISOString();
    // 룰렛 결과 insert(applyResultsForStreamer)와 동일한 충돌 방어를 복제한다:
    // knownSourceKeys 는 select limit(10000)에 걸려 upbo_entries 가 그 이상이면
    // 이미 있는 정가 행을 fresh 로 오인할 수 있고, unique(streamer_id, source_key)
    // 위반 1건이 배치 전체를 409로 실패시켜 확프가 무한 재전송(포이즌)하게 된다.
    // on_conflict 를 명시해 PK 외 unique 제약도 ignore-duplicates 로 흡수한다.
    await supabaseFetch(`/${tableName("upbo_entries")}?on_conflict=streamer_id,source_key`, {
      method: "POST",
      headers: { prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(
        fresh.map((c) => ({
          id: crypto.randomUUID(),
          streamer_id: streamer.id,
          source_key: c.sourceKey,
          batch_id: null,
          catalog_version: null,
          status: "pending",
          fan_nickname: c.fanNickname,
          fan_id: c.fanId,
          item_name: `정가 ${c.donationAmount}개`,
          probability: 0,
          donate_time_text: c.donateTimeText,
          donation_type: c.donationType,
          donation_amount: c.donationAmount,
          donation_amount_text: c.donationAmountText,
          catalog_group_index: null,
          amount_range_label: "정가",
          roulette_index: 0,
          roulette_total: 0,
          raw_text: c.rawText,
          public_note: "",
          admin_note: "",
          raw_import_id: null,
          created_at: now,
          updated_at: now,
        })),
      ),
    });
  }
  return {
    matched: candidates.length,
    recorded: fresh.length,
    duplicates: candidates.length - fresh.length,
  };
}

// ---------- 재판정(rejudge) ----------
// 저장된 원본(raw_imports)을 "현재 확률표"로 다시 돌려, 기록됐어야 할 결과만 새로 넣는다.
// 순수 판정은 lib/rejudge.ts(collectRejudgeCandidates)가 하고, 여기서는 읽기/쓰기만 한다.
// 안전: 기존 upbo_entries 는 읽기만 한다(수정·삭제 없음). raw_imports/import_batches/
//       modifierState 는 전혀 건드리지 않는다. 새 원본을 만들지도 않는다.

// "예전 이름 = 지금 표의 이 상품" 연결표. catalog_usage 와 같은 방식으로
// audit_logs 최신 1건을 통째로 쓴다(스키마 변경 없음, 전체 교체 저장).
export async function itemAliasesForStreamer(streamerId: string): Promise<ItemAliasMap> {
  const rows = await supabaseFetch<Array<{ payload: { aliases?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.item_alias_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return cleanAliasMap(rows[0]?.payload?.aliases);
}

export async function setItemAliases(streamer: StreamerRow, aliases: ItemAliasMap): Promise<ItemAliasMap> {
  const cleaned = cleanAliasMap(aliases);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "item_alias_updated",
      actor: "sheet_admin",
      payload: { aliases: cleaned },
    }),
  });
  return cleaned;
}

async function rejudgeContextForStreamer(streamer: StreamerRow) {
  const catalog = await latestCatalog(streamer.id);
  const [catalogUsage, thresholdOverrides] = await Promise.all([
    resolveCatalogUsageForCatalog(streamer.id, catalog),
    latestThresholdOverrides(streamer.id),
  ]);
  // 사용여부 + 룰렛표별 기준확률 오버레이 적용(둘 다 없으면 원본 그대로 = 기존 판정과 동일).
  const catalogItems = applyThresholdOverrides(
    applyCatalogUsage((catalog.items as NormalizedCatalogItem[]) || [], catalogUsage),
    thresholdOverrides,
  );
  const aliases = await itemAliasesForStreamer(streamer.id);
  const [rawRows, knownSourceKeys, specialItemRules] = await Promise.all([
    // 재판정 후보는 원본 전량이 필요하다(나월 8/24~28 복구 선례) → 1,000행 max-rows 를 넘기는 페이지 순회.
    supabaseFetchAll<{ id?: string; batch_id: string | null; raw: Json; saved_at?: string | null }>(
      `/${tableName("raw_imports")}?streamer_id=eq.${streamer.id}&type=eq.results&select=id,batch_id,saved_at,raw`,
      [{ column: "saved_at", dir: "asc" }, { column: "id", dir: "asc" }],
    ),
    existingSourceKeys(streamer.id),
    specialRulesForCatalog(streamer.id, catalogItems),
  ]);
  // 저장 순서대로 하나씩 재실행한다(같은 결과가 여러 배치에 중복 캡처돼 있기 때문).
  const batches: RejudgeSourceBatch[] = rawRows.map((row) => ({
    batchId: row.batch_id ?? "",
    capture: (row.raw ?? {}) as ResultCapture,
  }));
  const { summary, candidates, unmatched } = collectRejudgeCandidates({
    batches,
    catalogItems,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    existingSourceKeys: knownSourceKeys,
    specialItemRules,
    aliases,
  });
  // 아직 못 찾은 결과를 "이름 묶음"으로 정리해 연결 화면 재료로 넘긴다.
  const aliasCandidates = buildAliasCandidates({
    results: unmatched,
    catalogItems,
    aliases,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
  }).map((group) => ({ ...group, options: group.options.slice(0, 5) }));
  // 같은 원본 줄이 한 캡처에 두 번 담겨 오면 후보가 겹친다(rejudge.ts 는 배치 안 중복을 거르지 않는다).
  // sourceKey 로 한 번만 남겨 미리보기 숫자와 넣기 숫자가 같은 기준이 되게 한다(2026-10-25 리뷰 L1).
  const seenKeys = new Set<string>();
  const uniqueCandidates = candidates.filter((c) => (seenKeys.has(c.sourceKey) ? false : (seenKeys.add(c.sourceKey), true)));
  return {
    catalog,
    summary: { ...summary, wouldRecord: uniqueCandidates.length },
    candidates: uniqueCandidates,
    aliasCandidates,
    aliases,
    knownSourceKeys,
  };
}

export async function previewRejudgeForStreamer(streamer: StreamerRow) {
  const { catalog, summary, candidates, aliasCandidates, aliases } = await rejudgeContextForStreamer(streamer);
  return {
    applied: false,
    streamerSlug: streamer.slug,
    catalogVersion: catalog.version,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    summary,
    candidates,
    aliasCandidates,
    aliases,
  };
}

export async function applyRejudgeForStreamer(
  streamer: StreamerRow,
  options: { previewKeys?: string[] } = {},
) {
  const { catalog, summary, candidates, knownSourceKeys } = await rejudgeContextForStreamer(streamer);
  const now = new Date().toISOString();
  // 넣기는 후보를 처음부터 다시 계산한다. 화면이 미리보기 키(previewKeys)를 보내면 그 안의 것만 넣어서
  // 확인창의 "n건"과 실제로 들어간 수를 같은 기준으로 센다(2026-10-25 리뷰 M1):
  //   - 미리보기 뒤 다른 경로(실시간 수집·다른 탭)가 먼저 넣은 것 → alreadyExisted
  //   - 미리보기 뒤 표·기준·사용 설정이 바뀌어 더는 넣을 대상이 아닌 것 → changedSincePreview
  //   - 미리보기에 없던 새 후보 → 넣지 않고 notInPreview 로만 알린다(다시 미리보기로 확인)
  // previewKeys 가 없으면(옛 화면) 예전처럼 지금 후보 전부를 넣는다.
  const previewSet = options.previewKeys ? new Set(options.previewKeys) : null;
  const targets = previewSet ? candidates.filter((c) => previewSet.has(c.sourceKey)) : candidates;
  let existedSincePreview = 0;
  let changedSincePreview = 0;
  if (previewSet) {
    const targetKeys = new Set(targets.map((c) => c.sourceKey));
    for (const key of previewSet) {
      if (targetKeys.has(key)) continue;
      if (knownSourceKeys.has(key)) existedSincePreview += 1;
      else changedSincePreview += 1;
    }
  }
  const notInPreview = candidates.length - targets.length;
  // 실제로 들어간 줄만 센다(2026-10-25 R7). 후보 계산과 INSERT 사이에 같은 키가 먼저 들어가면
  // ignore-duplicates 가 조용히 건너뛰는데, 예전엔 후보 수를 "넣었어요"로 보여 줬다.
  // ON CONFLICT DO NOTHING + RETURNING 은 실제 삽입 행만 돌려준다(lib/donationEvents.ts 선례).
  const insertedKeys: string[] = [];
  if (targets.length > 0) {
    // source_key 는 원본 그대로 쓴다 → unique(streamer_id, source_key)가 중복을 막아
    // 두 번 눌러도 같은 결과가 두 번 들어가지 않는다(멱등).
    // batch_id 는 null(수동기록·정가기록 선례) — 새 수집 배치를 만들지 않기 위해서다.
    // 청크는 운영 max-rows(1,000) 이하로 둔다 — return=representation 응답이 잘리면 "실제로 들어간 수"가 줄어 보인다.
    for (let i = 0; i < targets.length; i += 500) {
      const chunk = targets.slice(i, i + 500);
      const inserted = await supabaseFetch<Array<{ source_key: string }> | null>(
        `/${tableName("upbo_entries")}?on_conflict=streamer_id,source_key&select=source_key`,
        {
          method: "POST",
          headers: { prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify(
            chunk.map((candidate) => ({
              id: crypto.randomUUID(),
              streamer_id: streamer.id,
              source_key: candidate.sourceKey,
              batch_id: null,
              catalog_version: catalog.version,
              status: "pending",
              fan_nickname: candidate.fanNickname,
              fan_id: candidate.fanId,
              item_name: candidate.itemName,
              probability: candidate.probability,
              donate_time_text: candidate.donateTimeText,
              donation_type: candidate.donationType,
              donation_amount: candidate.donationAmount,
              donation_amount_text: candidate.donationAmountText,
              catalog_group_index: candidate.catalogGroupIndex,
              amount_range_label: candidate.amountRangeLabel,
              roulette_index: candidate.rouletteIndex,
              roulette_total: candidate.rouletteTotal,
              raw_text: candidate.rawText,
              public_note: "",
              // 두배권 미적용이라 effectiveCount 는 항상 1 → admin_note 는 비운다(자동수집분과 동일 규칙).
              admin_note: "",
              raw_import_id: null,
              created_at: now,
              updated_at: now,
            })),
          ),
        },
      );
      for (const row of inserted ?? []) if (row?.source_key) insertedKeys.push(row.source_key);
    }
  }
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "rejudge_applied",
      actor: "sheet_admin",
      payload: {
        catalogVersion: catalog.version,
        thresholdPercent: Number(streamer.threshold_percent ?? 2),
        summary,
        // 화면 응답의 requested(=미리보기 수)와 헷갈리지 않게: previewed=확인창 수, targets=실제로 넣으려 한 수.
        previewed: previewSet ? previewSet.size : null,
        targets: targets.length,
        inserted: insertedKeys.length,
        alreadyExisted: existedSincePreview + (targets.length - insertedKeys.length),
        changedSincePreview,
        notInPreview: previewSet ? notInPreview : 0,
        // 실제로 들어간 키만 남긴다(예전엔 후보 키). 읽는 곳 없음 — 감사·되짚기용.
        sourceKeys: insertedKeys.slice(0, 1000),
      },
    }),
  });
  return {
    applied: true,
    streamerSlug: streamer.slug,
    catalogVersion: catalog.version,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    recorded: insertedKeys.length, // 실제로 들어간 수
    requested: previewSet ? previewSet.size : targets.length, // 확인창에서 넣겠다고 한 수(미리보기 기준)
    alreadyExisted: existedSincePreview + (targets.length - insertedKeys.length),
    changedSincePreview,
    notInPreview: previewSet ? notInPreview : 0,
    summary,
    candidates: targets,
  };
}

// ---------- 시범 기능 스위치(스트리머별, 1단계 묶음 3~5) ----------
// audit_logs 최신 1건(전체 값을 한 줄로 다시 적는다). 팬 페이지 오버레이 목록·공개 /state 에는 넣지 않는다.
export async function featureFlagsForStreamer(streamerId: string): Promise<UpboFeatureFlags> {
  const rows = await supabaseFetch<Array<{ payload: unknown }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${FEATURE_FLAGS_ACTION}&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeFeatureFlags(rows[0]?.payload);
}

export async function setFeatureFlags(streamer: StreamerRow, patch: unknown): Promise<UpboFeatureFlags> {
  const next = mergeFeatureFlags(await featureFlagsForStreamer(streamer.id), patch);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({ streamer_id: streamer.id, action: FEATURE_FLAGS_ACTION, actor: "operator", payload: next }),
  });
  return next;
}

// ---------- 후원 시점 근사 다시판정 미리보기(1단계 묶음 3, 쓰기 0) ----------
// 순수 판정은 lib/rejudge.ts(collectDonationTimeCandidates)·lib/judgeInputsAt.ts 가 하고, 여기서는 재료를 한 번에 읽기만 한다.
// 재료는 전부 페이지 순회로 전량 읽는다(운영 max-rows 1,000 — special_item_rule 1,000행 잘림(F17)도 여기선 없다).
// 응답은 🟢·🟡·오기록 의심 행만 보내고 나머지는 개수로만 보낸다. 쪽(2,000행 ≈ 1MB)으로 나눠 Vercel 응답 4.5MB 상한 안에 두되,
// 쪽이 작으면 "더 보기"마다 원본 전량을 다시 읽게 되므로(전송량) 한 번에 넉넉히 보내고 화면이 나눠 보여 준다.
const DONATION_TIME_PAGE_SIZE = 2000;
const USAGE_ENGINE: UsageEngine = { computeEffectiveOverrides, applyCatalogUsage };

// DB 시각 글자(PostgREST timestamptz, 소수 6자리까지) → 마이크로초. ms 로 자르면 같은 ms 안의 앞뒤가 뒤섞인다.
function timestampMicros(text: string): number | null {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/.exec(text.trim());
  if (!m) {
    const ms = Date.parse(text);
    return Number.isFinite(ms) ? ms * 1000 : null;
  }
  const base = Date.parse(`${m[1]}${m[3] ?? "Z"}`);
  if (!Number.isFinite(base)) return null;
  return base * 1000 + Number(`${m[2] ?? ""}000000`.slice(0, 6));
}

// rawUntil: 첫 쪽에서 본 원본 마지막 저장 시각. 다음 쪽은 그때까지의 원본만 다시 판정해 방송 중 새 원본이 쌓여도
// 쪽끼리 같은 행 목록·같은 지문이 된다(없으면 지금까지 전부).
async function donationTimeRejudgeContext(streamer: StreamerRow, options: { rawUntil?: string | null } = {}) {
  const sid = streamer.id;
  const rawUntilFilter = options.rawUntil ? `&saved_at=lte.${encodeURIComponent(options.rawUntil)}` : "";
  const [catalogRows, auditRows, batchRows, entryRows, cancelRows, rawRows, aliases, policyRows, couponMap] = await Promise.all([
    supabaseFetchAll<{ id: string; version: number; captured_at: string | null; created_at: string | null; groups: Json }>(
      `/${tableName("catalogs")}?streamer_id=eq.${sid}&select=id,version,captured_at,created_at,groups`,
      [{ column: "version", dir: "asc" }, { column: "id", dir: "asc" }],
    ),
    supabaseFetchAll<{ id: string; action: string; payload: Json; created_at: string }>(
      `/${tableName("audit_logs")}?streamer_id=eq.${sid}&action=in.(${DONATION_TIME_AUDIT_ACTIONS.join(",")})&select=id,action,payload,created_at`,
      PAGE_CREATED_ASC,
    ),
    supabaseFetchAll<{ id: string; applied_at: string; threshold_percent: number }>(
      `/${tableName("import_batches")}?streamer_id=eq.${sid}&select=id,applied_at,threshold_percent`,
      [{ column: "applied_at", dir: "asc" }, { column: "id", dir: "asc" }],
    ),
    supabaseFetchAll<UpboEntryRow>(
      `/${tableName("upbo_entries")}?streamer_id=eq.${sid}&select=id,source_key,status,item_name,fan_id,fan_nickname,donate_time_text,admin_note,created_at`,
      PAGE_CREATED_ASC,
    ),
    // 수동기록 겹침은 취소를 반영한 남은 개수로 본다(쿠폰 소급과 같은 읽기·규칙).
    supabaseFetchAll<{ id: string; upbo_entry_id: string; event_type: string; quantity_delta?: number | null; after_json?: unknown; created_at?: string }>(
      `/${tableName("upbo_item_events")}?streamer_id=eq.${sid}&event_type=in.(cancel,void,admin_adjustment)&select=id,upbo_entry_id,event_type,quantity_delta,after_json,created_at`,
      PAGE_CREATED_ASC,
    ),
    supabaseFetchAll<{ id?: string; batch_id: string | null; raw: Json; saved_at?: string | null }>(
      `/${tableName("raw_imports")}?streamer_id=eq.${sid}&type=eq.results${rawUntilFilter}&select=id,batch_id,saved_at,raw`,
      [{ column: "saved_at", dir: "asc" }, { column: "id", dir: "asc" }],
    ),
    itemAliasesForStreamer(sid),
    missingCandidatePolicyRows(sid),
    // 쿠폰 연결 상품(넣기 화면의 "쿠폰 반영" 안내용 — 판정·지문과 무관).
    couponSourceMapForStreamer(sid),
  ]);
  const currentThreshold = Number(streamer.threshold_percent ?? 2);
  const rawUntil = options.rawUntil ?? rawRows.reduce<string | null>((max, row) => (row.saved_at && (!max || row.saved_at > max) ? row.saved_at : max), null);
  // 원본 기준 시각(rawUntil) 뒤에 반영된 배치는 판정 재료(기준% 이력)와 지문에서 똑같이 뺀다 — 미리보기 뒤 실시간 수집 배치가
  // 하나 생겼다고 넣기가 409 가 되지 않게(관문 2 리뷰). 한 수집은 배치를 먼저 쓰고 원본을 저장하므로(applyResultsForStreamer),
  // rawUntil 안의 원본이 속한 배치는 남는다. 첫 쪽(rawUntil 없음)도 같은 기준(원본 마지막 저장 시각)으로 거른다.
  const untilMicros = rawUntil ? timestampMicros(rawUntil) : null;
  const judgeBatches =
    untilMicros === null
      ? batchRows
      : batchRows.filter((batch) => {
          const at = timestampMicros(String(batch.applied_at ?? ""));
          return at === null || at <= untilMicros;
        });
  const history = buildJudgeHistory({
    catalogs: catalogRows,
    audits: auditRows,
    batches: judgeBatches,
    currentThresholdPercent: currentThreshold,
  });
  const cancelled = cancelledQuantityByEntry(
    cancelRows.map((ev) => {
      const after = ev.after_json && typeof ev.after_json === "object" ? (ev.after_json as Record<string, unknown>) : null;
      const rid = after?.revertOfEventId;
      return {
        id: ev.id,
        upboEntryId: ev.upbo_entry_id,
        eventType: ev.event_type,
        quantityDelta: ev.quantity_delta ?? null,
        revertOfEventId: typeof rid === "string" ? rid : null,
      };
    }),
  );
  const manualEntries: ManualOverlapEntry[] = applyCancelledQuantity(
    entryRows
      // 숨김(hidden) 수동기록도 "이미 처리한 것"이라 겹침 대상이다. 취소 상태만 뺀다.
      .filter((row) => row.source_key.startsWith("manual:") && row.status !== "cancelled")
      .map((row) => {
        const e = mapEntry(row, "");
        return {
          entryId: row.id,
          effectiveCount: e.effectiveCount,
          fanId: e.fanId,
          fanNickname: e.fanNickname,
          itemName: e.itemName,
          donateTimeText: e.donateTimeText,
          createdAt: row.created_at ?? null,
        };
      }),
    cancelled,
  ).map((m) => ({
    id: m.entryId,
    fanId: m.fanId,
    fanNickname: m.fanNickname,
    itemName: m.itemName,
    donateTimeText: m.donateTimeText,
    remaining: Number(m.effectiveCount ?? 1),
    createdAt: m.createdAt,
  }));
  const fanCatalogs = history.catalogs.map((c) => ({ version: c.version, groups: c.groups }));
  const existingKeys = new Set(entryRows.map((row) => row.source_key));
  const collected = collectDonationTimeCandidates({
    batches: rawRows.map((row) => ({
      batchId: row.batch_id ?? "",
      capture: (row.raw ?? {}) as ResultCapture,
      savedAt: row.saved_at ?? null,
      rawImportId: row.id ?? null,
    })),
    history,
    engine: USAGE_ENGINE,
    existingSourceKeys: existingKeys,
    manualEntries,
    aliases,
    fanCatalogs,
    fanUsageByVersion: fanUsageByVersionLikeState(history, USAGE_ENGINE),
    outsidePolicies: foldMissingCandidatePolicies(policyRows),
  });
  const aliasCandidates = buildAliasCandidates({
    results: collected.aliasUnmatched,
    catalogItems: collected.nowItems,
    aliases,
    thresholdPercent: currentThreshold,
  }).map((group) => ({ ...group, options: group.options.slice(0, 5) }));
  return {
    ...collected,
    aliases,
    aliasCandidates,
    latestVersion: history.catalogs.at(-1)?.version ?? null,
    thresholdPercent: currentThreshold,
    rawUntil,
    existingSourceKeys: existingKeys,
    couponNames: couponExcludedNameSet(couponMap),
    // 수동기록(G11)·원본 묶음(G10·새 결과)도 지문에 넣는다 — 미리보기 뒤 생긴 겹침·새 원본을 묶음 4 넣기가 409 로 막게.
    inputFingerprint: judgeInputFingerprint(history, {
      aliases,
      // 겹침 판정(G11)에 쓰는 값 전부 — 같은 수동기록의 상품명·날짜만 고쳐도 지문이 바뀌게.
      manual: manualEntries
        .map((m) => [m.id, m.remaining, m.fanId, m.fanNickname, m.itemName, m.donateTimeText, m.createdAt ?? ""].join("|"))
        .sort(),
      raw: [rawRows.length, rawUntil],
    }),
  };
}

// "이 종류 앞으로 제외" 저장 이력(시각순). 공개 /state·페이지 로드 오버레이에는 넣지 않는다 — 다시판정 미리보기·의심 수만 읽는다.
async function missingCandidatePolicyRows(streamerId: string, init: RequestInit = {}): Promise<Array<{ payload: unknown }>> {
  // 최신 1,000건을 받아 시각순으로 뒤집는다(오름차순 limit 이면 1,000건이 넘을 때 최신 결정이 잘린다).
  const rows = await supabaseFetch<Array<{ payload: unknown }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${MISSING_CANDIDATE_POLICY_ACTION}&select=payload&order=created_at.desc&limit=1000`,
    init,
  );
  return rows.reverse();
}

function badRequest(message: string): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 400;
  return error;
}

// 표 밖(🟠) 종류의 제외·제외 취소. 기록은 만들지 않고 audit 한 줄만 남긴다(스키마 0).
export async function setMissingCandidatePolicy(
  streamer: StreamerRow,
  input: { amount: unknown; itemName: unknown; decision: unknown },
): Promise<{ key: string; decision: "exclude" | "include" }> {
  const decision = input.decision === "exclude" || input.decision === "include" ? input.decision : null;
  if (!decision) throw badRequest('decision must be "exclude" or "include"');
  const itemName = typeof input.itemName === "string" ? cleanText(input.itemName) : "";
  if (!itemName || itemName.length > 200) throw badRequest("itemName must be 1 to 200 characters");
  const amount = input.amount === null || input.amount === undefined ? null : Number(input.amount);
  if (amount !== null && (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000_000)) {
    throw badRequest("amount must be a non-negative integer or null");
  }
  const key = missingKindKey(amount, normalizeName(itemName));
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: MISSING_CANDIDATE_POLICY_ACTION,
      actor: "sheet_admin",
      payload: { key, amount, itemName, decision },
    }),
  });
  return { key, decision };
}

// 미리보기의 미처리 수를 남긴다. 머리 표시가 "미처리 + 이 뒤 새 의심 수"를 계산하는 기준점이다.
// 사람이 미리보기를 누를 때만(첫 쪽) 쓰이고, 실패해도 미리보기는 그대로 돌아간다.
async function recordMissingPreviewSnapshot(streamerId: string, remaining: number, at: string): Promise<void> {
  try {
    await supabaseFetch(`/${tableName("audit_logs")}`, {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({ streamer_id: streamerId, action: MISSING_PREVIEW_SNAPSHOT_ACTION, actor: "system", payload: { remaining, at } }),
    });
  } catch (error) {
    console.warn("[missing-preview-snapshot] 저장 실패", error instanceof Error ? error.message : error);
  }
}

// 관리자 머리 표시: 마지막 미리보기의 미처리 수 + 그 뒤 배치의 의심 수 합. 원본은 읽지 않는다.
// 룰렛 범위 초기화가 스냅샷보다 뒤면 그 스냅샷은 지워진 원본을 센 것이라 버린다.
export async function missingSuspectHeadline(streamer: StreamerRow) {
  const events = await supabaseFetch<Array<{ action: string; payload: unknown; created_at: string }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=in.(${MISSING_PREVIEW_SNAPSHOT_ACTION},data_reset)&select=action,payload,created_at&order=created_at.desc&limit=20`,
  );
  const objectOf = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
  const latest = events.find(
    (event) => event.action === MISSING_PREVIEW_SNAPSHOT_ACTION || objectOf(objectOf(event.payload).scope).roulette === true,
  );
  const snapshot = latest?.action === MISSING_PREVIEW_SNAPSHOT_ACTION ? latest : null;
  const snapshotAt = snapshot ? objectOf(snapshot.payload).at : null;
  const baseline = typeof snapshotAt === "string" ? snapshotAt : (latest?.created_at ?? null);
  const since = baseline ? `&applied_at=gt.${encodeURIComponent(baseline)}` : "";
  const batches = await supabaseFetch<Array<{ summary: unknown }>>(
    `/${tableName("import_batches")}?streamer_id=eq.${streamer.id}${since}&select=summary&order=applied_at.desc&limit=1000`,
  );
  return {
    remaining: snapshot ? Math.max(0, Math.floor(Number(objectOf(snapshot.payload).remaining ?? 0)) || 0) : 0,
    newSince: sumSuspectCounts(batches),
    previewedAt: snapshot?.created_at ?? null,
    numberHidden: Number(streamer.threshold_percent ?? 2) >= SUSPECT_NUMBER_MAX_THRESHOLD,
  };
}

// 수집 반영 때 배치에 남길 의심 수. 어떤 실패도 수집을 막지 않는다(실패하면 숫자만 안 남긴다).
async function suspectCountForApply(
  streamerId: string,
  decisions: ReconcileDecision[],
  catalogItems: NormalizedCatalogItem[],
  thresholdPercent: number,
  thresholdOverrides: ThresholdOverrides,
): Promise<number | undefined> {
  try {
    // 수집 경로라 짧게 끊는다(늦어지면 숫자만 안 남기고 그대로 진행).
    const signal = AbortSignal.timeout(1000);
    const [usageRows, policyRows] = await Promise.all([
      supabaseFetch<Array<{ created_at: string }>>(
        `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.catalog_usage_updated&select=created_at&order=created_at.desc&limit=1`,
        { signal },
      ),
      missingCandidatePolicyRows(streamerId, { signal }),
    ]);
    const savedMs = usageRows[0] ? Date.parse(usageRows[0].created_at) : NaN;
    return countSuspects({
      decisions,
      catalogItems,
      thresholdPercent,
      thresholdOverrides,
      lastUsageSavedMs: Number.isFinite(savedMs) ? savedMs : null,
      policies: foldMissingCandidatePolicies(policyRows),
    });
  } catch (error) {
    console.warn("[suspect-count] 계산 실패", error instanceof Error ? error.message : error);
    return undefined;
  }
}

export async function previewDonationTimeRejudgeForStreamer(
  streamer: StreamerRow,
  options: { page?: number; rawUntil?: string | null } = {},
) {
  // 원본을 읽기 전 시각 — 읽는 사이 들어온 배치의 의심 수가 스냅샷과 "그 뒤" 어느 쪽에서도 빠지지 않게.
  const previewStartedAt = new Date().toISOString();
  const ctx = await donationTimeRejudgeContext(streamer, { rawUntil: options.rawUntil });
  const totalRows = ctx.rows.length;
  const pageCount = Math.max(1, Math.ceil(totalRows / DONATION_TIME_PAGE_SIZE));
  const requested = Math.floor(Number(options.page ?? 0));
  const page = Number.isFinite(requested) ? Math.min(Math.max(0, requested), pageCount - 1) : 0;
  // 첫 쪽을 직접 요청했을 때만 기록한다(쪽 번호가 넘쳐 0으로 접힌 "다음 쪽" 요청은 쓰지 않는다).
  if (requested === 0) {
    await recordMissingPreviewSnapshot(streamer.id, ctx.summary.d + ctx.summary.outside.rows - ctx.summary.outside.manualOverlap, previewStartedAt);
  }
  return {
    applied: false,
    mode: "donation_time" as const,
    streamerSlug: streamer.slug,
    latestVersion: ctx.latestVersion,
    thresholdPercent: ctx.thresholdPercent,
    summary: ctx.summary,
    // 넣을 상품이 쿠폰에 연결돼 있으면 표시만 한다(넣어도 쿠폰은 자동으로 안 쌓인다 — 화면이 안내).
    rows: ctx.rows
      .slice(page * DONATION_TIME_PAGE_SIZE, (page + 1) * DONATION_TIME_PAGE_SIZE)
      .map((row) => (row.kind === "new" && ctx.couponNames.has(normalizeName(row.judged.storeItemName)) ? { ...row, couponLinked: true } : row)),
    page,
    pageSize: DONATION_TIME_PAGE_SIZE,
    pageCount,
    totalRows,
    inputFingerprint: ctx.inputFingerprint,
    // 넣기 계획 지문(관문 2): 넣기 요청이 이 값을 보내고, 서버는 같은 원본 범위로 다시 계산한 값과 다르면 409 로 막는다.
    planFingerprint: approxPlanFingerprint(ctx.inputFingerprint),
    // 행 목록 자체의 지문(분류 순서 그대로). 화면은 쪽을 이어 붙이기 전에 이것이 첫 쪽과 같은지 본다 — 쪽 사이에
    // 목록 앞쪽 결과가 기록되거나 분류가 바뀌어 순서가 밀리면(행 건너뜀) 처음부터 다시 부른다.
    rowsToken: crypto
      .createHash("sha1")
      .update(ctx.rows.map((row) => `${row.sourceKey}:${row.kind}:${row.cls}`).join("\n"))
      .digest("hex")
      .slice(0, 16),
    rawUntil: ctx.rawUntil,
    // 이름 연결 재료는 첫 쪽에만 싣는다(다음 쪽 요청마다 같은 걸 또 보내지 않게).
    aliasCandidates: page === 0 ? ctx.aliasCandidates : [],
    aliases: page === 0 ? ctx.aliases : {},
    // 표 밖 종류 묶음은 첫 쪽에만 싣는다(다음 쪽은 줄만 이어 붙인다).
    outsideKinds: page === 0 ? ctx.outsideKinds : [],
    excludedKinds: page === 0 ? ctx.excludedKinds : [],
  };
}

// ---------- 후원 시점 근사 다시판정 — 눌러 넣기·void 되돌리기(관문 2, PHASE1-DESIGN §6) ----------
// 넣기는 미리보기와 같은 원본 범위(rawUntil)로 다시 계산해, 계획 지문이 같고 사람이 화면에서 본 줄(seenThrough 이하)의
// 🟢·🟡 만 넣는다. 부수 쓰기 0(DESIGN-v0.2 §9): 정가·쿠폰 적립·두배권 상태(modifier_state·처리 키)·raw_imports 는 건드리지 않는다.
// 라우트가 시트 관리자 인증 + 마스터키 세션 + 시범 스위치를 먼저 확인한다(이 함수들은 확인하지 않는다).
const APPROX_INSERT_CHUNK = 500; // 운영 max-rows(1,000) 이하 — return=representation 응답이 잘리면 실제 삽입 수가 줄어 보인다
const APPROX_VOID_REASON = "다시판정(후원 그때 표) 넣기 되돌리기"; // item_events 사유는 공개 /state 로 나간다 — 사람이 적은 이유는 audit 에만

export function approxPlanFingerprint(inputFingerprint: string): string {
  return crypto
    .createHash("sha1")
    .update(`rejudge-approx-plan:v${APPROX_PLAN_VERSION}:${inputFingerprint}`)
    .digest("hex")
    .slice(0, 16);
}

function httpStatusError(message: string, status: number): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = status;
  return error;
}

// 넣을 기록 한 줄: 실시간 기록과 같은 모양(buildUpboEntry)에 (판정 버전, 그 버전의 칸·라벨, 그 표의 확률) 한 세트.
// ×1 고정 — admin_note 에 배수·수량 키를 넣지 않으므로 화면 수량은 1(×N 은 미리보기 이유로만 보인다).
function approxEntryRow(
  streamer: StreamerRow,
  row: DonationTimeRow,
  source: ApproxInsertSource,
  adminNote: string,
  now: string,
) {
  const entry = buildUpboEntry({
    decision: source.decision,
    streamerSlug: streamer.slug,
    batchId: "",
    catalogVersion: row.judged.version,
    now,
  });
  // 미리보기 행과 판정 결정이 같은 칸을 가리키는지(같은 계산에서 나온 값 — 어긋나면 쓰지 않고 멈춘다).
  if (
    !entry ||
    entry.sourceKey !== row.sourceKey ||
    entry.catalogGroupIndex !== row.judged.groupIndex ||
    entry.amountRangeLabel !== row.judged.amountRangeLabel ||
    entry.itemName !== row.judged.storeItemName
  ) {
    throw httpStatusError("넣을 기록을 만들지 못했어요. 다시 미리보기 해 주세요.", 500);
  }
  return {
    id: crypto.randomUUID(),
    streamer_id: streamer.id,
    source_key: entry.sourceKey,
    batch_id: null,
    catalog_version: row.judged.version,
    status: "pending",
    fan_nickname: entry.fanNickname,
    fan_id: entry.fanId,
    item_name: entry.itemName,
    probability: entry.probability,
    donate_time_text: entry.donateTimeText,
    donation_type: entry.donationType,
    donation_amount: entry.donationAmount,
    donation_amount_text: entry.donationAmountText,
    catalog_group_index: entry.catalogGroupIndex,
    amount_range_label: entry.amountRangeLabel,
    roulette_index: entry.rouletteIndex,
    roulette_total: entry.rouletteTotal,
    raw_text: entry.rawText,
    public_note: "",
    admin_note: adminNote,
    raw_import_id: source.rawImportId,
    // 실행 시각 공통(후원 시각으로 꾸미지 않는다 — 후원 시각은 donate_time_text 에 원문 그대로).
    created_at: now,
    updated_at: now,
  };
}

export type ApproxApplyInput = {
  fingerprint: string;
  rawUntil: string;
  seenThrough: ApproxCursor;
  sourceKeys: string[];
};

export async function applyApproxRejudgeForStreamer(streamer: StreamerRow, input: ApproxApplyInput) {
  const ctx = await donationTimeRejudgeContext(streamer, { rawUntil: input.rawUntil });
  if (approxPlanFingerprint(ctx.inputFingerprint) !== input.fingerprint) {
    throw httpStatusError("판정 기준이 바뀌었어요. 다시 미리보기 해 주세요.", 409);
  }
  // 화면이 마지막으로 그렸다는 줄(seenThrough)은 다시 계산한 목록에 실제로 있는 줄이어야 하고, 그 줄의 위치 표지와 같아야 한다.
  // (키·분류·시각을 지어내 못 본 줄까지 허용 범위를 넓히는 요청을 막는다. 그 줄이 그사이 기록돼 목록에서 빠져도 409 → 다시 미리보기.)
  const seenRow = ctx.rows.find((row) => row.sourceKey === input.seenThrough.k);
  if (!seenRow || compareApproxCursor(approxCursorOf(seenRow), input.seenThrough) !== 0) {
    throw httpStatusError("화면 목록이 지금 판정과 달라요. 다시 미리보기 해 주세요.", 409);
  }
  // 넣을 수 있는 줄 = 다시 계산한 목록의 🟢·🟡 중 화면이 마지막으로 그린 줄(seenThrough) 이하.
  // 쪽 번호가 아니라 줄 위치 표지로 자른다 — 미리보기 뒤 앞쪽 결과가 기록돼 목록에서 빠져도 남은 줄의 표지는 그대로라,
  // 사람이 못 본 뒤쪽 줄이 앞으로 밀려 들어오지 않는다(쪽 번호로 자르면 밀려 들어온다).
  const allowed = new Map<string, DonationTimeRow>();
  for (const row of ctx.rows) {
    if (isInsertableApproxRow(row) && compareApproxCursor(approxCursorOf(row), input.seenThrough) <= 0) {
      allowed.set(row.sourceKey, row);
    }
  }
  const requestedKeys = [...new Set(input.sourceKeys)];
  const targets: DonationTimeRow[] = [];
  let notAllowed = 0;
  for (const key of requestedKeys) {
    const row = allowed.get(key);
    if (row) targets.push(row);
    // 미리보기 뒤 실시간 수집·다른 넣기가 먼저 기록한 결과 — 쓰지 않고 "이미 있었어요"로 센다.
    else if (!(ctx.existingSourceKeys.has(key) && ctx.resultKeys.has(key))) notAllowed += 1;
  }
  if (notAllowed > 0) {
    throw httpStatusError(
      `고른 줄 중 ${notAllowed}건은 넣을 수 있는 목록(화면에서 본 🟢·🟡)에 없어요. 다시 미리보기 해 주세요.`,
      400,
    );
  }
  targets.sort((x, y) => compareApproxCursor(approxCursorOf(x), approxCursorOf(y)));
  const runId = crypto.randomUUID();
  const now = new Date().toISOString();
  const adminNote = approxOriginNote({ runId, at: now });
  // 쓰기 전에 전부 만들어 본다(한 줄이라도 못 만들면 아무것도 안 쓴다).
  const rows = targets.map((row) => {
    const source = ctx.newDecisions.get(row.sourceKey);
    if (!source) throw httpStatusError("넣을 기록을 만들지 못했어요. 다시 미리보기 해 주세요.", 500);
    return approxEntryRow(streamer, row, source, adminNote, now);
  });
  // 1) 계획 장부를 넣기 전에 먼저 쓴다: runId + 넣을 기록 id 전부(결과 키는 계정 ID 를 담고 있어 안 넣는다).
  //    한 줄이라도 못 쓰면 아무것도 넣지 않는다 — "들어갔는데 장부가 없어 되돌리기에서 안 보이는" 기록이 생기지 않게.
  //    id 는 우리가 정한 값이라, 중복으로 안 들어간 줄의 id 는 실제 기록에 없다(목록·되돌리기는 실제로 있는 기록만 센다).
  try {
    for (let i = 0, chunk = 0; i < rows.length; i += APPROX_INSERT_CHUNK, chunk += 1) {
      await supabaseFetch(`/${tableName("audit_logs")}`, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({
          streamer_id: streamer.id,
          action: REJUDGE_APPROX_PLANNED_ACTION,
          actor: "operator",
          payload: {
            runId,
            chunk,
            at: now,
            v: APPROX_PLAN_VERSION,
            entryIds: rows.slice(i, i + APPROX_INSERT_CHUNK).map((row) => row.id),
          },
        }),
      });
    }
  } catch {
    throw httpStatusError("넣기 장부를 쓰지 못해 아무것도 넣지 않았어요. 잠시 뒤 다시 해 주세요.", 503);
  }
  // 2) 넣기(500개씩). 중간에 멈춰도 이미 들어간 묶음은 같은 runId 계획 장부 + admin_note 로 목록·되돌리기에 잡힌다.
  const storeNameByKey = new Map(targets.map((row) => [row.sourceKey, row.judged.storeItemName]));
  const insertedEntryIds: string[] = [];
  let couponLinked = 0;
  for (let i = 0; i < rows.length; i += APPROX_INSERT_CHUNK) {
    let inserted: Array<{ id: string; source_key: string }> | null;
    try {
      inserted = await supabaseFetch<Array<{ id: string; source_key: string }> | null>(
        `/${tableName("upbo_entries")}?on_conflict=streamer_id,source_key&select=id,source_key`,
        {
          method: "POST",
          headers: { prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify(rows.slice(i, i + APPROX_INSERT_CHUNK)),
        },
      );
    } catch {
      throw httpStatusError(
        `넣는 중에 멈췄어요(확인된 것 ${insertedEntryIds.length}건). 일부가 들어갔을 수 있어요 — "넣기 실행 기록"에서 확인·되돌리기 할 수 있어요.`,
        502,
      );
    }
    // 응답으로 받은 행만 "들어감"으로 센다(ON CONFLICT DO NOTHING + RETURNING = 실제 삽입 행만).
    for (const row of inserted ?? []) {
      if (typeof row?.id !== "string" || typeof row?.source_key !== "string") continue;
      insertedEntryIds.push(row.id);
      if (ctx.couponNames.has(normalizeName(storeNameByKey.get(row.source_key) ?? ""))) couponLinked += 1;
    }
  }
  return {
    runId,
    requested: requestedKeys.length,
    inserted: insertedEntryIds.length,
    alreadyExisted: requestedKeys.length - insertedEntryIds.length,
    insertedEntryIds,
    // 넣은 줄 중 쿠폰 연결 상품 수 — 자동 적립은 안 한다(쿠폰 "지난 당첨 가져오기"로 반영, D9).
    couponLinked,
    at: now,
  };
}

type ApproxPlanRow = { id: string; created_at: string; run_id: string | null; ids: unknown };

function planEntryIds(rows: ApproxPlanRow[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row.run_id || !UUID_RE.test(row.run_id) || !Array.isArray(row.ids)) continue;
    const ids = out.get(row.run_id) ?? new Set<string>();
    for (const id of row.ids) if (typeof id === "string" && UUID_RE.test(id)) ids.add(id);
    out.set(row.run_id, ids);
  }
  return out;
}

// 이 스트리머의 넣기 실행 목록 전부(최근 것부터, 계획 장부 기준). 넣은 수·되돌린 수는 실제로 있는 기록·void 이벤트로 센다.
// 실제로 들어간 기록이 하나도 없는 실행(장부만 쓰고 멈춤·전부 이미 있음)은 되돌릴 게 없어 뺀다. 결과 키는 내보내지 않는다.
export async function approxRejudgeRuns(streamer: StreamerRow) {
  const [plans, approxEntries, voids] = await Promise.all([
    supabaseFetchAll<ApproxPlanRow>(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=eq.${REJUDGE_APPROX_PLANNED_ACTION}&select=id,created_at,run_id:payload->>runId,ids:payload->entryIds`,
      PAGE_CREATED_ASC,
    ),
    supabaseFetchAll<{ id: string; created_at: string; admin_note: string | null }>(
      `/${tableName("upbo_entries")}?streamer_id=eq.${streamer.id}&admin_note=like.*${APPROX_ORIGIN_KIND}*&select=id,created_at,admin_note`,
      PAGE_CREATED_ASC,
    ),
    supabaseFetchAll<{ id: string; created_at: string; upbo_entry_id: string; run_id: string | null }>(
      `/${tableName("upbo_item_events")}?streamer_id=eq.${streamer.id}&event_type=eq.void&after_json->>rollbackRunId=not.is.null&select=id,created_at,upbo_entry_id,run_id:after_json->>rollbackRunId`,
      PAGE_CREATED_ASC,
    ),
  ]);
  const planned = planEntryIds(plans);
  const firstAt = new Map<string, string>();
  for (const row of plans) {
    if (!row.run_id || !planned.has(row.run_id)) continue;
    const at = firstAt.get(row.run_id);
    if (!at || row.created_at < at) firstAt.set(row.run_id, row.created_at);
  }
  const insertedByRun = new Map<string, Set<string>>();
  for (const entry of approxEntries) {
    const runId = approxOriginOf(entry.admin_note)?.runId;
    if (!runId || !planned.get(runId)?.has(entry.id)) continue;
    const set = insertedByRun.get(runId) ?? new Set<string>();
    set.add(entry.id);
    insertedByRun.set(runId, set);
  }
  const runs: Array<{ runId: string; appliedAt: string; inserted: number; revertedAt: string | null; voided: number }> = [];
  for (const [runId, inserted] of insertedByRun) {
    const voidedIds = new Set<string>();
    let revertedAt: string | null = null;
    for (const ev of voids) {
      if (ev.run_id !== runId || !inserted.has(ev.upbo_entry_id)) continue;
      voidedIds.add(ev.upbo_entry_id);
      if (!revertedAt || ev.created_at > revertedAt) revertedAt = ev.created_at;
    }
    runs.push({ runId, appliedAt: firstAt.get(runId) ?? "", inserted: inserted.size, revertedAt, voided: voidedIds.size });
  }
  return runs.sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
}

function couponItemKeysByName(sourceMap: CouponSourceMap[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const entry of sourceMap) {
    for (const source of entry.sources) {
      const name = normalizeName(source.itemName);
      if (!name) continue;
      const keys = out.get(name) ?? [];
      if (!keys.includes(entry.itemKey)) keys.push(entry.itemKey);
      out.set(name, keys);
    }
  }
  return out;
}

// 되돌리기 재료: 대상 = 계획 장부(rejudge_approx_planned) id ∩ 실제로 있는 기록 ∩ admin_note runId.
// 막힘 판정 재료는 팬 페이지와 같은 읽기(getStreamerState — 배송관리와 같은 기록·이벤트·처리 수량)에 배송 배정·쿠폰 적립 메모만 더한다.
// 사람이 누를 때만 읽는다.
async function approxRevertContext(streamer: StreamerRow, runId: string) {
  if (!UUID_RE.test(runId)) throw badRequest("runId must be a uuid");
  const [state, planRows, assignments, accrual, sourceMap] = await Promise.all([
    getStreamerState(streamer.slug),
    supabaseFetchAll<ApproxPlanRow>(
      `/${tableName("audit_logs")}?streamer_id=eq.${streamer.id}&action=eq.${REJUDGE_APPROX_PLANNED_ACTION}&payload->>runId=eq.${runId}&select=id,created_at,run_id:payload->>runId,ids:payload->entryIds`,
      PAGE_CREATED_ASC,
    ),
    getDeliveryAssignments(streamer.id),
    autoAccrualIndex(streamer.id),
    couponSourceMapForStreamer(streamer.id),
  ]);
  const plannedIds = planEntryIds(planRows).get(runId) ?? new Set<string>();
  const entries = state.upboEntries as unknown as UpboEntry[];
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const noted = entries.filter((entry) => approxOriginOf(entry.adminNote)?.runId === runId);
  const notedIds = new Set(noted.map((entry) => entry.id));
  const targets = noted.filter((entry) => plannedIds.has(entry.id));
  // 계획엔 있는데 기록이 없는 id: 이미 있던 결과라 안 들어감·넣다가 멈춤·그 뒤 초기화로 지워짐(되돌릴 것 없음).
  const missing = [...plannedIds].filter((id) => !byId.has(id)).length;
  const ledgerOnly = [...plannedIds].filter((id) => byId.has(id) && !notedIds.has(id)).length;
  const noteOnly = noted.length - targets.length;
  const classifyInput: RevertClassifyInput = {
    targets,
    deliveryEntries: filterEntriesByCatalogUsage(entries, state.catalogs as unknown as Catalog[], state.catalogUsageByVersion),
    events: state.itemEvents as ItemEvent[],
    assignmentEntryIds: new Set(assignments.map((a) => a.entryId)),
    progress: state.deliveryProgress,
    couponExcludedNames: couponExcludedNameSet(sourceMap),
    accruedKeys: accrual.keys,
    truncatedMarks: accrual.truncated,
    couponItemKeysByName: couponItemKeysByName(sourceMap),
  };
  const classified = classifyRevertTargets(classifyInput);
  return {
    runId,
    appliedAt: planRows[0]?.created_at ?? null,
    targets,
    byId,
    classifyInput,
    classified,
    missing,
    ledgerMismatch: ledgerOnly > 0 || noteOnly > 0 ? { ledgerOnly, noteOnly } : null,
  };
}

function approxRevertView(ctx: Awaited<ReturnType<typeof approxRevertContext>>, classified: RevertClassified = ctx.classified) {
  const entryView = (entryId: string) => {
    const entry = ctx.byId.get(entryId);
    return {
      entryId,
      itemName: entry?.itemName ?? "",
      fanNickname: entry?.fanNickname ?? "",
      donateTimeText: entry?.donateTimeText ?? "",
    };
  };
  return {
    runId: ctx.runId,
    appliedAt: ctx.appliedAt,
    targets: ctx.targets.length,
    voidable: classified.voidable.length,
    alreadyCancelled: classified.alreadyCancelled.length,
    blocked: classified.blocked.map((b) => ({
      ...entryView(b.entryId),
      reasons: b.reasons.map((code) => ({ code, text: REVERT_BLOCK_TEXT[code] })),
    })),
    missing: ctx.missing,
    ledgerMismatch: ctx.ledgerMismatch,
  };
}

export async function previewApproxRejudgeRevert(streamer: StreamerRow, runId: string) {
  return approxRevertView(await approxRevertContext(streamer, runId));
}

// 기록 하나에 근사 넣기 되돌리기 void 는 한 번만 — 이벤트 id 를 기록 id 로 정해(UUID 모양) 동시에 두 번 눌러도
// on_conflict=id 가 두 번째를 막는다.
function approxVoidEventId(entryId: string): string {
  const hex = crypto.createHash("sha1").update(`rejudge-approx-void:${entryId}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const RECHECK_ID_CHUNK = 100; // 한 조회에 넣는 기록 id 수(주소 길이)
const RECHECK_PARALLEL = 5; // 재확인 이벤트 조회를 한 번에 이만큼만 보낸다(운영 DB 동시 요청 상한)

// void 를 쓰기 직전 다시 읽는다: 대상 기록의 이벤트(종류 무관), 배송 배정 최신 스냅샷, 쿠폰 자동 적립 키, 배송 처리 수량.
// 판정(approxRevertContext)과 이 읽기 사이에 생긴 양도·배송 배정·쿠폰 적립이 있으면 그 기록은 건너뛰고,
// 새 처리 수량으로 "되돌린 뒤 처리 수량 > 보유"를 다시 판단한다(보유 계산 재료는 판정 때 읽은 기록·이벤트).
async function recheckBeforeVoid(
  streamer: StreamerRow,
  entries: UpboEntry[],
  base: RevertClassifyInput,
): Promise<RevertClassified> {
  const valid = entries.filter((entry) => UUID_RE.test(entry.id));
  const idChunks: string[][] = [];
  for (let i = 0; i < valid.length; i += RECHECK_ID_CHUNK) idChunks.push(valid.slice(i, i + RECHECK_ID_CHUNK).map((entry) => entry.id));
  const readEvents = async () => {
    const rows: Array<{ upbo_entry_id: string; event_type: string }> = [];
    for (let i = 0; i < idChunks.length; i += RECHECK_PARALLEL) {
      const wave = await Promise.all(
        idChunks.slice(i, i + RECHECK_PARALLEL).map((ids) =>
          supabaseFetch<Array<{ upbo_entry_id: string; event_type: string }>>(
            `/${tableName("upbo_item_events")}?streamer_id=eq.${streamer.id}&upbo_entry_id=in.(${ids.join(",")})&select=upbo_entry_id,event_type`,
          ),
        ),
      );
      for (const list of wave) rows.push(...list);
    }
    return rows;
  };
  const [events, assignments, accrual, progress] = await Promise.all([
    readEvents(),
    getDeliveryAssignments(streamer.id),
    autoAccrualIndex(streamer.id, { withTruncationMarks: false }),
    getDeliveryProgress(streamer.id),
  ]);
  const assignmentEntryIds = new Set(assignments.map((a) => a.entryId));
  const first = recheckRevertTargets({
    targets: valid.map((entry) => ({ id: entry.id, sourceKey: entry.sourceKey })),
    events: events.map((row) => ({ upboEntryId: row.upbo_entry_id, eventType: row.event_type })),
    assignmentEntryIds,
    accruedKeys: accrual.keys,
  });
  const passed = new Set(first.voidable);
  const again = classifyRevertTargets({
    ...base,
    targets: valid.filter((entry) => passed.has(entry.id)),
    progress,
    assignmentEntryIds,
    accruedKeys: accrual.keys,
  });
  return {
    voidable: again.voidable,
    alreadyCancelled: [...first.alreadyCancelled, ...again.alreadyCancelled],
    blocked: [...first.blocked, ...again.blocked],
  };
}

// void 를 배열로(500개씩) 넣는다. 전량(quantity_delta null), after_json.rollbackRunId. 물리 삭제 없음.
// 넣기와 같이 계획 장부(rejudge_approx_revert_planned: runId·되돌릴 기록 id·이벤트 id·사유)를 먼저 쓰고, 못 쓰면 void 0.
// 실제로 되돌린 것은 void 이벤트(이벤트 id = 기록 id 로 정한 값)로 센다.
async function voidEntriesBulk(streamer: StreamerRow, entries: UpboEntry[], options: { runId: string; reason: string }) {
  const revertId = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    for (let i = 0, chunk = 0; i < entries.length; i += APPROX_INSERT_CHUNK, chunk += 1) {
      const part = entries.slice(i, i + APPROX_INSERT_CHUNK);
      await supabaseFetch(`/${tableName("audit_logs")}`, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({
          streamer_id: streamer.id,
          action: REJUDGE_APPROX_REVERT_PLANNED_ACTION,
          actor: "operator",
          payload: {
            runId: options.runId,
            revertId,
            chunk,
            at: now,
            reason: options.reason,
            entryIds: part.map((entry) => entry.id),
            eventIds: part.map((entry) => approxVoidEventId(entry.id)),
          },
        }),
      });
    }
  } catch {
    throw httpStatusError("되돌리기 장부를 쓰지 못해 아무것도 되돌리지 않았어요. 잠시 뒤 다시 해 주세요.", 503);
  }
  const voidedEntryIds: string[] = [];
  for (let i = 0; i < entries.length; i += APPROX_INSERT_CHUNK) {
    const part = entries.slice(i, i + APPROX_INSERT_CHUNK);
    let inserted: Array<{ id: string; upbo_entry_id: string }> | null;
    try {
      inserted = await supabaseFetch<Array<{ id: string; upbo_entry_id: string }> | null>(
        `/${tableName("upbo_item_events")}?on_conflict=id&select=id,upbo_entry_id`,
        {
          method: "POST",
          headers: { prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify(
            part.map((entry) => ({
              id: approxVoidEventId(entry.id),
              upbo_entry_id: entry.id,
              streamer_id: streamer.id,
              event_type: "void",
              actor_type: "operator",
              actor_id: null,
              before_json: { status: entry.status },
              after_json: { status: "cancelled", rollbackRunId: options.runId },
              quantity_delta: null,
              reason: APPROX_VOID_REASON,
              memo: null,
              approval_status: "not_required",
              created_at: now,
            })),
          ),
        },
      );
    } catch {
      throw httpStatusError(
        `되돌리는 중에 멈췄어요(확인된 것 ${voidedEntryIds.length}건). 일부가 되돌려졌을 수 있어요 — 되돌리기 미리보기로 다시 확인해 주세요.`,
        502,
      );
    }
    for (const row of inserted ?? []) if (typeof row?.upbo_entry_id === "string") voidedEntryIds.push(row.upbo_entry_id);
  }
  return { voidedEntryIds };
}

export async function applyApproxRejudgeRevert(
  streamer: StreamerRow,
  runId: string,
  input: { confirm: unknown; reason: unknown },
) {
  if (String(input.confirm ?? "") !== streamer.slug) throw badRequest("confirm must equal the streamer slug");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason || reason.length > 200) throw badRequest("되돌리는 이유를 1~200자로 적어 주세요.");
  // 막힘 판정은 누른 순간의 데이터로 다시 하고(미리보기 뒤 양도·배송 처리가 생겼을 수 있다), 쓰기 직전에 한 번 더 확인한다.
  const ctx = await approxRevertContext(streamer, runId);
  const candidates = ctx.classified.voidable.map((id) => ctx.byId.get(id)).filter((entry): entry is UpboEntry => Boolean(entry));
  const recheck = await recheckBeforeVoid(streamer, candidates, ctx.classifyInput);
  const toVoid = recheck.voidable.map((id) => ctx.byId.get(id)).filter((entry): entry is UpboEntry => Boolean(entry));
  const result = toVoid.length > 0 ? await voidEntriesBulk(streamer, toVoid, { runId, reason }) : { voidedEntryIds: [] };
  const voidedSet = new Set(result.voidedEntryIds);
  // 쓰기 직전 확인에서 걸린 것은 막힘·이미 취소에 더한다. on_conflict 로 안 들어간 것(같이 누른 다른 되돌리기)은 이미 취소.
  const view = approxRevertView(ctx, {
    voidable: result.voidedEntryIds,
    alreadyCancelled: [
      ...ctx.classified.alreadyCancelled,
      ...recheck.alreadyCancelled,
      ...recheck.voidable.filter((id) => !voidedSet.has(id)),
    ],
    blocked: [...ctx.classified.blocked, ...recheck.blocked],
  });
  return { ...view, voided: result.voidedEntryIds.length, voidedEntryIds: result.voidedEntryIds };
}

// 지금 판정에 쓰는 규칙 — 미리보기(preview)와 반영(apply)이 같은 값을 쓴다(둘이 어긋나면 미리보기가 거짓말을 한다).
// 반영은 이 값을 배치 summary.judgeRules 스냅샷으로 남기고, 검증실은 스냅샷대로 옛 배치를 재현한다.
const CURRENT_JUDGE_RULES: JudgeRules = { missionSettlementIgnore: true, modifierIgnoresUsage: true };

export async function previewResultsForStreamer(streamer: StreamerRow, capture: ResultCapture) {
  const catalog = await latestCatalog(streamer.id);
  const normalized = normalizeResultCapture(capture);
  // 사용여부 + 룰렛표별 기준확률 오버레이 적용(오버라이드 없으면 원본 그대로 = 기존 판정과 동일).
  const [catalogUsage, previewThresholdOverrides] = await Promise.all([
    resolveCatalogUsageForCatalog(streamer.id, catalog),
    latestThresholdOverrides(streamer.id),
  ]);
  const catalogItems = applyThresholdOverrides(
    applyCatalogUsage((catalog.items as NormalizedCatalogItem[]) || [], catalogUsage),
    previewThresholdOverrides,
  );
  const knownSourceKeys = await existingSourceKeys(streamer.id);
  const preview = reconcileResults({
    catalogItems,
    results: normalized.results,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    existingSourceKeys: knownSourceKeys,
    specialItemRules: await specialRulesForCatalog(streamer.id, catalogItems),
    modifierState: await latestModifierState(streamer.id),
    missionSettlementIgnore: CURRENT_JUDGE_RULES.missionSettlementIgnore,
    modifierIgnoresUsage: CURRENT_JUDGE_RULES.modifierIgnoresUsage,
  });
  // 정가(시그니처) 미리보기 — 기록하지 않고 요약만 계산한다. 기간 한정(이벤트·서버) 갯수는
  // 후원 시각이 기간 안일 때만 후보가 된다(latestFixedPriceJudgeConfig + judgeFixedPeriod).
  const fixedJudgeConfig = await latestFixedPriceJudgeConfig(streamer.id);
  const fixedCandidates = buildFixedPriceCandidates(donationRowsFromCapture(capture), fixedJudgeConfig);
  const fixedPrice = {
    matched: fixedCandidates.length,
    recorded: 0,
    wouldRecord: fixedCandidates.filter((c) => !knownSourceKeys.has(c.sourceKey)).length,
    duplicates: fixedCandidates.filter((c) => knownSourceKeys.has(c.sourceKey)).length,
  };
  return {
    applied: false,
    streamerSlug: streamer.slug,
    catalogVersion: catalog.version,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    sourceUrl: normalized.sourceUrl,
    capturedAt: normalized.capturedAt,
    fixedPrice,
    summary: preview.summary,
    decisions: preview.decisions,
  };
}

export async function applyResultsForStreamer(streamer: StreamerRow, capture: ResultCapture) {
  const catalog = await latestCatalog(streamer.id);
  const normalized = normalizeResultCapture(capture);
  // 사용여부 + 룰렛표별 기준확률 오버레이 적용(오버라이드 없으면 원본 그대로 = 기존 판정과 동일).
  const [catalogUsage, thresholdOverrides] = await Promise.all([
    resolveCatalogUsageForCatalog(streamer.id, catalog),
    latestThresholdOverrides(streamer.id),
  ]);
  const catalogItems = applyThresholdOverrides(
    applyCatalogUsage((catalog.items as NormalizedCatalogItem[]) || [], catalogUsage),
    thresholdOverrides,
  );
  const currentModifierState = await latestModifierState(streamer.id);
  const knownSourceKeys = await existingSourceKeys(streamer.id);
  // 판정에 쓰는 규칙과 배치에 남기는 스냅샷은 같은 값 하나에서 나온다(둘이 어긋나면 검증실이 거짓 재현을 한다).
  const judgeRules: JudgeRules = CURRENT_JUDGE_RULES;
  const preview = reconcileResults({
    catalogItems,
    results: normalized.results,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    existingSourceKeys: knownSourceKeys,
    specialItemRules: await specialRulesForCatalog(streamer.id, catalogItems),
    modifierState: currentModifierState,
    missionSettlementIgnore: judgeRules.missionSettlementIgnore,
    modifierIgnoresUsage: judgeRules.modifierIgnoresUsage,
  });
  // 정가(시그니처) 패스: 룰렛 판정과 별개로, 시그니처 갯수와 일치하는 후원을 기록한다.
  // 시그니처 미설정이면 후보가 0개라 아무것도 하지 않는다(기존 동작과 동일).
  // 기간 한정(이벤트·서버) 갯수는 후원 시각이 기간 안일 때만 기록된다(sy 확정 2026-08-09).
  const fixedJudgeConfig = await latestFixedPriceJudgeConfig(streamer.id);
  const fixedPrice = await recordFixedPriceEntries(
    streamer,
    buildFixedPriceCandidates(donationRowsFromCapture(capture), fixedJudgeConfig),
    knownSourceKeys,
  );
  const shouldPersist = shouldPersistApplyResult(preview.summary);
  const shouldSaveModifierState = modifierStateChanged(currentModifierState, preview.modifierState);

  if (!shouldPersist) {
    if (shouldSaveModifierState) await saveModifierState(streamer.id, preview.modifierState);
    return {
      applied: false,
      noChange: fixedPrice.recorded === 0,
      fixedPrice,
      reason: "no new record/review/modifier results",
      streamerSlug: streamer.slug,
      catalogVersion: catalog.version,
      thresholdPercent: Number(streamer.threshold_percent ?? 2),
      sourceUrl: normalized.sourceUrl,
      capturedAt: normalized.capturedAt,
      modifierStateSaved: shouldSaveModifierState,
      summary: preview.summary,
      decisions: preview.decisions,
    };
  }
  const recordDecisions = preview.decisions.filter((decision) => decision.decision === "record");
  // 의심 수는 숫자만 남긴다 — 판정·기록·정가·쿠폰·두배권 상태에는 아무 영향이 없고, 계산에 실패하면 안 남긴다.
  const suspectCount =
    preview.summary.needsReviewCount > 0
      ? await suspectCountForApply(streamer.id, preview.decisions, catalogItems, Number(streamer.threshold_percent ?? 2), thresholdOverrides)
      : undefined;
  const batchRows = await supabaseFetch<BatchRow[]>(`/${tableName("import_batches")}`, {
    method: "POST",
    headers: { prefer: "return=representation" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      catalog_version: catalog.version,
      threshold_percent: Number(streamer.threshold_percent ?? 2),
      source_url: normalized.sourceUrl,
      captured_at: normalized.capturedAt,
      // 판정에 쓴 룰렛표별 기준확률 예외를 배치에 스냅샷으로 남긴다(검증실 재현·추적용).
      // 예외가 없으면 기존과 완전히 같은 summary 만 저장된다.
      // judgeRules: 위에서 실제 판정에 쓴 규칙을 그대로 스냅샷으로 남긴다. 검증실은 이 값이 없는 옛 배치를
      // 규칙 없이 재현해 저장 summary 와 맞춘다(기준확률 예외 스냅샷과 같은 원리, buildBatchSummary 순수 함수).
      summary: withSuspectCount(buildBatchSummary(preview.summary, thresholdOverrides, judgeRules), suspectCount),
      entry_count: recordDecisions.length,
    }),
  });
  const batch = batchRows[0];
  const now = new Date().toISOString();
  const entries = recordDecisions
    .map((decision) => buildUpboEntry({ decision, streamerSlug: streamer.slug, batchId: batch.id, catalogVersion: catalog.version, now }))
    .filter(Boolean);
  // raw_imports를 먼저 저장해 ID를 entries에 연결한다 (원본 추적용).
  const rawImportRows = await supabaseFetch<Array<{ id: string }>>(`/${tableName("raw_imports")}`, {
    method: "POST",
    headers: { prefer: "return=representation" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      type: "results",
      batch_id: batch.id,
      captured_at: normalized.capturedAt,
      raw: capture,
    }),
  });
  const rawImportId = rawImportRows[0]?.id ?? null;
  if (entries.length > 0) {
    await supabaseFetch(`/${tableName("upbo_entries")}?on_conflict=streamer_id,source_key`, {
      method: "POST",
      headers: { prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(
        entries.map((entry) => ({
          id: crypto.randomUUID(),
          streamer_id: streamer.id,
          source_key: entry!.sourceKey,
          batch_id: batch.id,
          catalog_version: entry!.catalogVersion,
          status: entry!.status,
          fan_nickname: entry!.fanNickname,
          fan_id: entry!.fanId,
          item_name: entry!.itemName,
          probability: entry!.probability,
          donate_time_text: entry!.donateTimeText,
          donation_type: entry!.donationType,
          donation_amount: entry!.donationAmount,
          donation_amount_text: entry!.donationAmountText,
          catalog_group_index: entry!.catalogGroupIndex,
          amount_range_label: entry!.amountRangeLabel,
          roulette_index: entry!.rouletteIndex,
          roulette_total: entry!.rouletteTotal,
          raw_text: entry!.rawText,
          public_note: "",
          admin_note: entry!.adminNote,
          raw_import_id: rawImportId,
          created_at: now,
          updated_at: now,
        })),
      ),
    });
  }
  await saveModifierState(streamer.id, preview.modifierState);
  // 쿠폰 자동 적립(2단계 조각 2) — 판정/entry/정가/반환과 완전히 격리된 별도 패스.
  // ★안전: 여기서 무슨 일이 나도(쿼리 실패·적립 예외) 위의 저장·아래 반환은 전혀 영향받지 않는다.
  //   실패는 삼키지 않고 coupon:{ error } 로 표기만 하고 절대 throw 하지 않는다.
  //   매핑 미설정 스트리머는 sourceMap 0개 → 즉시 skip 이라 기존 동작과 100% 동일하다.
  let coupon: { accrued: number; totalDelta: number } | { error: string } | null = null;
  try {
    const sourceMap = await couponSourceMapForStreamer(streamer.id);
    if (sourceMap.length > 0) {
      // 1차 방어: recordDecisions 는 이미 "이번에 처음 기록되는 새 당첨"뿐이다(reconcile 이 기존건을 duplicate 로 뺌).
      // 2차 방어: 그래도 이미 자동 적립된 sourceKey 는 제외한다(grant 저장 실패 후 재시도 대비).
      const { keys: alreadyAccrued } = await autoAccrualIndex(streamer.id, { withTruncationMarks: false });
      const freshRecords = alreadyAccrued.size
        ? recordDecisions.filter((decision) => !alreadyAccrued.has(cleanText(decision.sourceKey)))
        : recordDecisions;
      const couponItems = await couponItemsForStreamer(streamer.id);
      const accruals = computeCouponAccruals(freshRecords, sourceMap, couponItems);
      coupon =
        accruals.length > 0
          ? await accrueCouponsForRecords(streamer, accruals)
          : { accrued: 0, totalDelta: 0 };
    }
  } catch (err) {
    coupon = { error: err instanceof Error ? err.message : String(err) };
  }
  return {
    applied: true,
    streamerSlug: streamer.slug,
    catalogVersion: catalog.version,
    thresholdPercent: Number(streamer.threshold_percent ?? 2),
    sourceUrl: normalized.sourceUrl,
    capturedAt: normalized.capturedAt,
    batch: mapBatch(batch),
    fixedPrice,
    coupon,
    summary: preview.summary,
    decisions: preview.decisions,
    createdEntries: entries,
  };
}

export type RecordItemEventInput = {
  eventType: "transfer" | "exchange" | "cancel" | "void" | "complete" | "memo" | "quantity_adjust" | "admin_adjustment";
  actorType?: "streamer" | "operator" | "system";
  actorId?: string;
  reason?: string;
  memo?: string;
  // transfer: 양도 대상. quantityDelta 만큼(없으면 전량) 보유자가 newOwner 로 바뀐다.
  newOwnerName?: string;
  newOwnerId?: string;
  // exchange: 교환 후 상품 정보. quantityDelta 만큼(없으면 전량) 아이템이 바뀐다.
  // newItemProbability/newAmountRangeLabel 은 룰렛표 값 기준으로 반드시 전달해야
  // computeHoldings 가 교환된 조각의 확률을 올바르게 표시한다.
  newItemName?: string;
  newItemProbability?: number;
  newAmountRangeLabel?: string;
  // 부분 처리 수량. transfer/exchange/cancel/void/complete 에서 일부만 처리할 때 사용.
  // quantity_adjust 에서는 증감(+/-) 값. 생략 시 해당 엔트리 전량을 대상으로 본다.
  quantityDelta?: number;
  // admin_adjustment(되돌리기) 전용: 원 처리의 역연산 재료. 이게 있어야 보유 계산이
  // 수량을 실제로 복구한다(foldEntryHoldings 참고). 없으면 옛 방식(표시용 기록만).
  revertOf?: {
    eventId?: string; // 되돌리는 원 이벤트 id — 같은 이벤트 이중 되돌리기 차단에 사용.
    kind: "restore" | "transfer_back" | "exchange_back";
    quantity?: number;
    toOwnerId?: string;
    toOwnerName?: string;
    newItemName?: string;
  };
};

// 원본을 변경하지 않는 추가전용(append-only) 운영 이벤트 기록.
// upbo_entries 는 PATCH 하지 않고 upbo_item_events 에만 1건을 추가한다.
// 현재 보유 현황은 computeHoldings(entries, itemEvents) 로 계산한다.
export async function recordItemEvent(
  slug: string,
  upboEntryId: string,
  input: RecordItemEventInput,
) {
  // entry id 는 쿼리 문자열에 그대로 이어붙으므로 UUID 가 아니면 거부한다(다른 수정 경로와 동일 규칙).
  if (!UUID_RE.test(upboEntryId)) throw new Error("invalid entry id");
  const streamer = await requireStreamer(slug);
  const entries = await supabaseFetch<UpboEntryRow[]>(
    `/${tableName("upbo_entries")}?id=eq.${encodeQuery(upboEntryId)}&streamer_id=eq.${streamer.id}&select=*&limit=1`,
  );
  const entry = entries[0];
  if (!entry) {
    const error = new Error("upbo entry not found");
    (error as Error & { status?: number }).status = 404;
    throw error;
  }

  // 같은 이벤트를 두 번 되돌리면 수량이 이중 복구되므로 서버에서 차단한다.
  if (input.eventType === "admin_adjustment" && input.revertOf?.eventId) {
    // revertOfEventId 도 입력값이라 인코딩해서 넣는다(쿼리 주입 방지).
    const dupes = await supabaseFetch<Array<{ id: string }>>(
      `/${tableName("upbo_item_events")}?streamer_id=eq.${streamer.id}&event_type=eq.admin_adjustment&after_json->>revertOfEventId=eq.${encodeQuery(input.revertOf.eventId)}&select=id&limit=1`,
    );
    if (dupes.length > 0) {
      const error = new Error("이미 되돌린 처리예요.");
      (error as Error & { status?: number }).status = 400;
      throw error;
    }
  }

  const now = new Date().toISOString();
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  if (input.eventType === "transfer") {
    before.currentOwnerName = entry.fan_nickname ?? "";
    before.currentOwnerId = normalizeAccountId(entry.fan_id);
    after.currentOwnerName = input.newOwnerName ?? null;
    // 받는 사람 ID도 "(id)" 형태로 입력될 수 있어 저장 전에 통일한다.
    after.currentOwnerId = normalizeAccountId(input.newOwnerId) || null;
  } else if (input.eventType === "exchange") {
    before.currentItemName = entry.item_name;
    before.currentItemProbability = entry.probability;
    before.currentAmountRangeLabel = entry.amount_range_label ?? null;
    after.currentItemName = input.newItemName ?? null;
    after.currentItemProbability = input.newItemProbability ?? null;
    after.currentAmountRangeLabel = input.newAmountRangeLabel ?? null;
  } else if (input.eventType === "cancel" || input.eventType === "void") {
    before.status = entry.status;
    after.status = "cancelled";
  } else if (input.eventType === "complete") {
    before.status = entry.status;
    after.status = "completed";
  } else if (input.eventType === "admin_adjustment") {
    // 되돌리기: 직전 운영 처리를 취소했음을 기록(원본은 그대로, 이벤트만 추가).
    before.status = entry.status;
    after.status = "pending";
    if (input.revertOf) {
      // 역연산 재료(보유 계산이 이걸 읽어 수량을 복구한다).
      const r = input.revertOf;
      after.revertOf = {
        kind: r.kind,
        ...(Number.isFinite(Number(r.quantity)) && Number(r.quantity) > 0
          ? { quantity: Number(r.quantity) }
          : {}),
        ...(r.toOwnerId ? { toOwnerId: normalizeAccountId(r.toOwnerId) } : {}),
        ...(r.toOwnerName ? { toOwnerName: String(r.toOwnerName) } : {}),
        ...(r.newItemName ? { newItemName: String(r.newItemName) } : {}),
      };
      if (r.eventId) after.revertOfEventId = r.eventId;
    }
  }

  await supabaseFetch(`/${tableName("upbo_item_events")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      upbo_entry_id: upboEntryId,
      streamer_id: streamer.id,
      event_type: input.eventType,
      actor_type: input.actorType ?? "operator",
      actor_id: input.actorId ?? null,
      before_json: Object.keys(before).length > 0 ? before : null,
      after_json: Object.keys(after).length > 0 ? after : null,
      quantity_delta: input.quantityDelta ?? null,
      reason: input.reason ?? null,
      memo: input.memo ?? null,
      approval_status: "not_required",
      created_at: now,
    }),
  });

  // 원본은 그대로. 갱신된 이벤트 목록을 함께 돌려줘 UI 가 보유 현황을 재계산할 수 있게 한다.
  const itemEvents = await getItemEvents(slug, upboEntryId);
  return { entry: mapEntry(entry, streamer.slug), itemEvents };
}

export async function getItemEvents(slug: string, upboEntryId: string) {
  // 입력 id 는 쿼리 문자열에 그대로 이어붙으므로(service_role 호출) UUID 가 아니면 거부하고,
  // 통과한 값도 인코딩해서 넣는다 — '&'/'#' 등으로 다른 테이블·필터를 끼워 넣는 주입을 막는다
  // (2026-10-18 점검 critical: audit_logs 의 PIN 해시 읽기 → pass-the-hash 로그인).
  if (!UUID_RE.test(upboEntryId)) throw new Error("invalid entry id");
  const streamer = await requireStreamer(slug);
  const rows = await supabaseFetch<ItemEventRow[]>(
    `/${tableName("upbo_item_events")}?upbo_entry_id=eq.${encodeQuery(upboEntryId)}&streamer_id=eq.${streamer.id}&select=*&order=created_at.asc`,
  );
  return rows.map(mapItemEvent);
}

// ---------- 쿠폰 장부 (1단계 수동 MVP) ----------
// 업보(배송 대상 상품)와 별개로 시청자별로 쌓이는 지불 수단(마일리지/코인 개념).
// 잔액(coupon_balances) + 변경이력(coupon_events, append-only). 월 개념 없음.
// 쿠폰 "종류"는 스트리머마다 다르므로(커스텀) audit_logs(coupon_items_updated) 최신 1건에 저장.
// 획득/사용 자동화(룰렛 연동, 가격표)는 2·3단계 — 지금은 스트리머 수동 기입만.
// 스키마: supabase/migrations/20260707_coupon_ledger.sql

const COUPON_MAX_ITEM_DEFS = 30;
const COUPON_MAX_BALANCE = 1_000_000;
const COUPON_MAX_CHANGES = 200;
const COUPON_EVENTS_LIMIT = 300;
const COUPON_ITEM_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export type CouponItemDef = { key: string; name: string };

export type CouponBalance = {
  id: string;
  viewerKey: string;
  nickname: string;
  accountId: string;
  itemKey: string;
  itemName: string;
  balance: number;
  updatedAt: string;
};

export type CouponEvent = {
  id: string;
  viewerKey: string;
  nickname: string;
  itemKey: string;
  itemName: string;
  delta: number;
  actionType: "grant" | "use" | "adjust" | "set";
  previousCount: number;
  nextCount: number;
  note: string;
  // 누가 만든 이벤트인지: "auto"(룰렛 자동 적립)·"streamer_admin"(수동 기입) 등.
  // 수동/자동 분리 표시에 쓴다. 스키마 변경 없음 — 기존 coupon_events.created_by 컬럼을 노출만 함.
  createdBy: string;
  createdAt: string;
};

export type CouponState = {
  items: CouponItemDef[];
  balances: CouponBalance[];
  events: CouponEvent[];
  sourceMap: CouponSourceMap[];
};

export type CouponChangeInput = {
  nickname?: string;
  accountId?: string;
  itemKey: string;
  itemName?: string;
  mode: "delta" | "set";
  value: number;
  actionType?: CouponEvent["actionType"];
  note?: string;
};

type CouponBalanceRow = {
  id: string;
  viewer_key: string;
  nickname: string | null;
  account_id: string | null;
  item_key: string;
  item_name: string;
  balance: number;
  updated_at: string;
};

type CouponEventRow = {
  id: string;
  viewer_key: string;
  nickname: string | null;
  item_key: string;
  item_name: string;
  delta: number;
  action_type: string;
  previous_count: number;
  next_count: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

function mapCouponBalance(row: CouponBalanceRow): CouponBalance {
  return {
    id: row.id,
    viewerKey: row.viewer_key,
    nickname: row.nickname ?? "",
    accountId: normalizeAccountId(row.account_id),
    itemKey: row.item_key,
    itemName: row.item_name,
    balance: row.balance,
    updatedAt: row.updated_at,
  };
}

function mapCouponEvent(row: CouponEventRow): CouponEvent {
  return {
    id: row.id,
    viewerKey: row.viewer_key,
    nickname: row.nickname ?? "",
    itemKey: row.item_key,
    itemName: row.item_name,
    delta: row.delta,
    actionType: (["grant", "use", "adjust", "set"].includes(row.action_type)
      ? row.action_type
      : "adjust") as CouponEvent["actionType"],
    previousCount: row.previous_count,
    nextCount: row.next_count,
    note: row.note ?? "",
    createdBy: row.created_by ?? "",
    createdAt: row.created_at,
  };
}

// 쿠폰 종류 목록 정리: 키 형식/이름 길이/중복을 걸러 최대 30개.
export function cleanCouponItems(raw: unknown): CouponItemDef[] {
  if (!Array.isArray(raw)) return [];
  const out: CouponItemDef[] = [];
  const seen = new Set<string>();
  for (const it of raw) {
    if (!it || typeof it !== "object") continue;
    const rec = it as { key?: unknown; name?: unknown };
    const key = typeof rec.key === "string" ? rec.key.trim().toLowerCase() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    if (!COUPON_ITEM_KEY_RE.test(key) || !name || name.length > 40 || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name });
    if (out.length >= COUPON_MAX_ITEM_DEFS) break;
  }
  return out;
}

// 쿠폰 종류 정의(스트리머별 최신 1건). audit_logs 재활용 — 스키마 변경 없음.
export async function couponItemsForStreamer(streamerId: string): Promise<CouponItemDef[]> {
  const rows = await supabaseFetch<Array<{ payload: { items?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.coupon_items_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return cleanCouponItems(rows[0]?.payload?.items);
}

export async function setCouponItems(streamer: StreamerRow, items: unknown): Promise<CouponItemDef[]> {
  const cleaned = cleanCouponItems(items);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "coupon_items_updated",
      actor: "operator",
      payload: { items: cleaned },
    }),
  });
  return cleaned;
}

async function couponLedgerForStreamer(streamerId: string): Promise<{
  balances: CouponBalance[];
  events: CouponEvent[];
}> {
  const [balanceRows, eventRows] = await Promise.all([
    supabaseFetch<CouponBalanceRow[]>(
      `/${tableName("coupon_balances")}?streamer_id=eq.${streamerId}&select=*&order=updated_at.desc&limit=5000`,
    ),
    supabaseFetch<CouponEventRow[]>(
      // 같은 시각에 쓴 적립 조각들(메모 길이로 나뉜 한 적립)은 잔액이 큰 쪽(뒤 조각)부터 — 순서가 섞여 보이지 않게(리뷰 L2).
      `/${tableName("coupon_events")}?streamer_id=eq.${streamerId}&select=*&order=created_at.desc,next_count.desc&limit=${COUPON_EVENTS_LIMIT}`,
    ),
  ]);
  return { balances: balanceRows.map(mapCouponBalance), events: eventRows.map(mapCouponEvent) };
}

export async function getCouponStateBySlug(slug: string): Promise<CouponState> {
  const streamer = await requireStreamer(slug);
  const [items, ledger, sourceMap] = await Promise.all([
    couponItemsForStreamer(streamer.id),
    couponLedgerForStreamer(streamer.id),
    couponSourceMapForStreamer(streamer.id),
  ]);
  return { items, ...ledger, sourceMap };
}

// 쿠폰 잔액 변경(배치). 원장 규칙:
// - 잔액은 0 밑으로 내려가지 않는다(클램프 — 기존 paid_quantity/스택 원장과 동일 사고).
// - 모든 실제 변화는 event 1건으로 남는다(잔액 = 이벤트의 결과 총량). 변화 0이면 기록도 없음.
// - 저장은 배치 upsert + 배치 insert (N+1 금지 — P0 저장 배치화 교훈).
export async function saveCouponChanges(
  slug: string,
  changes: CouponChangeInput[],
): Promise<Omit<CouponState, "sourceMap"> & { appliedCount: number }> {
  const streamer = await requireStreamer(slug);
  if (changes.length > COUPON_MAX_CHANGES) {
    const error = new Error(`한 번에 ${COUPON_MAX_CHANGES}건까지만 저장할 수 있어요.`);
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  // 현재 잔액을 한 번에 읽고 메모리에서 순서대로 접는다(같은 시청자·쿠폰에 여러 변경도 안전).
  const existing = await supabaseFetch<CouponBalanceRow[]>(
    `/${tableName("coupon_balances")}?streamer_id=eq.${streamer.id}&select=*&limit=5000`,
  );
  type Working = {
    viewer_key: string;
    nickname: string | null;
    account_id: string | null;
    item_key: string;
    item_name: string;
    balance: number;
  };
  const working = new Map<string, Working>();
  // 닉네임→계정ID 자동 매칭용(닉네임이 정확히 한 명의 ID로만 존재할 때).
  // 화면의 자동 찾기와 같은 규칙을 서버에도 둬서, ID 없이 온 요청이
  // 같은 시청자를 닉네임 키로 갈라 만드는 것(양도 ID 필수화 때 잡은 중복 줄 패턴)을 막는다.
  const idsByNickname = new Map<string, Set<string>>();
  for (const row of existing) {
    working.set(`${row.viewer_key}@@${row.item_key}`, {
      viewer_key: row.viewer_key,
      nickname: row.nickname,
      account_id: row.account_id,
      item_key: row.item_key,
      item_name: row.item_name,
      balance: row.balance,
    });
    const nick = (row.nickname ?? "").trim();
    const rowId = normalizeAccountId(row.account_id);
    if (nick && rowId) {
      if (!idsByNickname.has(nick)) idsByNickname.set(nick, new Set());
      idsByNickname.get(nick)!.add(rowId);
    }
  }

  const now = new Date().toISOString();
  const touched = new Map<string, Working>();
  const eventRows: Array<Record<string, unknown>> = [];

  for (const change of changes) {
    const itemKey = String(change.itemKey || "").trim().toLowerCase();
    if (!COUPON_ITEM_KEY_RE.test(itemKey)) {
      const error = new Error("쿠폰 종류가 올바르지 않아요.");
      (error as Error & { status?: number }).status = 400;
      throw error;
    }
    const value = Number(change.value);
    if (!Number.isFinite(value) || !Number.isInteger(value) || Math.abs(value) > COUPON_MAX_BALANCE) {
      const error = new Error("수량은 정수로 입력해 주세요.");
      (error as Error & { status?: number }).status = 400;
      throw error;
    }
    let accountId = normalizeAccountId(change.accountId ?? "");
    const nickname = String(change.nickname ?? "").trim().slice(0, 80);
    if (!accountId && nickname) {
      const known = idsByNickname.get(nickname);
      if (known && known.size === 1) accountId = [...known][0];
    }
    // 시청자 키: 계정ID 우선, 없으면 닉네임(운영 레이어 holdingOwnerKey 규약과 동일).
    const viewerKey = accountId || nickname;
    if (!viewerKey) {
      const error = new Error("시청자 ID 또는 닉네임을 입력해 주세요.");
      (error as Error & { status?: number }).status = 400;
      throw error;
    }

    const mapKey = `${viewerKey}@@${itemKey}`;
    const cur = working.get(mapKey);
    const prev = cur?.balance ?? 0;
    const rawNext = change.mode === "set" ? value : prev + value;
    const next = Math.max(0, Math.min(COUPON_MAX_BALANCE, rawNext));
    if (next === prev) continue; // 변화 없음 — 잔액도 이벤트도 그대로.

    const itemName =
      (typeof change.itemName === "string" && change.itemName.trim().slice(0, 40)) ||
      cur?.item_name ||
      itemKey;
    const merged: Working = {
      viewer_key: viewerKey,
      nickname: nickname || cur?.nickname || null,
      account_id: accountId || cur?.account_id || null,
      item_key: itemKey,
      item_name: itemName,
      balance: next,
    };
    working.set(mapKey, merged);
    touched.set(mapKey, merged);

    const actionType: CouponEvent["actionType"] =
      change.actionType && ["grant", "use", "adjust", "set"].includes(change.actionType)
        ? change.actionType
        : change.mode === "set"
          ? "set"
          : value >= 0
            ? "grant"
            : "use";
    eventRows.push({
      streamer_id: streamer.id,
      viewer_key: viewerKey,
      nickname: merged.nickname,
      item_key: itemKey,
      item_name: itemName,
      delta: next - prev,
      action_type: actionType,
      previous_count: prev,
      next_count: next,
      note: String(change.note ?? "").trim().slice(0, 500) || null,
      created_by: "streamer_admin",
      created_at: now,
    });
  }

  if (touched.size > 0) {
    await supabaseFetch(
      `/${tableName("coupon_balances")}?on_conflict=streamer_id,viewer_key,item_key`,
      {
        method: "POST",
        headers: { prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(
          [...touched.values()].map((v) => ({ streamer_id: streamer.id, ...v, updated_at: now })),
        ),
      },
    );
    await supabaseFetch(`/${tableName("coupon_events")}`, {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify(eventRows),
    });
  }

  const [items, ledger] = await Promise.all([
    couponItemsForStreamer(streamer.id),
    couponLedgerForStreamer(streamer.id),
  ]);
  return { items, ...ledger, appliedCount: eventRows.length };
}

// ---------- 쿠폰 시청자 합치기(닉네임 줄 → 계정 ID 줄) ----------
// 닉네임만 있는 줄에 계정 ID를 붙이면 그 순간 ID 줄로 잔액을 옮기고 닉네임 줄은 지운다.
// (꾸야 건의 2026-09-29 / sy 결정: 닉네임-only 는 임시 상태, ID 를 알게 되는 순간 ID 계정으로 합침)
// 계획은 lib/couponMerge.ts 순수 함수가 세우고, 여기서는 그대로 실행만 한다.
// 순서: (1) ID 줄 합산값 + 닉네임 줄 0 을 한 번의 upsert 로(같은 문장 = 원자적) → (2) 이력 insert →
// (3) 닉네임 줄 delete(id 지정 + balance=0 조건). 트랜잭션은 없지만 (1) 뒤 어디서 실패해도 닉네임 줄은
// 이미 0 이라 재시도 때 옮길 양이 0 → 이중 합산이 나지 않는다(리뷰 2026-09-29 HIGH 반영). balance=0 조건은
// (1)~(3) 사이에 자동 적립이 닉네임 줄에 새로 쌓였을 때 그걸 지우지 않게 막는다(남으면 다시 붙이기로 처리).
// 옛 coupon_events 의 viewer_key(닉네임)는 손대지 않는다(이력은 그대로, 합침 조정 2건만 추가).
export async function mergeCouponViewerIntoAccount(
  slug: string,
  nicknameRaw: string,
  accountIdRaw: string,
): Promise<Omit<CouponState, "sourceMap"> & { moves: CouponMergeMove[]; movedTotal: number }> {
  const streamer = await requireStreamer(slug);
  const accountId = normalizeAccountId(accountIdRaw).slice(0, 80);
  const nickname = String(nicknameRaw ?? "").trim().slice(0, 80);
  if (!nickname || !accountId) {
    const error = new Error(!nickname ? "합칠 닉네임이 비어 있어요." : "붙일 계정 ID를 입력해 주세요.");
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  // 필요한 건 두 열쇠(닉네임 줄·ID 줄)뿐이라 그 줄만 읽는다 — 전체 읽기는 PostgREST max-rows(1000) 에
  // 잘려 ID 줄을 못 보고 합산값을 덮어쓸 수 있다(리뷰 MEDIUM 반영). 두 열쇠가 같으면 계획 단계에서 거부된다.
  const keyFilter = (key: string) =>
    `/${tableName("coupon_balances")}?streamer_id=eq.${streamer.id}&viewer_key=eq.${encodeURIComponent(key)}&select=*&limit=1000`;
  const [sourceRows, targetRows] = await Promise.all([
    supabaseFetch<CouponBalanceRow[]>(keyFilter(nickname)),
    nickname === accountId ? Promise.resolve([] as CouponBalanceRow[]) : supabaseFetch<CouponBalanceRow[]>(keyFilter(accountId)),
  ]);
  const existing = [...sourceRows, ...targetRows];
  const plan = planCouponViewerMerge(
    existing.map((row) => ({
      id: row.id,
      viewerKey: row.viewer_key,
      nickname: row.nickname ?? "",
      accountId: normalizeAccountId(row.account_id),
      itemKey: row.item_key,
      itemName: row.item_name,
      balance: row.balance,
    })),
    nickname,
    accountId,
    COUPON_MAX_BALANCE,
  );
  // id 는 DB 가 준 값이지만 PostgREST `in.(...)` 필터에 그대로 들어가므로 구분자(쉼표·괄호·공백)가
  // 섞일 수 없게만 막는다. (운영은 uuid, 미러 레인은 자체 id 형식 — 둘 다 이 문자 집합 안이다.)
  for (const id of plan.deleteIds) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error("invalid balance row id");
  }

  const now = new Date().toISOString();
  // (1) ID 줄 합산값과 닉네임 줄 0 을 한 요청에 — 같은 INSERT … ON CONFLICT 문장이라 둘 다 되거나 둘 다 안 된다.
  const upsertRows = [...plan.upserts, ...plan.sourceZeroUpserts];
  if (upsertRows.length > 0) {
    await supabaseFetch(
      `/${tableName("coupon_balances")}?on_conflict=streamer_id,viewer_key,item_key`,
      {
        method: "POST",
        headers: { prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(upsertRows.map((v) => ({ streamer_id: streamer.id, ...v, updated_at: now }))),
      },
    );
  }
  // (2) 이력. 여기서 실패하면 잔액은 이미 옮겨졌고 이력만 빠진 상태 — 메시지로 그 사실을 알린다.
  if (plan.events.length > 0) {
    try {
      await supabaseFetch(`/${tableName("coupon_events")}`, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify(
          plan.events.map((ev) => ({ streamer_id: streamer.id, ...ev, created_by: "streamer_admin", created_at: now })),
        ),
      });
    } catch (err) {
      const error = new Error(
        `잔액은 ID 줄로 옮겼지만 이력 기록에 실패했어요(${err instanceof Error ? err.message : String(err)}). 새로고침 후 잔액을 확인해 주세요.`,
      );
      (error as Error & { status?: number }).status = 500;
      throw error;
    }
  }
  // (3) 닉네임 줄 제거 — id 지정 + 잔액 0 인 줄만(그 사이 자동 적립으로 다시 쌓였으면 남긴다).
  if (plan.deleteIds.length > 0) {
    await supabaseFetch(
      `/${tableName("coupon_balances")}?streamer_id=eq.${streamer.id}&id=in.(${plan.deleteIds.join(",")})&balance=eq.0`,
      { method: "DELETE", headers: { prefer: "return=minimal" } },
    );
  }

  const [items, ledger] = await Promise.all([
    couponItemsForStreamer(streamer.id),
    couponLedgerForStreamer(streamer.id),
  ]);
  return { items, ...ledger, moves: plan.moves, movedTotal: plan.movedTotal };
}

// ---------- 쿠폰 자동 적립 연결 (2단계 조각 1: 매핑 설정만) ----------
// "이 룰렛 상품에 당첨되면 = 이 쿠폰 N개 적립"의 연결(매핑)만 저장한다.
// 실제 적립 로직은 다음 조각 — 여기는 설정 화면과 저장까지만.
// couponItems 와 동일하게 audit_logs(coupon_source_map_updated) 최신 1건에 저장 — 스키마 변경 없음.

const COUPON_SOURCE_MAX_PER = 999;
const COUPON_SOURCE_MAX_PER_ITEM = 30; // 쿠폰 종류 1개당 연결할 상품 최대 개수.

// 쿠폰 종류(itemKey)마다, 어떤 상품(itemName)에 당첨되면 몇 개(per) 적립할지의 연결 목록.
export type CouponSourceMap = {
  itemKey: string;
  sources: Array<{ itemName: string; per: number }>;
};

// 매핑 정리: itemKey는 실제 쿠폰 종류만(validItemKeys 주어질 때), 상품명 trim/중복 제거,
// per는 정수 1~999 클램프(기본 1), 종류당 최대 30개, 전체 상한 방어. cleanCouponItems 스타일.
export function cleanCouponSourceMap(raw: unknown, validItemKeys?: Set<string>): CouponSourceMap[] {
  if (!Array.isArray(raw)) return [];
  const out: CouponSourceMap[] = [];
  const seenKeys = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as { itemKey?: unknown; sources?: unknown };
    const itemKey = typeof rec.itemKey === "string" ? rec.itemKey.trim().toLowerCase() : "";
    if (!COUPON_ITEM_KEY_RE.test(itemKey) || seenKeys.has(itemKey)) continue;
    if (validItemKeys && !validItemKeys.has(itemKey)) continue;
    if (!Array.isArray(rec.sources)) continue;
    const sources: CouponSourceMap["sources"] = [];
    const seenNames = new Set<string>();
    for (const s of rec.sources) {
      if (!s || typeof s !== "object") continue;
      const srec = s as { itemName?: unknown; per?: unknown };
      const itemName = typeof srec.itemName === "string" ? srec.itemName.trim().slice(0, 80) : "";
      if (!itemName || seenNames.has(itemName)) continue;
      const rawPer = Number(srec.per);
      const per = Number.isFinite(rawPer)
        ? Math.max(1, Math.min(COUPON_SOURCE_MAX_PER, Math.round(rawPer)))
        : 1;
      seenNames.add(itemName);
      sources.push({ itemName, per });
      if (sources.length >= COUPON_SOURCE_MAX_PER_ITEM) break;
    }
    if (sources.length === 0) continue; // 연결이 하나도 없는 종류는 저장하지 않는다.
    seenKeys.add(itemKey);
    out.push({ itemKey, sources });
    if (out.length >= COUPON_MAX_ITEM_DEFS) break;
  }
  return out;
}

// 적립 연결의 저장 이력 전부(오래된 순) — 잘린 옛 적립 시각에 그 상품이 연결돼 있었는지 가릴 때만 읽는다.
async function couponSourceMapHistory(streamerId: string): Promise<CouponLinkSnapshot[]> {
  const rows = await supabaseFetchAll<{ id?: string; payload: { map?: unknown } | null; created_at: string }>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.coupon_source_map_updated&select=id,payload,created_at`,
    PAGE_CREATED_ASC,
  );
  return rows.map((row) => {
    const links = new Map<string, Set<string>>();
    for (const entry of cleanCouponSourceMap(row.payload?.map)) {
      links.set(entry.itemKey, new Set(entry.sources.map((s) => normalizeName(s.itemName)).filter(Boolean)));
    }
    return { atMs: Date.parse(row.created_at), links };
  });
}

// 적립 연결(스트리머별 최신 1건). audit_logs 재활용 — 스키마 변경 없음.
export async function couponSourceMapForStreamer(streamerId: string): Promise<CouponSourceMap[]> {
  const rows = await supabaseFetch<Array<{ payload: { map?: unknown } | null }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.coupon_source_map_updated&select=payload&order=created_at.desc&limit=1`,
  );
  return cleanCouponSourceMap(rows[0]?.payload?.map);
}

export async function setCouponSourceMap(
  streamer: StreamerRow,
  raw: unknown,
): Promise<CouponSourceMap[]> {
  // 실제 존재하는 쿠폰 종류만 남기려고 현재 쿠폰 종류 키를 함께 읽어 검증한다.
  const items = await couponItemsForStreamer(streamer.id);
  const validItemKeys = new Set(items.map((it) => it.key));
  const cleaned = cleanCouponSourceMap(raw, validItemKeys);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      streamer_id: streamer.id,
      action: "coupon_source_map_updated",
      actor: "operator",
      payload: { map: cleaned },
    }),
  });
  return cleaned;
}

// ---------- 쿠폰 연결 상품을 팬 시트·배송에서 "표시상" 제외 (2단계 조각 4) ----------
// 쿠폰으로 등록(연결)한 룰렛 상품은 이제 배송이 아니라 쿠폰으로 적립된다(조각 2·3).
// 그래서 팬 업보시트/배송관리의 "표시 계산"에서만 그 상품을 뺀다 — 원본 upbo_entries·
// computeHoldings·판정은 무수정, 획득 기록(전체 이력) 탭은 그대로 유지한다.
// 매핑이 0개면 빈 Set → 필터가 원본 holdings 를 그대로 돌려줘 회귀가 없다(최우선 안전선).

// 연결된 모든 상품명을 normalizeName(공백/대소문자 흡수, 조각 2·3 매칭과 동일)한 집합.
export function couponExcludedNameSet(sourceMap: CouponSourceMap[]): Set<string> {
  const set = new Set<string>();
  for (const entry of sourceMap) {
    for (const source of entry.sources) {
      const key = normalizeName(source.itemName);
      if (key) set.add(key);
    }
  }
  return set;
}

// 표시용 holdings 필터: 각 보유자의 items 중 상품명이 excluded 에 든 것만 제거한다.
// - 쿠폰상품+일반상품을 함께 가진 보유자는 일반상품만 남는다(통째 제외 아님).
// - 쿠폰상품만 가진 보유자는 items 가 비어 자연 제외된다.
// - excluded 가 비면(매핑 0개) 원본 배열을 그대로(동일 참조) 돌려준다 = 회귀 0.
export function filterHoldingsByExcludedNames(
  holdings: ViewerHolding[],
  excluded: Set<string>,
): ViewerHolding[] {
  if (excluded.size === 0) return holdings;
  const result: ViewerHolding[] = [];
  for (const h of holdings) {
    const kept = h.items.filter((it) => !excluded.has(normalizeName(it.itemName)));
    if (kept.length === h.items.length) {
      result.push(h); // 제외 대상 없음 — 원본 holding 그대로(불필요한 재계산 회피)
      continue;
    }
    if (kept.length === 0) continue; // 쿠폰상품만 보유 → 통째 빠짐
    result.push({
      ...h,
      items: kept,
      maxProb: kept.reduce((m, it) => Math.max(m, it.probability), 0),
      total: kept.reduce((sum, it) => sum + it.quantity, 0),
    });
  }
  return result;
}

// 팬 시트 렌더(page.tsx)용 슬러그 기준 연결 상품명 집합. 팬 모드에선 쿠폰 잔액/이벤트까지
// 읽을 필요가 없어(공개 화면 성능) source map 만 로드한다. getCouponStateBySlug 와 같은
// 얇은 슬러그 로더 패턴 — 조각 1 로직 무수정 재사용. 테이블 미적용/조회 실패는 호출부에서 처리.
export async function getCouponExcludedNamesBySlug(slug: string): Promise<Set<string>> {
  const streamer = await requireStreamer(slug);
  const sourceMap = await couponSourceMapForStreamer(streamer.id);
  return couponExcludedNameSet(sourceMap);
}

// ---------- 팬 쿠폰 탭 전용: 잔액만 얇게 읽기 (읽기 전용) ----------
// 공개 팬 화면 성능을 위해 이벤트·소스맵·종류정의는 로드하지 않는다(getCouponStateBySlug 는 관리자용).
// coupon_balances 행에 nickname·item_name 이 이미 있어 추가 조인이 필요 없다.
// 잔액 0(다 쓴 쿠폰)도 그대로 반환하고, 표시 규칙(0=사용완료 표기)은 lib/fanCouponView.ts 가 담당.
// 조회 실패/테이블 미적용은 호출부에서 처리한다 — 팬 화면은 null 로 받아 "빈 장부"와 구분 표시.
export async function getCouponBalancesForFan(slug: string): Promise<CouponBalance[]> {
  const streamer = await requireStreamer(slug);
  const rows = await supabaseFetch<CouponBalanceRow[]>(
    `/${tableName("coupon_balances")}?streamer_id=eq.${streamer.id}&select=*&order=updated_at.desc&limit=5000`,
  );
  return rows.map(mapCouponBalance);
}

// 팬 쿠폰 탭 "노출 여부" 판단용: 쿠폰 종류를 등록한 스트리머만 팬 화면에 쿠폰 탭이 생긴다.
// 종류 정의(audit_logs 최신 1건)만 얇게 읽는다 — 잔액·이벤트 없이 가벼운 조회 1회.
export async function getCouponItemsBySlug(slug: string): Promise<CouponItemDef[]> {
  const streamer = await requireStreamer(slug);
  return couponItemsForStreamer(streamer.id);
}

// ---------- 쿠폰 자동 적립 (2단계 조각 2: 룰렛 당첨 → 연결된 쿠폰 자동 적립) ----------
// 조각 1(CouponSourceMap)의 연결을 실제로 적용한다: applyResults 가 "이번에 처음 기록되는
// 새 당첨(record decision)"을 저장할 때, 연결된 쿠폰을 자동으로 쌓는다.
// 적립 저장 규약은 saveCouponChanges 와 동일하다(viewer_key = 계정ID 우선·닉네임 폴백,
// balances upsert + coupon_events insert). 스키마 변경 없음(coupon_events.note/created_by 활용).

// 한 번의 적립 대상(시청자·쿠폰 종류 단위로 합산됨).
export type CouponAccrual = {
  viewerKey: string;
  nickname: string;
  accountId: string;
  itemKey: string;
  itemName: string; // 쿠폰 표시명 스냅샷(events.item_name 에 남김)
  delta: number;
  sourceKeys: string[]; // 이 적립에 기여한 당첨들의 sourceKey(재적립 방지 참조용)
  // 키별 증가분(합 = delta). 적립 이벤트를 메모 500자 미만 조각으로 나눌 때 쓴다(lib/couponNotes.ts).
  parts?: AccrualPart[];
};

// 자동 적립 이벤트의 note 접두사(COUPON_AUTO_NOTE_PREFIX)는 lib/couponNotes.ts — created_by="auto" 와 함께
// 화면/재적립 방지에서 자동분을 구분한다.

// 순수 계산 함수(부작용 없음 — 단위 테스트용).
// record decision 들 × 연결(sourceMap)을 받아 적립 목록을 만든다.
// - sourceMap 을 {상품명(normalize) → [{itemKey, per}]} 인덱스로. 한 상품이 여러 쿠폰에 연결될 수 있어 배열.
// - 각 당첨의 상품명이 인덱스에 있으면 적립: 개수 = per × max(1, 당첨수량(effectiveCount)).
// - 같은 (viewerKey, itemKey) 는 합산.
// - 연결이 없으면(sourceMap 빈 배열) 아무것도 반환하지 않는다(매핑 미설정 스트리머 = 기존 동작 그대로).
export function computeCouponAccruals(
  recordDecisions: ReconcileDecision[],
  sourceMap: CouponSourceMap[],
  couponItems: CouponItemDef[] = [],
): CouponAccrual[] {
  if (!Array.isArray(sourceMap) || sourceMap.length === 0) return [];
  // 상품명(정규화) → [{itemKey, per}] 인덱스. reconcile 상품 매칭과 동일하게 normalizeName 로 맞춘다.
  const index = new Map<string, Array<{ itemKey: string; per: number }>>();
  for (const entry of sourceMap) {
    for (const source of entry.sources) {
      const nameKey = normalizeName(source.itemName);
      if (!nameKey) continue;
      if (!index.has(nameKey)) index.set(nameKey, []);
      index.get(nameKey)!.push({ itemKey: entry.itemKey, per: source.per });
    }
  }
  if (index.size === 0) return [];
  const nameByKey = new Map(couponItems.map((it) => [it.key, it.name]));

  const acc = new Map<string, CouponAccrual>();
  for (const decision of recordDecisions) {
    if (!decision || decision.decision !== "record") continue;
    const result = decision.result;
    const targets = index.get(normalizeName(result?.itemName));
    if (!targets || targets.length === 0) continue;
    const accountId = normalizeAccountId(result.fanId);
    const nickname = cleanText(result.fanNickname);
    const viewerKey = accountId || nickname;
    if (!viewerKey) continue;
    const rawCount = Number(decision.effectiveCount ?? 1);
    const winCount = Number.isFinite(rawCount) ? Math.max(1, Math.floor(rawCount)) : 1;
    const sourceKey = cleanText(decision.sourceKey);
    for (const { itemKey, per } of targets) {
      const delta = per * winCount;
      if (delta <= 0) continue;
      const mapKey = `${viewerKey}@@${itemKey}`;
      const cur = acc.get(mapKey);
      if (cur) {
        cur.delta += delta;
        if (sourceKey && !cur.sourceKeys.includes(sourceKey)) cur.sourceKeys.push(sourceKey);
        if (sourceKey) {
          const part = cur.parts!.find((p) => p.sourceKey === sourceKey);
          if (part) part.delta += delta;
          else cur.parts!.push({ sourceKey, delta });
        }
      } else {
        acc.set(mapKey, {
          viewerKey,
          nickname,
          accountId,
          itemKey,
          itemName: nameByKey.get(itemKey) || itemKey,
          delta,
          sourceKeys: sourceKey ? [sourceKey] : [],
          parts: sourceKey ? [{ sourceKey, delta }] : [],
        });
      }
    }
  }
  return [...acc.values()].filter((a) => a.delta > 0);
}

// 이미 자동 적립된 sourceKey 집합(재적립 2차 방어). created_by="auto" 이벤트의 note 에 심긴 참조를 읽는다.
// 옛 코드가 500자에서 자른 note 는 마지막 조각을 버리고, 그 (시청자, 쿠폰)·적립 시각을 truncated 로 돌려준다
// (소급이 그 시각 이전 당첨을 "확인 불가"로 빼도록 — lib/couponNotes.ts 머리 주석).
// withTruncationMarks=false(실시간 반영 경로)면 잘림 표시에만 쓰는 viewer_key·item_key 를 읽지 않는다 —
// 반영 때마다 전량을 읽는 조회라 전송량을 늘리지 않으려는 것(리뷰 L7). 열쇠 집합은 같다.
async function autoAccrualIndex(
  streamerId: string,
  { withTruncationMarks = true }: { withTruncationMarks?: boolean } = {},
): Promise<{ keys: Set<string>; truncated: TruncatedAccrualMark[] }> {
  const rows = await supabaseFetchAll<{
    id?: string;
    note: string | null;
    created_at?: string;
    viewer_key?: string | null;
    item_key?: string | null;
  }>(
    `/${tableName("coupon_events")}?streamer_id=eq.${streamerId}&created_by=eq.auto&select=id,note,created_at${withTruncationMarks ? ",viewer_key,item_key" : ""}`,
    PAGE_CREATED_DESC,
  );
  const keys = new Set<string>();
  const truncated: TruncatedAccrualMark[] = [];
  for (const row of rows) {
    const parsed = parseAutoAccrualNote(row.note);
    if (!parsed) continue;
    for (const key of parsed.keys) keys.add(key);
    if (parsed.truncated && row.viewer_key && row.item_key && row.created_at) {
      truncated.push({ viewerKey: row.viewer_key, itemKey: row.item_key, createdAt: row.created_at });
    }
  }
  return { keys, truncated };
}

// 적립 저장(saveCouponChanges 규약 재사용): balances upsert(기존 잔액+delta, 0~상한 클램프)
// + coupon_events insert(action_type="grant", created_by="auto", note=자동 참조). 스키마 변경 없음.
async function accrueCouponsForRecords(
  streamer: StreamerRow,
  accruals: CouponAccrual[],
): Promise<{ accrued: number; totalDelta: number }> {
  if (accruals.length === 0) return { accrued: 0, totalDelta: 0 };
  const existing = await supabaseFetch<CouponBalanceRow[]>(
    `/${tableName("coupon_balances")}?streamer_id=eq.${streamer.id}&select=*&limit=5000`,
  );
  type Working = {
    viewer_key: string;
    nickname: string | null;
    account_id: string | null;
    item_key: string;
    item_name: string;
    balance: number;
  };
  const working = new Map<string, Working>();
  for (const row of existing) {
    working.set(`${row.viewer_key}@@${row.item_key}`, {
      viewer_key: row.viewer_key,
      nickname: row.nickname,
      account_id: row.account_id,
      item_key: row.item_key,
      item_name: row.item_name,
      balance: row.balance,
    });
  }

  const now = new Date().toISOString();
  const touched = new Map<string, Working>();
  const eventRows: Array<Record<string, unknown>> = [];
  let totalDelta = 0;
  let accruedPairs = 0; // (시청자, 쿠폰) 단위 적립 수 — 이벤트는 메모 길이 때문에 여러 줄일 수 있다

  for (const accrual of accruals) {
    const itemKey = String(accrual.itemKey || "").trim().toLowerCase();
    if (!COUPON_ITEM_KEY_RE.test(itemKey)) continue;
    const viewerKey = String(accrual.viewerKey || "").trim();
    if (!viewerKey) continue;
    const delta = Number(accrual.delta);
    if (!Number.isFinite(delta) || delta <= 0) continue;

    const mapKey = `${viewerKey}@@${itemKey}`;
    const cur = working.get(mapKey);
    const prev = cur?.balance ?? 0;
    const next = Math.max(0, Math.min(COUPON_MAX_BALANCE, prev + Math.floor(delta)));
    if (next === prev) continue;

    const itemName =
      (typeof accrual.itemName === "string" && accrual.itemName.trim().slice(0, 40)) ||
      cur?.item_name ||
      itemKey;
    const merged: Working = {
      viewer_key: viewerKey,
      nickname: accrual.nickname?.trim().slice(0, 80) || cur?.nickname || null,
      account_id: normalizeAccountId(accrual.accountId) || cur?.account_id || null,
      item_key: itemKey,
      item_name: itemName,
      balance: next,
    };
    working.set(mapKey, merged);
    touched.set(mapKey, merged);
    // note 를 자르지 않는다 — 키 묶음마다 이벤트를 나눠 각 note 를 500자 미만으로(재적립 방지 열쇠 보존).
    for (const slice of splitAccrualIntoEvents({ sourceKeys: accrual.sourceKeys, parts: accrual.parts, prev, next })) {
      eventRows.push({
        streamer_id: streamer.id,
        viewer_key: viewerKey,
        nickname: merged.nickname,
        item_key: itemKey,
        item_name: itemName,
        delta: slice.next - slice.previous,
        action_type: "grant",
        previous_count: slice.previous,
        next_count: slice.next,
        note: slice.note,
        created_by: "auto",
        created_at: now,
      });
    }
    accruedPairs += 1;
    totalDelta += next - prev;
  }

  if (touched.size > 0) {
    await supabaseFetch(
      `/${tableName("coupon_balances")}?on_conflict=streamer_id,viewer_key,item_key`,
      {
        method: "POST",
        headers: { prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(
          [...touched.values()].map((v) => ({ streamer_id: streamer.id, ...v, updated_at: now })),
        ),
      },
    );
    await supabaseFetch(`/${tableName("coupon_events")}`, {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify(eventRows),
    });
  }
  return { accrued: accruedPairs, totalDelta };
}

// ---------- 쿠폰 자동 적립: 교환 유입분 ----------
// 교환으로 "받은 상품"도 룰렛 당첨과 똑같이 쿠폰 연결이면 자동 적립한다.
// (교환 받은 entry 는 status=pending 이라 조각 2(수집 반영)·조각 3(소급, status=record만)
//  어느 경로에도 안 잡혀서 생기던 빈틈을 막는 조각. 계산은 조각 2를 그대로 재사용한다.)

// 교환으로 받은 상품 1건 → record ReconcileDecision 어댑터(순수).
// couponBackfillEntryToDecision 과 같은 최소-필드 캐스팅 패턴 — computeCouponAccruals 가 읽는
// 필드(decision / result.itemName·fanId·fanNickname / effectiveCount / sourceKey)만 채운다.
export function exchangeReceiveToDecision(input: {
  itemName: string;
  quantity: number;
  fanId: string;
  fanNickname: string;
  sourceKey: string;
}): ReconcileDecision {
  const result = {
    itemName: input.itemName,
    fanId: input.fanId,
    fanNickname: input.fanNickname,
  } as unknown as NormalizedResult;
  const rawCount = Number(input.quantity);
  return {
    sourceKey: input.sourceKey,
    decision: "record",
    reason: "exchange",
    result,
    catalogItem: null,
    effectiveCount: Number.isFinite(rawCount) ? Math.max(1, Math.floor(rawCount)) : 1,
  } as unknown as ReconcileDecision;
}

// 교환 묶음(exchangeGroupId)으로 자동 적립된 쿠폰을 회수한다(되돌리기의 짝).
// 대상 식별: created_by="auto" grant 이벤트의 note 참조키가 "exchange:<groupId>:" 를 포함하는 것만.
// (룰렛 자동 적립의 sourceKey 는 exchange: 프리픽스를 절대 안 쓰므로 오인 회수 없음.)
// 잔액은 0 밑으로 안 내려간다 — 팬이 이미 써버린 만큼은 회수 불가(기존 장부 클램프 규칙 그대로).
async function revokeCouponAccrualsForExchange(
  streamer: StreamerRow,
  exchangeGroupId: string,
): Promise<{ revoked: number; totalDelta: number }> {
  const grants = await supabaseFetch<CouponEventRow[]>(
    `/${tableName("coupon_events")}?streamer_id=eq.${streamer.id}&created_by=eq.auto&action_type=eq.grant&note=like.${COUPON_AUTO_NOTE_PREFIX}*exchange:${exchangeGroupId}:*&select=*`,
  );
  if (grants.length === 0) return { revoked: 0, totalDelta: 0 };

  const existing = await supabaseFetch<CouponBalanceRow[]>(
    `/${tableName("coupon_balances")}?streamer_id=eq.${streamer.id}&select=*&limit=5000`,
  );
  const balanceByKey = new Map(existing.map((row) => [`${row.viewer_key}@@${row.item_key}`, row]));

  const now = new Date().toISOString();
  const upserts: Array<Record<string, unknown>> = [];
  const eventRows: Array<Record<string, unknown>> = [];
  let totalDelta = 0;
  // 적립은 메모 500자 제한 때문에 (시청자, 쿠폰)당 여러 줄일 수 있다(lib/couponNotes.ts) — 같은 쌍은 합쳐서
  // 1번만 회수한다. 같은 잔액 행을 한 요청에서 두 번 upsert 하면 Postgres 가 거부한다.
  const grantByPair = new Map<string, { row: CouponEventRow; delta: number }>();
  for (const g of grants) {
    const mapKey = `${g.viewer_key}@@${g.item_key}`;
    const d = Math.max(0, Number(g.delta) || 0);
    const acc = grantByPair.get(mapKey);
    if (acc) acc.delta += d;
    else grantByPair.set(mapKey, { row: g, delta: d });
  }
  for (const [mapKey, { row: g, delta: grantDelta }] of grantByPair) {
    const cur = balanceByKey.get(mapKey);
    const prev = cur?.balance ?? 0;
    const next = Math.max(0, prev - grantDelta);
    if (next === prev) continue;
    if (cur) cur.balance = next;
    upserts.push({
      streamer_id: streamer.id,
      viewer_key: g.viewer_key,
      // 닉네임은 현재 잔액 행 값 우선(적립 함수와 같은 규칙) — 옛 grant 의 닉네임으로 덮지 않는다.
      nickname: cur?.nickname ?? g.nickname,
      account_id: cur?.account_id ?? null,
      item_key: g.item_key,
      item_name: g.item_name,
      balance: next,
      updated_at: now,
    });
    eventRows.push({
      streamer_id: streamer.id,
      viewer_key: g.viewer_key,
      nickname: g.nickname,
      item_key: g.item_key,
      item_name: g.item_name,
      delta: next - prev,
      action_type: "adjust",
      previous_count: prev,
      next_count: next,
      // COUPON_AUTO_NOTE_PREFIX 로 시작하지 않는 note — autoAccrualIndex(재적립 방어)가
      // 회수 이벤트를 적립 참조로 오독하지 않게 한다.
      note: `교환 되돌리기 회수 (exchange:${exchangeGroupId})`.slice(0, 500),
      created_by: "auto",
      created_at: now,
    });
    totalDelta += prev - next;
  }

  if (upserts.length > 0) {
    await supabaseFetch(
      `/${tableName("coupon_balances")}?on_conflict=streamer_id,viewer_key,item_key`,
      {
        method: "POST",
        headers: { prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(upserts),
      },
    );
    await supabaseFetch(`/${tableName("coupon_events")}`, {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify(eventRows),
    });
  }
  return { revoked: eventRows.length, totalDelta };
}

// ---------- 쿠폰 소급 적립 (2단계 조각 3: 과거 당첨을 쿠폰으로 소급) ----------
// 조각 2(computeCouponAccruals·accrueCouponsForRecords·autoAccrualIndex)를 그대로 재사용한다.
// 핵심 아이디어: 저장된 record 당첨(mapEntry) 을 record ReconcileDecision 으로 "어댑트"하면
// 조각 2의 순수 계산(computeCouponAccruals)을 코드 복제 없이 재사용할 수 있다.
// 판정/entry/정가/applyResults 는 전혀 건드리지 않는 순수 추가 레인이다.

// 소급 계산에 필요한 저장된 record 당첨 행의 최소 형태(mapEntry 결과의 부분집합).
export type CouponBackfillEntry = {
  sourceKey: string;
  status: string;
  itemName: string;
  fanId: string;
  fanNickname: string;
  effectiveCount: number;
  donateTimeText: string;
  // 원본 후원 유형(미션 정산 뭉치 제외 판별용). 옛 픽스처 호환을 위해 선택 필드.
  donationType?: string;
  // 기록이 저장된 시각(upbo_entries.created_at). 잘린 옛 적립 메모 이전 당첨을 "확인 불가"로 가를 때 쓴다.
  createdAt?: string;
};

// 소급 적립 대상 여부(순수). 미션 성공 정산 뭉치로 기록된 옛 유령 업보(계정 없음·닉네임=미션명)는 적립 키가
// 닉네임으로 떨어져 미션명 앞으로 쿠폰이 쌓이므로 제외한다 — 판정 규칙(reconcileResults)이 앞으로의 유입은 막지만
// 이미 upbo_entries 에 있는 건은 여기서 걸러야 한다(리뷰 지적 2026-09-09).
export function isCouponBackfillEligible(entry: Pick<CouponBackfillEntry, "donationType">): boolean {
  return !isMissionSettlementType(entry.donationType);
}

export type CouponBackfillPeriod = { from?: string; to?: string };

export type CouponBackfillRow = {
  viewerKey: string;
  nickname: string;
  accountId: string;
  itemKey: string;
  itemName: string;
  delta: number;
  entryCount: number; // 이 시청자·쿠폰에 기여한 당첨(sourceKey) 수
};

export type CouponBackfillPreview = {
  rows: CouponBackfillRow[];
  totalDelta: number; // 새로 적립될 쿠폰 총 개수
  totalEntries: number; // 적립에 기여한 당첨 수(합산)
  parseFailedCount: number; // 기간 지정 시 시각 해석 실패로 제외된 당첨 수
  consideredCount: number; // 기간·재적립제외 통과한 record 당첨 수
  alreadyAccruedCount: number; // 이미 자동 적립돼 제외된 당첨 수
  // 잘린 옛 적립 메모 때문에 이미 받았는지 알 수 없어 자동 적립에서 뺀 당첨 수·(시청자, 쿠폰)별 내역.
  uncertainCount: number;
  uncertainRows: CouponBackfillUncertainRow[];
  appliedPeriod: { from: string | null; to: string | null }; // 실제 적용된 기간(KST ISO), 미지정이면 null
};

// 화면용 확인 불가 줄: 열쇠 목록 대신 상품별 건수와 기준 시각(cutoffAt = 이 시각 이전 당첨).
export type CouponBackfillUncertainRow = Omit<UncertainAccrualRow, "sourceKeys"> & {
  products: Array<{ name: string; count: number }>;
};

// 저장된 record 당첨 행 → record ReconcileDecision 어댑터(순수).
// computeCouponAccruals 는 decision.decision / result.itemName / result.fanId /
// result.fanNickname / effectiveCount / sourceKey 만 읽으므로 그 필드만 채워 캐스팅한다
// (tests/coupon-accrual.test.ts 의 rec() 와 동일한 최소-필드 캐스팅 패턴).
export function couponBackfillEntryToDecision(entry: CouponBackfillEntry): ReconcileDecision {
  const result = {
    itemName: entry.itemName,
    fanId: entry.fanId,
    fanNickname: entry.fanNickname,
  } as unknown as NormalizedResult;
  const rawCount = Number(entry.effectiveCount ?? 1);
  return {
    sourceKey: entry.sourceKey,
    decision: "record",
    reason: "backfill",
    result,
    catalogItem: null,
    effectiveCount: Number.isFinite(rawCount) ? Math.max(1, Math.floor(rawCount)) : 1,
  } as unknown as ReconcileDecision;
}

// 기간 필터(순수). from/to 가 하나라도 주어지면 각 당첨의 donateTimeText 를 parseDonateTime 으로
// 해석(KST)해 범위(양끝 포함) 안만 통과. from/to 도 parseDonateTime 으로 해석하므로 datetime-local
// 입력("YYYY-MM-DDTHH:MM")을 KST 로 맞춰 비교한다(당첨 시각과 동일 기준). 해석 실패분(형식 불일치·빈
// 값)은 별도 카운트하고 기본 제외(후원집계 "시간 해석 실패 N건" 선례). from/to 둘 다 없으면 전체 통과.
export function filterCouponEntriesByPeriod<T extends { donateTimeText: string }>(
  entries: T[],
  period: CouponBackfillPeriod,
): { included: T[]; parseFailedCount: number; fromIso: string | null; toIso: string | null } {
  const fromIso = period.from ? parseDonateTime(period.from) : null;
  const toIso = period.to ? parseDonateTime(period.to) : null;
  const fromMs = fromIso ? Date.parse(fromIso) : null;
  const toMs = toIso ? Date.parse(toIso) : null;
  if (fromMs === null && toMs === null) {
    return { included: entries, parseFailedCount: 0, fromIso: null, toIso: null };
  }
  const included: T[] = [];
  let parseFailedCount = 0;
  for (const entry of entries) {
    const iso = parseDonateTime(entry.donateTimeText || "");
    const ms = iso ? Date.parse(iso) : NaN;
    if (Number.isNaN(ms)) {
      parseFailedCount++;
      continue;
    }
    if (fromMs !== null && ms < fromMs) continue;
    if (toMs !== null && ms > toMs) continue;
    included.push(entry);
  }
  return { included, parseFailedCount, fromIso, toIso };
}

// 취소 이벤트 → entry 별 "아직 살아 있는 취소 수량"(순수). 되돌려진 취소(admin_adjustment 의
// revertOfEventId)는 빼고, quantity_delta 가 없는 옛 취소는 전량 취소(null)로 본다.
// 소급 적립이 "기록 삭제"로 지운 당첨을 쿠폰으로 되살리지 않게 쓴다.
export type CouponBackfillCancelEvent = {
  id: string;
  upboEntryId: string;
  eventType: string;
  quantityDelta?: number | null;
  revertOfEventId?: string | null;
};

export function cancelledQuantityByEntry(events: CouponBackfillCancelEvent[]): Map<string, number | null> {
  const reverted = new Set<string>();
  for (const ev of events) {
    if (ev.eventType === "admin_adjustment" && ev.revertOfEventId) reverted.add(ev.revertOfEventId);
  }
  const out = new Map<string, number | null>();
  for (const ev of events) {
    if (ev.eventType !== "cancel" && ev.eventType !== "void") continue;
    if (reverted.has(ev.id)) continue;
    const cur = out.get(ev.upboEntryId);
    if (cur === null) continue; // 이미 전량 취소로 확정
    const q = Number(ev.quantityDelta);
    if (ev.quantityDelta === null || ev.quantityDelta === undefined || !Number.isFinite(q)) {
      out.set(ev.upboEntryId, null);
    } else {
      out.set(ev.upboEntryId, (cur ?? 0) + Math.max(0, q));
    }
  }
  return out;
}

// 소급 후보에 취소 수량을 반영(순수): 전량 취소면 제외, 부분 취소면 남은 수량만 센다.
// cancelled 가 비면 원본 배열 그대로(회귀 0).
export function applyCancelledQuantity<T extends { entryId: string; effectiveCount?: number | null }>(
  entries: T[],
  cancelled: Map<string, number | null>,
): T[] {
  if (cancelled.size === 0) return entries;
  const out: T[] = [];
  for (const e of entries) {
    const c = cancelled.get(e.entryId);
    if (c === undefined) {
      out.push(e);
      continue;
    }
    if (c === null) continue;
    const raw = Number(e.effectiveCount ?? 1);
    const remain = (Number.isFinite(raw) ? Math.max(1, Math.floor(raw)) : 1) - c;
    if (remain <= 0) continue;
    out.push({ ...e, effectiveCount: remain });
  }
  return out;
}

// 소급 대상 당첨을 읽는다(최신순). getStreamerState 와 동일한 upbo_entries 읽기 + mapEntry 매핑을
// 쓰되 소급에 필요한 필드만 추린다(슬러그는 불필요하므로 "" 전달).
// ★status 는 DB CHECK 제약상 pending/completed/cancelled/hidden 뿐이고 "record" 라는 값은 존재하지
//   않는다 — 옛 조회(status=eq.record)는 항상 0건이라 소급이 한 번도 동작한 적이 없었다(9/8 리요 문의).
// ★취소는 status 컬럼이 아니라 upbo_item_events(cancel/void)로만 남는다. 그래서 이벤트를 따로 읽어
//   전량 취소는 제외하고 부분 취소는 남은 수량만 센다(되돌려진 취소는 복원된 것으로 본다).
async function recordEntriesForCouponBackfill(streamerId: string): Promise<CouponBackfillEntry[]> {
  const [rows, eventRows] = await Promise.all([
    // 소급 대상(당첨 기록)·취소 이벤트·기적립 열쇠는 같은 범위(전량)로 읽어야 한다 — 어느 하나만 1,000행에서
    // 잘리면 "이미 적립된 옛 당첨"이 새것으로 보여 이중 적립된다(Codex 적대 리뷰 2026-09-11).
    supabaseFetchAll<UpboEntryRow>(
      `/${tableName("upbo_entries")}?streamer_id=eq.${streamerId}&status=in.(pending,completed)&select=*`,
      PAGE_CREATED_DESC,
    ),
    supabaseFetchAll<{ id: string; upbo_entry_id: string; event_type: string; quantity_delta?: number | null; after_json?: unknown; created_at?: string }>(
      `/${tableName("upbo_item_events")}?streamer_id=eq.${streamerId}&event_type=in.(cancel,void,admin_adjustment)&select=id,upbo_entry_id,event_type,quantity_delta,after_json,created_at`,
      PAGE_CREATED_ASC,
    ),
  ]);
  const cancelled = cancelledQuantityByEntry(
    eventRows.map((ev) => {
      const after =
        ev.after_json && typeof ev.after_json === "object" ? (ev.after_json as Record<string, unknown>) : null;
      const rid = after?.revertOfEventId;
      return {
        id: ev.id,
        upboEntryId: ev.upbo_entry_id,
        eventType: ev.event_type,
        quantityDelta: ev.quantity_delta ?? null,
        revertOfEventId: typeof rid === "string" ? rid : null,
      };
    }),
  );
  const candidates = rows.map((row) => {
    const e = mapEntry(row, "");
    return {
      entryId: row.id,
      sourceKey: e.sourceKey,
      status: e.status,
      itemName: e.itemName,
      fanId: e.fanId,
      fanNickname: e.fanNickname,
      effectiveCount: e.effectiveCount,
      donateTimeText: e.donateTimeText,
      donationType: e.donationType,
      createdAt: row.created_at,
    };
  });
  return applyCancelledQuantity(candidates, cancelled).map((c) => ({
    sourceKey: c.sourceKey,
    status: c.status,
    itemName: c.itemName,
    fanId: c.fanId,
    fanNickname: c.fanNickname,
    effectiveCount: c.effectiveCount,
    donateTimeText: c.donateTimeText,
    donationType: c.donationType,
    createdAt: c.createdAt,
  }));
}

// 소급 계산 공통부(미리보기·반영이 같은 계산을 쓰도록 1곳으로). 저장은 하지 않는다.
async function computeCouponBackfill(
  streamer: StreamerRow,
  period: CouponBackfillPeriod,
): Promise<{ accruals: CouponAccrual[]; preview: CouponBackfillPreview }> {
  const [entries, sourceMap, couponItems, accrualIndex] = await Promise.all([
    // 미션 정산 뭉치 유령 기록은 소급 대상에서 제외(isCouponBackfillEligible).
    recordEntriesForCouponBackfill(streamer.id).then((rows) => rows.filter(isCouponBackfillEligible)),
    couponSourceMapForStreamer(streamer.id),
    couponItemsForStreamer(streamer.id),
    autoAccrualIndex(streamer.id),
  ]);
  const alreadyAccrued = accrualIndex.keys;
  const { included, parseFailedCount, fromIso, toIso } = filterCouponEntriesByPeriod(entries, period);
  // 이미 자동 적립된 sourceKey 는 빼서 "새로 적립될 것"만 남긴다(조각 2 재적립 방지와 동일 참조).
  const fresh = alreadyAccrued.size
    ? included.filter((e) => !alreadyAccrued.has(cleanText(e.sourceKey)))
    : included;
  const alreadyAccruedCount = included.length - fresh.length;
  const decisions = fresh.map(couponBackfillEntryToDecision);
  // 잘린 옛 적립 메모가 있는 (시청자, 쿠폰)의 그 이전 당첨은 이미 받았는지 알 수 없다 → 자동 적립에서 빼고 따로 센다.
  // 단 그 적립 시각에 상품이 그 쿠폰에 연결돼 있지 않았던 게 연결 이력으로 확실하면 확실 쪽(리뷰 M2) —
  // 잘린 적립이 있을 때만 이력을 읽는다.
  const createdAtByKey = new Map(fresh.map((e) => [cleanText(e.sourceKey), e.createdAt]));
  const wasLinkedAt =
    accrualIndex.truncated.length > 0
      ? couponLinkCheckFromHistory(
          await couponSourceMapHistory(streamer.id),
          new Map(fresh.map((e) => [cleanText(e.sourceKey), normalizeName(e.itemName)])),
        )
      : undefined;
  const { certain: accruals, uncertain } = splitAccrualsByTruncation(
    computeCouponAccruals(decisions, sourceMap, couponItems),
    accrualIndex.truncated,
    createdAtByKey,
    wasLinkedAt,
  );
  // 확인 불가 줄마다 어떤 상품 당첨인지 센다(스트리머가 "직접 줄지" 판단할 재료). 열쇠 자체는 화면으로 안 보낸다.
  const productNameByKey = new Map(fresh.map((e) => [cleanText(e.sourceKey), cleanText(e.itemName)]));
  const uncertainRows: CouponBackfillUncertainRow[] = uncertain.map(({ sourceKeys, ...row }) => {
    const counts = new Map<string, number>();
    for (const sourceKey of sourceKeys) {
      const name = productNameByKey.get(sourceKey) || "(상품 이름 없음)";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return { ...row, products: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) };
  });
  const rows: CouponBackfillRow[] = accruals.map((a) => ({
    viewerKey: a.viewerKey,
    nickname: a.nickname,
    accountId: a.accountId,
    itemKey: a.itemKey,
    itemName: a.itemName,
    delta: a.delta,
    entryCount: a.sourceKeys.length,
  }));
  const totalDelta = rows.reduce((sum, r) => sum + r.delta, 0);
  const totalEntries = rows.reduce((sum, r) => sum + r.entryCount, 0);
  return {
    accruals,
    preview: {
      rows,
      totalDelta,
      totalEntries,
      parseFailedCount,
      consideredCount: fresh.length,
      alreadyAccruedCount,
      uncertainCount: uncertain.reduce((sum, row) => sum + row.entryCount, 0),
      uncertainRows,
      appliedPeriod: { from: fromIso, to: toIso },
    },
  };
}

// 미리보기: 저장하지 않고 대조표만 반환한다. balances/events 를 절대 쓰지 않는다.
export async function previewCouponBackfill(
  streamer: StreamerRow,
  period: CouponBackfillPeriod,
): Promise<CouponBackfillPreview> {
  const { preview } = await computeCouponBackfill(streamer, period);
  return preview;
}

// 반영: 같은 계산 후 accrueCouponsForRecords 로 실제 적립(created_by="auto",
// note→autoAccrualIndex 재적립 방지 자동 작동). 화면 갱신용으로 최신 원장도 함께 반환한다.
export async function applyCouponBackfill(
  streamer: StreamerRow,
  period: CouponBackfillPeriod,
): Promise<
  { preview: CouponBackfillPreview; accrued: number; totalDelta: number } &
    Pick<CouponState, "balances" | "events">
> {
  const { accruals, preview } = await computeCouponBackfill(streamer, period);
  const result =
    accruals.length > 0
      ? await accrueCouponsForRecords(streamer, accruals)
      : { accrued: 0, totalDelta: 0 };
  const ledger = await couponLedgerForStreamer(streamer.id);
  return { preview, ...result, ...ledger };
}

// Server-rendered fan month view uses allocation hints without exposing them in the public state DTO.
export async function getFanDeliveryAssignmentsBySlug(slug: string) {
  const streamer = await requireStreamer(slug);
  return getDeliveryAssignments(streamer.id);
}

// ---------- 확프 하트비트·원격 스위치(수집 레인 1단계, 2026-10-12) ----------
// 하트비트(5분마다, 고빈도) = extension_status 테이블에 스트리머당 1행 덮어쓰기(upsert).
//   ★테이블은 sy 가 SQL Editor 로 만든다(supabase/migrations/20261012_extension_status.sql). 만들기 전엔
//     읽기는 "상태 없음"(회색), 쓰기는 저장 생략(false) — 앱·확프가 죽지 않는다(delivery_progress 폴백과 같은 방식).
// 원격 스위치(드묾) = audit_logs(action=extension_config_updated) 최신 1건 → 스키마 변경 없음.
// 판정·수집 저장 규칙(results/catalogs)은 건드리지 않는다.
const EXTENSION_CONFIG_ACTION = "extension_config_updated";

type ExtensionStatusRow = {
  streamer_id: string;
  updated_at: string;
  client_version?: string | null;
  payload: unknown;
};

function mapExtensionStatus(row: ExtensionStatusRow): ExtensionStatus {
  const payload = normalizeHeartbeat(row.payload);
  return { updatedAt: row.updated_at, clientVersion: row.client_version || payload.clientVersion, payload };
}

// 저장 성공 true, 테이블이 아직 없으면 false(그 외 오류는 throw).
export async function upsertExtensionStatus(
  streamerId: string,
  clientVersion: string,
  payload: HeartbeatPayload,
): Promise<boolean> {
  try {
    await supabaseFetch(`/${tableName("extension_status")}?on_conflict=streamer_id`, {
      method: "POST",
      headers: { prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        streamer_id: streamerId,
        updated_at: new Date().toISOString(),
        client_version: clientVersion,
        payload,
      }),
    });
    return true;
  } catch (error) {
    if (isMissingTableError(error)) return false;
    throw error;
  }
}

export async function getExtensionStatus(streamerId: string): Promise<ExtensionStatus | null> {
  try {
    const rows = await supabaseFetch<ExtensionStatusRow[]>(
      `/${tableName("extension_status")}?streamer_id=eq.${streamerId}&select=streamer_id,updated_at,client_version,payload&limit=1`,
    );
    return rows[0] ? mapExtensionStatus(rows[0]) : null;
  } catch (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
}

export async function getExtensionStatusMap(): Promise<Map<string, ExtensionStatus>> {
  try {
    const rows = await supabaseFetch<ExtensionStatusRow[]>(
      `/${tableName("extension_status")}?select=streamer_id,updated_at,client_version,payload&limit=1000`,
    );
    return new Map(rows.map((row) => [row.streamer_id, mapExtensionStatus(row)]));
  } catch (error) {
    if (isMissingTableError(error)) return new Map();
    throw error;
  }
}

export async function getExtensionConfig(streamerId: string): Promise<ExtensionConfig> {
  const rows = await supabaseFetch<Array<{ payload: unknown }>>(
    `/${tableName("audit_logs")}?streamer_id=eq.${streamerId}&action=eq.${EXTENSION_CONFIG_ACTION}&select=payload&order=created_at.desc&limit=1`,
  );
  return normalizeExtensionConfig(rows[0]?.payload);
}

// 목록용: 최신순으로 받아 스트리머별 처음 만난 행(=최신 1건)만. 운영 max-rows(1,000)로 잘려도 "전체 켜기/끄기"는
// 모든 스트리머를 한꺼번에 갱신하므로 각자 최신 1건은 최근 행 안에 남는다. 그 사이 다른 스트리머만 1,000번 넘게
// 바꾼 경우에만 옛 최신이 잘려 목록에 기본값으로 보일 수 있다(확프는 자기 최신 1건을 따로 읽어 영향 없음).
// 비용: action 단독 조건이라 색인(streamer_id, action, created_at) 앞열을 못 써 audit_logs 를 훑는다 —
// /admin(sy 전용)·전체 스위치 때만 부르고 돌려받는 행은 적다. 고빈도 하트비트는 getExtensionConfig(색인 사용).
export async function getExtensionConfigMap(): Promise<Map<string, ExtensionConfig>> {
  const rows = await supabaseFetch<Array<{ streamer_id: string | null; payload: unknown }>>(
    `/${tableName("audit_logs")}?action=eq.${EXTENSION_CONFIG_ACTION}&select=streamer_id,payload,created_at&order=created_at.desc&limit=2000`,
  );
  const map = new Map<string, ExtensionConfig>();
  for (const row of rows) {
    if (row.streamer_id && !map.has(row.streamer_id)) map.set(row.streamer_id, normalizeExtensionConfig(row.payload));
  }
  return map;
}

function extensionConfigEvent(streamerId: string, config: ExtensionConfig) {
  return { streamer_id: streamerId, action: EXTENSION_CONFIG_ACTION, actor: "operator", payload: config };
}

// 온 키만 바꾸고 나머지는 최신 값 유지해 한 줄로 다시 적는다(fan_reveal_updated 와 같은 방식).
export async function setExtensionConfig(streamer: StreamerRow, patch: Partial<ExtensionConfig>): Promise<ExtensionConfig> {
  const next = mergeExtensionConfig(await getExtensionConfig(streamer.id), patch);
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify(extensionConfigEvent(streamer.id, next)),
  });
  return next;
}

// 전체 스위치(긴급 끄기 등): 스트리머마다 자기 최신 설정에 patch 를 얹은 이벤트 1건씩, 한 번의 POST 로 추가.
export async function setExtensionConfigForAll(patch: Partial<ExtensionConfig>): Promise<number> {
  const [streamers, configMap] = await Promise.all([
    supabaseFetch<Array<{ id: string }>>(`/${tableName("streamers")}?select=id&limit=1000`),
    getExtensionConfigMap(),
  ]);
  if (streamers.length === 0) return 0;
  const events = streamers.map((s) =>
    extensionConfigEvent(s.id, mergeExtensionConfig(configMap.get(s.id) ?? normalizeExtensionConfig(null), patch)),
  );
  await supabaseFetch(`/${tableName("audit_logs")}`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify(events),
  });
  return events.length;
}

// 서버가 가진 최신 원본(results) 수집 시각. ★raw_imports 는 새 기록이 생긴 수집만 저장된다(applyResultsForStreamer).
export async function latestRawCaptureAt(streamerId: string): Promise<string | null> {
  const rows = await supabaseFetch<Array<{ captured_at: string | null }>>(
    `/${tableName("raw_imports")}?streamer_id=eq.${streamerId}&type=eq.results&captured_at=not.is.null&select=captured_at&order=captured_at.desc&limit=1`,
  );
  return rows[0]?.captured_at ?? null;
}

// 최근 N일 raw_imports(results)에 이미 있는 행의 열쇠 — 확프 재설치 직후 "본 키 캐시" 시드용(읽기 전용).
// 확프와 같은 규칙으로 다시 만든다(lib/extensionStatus.knownKeysFromRawRows). raw 전체 대신 rows 만 받는다.
// ★한계: raw_imports 는 새 기록이 생긴 수집만 저장되므로, 평범한 당첨뿐이던 수집·순수 후원만 있던 수집의 행은
//   여기 없다 → 확프가 그런 행은 다시 보낸다(서버 판정은 duplicate/ignore 로 흡수, 정가 소급 위험은 남음).
export async function knownSourceKeysForStreamer(
  streamerId: string,
  days: number,
): Promise<{ resultKeys: string[]; donationKeys: string[] }> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = await supabaseFetchAll<{ id?: string; captured_at?: string; rows?: unknown }>(
    `/${tableName("raw_imports")}?streamer_id=eq.${streamerId}&type=eq.results&captured_at=gte.${encodeQuery(since)}&select=id,captured_at,rows:raw->rows`,
    [{ column: "captured_at", dir: "asc" }, { column: "id", dir: "asc" }],
  );
  return knownKeysFromRawRows(rows.map((row) => row.rows));
}

// 스트리머 관리자 화면 상단 확프 상태 줄 전용(관리자 모드에서만 호출): 스트리머 1 + (상태·설정·원본 최신) 병렬 3.
export async function getExtensionConsoleBySlug(slug: string): Promise<{
  status: ExtensionStatus | null;
  config: ExtensionConfig;
  serverNewestCaptureAt: string | null;
}> {
  const streamer = await requireStreamer(slug);
  const [status, config, serverNewestCaptureAt] = await Promise.all([
    getExtensionStatus(streamer.id),
    getExtensionConfig(streamer.id),
    latestRawCaptureAt(streamer.id),
  ]);
  return { status, config, serverNewestCaptureAt };
}
