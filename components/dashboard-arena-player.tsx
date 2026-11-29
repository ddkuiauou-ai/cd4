"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, Pause, Play } from "lucide-react";
import styles from "./dashboard-arena.module.css";

export const arenaScenes = ["today", "past", "overall", "closing"] as const;
export type ArenaScene = typeof arenaScenes[number];
const labels: Record<ArenaScene, string> = { today: "오늘의 장", past: "1년 전 1위", overall: "가치·배당 종합", closing: "장 마감" };
const easeOut = "cubic-bezier(.16,1,.3,1)";
const readingTime = 8000;
const todayRoundTime = 4000;
type ArenaContent = Record<Exclude<ArenaScene, "today">, ReactNode> & { today: readonly ReactNode[] };

function animate(element: HTMLElement, frames: Keyframe[], options: { duration: number; delay?: number; easing: string }, signal: AbortSignal) {
  if (signal.aborted || !element.animate) return Promise.resolve();
  const animation = element.animate(frames, { ...options, fill: "both" });
  const interrupt = () => animation.cancel();
  signal.addEventListener("abort", interrupt, { once: true });
  let timer: number | undefined;
  // An animation can stop receiving frames when the tab is in the background.
  const deadline = new Promise<void>(resolve => {
    timer = window.setTimeout(resolve, options.duration + (options.delay ?? 0) + 100);
  });
  return Promise.race([animation.finished.catch(() => undefined), deadline]).finally(() => {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", interrupt);
    animation.cancel();
  });
}

