"use client";
// "On this page": the lesson's sections (known on the server, so the list is in the first paint) and, under the
// first one, the lesson text's own headings (read from the rendered page). It follows the scroll position.
import { useEffect, useMemo, useRef, useState } from "react";

export type TocSection = { id: string; label: string };

const LINE = 140; // px from the top of the window: the section crossing this line is the current one

export default function Toc({ sections, proseId, onActive }: { sections: TocSection[]; proseId: string; onActive?: (id: string) => void }) {
  const [subs, setSubs] = useState<TocSection[]>([]);
  const [active, setActive] = useState(sections[0]?.id ?? "");
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = document.getElementById(proseId);
    if (!root) return;
    const scan = () => {
      const seen = new Set(sections.map((s) => s.id));
      const found: TocSection[] = [];
      root.querySelectorAll<HTMLElement>("h2").forEach((h, i) => {
        const clone = h.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".katex-mathml").forEach((n) => n.remove());
        const label = clone.textContent?.trim() ?? "";
        if (!label) return;
        let id = h.id || label.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-") || `section-${i}`;
        while (seen.has(id)) id += "-x";
        seen.add(id);
        h.id = id;
        h.style.scrollMarginTop = "128px";
        found.push({ id, label });
      });
      setSubs((old) => (JSON.stringify(old) === JSON.stringify(found) ? old : found));
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [proseId, sections]);

  const items = useMemo(
    () => [...sections.slice(0, 1).map((s) => ({ ...s, sub: false })), ...subs.map((s) => ({ ...s, sub: true })), ...sections.slice(1).map((s) => ({ ...s, sub: false }))],
    [sections, subs],
  );

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = items[0]?.id ?? "";
      for (const it of items) {
        const el = document.getElementById(it.id);
        if (el && el.getBoundingClientRect().top <= LINE) current = it.id;
      }
      // a short last section never reaches the line, so the end of the page counts as the last one
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = items[items.length - 1]?.id ?? current;
      setActive(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [items]);

  useEffect(() => {
    // a heading inside the lesson text counts as the first section
    onActive?.(sections.some((s) => s.id === active) ? active : (sections[0]?.id ?? active));
    // narrow screens: the list is a strip that scrolls sideways, so keep the current link in view
    const el = nav.current;
    const link = el?.querySelector("a.active");
    if (el && link) el.scrollLeft += link.getBoundingClientRect().left - el.getBoundingClientRect().left - 8;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return (
    <nav className="toc" aria-label="On this page" ref={nav}>
      <div className="toc-title">On this page</div>
      <ul>
        {items.map((h) => (
          <li key={h.id} className={h.sub ? "sub" : ""}>
            <a href={`#${h.id}`} className={active === h.id ? "active" : ""} aria-current={active === h.id ? "location" : undefined}>{h.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
