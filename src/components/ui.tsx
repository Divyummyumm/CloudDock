"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function AppMark({ size = 32 }: { size?: number }) {
  const id = `cd-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return <svg className="app-mark" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="CloudDock">
    <defs>
      <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0a84ff" /><stop offset="1" stopColor="#5e5ce6" /></linearGradient>
      <mask id={`${id}-cut`} maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120"><rect width="120" height="120" fill="#fff" /><g fill="#000" transform="translate(3 0)"><circle cx="47" cy="66" r="8" /><circle cx="57" cy="58" r="11" /><circle cx="68" cy="65" r="7" /><rect x="41" y="65" width="33" height="9" rx="4.5" /></g></mask>
    </defs>
    <rect width="120" height="120" rx="28" fill={`url(#${id}-bg)`} />
    <path d="M32 28H58A32 32 0 0 1 58 92H32Z" fill="#fff" mask={`url(#${id}-cut)`} />
  </svg>;
}

export function Screen({ title, back, actions, wide, children }: { title: string; back?: { label: string; onClick: () => void }; actions?: ReactNode; wide?: boolean; children: ReactNode }) {
  const marker = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => nav.current?.classList.toggle("is-collapsed", !entry.isIntersecting), { rootMargin: "-52px 0px 0px 0px" });
    if (marker.current) observer.observe(marker.current);
    return () => observer.disconnect();
  }, []);
  return <div className="screen">
    <header className="navbar" ref={nav}>
      <div className="navbar-side">{back && <button className="nav-back" onClick={back.onClick}><ChevronLeft size={24} /><span>{back.label}</span></button>}</div>
      <span className="navbar-title" aria-hidden="true">{title}</span>
      <div className="navbar-side navbar-actions">{actions}</div>
    </header>
    <div className={`screen-body${wide ? " is-wide" : ""}`}>
      <div ref={marker}><h1 className="large-title">{title}</h1></div>
      {children}
    </div>
  </div>;
}

export function Group({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return <section className="group">
    {title && <h2 className="group-title">{title}</h2>}
    <div className="group-card">{children}</div>
    {footer && <p className="group-footer">{footer}</p>}
  </section>;
}

type RowProps = { icon?: ReactNode; title: ReactNode; detail?: ReactNode; value?: ReactNode; onClick?: () => void; href?: string; chevron?: boolean; tone?: "tint" | "danger"; disabled?: boolean };

export function Row({ icon, title, detail, value, onClick, href, chevron, tone, disabled }: RowProps) {
  const body = <>
    {icon}
    <span className="row-main">
      <span className="row-text"><span className="row-title">{title}</span>{detail && <span className="row-detail">{detail}</span>}</span>
      {value !== undefined && <span className="row-value">{value}</span>}
      {chevron && <ChevronRight className="row-chevron" size={18} />}
    </span>
  </>;
  const className = `row${tone ? ` row-${tone}` : ""}`;
  if (href) return <a className={className} href={href}>{body}</a>;
  if (onClick) return <button className={className} onClick={onClick} disabled={disabled}>{body}</button>;
  return <div className={className}>{body}</div>;
}

export function IconTile({ color, children }: { color: string; children: ReactNode }) {
  return <span className="icon-tile" style={{ background: color }}>{children}</span>;
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <div className="segmented" role="group" aria-label={label}>
    {options.map((option) => <button key={option.value} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}

/** Bottom sheet on phones, centred form sheet on wide screens. Native dialog handles focus and Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="sheet" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === ref.current) onClose(); }}>
    <div className="sheet-panel">
      <div className="sheet-grabber" aria-hidden="true" />
      <div className="sheet-header"><h2 id={titleId}>{title}</h2><button className="text-button strong" onClick={onClose}>Done</button></div>
      <div className="sheet-body">{children}</div>
    </div>
  </dialog>;
}

export function Confirm({ message, action, busy, onConfirm, onClose }: { message: string; action: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="sheet action-sheet" aria-label={action} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === ref.current) onClose(); }}>
    <div className="action-stack">
      <div className="action-group"><p>{message}</p><button className="destructive" disabled={busy} onClick={onConfirm}>{busy ? "Working…" : action}</button></div>
      <div className="action-group"><button className="strong" onClick={onClose}>Cancel</button></div>
    </div>
  </dialog>;
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className="empty"><span className="empty-icon">{icon}</span><h2>{title}</h2>{children}</div>;
}

export function SkeletonRows({ count = 6 }: { count?: number }) {
  return <div className="group-card" role="status" aria-label="Loading">
    {Array.from({ length: count }, (_, index) => <div className="row skeleton-row" key={index}><span className="skeleton skeleton-icon" /><span className="row-main"><span className="row-text"><span className="skeleton" style={{ width: `${45 + (index * 17) % 40}%` }} /><span className="skeleton short" /></span></span></div>)}
  </div>;
}

export function Spinner() {
  return <span className="spinner" role="status" aria-label="Loading">{Array.from({ length: 8 }, (_, index) => <i key={index} style={{ transform: `rotate(${index * 45}deg) translateY(-8px)`, animationDelay: `${(index - 8) / 8}s` }} />)}</span>;
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="toggle" onClick={() => onChange(!checked)}><i /></button>;
}