export function DashboardArenaPlayer({ children, captions, footnotes }: {
  children: ArenaContent; captions: Partial<Record<ArenaScene, string>>; footnotes: Record<ArenaScene, string>;
}) {
  const root = useRef<HTMLElement>(null);
  const menu = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = useRef<ArenaScene>("today");
  const playback = useRef<{ controller: AbortController; automatic: boolean } | null>(null);
  const [scene, setScene] = useState<ArenaScene>("today");
  const [todayRound, setTodayRound] = useState(0);
  const [paused, setPaused] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [announcement, announce] = useState("");
  const [picker, setPicker] = useState<"hover" | "click" | null>(null);

  useEffect(() => () => {
    playback.current?.controller.abort();
    playback.current = null;
  }, []);

  useEffect(() => {
    if (!picker) return;
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setPicker(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setPicker(null);
      if (menu.current?.contains(document.activeElement)) trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [picker]);

  const advance = useEffectEvent(() => {
    if (paused || playback.current) return;
    if (current.current === "today" && todayRound + 1 < children.today.length) {
      restoreFocus();
      setTodayRound(todayRound + 1);
      return;
    }
    const next = (arenaScenes.indexOf(current.current) + 1) % arenaScenes.length;
    start(arenaScenes[next], true);
  });

  useEffect(() => {
    if (paused || transitioning) return;
    const timer = window.setTimeout(advance, scene === "today" ? todayRoundTime : readingTime);
    return () => window.clearTimeout(timer);
  }, [scene, todayRound, paused, transitioning]);

  function restoreFocus(next?: ArenaScene) {
    const active = document.activeElement;
    if (!active || !root.current?.contains(active)) return;
    if (active.closest("[data-arena-scene]") || (next && active.getAttribute("aria-controls") === `arena-panel-${next}`)) {
      trigger.current?.focus({ preventScroll: true });
    }
  }

  function show(next: ArenaScene) {
    current.current = next;
    flushSync(() => {
      if (next === "today") setTodayRound(0);
      setScene(next);
    });
  }

  async function showScene(next: ArenaScene, signal: AbortSignal) {
    const stage = root.current;
    if (!stage || signal.aborted || current.current === next) return;
    const nodes = (selector: string) => [...stage.querySelectorAll<HTMLElement>(selector)];
    const panel = (key: ArenaScene) => stage.querySelector<HTMLElement>(`[data-arena-scene="${key}"]`)!;
    const wipe = next === "past" && current.current === "today";
    const curtain = stage.querySelector<HTMLElement>("[data-arena-wipe]")!;
    if (wipe) {
      await animate(curtain, [{ transform: "translateX(-110%)" }, { transform: "translateX(0)" }], { duration: 270, easing: "ease-in" }, signal);
    } else {
      await animate(panel(current.current), [{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-in" }, signal);
    }
    if (signal.aborted) return;
    restoreFocus(next);
    show(next);
    const fade = (node: HTMLElement, delay: number) => animate(node, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay, easing: easeOut }, signal);
    const reveal = (node: HTMLElement, delay: number, duration: number, from: string) => animate(node,
      [{ clipPath: from }, { clipPath: "inset(0% 0% 0% 0%)" }], { duration, delay, easing: easeOut }, signal);

    if (next === "past") {
      await Promise.all([
        ...(wipe ? [animate(curtain, [{ transform: "translateX(0)" }, { transform: "translateX(110%)" }], { duration: 400, easing: easeOut }, signal)] : []),
        ...nodes("[data-arena-past-row]").map((node, index) => reveal(node, (wipe ? 150 : 0) + index * 38, 200, "inset(0% 0% 100% 0%)")),
      ]);
    } else if (next === "overall") {
      const places = [...new Set(nodes("[data-arena-place]").map(node => node.dataset.arenaPlace))];
      await Promise.all([
        ...nodes("[data-arena-winner]").map(node => reveal(node, 0, 480, "inset(0% 100% 0% 0%)")),
        ...nodes("[data-arena-place]").map(node => fade(node, 170 + places.indexOf(node.dataset.arenaPlace) * 76)),
      ]);
    } else if (next === "closing") {
      await Promise.all(nodes("[data-arena-market-group]").flatMap((column, index) =>
        [...column.querySelectorAll<HTMLElement>("h3,li")].map((node, row) => reveal(node, index * 448 + Math.max(0, row - 1) * 34, 100, "inset(0% 0% 100% 0%)"))));
    }
  }

  function start(next: ArenaScene, automatic = false) {
    playback.current?.controller.abort();
    const controller = new AbortController();
    playback.current = { controller, automatic };
    setTransitioning(true);
    void showScene(next, controller.signal).finally(() => {
      if (playback.current?.controller !== controller) return;
      playback.current = null;
      setTransitioning(false);
      if (!automatic && !controller.signal.aborted) announce(labels[next]);
    });
  }

  const rotationLabel = paused ? "장면 자동 순환 재개" : "장면 자동 순환 일시 정지";
  return <section ref={root} className={styles.arena} aria-label="대회장 전광판">
    <header className={styles.controls}>
      <nav ref={menu} className={styles.sceneMenu} aria-label="대회장 장면"
        onPointerEnter={event => {
          if (event.pointerType !== "mouse") return;
          setPicker(mode => mode ?? "hover");
        }}
        onPointerLeave={event => {
          if (event.pointerType === "mouse" && !event.currentTarget.querySelector(":focus-visible")) setPicker(null);
        }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPicker(null); }}>
        <h2 id="arena-scene-title"><button ref={trigger} className={styles.sceneTrigger} type="button" aria-expanded={picker !== null} aria-controls="arena-scene-options" onClick={() => {
          setPicker(mode => mode === "click" ? null : "click");
        }}>{labels[scene]}<ChevronRight size={17} aria-hidden="true" /></button></h2>
        <ul id="arena-scene-options" className={`${styles.sceneOptions} hide-scrollbar`} hidden={picker === null}>
          {arenaScenes.filter(key => key !== scene).map(key => <li key={key}><button type="button" aria-controls={`arena-panel-${key}`} onClick={() => {
            trigger.current?.focus({ preventScroll: true });
            setPicker(null);
            start(key);
          }}>{labels[key]}</button></li>)}
        </ul>
      </nav>
      <p className={styles.sceneCaption}>{captions[scene]}</p>
      <button className={styles.rotationControl} type="button" title={rotationLabel} aria-label={rotationLabel} onClick={() => {
        setPaused(!paused);
        if (!paused && playback.current?.automatic) playback.current.controller.abort();
      }}>{paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}</button>
    </header>
    <div className={styles.frame}>
      <div className={styles.stage}>
        {arenaScenes.map(key => <section key={key} id={`arena-panel-${key}`} hidden={key !== scene} tabIndex={0} className={styles.scene} data-arena-scene={key}
          aria-labelledby="arena-scene-title">{key === "today" ? children.today[todayRound] : children[key]}</section>)}
        <div className={styles.wipe} data-arena-wipe aria-hidden="true" />
      </div>
      <div className={styles.arenaFoot}><p>{footnotes[scene]}</p></div>
    </div>
    <p role="status" className="sr-only">{announcement}</p>
  </section>;
}
