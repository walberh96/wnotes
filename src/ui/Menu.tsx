import { Check } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { HUES } from "../core/types";
import { Kbd } from "./Kbd";
import { closeMenu, useMenu, type MenuItem } from "./menuState";
import { Popover } from "./Popover";
import "./overlays.css";

/** The window's menu and context menu. Mounted once; `openMenu` fills it. */
export function Menu() {
  const open = useMenu((s) => s.open);
  // what it showed stays while it fades out
  const last = useRef(open);
  if (open) last.current = open;
  const shown = last.current;
  return (
    <Popover anchor={open?.anchor ?? null} side={shown?.side} onClose={closeMenu} className="menu" role="menu" label={shown?.label} opener={shown?.opener}>
      {shown && <Items items={shown.items} />}
    </Popover>
  );
}

function Items({ items }: { items: MenuItem[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const all = () => [...(ref.current?.querySelectorAll<HTMLElement>("[data-item]:not(:disabled)") ?? [])];

  useEffect(() => {
    const list = all();
    (list.find((el) => el.dataset.checked) ?? list[0])?.focus({ preventScroll: true });
  }, [items]);

  const onKeyDown = (e: KeyboardEvent) => {
    const list = all();
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (e.key === "ArrowDown") next = list[(at + 1) % list.length];
    else if (e.key === "ArrowUp") next = list[(at - 1 + list.length) % list.length];
    else if (e.key === "Home") next = list[0];
    else if (e.key === "End") next = list[list.length - 1];
    else if (e.key === "Tab") closeMenu();
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      // a letter goes to the next item that starts with it
      const from = [...list.slice(at + 1), ...list.slice(0, at + 1)];
      next = from.find((el) => el.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()));
    } else return;
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
  };

  const run = (item: Extract<MenuItem, { label: string }>) => {
    const anchor = useMenu.getState().open?.anchor;
    closeMenu();
    if (anchor) item.run(anchor);
  };

  return (
    <div ref={ref} className="menu-items" onKeyDown={onKeyDown}>
      {items.map((item, i) => {
        if ("separator" in item) return <div key={i} className="menu-sep" role="separator" />;
        if ("heading" in item) {
          return (
            <div key={i} className="menu-heading eyebrow">
              {item.heading}
            </div>
          );
        }
        if ("hues" in item) {
          return (
            <div key={i} className="menu-hues" role="group" aria-label="Color">
              {HUES.map((hue) => (
                <button
                  key={hue}
                  type="button"
                  role="menuitemradio"
                  aria-checked={hue === item.hues}
                  aria-label={hue}
                  data-item
                  data-hue={hue}
                  className="hue"
                  onClick={() => {
                    closeMenu();
                    item.pick(hue);
                  }}
                >
                  {hue === item.hues && <Check />}
                </button>
              ))}
            </div>
          );
        }
        const Icon = item.icon;
        return (
          <button
            key={i}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            data-item
            data-checked={item.checked || undefined}
            disabled={item.disabled}
            className={`menu-item ${item.danger ? "danger" : ""}`}
            onClick={() => run(item)}
          >
            {item.hue !== undefined ? <span className="dot" data-hue={item.hue ?? "none"} /> : Icon ? <Icon /> : null}
            <span className="clip" title={item.label}>
              {item.label}
            </span>
            {item.checked && <Check className="menu-check" />}
            {item.keys && <Kbd keys={item.keys} />}
          </button>
        );
      })}
    </div>
  );
}
