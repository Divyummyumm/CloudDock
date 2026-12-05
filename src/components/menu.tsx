"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Group, Row, Sheet } from "./ui";

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a divider above this item. */
  divider?: boolean;
};

export type MenuAnchor = { x: number; y: number; width?: number; height?: number };

const MENU_WIDTH = 236;
const EDGE = 8;

/** Popover on pointer devices (like iCloud on the web), bottom sheet on phones. */
export function PopoverMenu({ title, items, anchor, onClose, returnFocus }: { title: string; items: MenuItem[]; anchor: MenuAnchor; onClose: () => void; returnFocus?: HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [narrow] = useState(() => window.matchMedia("(max-width: 600px)").matches);

  const close = useCallback(() => { onClose(); returnFocus?.focus(); }, [onClose, returnFocus]);

  useLayoutEffect(() => {
    if (narrow || !ref.current) return;
    const height = ref.current.offsetHeight;
    const right = anchor.x + (anchor.width ?? 0);
    // Buttons align the menu's right edge to theirs; a right-click opens it at the pointer.
    let left = anchor.width ? right - MENU_WIDTH : anchor.x;
    let top = anchor.y + (anchor.height ?? 0) + 4;
    if (top + height > window.innerHeight - EDGE) top = Math.max(EDGE, anchor.y - height - 4 + (anchor.height ? 0 : 4));
    left = Math.min(Math.max(EDGE, left), window.innerWidth - MENU_WIDTH - EDGE);
    setPosition({ left, top });
  }, [anchor, narrow]);

  useEffect(() => {
    if (narrow) return;
    ref.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
    const onPointer = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) close(); };
    const onDismiss = () => close();
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("blur", onDismiss);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("blur", onDismiss);
    };
  }, [close, narrow]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "ArrowDown") { event.preventDefault(); buttons[(index + 1) % buttons.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); buttons[(index - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (event.key === "Home") { event.preventDefault(); buttons[0]?.focus(); }
    else if (event.key === "End") { event.preventDefault(); buttons.at(-1)?.focus(); }
    else if (event.key === "Tab") close();
  };

  const select = (item: MenuItem) => { onClose(); item.onSelect(); };

  if (narrow) {
    return <Sheet title={title} onClose={onClose}>
      <Group>{items.map((item) => <Row key={item.label} icon={item.icon} title={item.label} tone={item.danger ? "danger" : undefined} disabled={item.disabled} onClick={() => select(item)} />)}</Group>
    </Sheet>;
  }

  return createPortal(
    <div ref={ref} className="menu" role="menu" aria-label={title} onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}
      style={{ left: position?.left ?? anchor.x, top: position?.top ?? anchor.y, width: MENU_WIDTH, visibility: position ? "visible" : "hidden" }}>
      {items.map((item) => <div key={item.label} role="none">
        {item.divider && <hr className="menu-divider" />}
        <button role="menuitem" className={`menu-item${item.danger ? " is-danger" : ""}`} disabled={item.disabled} onClick={() => select(item)}>
          <span>{item.label}</span>{item.icon}
        </button>
      </div>)}
    </div>,
    document.body,
  );
}
