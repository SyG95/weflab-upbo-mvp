"use client";

// 관리자용 "시청자 이름 표시" 설정. 닉네임을 바꾼 시청자를 시트에 어떤 이름으로 보여 줄지
// 스트리머별로 고른다. 기본 off(바꾸지 않음)라 켜지 않으면 이 기능이 없던 때와 똑같다.
// 규칙은 lib/viewerDisplayName.ts, 저장은 audit_logs 오버레이(viewer_name_mode_updated).
// 인증은 관리자 로그인 세션(쿠키). fetch/UX 패턴은 FanDeliveryModeForm 을 따른다.

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ViewerNameMode } from "../../lib/viewerDisplayName";
import styles from "./signatureCounts.module.css";

const OPTIONS: { value: ViewerNameMode; label: string; desc: string; example: string }[] = [
  {
    value: "off",
    label: "쓰지 않음 (기본)",
    desc: "이름을 바꾸지 않아요. 지금 보이는 그대로입니다.",
    example: "봄토끼 → 여름토끼로 닉네임을 바꾼 시청자가 계속 \"봄토끼\"로 보여요.",
  },
  {
    value: "manual",
    label: "내가 정한 시청자만 바꾸기",
    desc: "배송 관리에서 이름을 직접 정한 시청자만 그 이름으로 보여요. 나머지는 그대로예요.",
    example: "\"봄토끼\"로 보이던 시청자를 \"여름토끼\"로 정하면 그 사람만 바뀌어요.",
  },
  {
    value: "auto",
    label: "가장 최근 닉네임으로 자동 표시",
    desc: "닉네임을 바꾼 시청자가 자동으로 최근 닉네임으로 보여요. 직접 정한 이름이 있으면 그 이름이 먼저예요.",
    example: "따로 손대지 않아도 \"여름토끼\"로 보여요. 계정 ID가 없는 시청자는 바뀌지 않아요.",
  },
];

export default function ViewerNameModeForm({ slug, initial }: { slug: string; initial: ViewerNameMode }) {
  const [mode, setMode] = useState<ViewerNameMode>(initial);
  const [saved, setSaved] = useState<ViewerNameMode>(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const router = useRouter();

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/s/${encodeURIComponent(slug)}/viewer-name-mode`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        setMsg({ kind: "err", text: data?.error || "저장 실패 — 다시 시도해 주세요." });
      } else {
        setSaved(mode);
        setMsg({
          kind: "ok",
          text:
            mode === "off"
              ? "저장됐어요! 이름을 바꾸지 않고 원래대로 보여요. 정해 둔 이름은 지워지지 않아서 다시 켜면 돌아와요."
              : "저장됐어요! 이름은 배송 관리 맨 위 \"닉네임 바뀐 시청자\" 버튼이나 시청자 옆 \"메모·이름\"에서 정해요.",
        });
        router.refresh();
      }
    } catch {
      setMsg({ kind: "err", text: "네트워크 오류로 저장하지 못했어요." });
    } finally {
      setSaving(false);
    }
  }

  const current = OPTIONS.find((o) => o.value === mode) ?? OPTIONS[0];

  return (
    <div>
      <div className={styles.rows}>
        {OPTIONS.map((o) => (
          <label key={o.value} className={styles.row} style={{ alignItems: "flex-start", cursor: "pointer" }}>
            <input
              type="radio"
              name="viewerNameMode"
              checked={mode === o.value}
              onChange={() => setMode(o.value)}
              style={{ marginTop: 4 }}
            />
            <span>
              <b>{o.label}</b>
              <span className={styles.hint} style={{ margin: "2px 0 0", display: "block" }}>
                {o.desc}
              </span>
            </span>
          </label>
        ))}
      </div>

      <p className={styles.hint} style={{ marginTop: 12 }}>
        예: {current.example}
      </p>

      <div className={styles.saveBar}>
        <button className={styles.saveBtn} type="button" onClick={save} disabled={saving || mode === saved}>
          {saving ? "저장 중…" : "저장"}
        </button>
      </div>
      {msg ? <p className={msg.kind === "ok" ? styles.ok : styles.err}>{msg.text}</p> : null}
    </div>
  );
}
