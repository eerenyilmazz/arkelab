import { useCallback, useEffect, useRef, useState } from "react";
import { shouldToggleSidebar } from "../terminal/terminal-keymap.mjs";
import {
  presentSidebar,
  shellMode,
} from "./shell-layout.mjs";

const SHELL_FALLBACK_WIDTH = 1600;

function readWidth() {
  return typeof window === "undefined" ? SHELL_FALLBACK_WIDTH : window.innerWidth;
}

export function useShellLayout(preferenceCollapsed, persistCollapsed, options = {}) {
  const active = options.active !== false;
  const [width, setWidth] = useState(readWidth);
  const [manual, setManual] = useState(null);
  const widthRef = useRef(width);
  const latest = useRef({});
  const presentation = presentSidebar({
    width,
    preferenceCollapsed,
    manual,
  });
  latest.current = { presentation, preferenceCollapsed, persistCollapsed, active };
  useEffect(() => {
    const apply = () => {
      const next = window.innerWidth;
      if (shellMode(widthRef.current) !== shellMode(next)) setManual(null);
      widthRef.current = next;
      setWidth((old) => (old === next ? old : next));
    };
    const observer = new ResizeObserver(apply);
    observer.observe(document.documentElement);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
    };
  }, []);
  const toggle = useCallback(() => {
    const current = latest.current;
    if (!current.active) return;
    const view = current.presentation;
    if (view.mode === "expanded") {
      setManual(null);
      current.persistCollapsed(view.collapsed ? false : true);
      return;
    }
    setManual({ mode: view.mode, open: view.collapsed });
  }, []);
  useEffect(() => {
    const onKey = (event) => {
      if (!latest.current.active || !shouldToggleSidebar(event)) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
  return { ...presentation, width, toggle };
}
