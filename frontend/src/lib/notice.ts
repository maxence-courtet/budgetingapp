/** One line at the bottom of the screen after an action, with a way to take it back. Shown by <Notice />. */
export interface NoticeContent {
  text: string;
  action?: { label: string; run: () => void };
}

export const NOTICE_EVENT = "hive:notice";

export function showNotice(notice: NoticeContent | null) {
  window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: notice }));
}
