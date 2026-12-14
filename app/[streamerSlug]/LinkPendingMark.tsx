"use client";

// 팬 화면 탭·칩 Link 안에 넣는 "누름 표시"(2026-12-14). 화면 안 이동은 서버 응답(운영 1~3초)을 기다리는 동안
// 화면이 그대로라 눌렸는지 헷갈린다 → 대기 중에만 표시를 달고, page.module.css 가 그 링크를 흐리게 한다.
// useLinkStatus 는 Link 의 자손에서만 동작한다(Next 문서).
import { useLinkStatus } from "next/link";
import styles from "./page.module.css";

export default function LinkPendingMark() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={styles.linkPendingMark} data-pending={pending ? "" : undefined} />;
}
