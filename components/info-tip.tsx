"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const WIDTH = 320;
const GAP = 8;

/**
 * 圓形驚嘆號：平常只有一個小圖示，滑鼠滑過（或用鍵盤移到、手機點一下）才顯示說明。
 * 說明畫在 body 上，不會被外框切掉。
 */
export function InfoTip({ children, label = "說明", className = "" }: { children: ReactNode; label?: string; className?: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number } | null>(null);

  const show = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(WIDTH, window.innerWidth - GAP * 2);
    const left = Math.max(GAP, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - GAP));
    // 下面放不下就往上開
    setPos(r.bottom > window.innerHeight * 0.65 ? { left, width, bottom: window.innerHeight - r.top + 2 } : { left, width, top: r.bottom + 2 });
  };
  const hide = () => setPos(null);
  const open = pos !== null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    const onDown = (e: PointerEvent) => !button.current?.contains(e.target as Node) && hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => e.pointerType === "mouse" && show()}
        onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && show()}
        onBlur={hide}
        onClick={show}
        // 圖示小，但可以點的範圍有 44px（手機好按），用負的外距不把版面撐開
        className={`-my-3 inline-flex size-11 shrink-0 items-center justify-center rounded-full align-middle text-ghost hover:text-brand-700 print:hidden ${className}`}
      >
        <svg viewBox="0 0 20 20" className="size-[19px]" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true">
          <circle cx="10" cy="10" r="8" />
          <path d="M10 5.8v5" />
          <circle cx="10" cy="13.9" r="0.6" fill="currentColor" />
        </svg>
      </button>
      {pos &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            style={pos}
            className="pointer-events-none fixed z-[60] flex flex-col gap-1.5 rounded-lg bg-ink px-3.5 py-2.5 text-left text-[15px] font-normal leading-relaxed text-white shadow-[0_6px_20px_rgba(0,0,0,0.25)] print:hidden"
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
