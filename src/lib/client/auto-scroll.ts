"use client";

import { useEffect } from "react";

const TOP_ZONE = 150;    // the sticky top bar covers the first ~55px, so the zone starts well below it
const BOTTOM_ZONE = 110;
const MAX_SPEED = 26;    // pixels per frame at the very edge

/**
 * Browsers only scroll a little (or not at all) while something is being dragged, which makes it impossible to drag a
 * file from the bottom of a long list up to a folder at the top. While a drag is in progress this scrolls the page
 * whenever the pointer is near the top or bottom edge, faster the closer it gets.
 */
export function useDragAutoScroll() {
  useEffect(() => {
    let pointerY = 0;
    let lastDragOver = 0;
    let frame = 0;
    // Capture phase: folder rows call stopPropagation() on dragover, which would hide the event from a bubbling listener.
    const onDragOver = (event: DragEvent) => { pointerY = event.clientY; lastDragOver = performance.now(); };
    const tick = () => {
      // dragover keeps firing while a drag is active, so "recent" means "dragging".
      if (performance.now() - lastDragOver < 200) {
        const height = window.innerHeight;
        let delta = 0;
        if (pointerY < TOP_ZONE) delta = -Math.ceil(MAX_SPEED * Math.min(1, (TOP_ZONE - pointerY) / TOP_ZONE));
        else if (pointerY > height - BOTTOM_ZONE) delta = Math.ceil(MAX_SPEED * Math.min(1, (pointerY - (height - BOTTOM_ZONE)) / BOTTOM_ZONE));
        if (delta) window.scrollBy(0, delta);
      }
      frame = window.requestAnimationFrame(tick);
    };
    window.addEventListener("dragover", onDragOver, true);
    frame = window.requestAnimationFrame(tick);
    return () => { window.removeEventListener("dragover", onDragOver, true); window.cancelAnimationFrame(frame); };
  }, []);
}
