import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

interface View {
  x: number;
  y: number;
  k: number;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Pan and zoom surface. Zoom keeps the point under the cursor still; `focus`
 * pans the element with that data-el id to the middle.
 */
export function Canvas({
  width,
  height,
  focus,
  onBlankClick,
  children,
}: {
  width: number;
  height: number;
  focus: { id: string; n: number } | null;
  onBlankClick: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [animate, setAnimate] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const k = clamp(
      Math.min((el.clientWidth - 64) / width, (el.clientHeight - 64) / height),
      MIN_ZOOM,
      1.25,
    );
    setView({ k, x: (el.clientWidth - width * k) / 2, y: (el.clientHeight - height * k) / 2 });
  }, [width, height]);

  useEffect(() => {
    setAnimate(false);
    fit();
  }, [fit]);

  const zoomAt = useCallback((px: number, py: number, factor: number) => {
    setView((v) => {
      if (!v) return v;
      const next = clamp(v.k * factor, MIN_ZOOM, MAX_ZOOM);
      const r = next / v.k;
      return { k: next, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
    });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setAnimate(false);
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-dy * 0.0015));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !focus) return;
    const target = el.querySelector(`[data-el="${CSS.escape(focus.id)}"]`);
    if (!target) return;
    const c = el.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const dx = c.left + c.width / 2 - (t.left + t.width / 2);
    const dy = c.top + c.height / 2 - (t.top + t.height / 2);
    setAnimate(true);
    setView((v) => (v ? { ...v, x: v.x + dx, y: v.y + dy } : v));
  }, [focus]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    suppressClick.current = false;
    if (pointers.current.size === 1) drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    const el = ref.current;
    if (!prev || !el) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (pointers.current.size === 1) {
      const d = drag.current;
      if (!d) return;
      if (!d.moved && Math.hypot(cur.x - d.x, cur.y - d.y) < 4) return;
      if (!d.moved) {
        d.moved = true;
        el.setPointerCapture(e.pointerId);
        setAnimate(false);
      }
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      setView((v) => (v ? { ...v, x: v.x + dx, y: v.y + dy } : v));
    } else if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(cur.x - other.x, cur.y - other.y);
        const rect = el.getBoundingClientRect();
        if (before > 0) {
          setAnimate(false);
          zoomAt(
            (cur.x + other.x) / 2 - rect.left,
            (cur.y + other.y) / 2 - rect.top,
            after / before,
          );
        }
        if (drag.current) drag.current.moved = true;
      }
    }
    pointers.current.set(e.pointerId, cur);
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (drag.current?.moved) suppressClick.current = true;
    if (pointers.current.size === 0) drag.current = null;
  };

  return (
    <div
      ref={ref}
      data-testid="atlas-canvas"
      className="bg-blueprint relative h-full w-full cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          e.stopPropagation();
        }
      }}
      onClick={onBlankClick}
      onDoubleClick={() => {
        setAnimate(true);
        fit();
      }}
    >
      <div
        style={{
          width,
          height,
          transformOrigin: "0 0",
          transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.k})` : "none",
          opacity: view ? 1 : 0,
          transition: animate ? "transform 380ms cubic-bezier(0.2, 0.7, 0.2, 1)" : "none",
        }}
      >
        {children}
      </div>
      <div className="pointer-events-none absolute bottom-3 left-4 font-mono text-[11px] text-muted-foreground">
        <span data-testid="zoom-level">{view ? Math.round(view.k * 100) : 100}%</span>
        <span className="mx-2 opacity-40">|</span>
        滚轮缩放 · 拖动平移 · 双击复位
      </div>
    </div>
  );
}
