"use client";

import { useEffect, useState } from "react";
import { NOTICE_EVENT, NoticeContent } from "@/lib/notice";

export function Notice() {
  const [notice, setNotice] = useState<NoticeContent | null>(null);
  // The timer waits while the pointer or the keyboard is on the notice.
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const show = (e: Event) => {
      setNotice((e as CustomEvent<NoticeContent | null>).detail);
      setHeld(false);
    };
    window.addEventListener(NOTICE_EVENT, show);
    return () => window.removeEventListener(NOTICE_EVENT, show);
  }, []);

  useEffect(() => {
    if (!notice || held) return;
    const t = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(t);
  }, [notice, held]);

  return (
    <div role="status">
      {notice && (
        <div
          onMouseEnter={() => setHeld(true)}
          onMouseLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
          className="fixed bottom-24 lg:bottom-5 left-1/2 -translate-x-1/2 lg:left-[calc(50%+6.5rem)] z-50 max-w-[calc(100vw-2rem)] flex items-center gap-4 px-4 py-3 rounded-xl border border-line bg-fg text-canvas text-sm font-medium shadow-soft"
        >
          <span className="truncate">{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                const { run } = notice.action!;
                setNotice(null);
                run();
              }}
              className="shrink-0 underline underline-offset-4 hover:opacity-80"
            >
              {notice.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
