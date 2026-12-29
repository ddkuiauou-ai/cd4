"use client";

import * as React from "react";
import { Provider as JotaiProvider } from "jotai";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { ThemeProviderProps } from "next-themes";

import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  // next-themes reapplies the initial class during hydration. Suppress color
  // transitions only when the resolved theme actually changes.
  React.useEffect(() => {
    const root = document.documentElement;
    let dark = root.classList.contains("dark");
    let frame = 0;
    const resume = () => root.removeAttribute("data-theme-changing");
    const observer = new window.MutationObserver(() => {
      const next = root.classList.contains("dark");
      if (dark === next) return;
      dark = next;
      root.setAttribute("data-theme-changing", "");
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(resume); });
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      resume();
    };
  }, []);

  return (
    <JotaiProvider>
      <NextThemesProvider {...props}>
        <TooltipProvider delayDuration={0}>{children}<Toaster /></TooltipProvider>
      </NextThemesProvider>
    </JotaiProvider>
  );
}
