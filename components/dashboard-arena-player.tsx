"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, CirclePause, CirclePlay, Pause, Play } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DashboardArenaOverall, type OverallContent } from "./dashboard-arena-overall";
import { DashboardArenaToday, todaySceneTime, type TodayCard } from "./dashboard-arena-today";
import styles from "./dashboard-arena.module.css";

const arenaScenes = ["today", "past", "overall", "closing"] as const;
type ArenaScene = typeof arenaScenes[number];
const labels: Record<ArenaScene, string> = { today: "오늘의 장", past: "그때 1위, 지금은?", overall: "가치·배당 종합", closing: "장 마감" };
const easeOut = "cubic-bezier(.16,1,.3,1)";
const wipeEasing = "ease-in-out";
const readingTime = 8000;
const pastOverviewTime = 750;
const pastReadingTime = 2000;
const overallReadingTime = 29800;
const compactOverallReadingTime = 34700;
const closingRevealTime = 1500;
const closingPageHold = 650;
const closingReadingTime = 22000;
const closingLastPageHold = 250;
const closingRepeatHold = 2000;
type PastCard = { id: string; faces: readonly ReactNode[] };
type ArenaContent = { today: readonly TodayCard[]; past: readonly PastCard[]; overall: OverallContent; closing: ReactNode };
type ClosingStep = { previous: HTMLOListElement; next: HTMLOListElement };
type ClosingRun = { columns: HTMLElement[]; steps: ClosingStep[]; cursor: number };
type PlaybackMode = "rotation" | "scene" | "paused";

function animate(element: HTMLElement, frames: Keyframe[], options: { duration: number; delay?: number; easing: string }, signal: AbortSignal) {
  if (signal.aborted || !element.animate) return Promise.resolve();
  const animation = element.animate(frames, { ...options, fill: "both" });
  let timer: number | undefined;
  let interrupt: () => void = () => {};
  // A background tab can stop supplying animation frames.
  const deadline = new Promise<void>(resolve => {
    interrupt = resolve;
    timer = window.setTimeout(resolve, options.duration + (options.delay ?? 0) + 100);
  });
  signal.addEventListener("abort", interrupt, { once: true });
  return Promise.race([animation.finished.catch(() => undefined), deadline]).finally(() => {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", interrupt);
    animation.cancel();
  });
}

function waitForArena(duration: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>(resolve => {
    const finish = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = window.setTimeout(finish, duration);
    signal.addEventListener("abort", finish, { once: true });
  });
}

function prepareClosing(panel: HTMLElement): ClosingRun {
  const columns = [...panel.querySelectorAll<HTMLElement>("[data-arena-market-group]")];
  const opening: ClosingStep[] = [];
  const rounds: ClosingStep[][] = [];
  for (const column of columns) {
    const pages = [...column.querySelectorAll<HTMLOListElement>("[data-arena-market-page]")];
    column.dataset.arenaMarketPhase = "waiting";
    column.setAttribute("inert", "");
    pages[0]?.removeAttribute("aria-hidden");
    pages[0]?.removeAttribute("inert");
    let round = 0;
    for (let index = 1; index < pages.length; index += 1) {
      const next = pages[index];
      next.setAttribute("aria-hidden", "true");
      next.setAttribute("inert", "");
      const step = { previous: pages[index - 1], next };
      // Finish the opening ranks and ties in each column before rotating the lower groups.
      if (next.start <= 6) opening.push(step);
      else (rounds[round++] ??= []).push(step);
    }
  }
  return { columns, steps: [...opening, ...rounds.flat()], cursor: 0 };
}

async function revealClosing(surface: HTMLElement, signal: AbortSignal) {
  surface.setAttribute("data-arena-market-reveal", "");
  try {
    await animate(surface, [{ maskPosition: "0% 100%" }, { maskPosition: "0% 0%" }],
      { duration: closingRevealTime, easing: "cubic-bezier(.4,0,.35,1)" }, signal);
  } finally {
    surface.removeAttribute("data-arena-market-reveal");
  }
}

async function playClosingIntro(columns: readonly HTMLElement[], signal: AbortSignal) {
  try {
    for (const column of columns) {
      if (signal.aborted) return;
      delete column.dataset.arenaMarketPhase;
      await revealClosing(column.querySelector<HTMLElement>("[data-arena-market-content]")!, signal);
      column.removeAttribute("inert");
    }
  } finally {
    columns.forEach(column => {
      delete column.dataset.arenaMarketPhase;
      column.removeAttribute("inert");
    });
  }
}

async function playClosingPages(run: ClosingRun, deadline: number, signal: AbortSignal, restoreFocus: () => void) {
  while (!signal.aborted && run.cursor < run.steps.length) {
    if (deadline - performance.now() < closingRevealTime + closingLastPageHold) return;
    const { previous, next } = run.steps[run.cursor++];
    if (previous.contains(document.activeElement)) restoreFocus();
    previous.setAttribute("data-arena-market-outgoing", "");
    previous.setAttribute("aria-hidden", "true");
    previous.setAttribute("inert", "");
    next.removeAttribute("aria-hidden");
    try {
      await revealClosing(next, signal);
    } finally {
      previous.removeAttribute("data-arena-market-outgoing");
      if (!next.hasAttribute("aria-hidden")) next.removeAttribute("inert");
    }
    await waitForArena(closingPageHold, signal);
  }
}

export function DashboardArenaPlayer({ children, market, date, closingCounts, footnotes }: {
  market: string; date: string;
  children: ArenaContent; closingCounts?: string; footnotes: Record<ArenaScene, string>;
}) {
  const root = useRef<HTMLElement>(null);
  const menu = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = useRef<ArenaScene>("today");
  const playback = useRef<{ controller: AbortController; automatic: boolean } | null>(null);
  const pastCursor = useRef(0);
  const timedSceneRemaining = useRef<Partial<Record<"overall" | "closing", number>>>({});
  const closingRun = useRef<ClosingRun | null>(null);
  const [scene, setScene] = useState<ArenaScene>("today");
  const [pastMinHeight, setPastMinHeight] = useState<number>();
  const [pastFaces, setPastFaces] = useState<Readonly<Record<number, number>>>({});
  const [mode, setMode] = useState<PlaybackMode>("rotation");
  const [transitioning, setTransitioning] = useState(false);
  const [announcement, announce] = useState("");
  const [picker, setPicker] = useState<"hover" | "click" | null>(null);
  const overallRows = children.overall.rows.length;
  const pastSteps: { cardIndex: number; faceIndex: number }[] = [];
  const pastDepth = Math.max(0, ...children.past.map(card => card.faces.length));
  for (let faceIndex = 1; faceIndex < pastDepth; faceIndex += 1) {
    children.past.forEach((card, cardIndex) => {
      if (faceIndex < card.faces.length) pastSteps.push({ cardIndex, faceIndex });
    });
  }

  useEffect(() => () => {
    playback.current?.controller.abort();
    playback.current = null;
  }, []);

  useEffect(() => {
    let viewportWidth = window.innerWidth;
    const resetHeight = () => {
      if (window.innerWidth === viewportWidth) return;
      viewportWidth = window.innerWidth;
      setPastMinHeight(undefined);
    };
    window.addEventListener("resize", resetHeight);
    return () => window.removeEventListener("resize", resetHeight);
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
    if (mode !== "rotation" || playback.current) return;
    const next = (arenaScenes.indexOf(current.current) + 1) % arenaScenes.length;
    start(arenaScenes[next], true);
  });
  const resumePast = useEffectEvent(() => start("past", true, 0));
  const repeatPast = useEffectEvent(() => {
    restoreFocus();
    show("past");
    start("past", true, pastOverviewTime);
  });
  const resumeClosing = useEffectEvent(async (deadline: number, signal: AbortSignal) => {
    let run = closingRun.current;
    if (!run) return;
    await playClosingPages(run, deadline, signal, restoreFocus);
    if (deadline !== Infinity || !run.steps.length) return;
    while (!signal.aborted) {
      await waitForArena(closingRepeatHold, signal);
      if (signal.aborted) return;
      const panel = run.columns[0]?.closest<HTMLElement>("[data-arena-scene]");
      if (!panel) return;
      restoreFocus();
      run = prepareClosing(panel);
      closingRun.current = run;
      await playClosingIntro(run.columns, signal);
      await playClosingPages(run, deadline, signal, restoreFocus);
    }
  });

  useEffect(() => {
    if (mode === "paused" || transitioning) return;
    if (scene === "past" && pastCursor.current < pastSteps.length && typeof root.current?.animate === "function") {
      resumePast();
      return;
    }
    if (mode === "scene") {
      if (scene === "closing") {
        const controller = new AbortController();
        void resumeClosing(Infinity, controller.signal);
        return () => controller.abort();
      }
      if (scene === "past" && pastSteps.length && typeof root.current?.animate === "function") {
        const timer = window.setTimeout(repeatPast, pastReadingTime);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    if (scene === "overall" || scene === "closing") {
      const compact = (root.current?.clientWidth || window.innerWidth) < 560;
      const duration = scene === "closing" ? (closingRun.current?.steps.length ? closingReadingTime : readingTime) : overallRows > 10
        ? (compact ? compactOverallReadingTime : overallReadingTime) : Math.max(readingTime, 2700 * overallRows);
      const controller = scene === "closing" ? new AbortController() : null;
      const remainingByScene = timedSceneRemaining.current;
      const remaining = remainingByScene[scene] ?? duration;
      const started = performance.now();
      if (controller) void resumeClosing(started + remaining, controller.signal);
      const timer = window.setTimeout(advance, remaining);
      return () => {
        window.clearTimeout(timer);
        controller?.abort();
        remainingByScene[scene] = Math.max(0, remaining - (performance.now() - started));
      };
    }
    const duration = scene === "today" ? todaySceneTime : scene === "past" && pastCursor.current > 0 ? pastReadingTime : readingTime;
    const timer = window.setTimeout(advance, duration);
    return () => window.clearTimeout(timer);
  }, [scene, mode, transitioning, pastSteps.length, overallRows]);

  function restoreFocus(next?: ArenaScene) {
    const active = document.activeElement;
    if (!active || !root.current?.contains(active)) return;
    if (active.closest("[data-arena-scene]") || (next && active.getAttribute("aria-controls") === `arena-panel-${next}`)) {
      trigger.current?.focus({ preventScroll: true });
    }
  }

  function show(next: ArenaScene, todayHeight?: number) {
    current.current = next;
    if (next === "past") pastCursor.current = 0;
    if (next === "overall" || next === "closing") delete timedSceneRemaining.current[next];
    flushSync(() => {
      if (todayHeight !== undefined) setPastMinHeight(todayHeight);
      if (next === "past") setPastFaces({});
      setScene(next);
    });
  }

  async function playPastRanks(signal: AbortSignal, overviewTime = 0) {
    if (overviewTime) await waitForArena(overviewTime, signal);
    const stage = root.current;
    if (!stage?.animate) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const raised = `translateY(-${reduced ? 4 : 9}px)`;
    const flatTime = 48;
    while (!signal.aborted && pastCursor.current < pastSteps.length) {
      const { cardIndex, faceIndex } = pastSteps[pastCursor.current];
      const row = stage.querySelector<HTMLElement>(`[data-arena-past-row="${cardIndex}"]`);
      const faces = row?.querySelectorAll<HTMLElement>(":scope > div");
      const leaving = faces?.[faceIndex - 1];
      const arriving = faces?.[faceIndex];
      if (!row || !leaving || !arriving) {
        pastCursor.current += 1;
        continue;
      }
      const isSecondRank = arriving.querySelector("h3 [data-rank]")?.getAttribute("data-rank") === "2";
      const riseTime = isSecondRank ? 430 : 400;
      const holdTime = isSecondRank ? 500 : 280;
      const descentTime = isSecondRank ? 270 : 240;
      const duration = riseTime + holdTime + descentTime;
      await animate(row, [
        { transform: "none", easing: "cubic-bezier(.25,.68,.35,1)" },
        { transform: raised, offset: riseTime / duration },
        { transform: raised, offset: (riseTime + holdTime) / duration, easing: "ease-in-out" },
        { transform: "none", offset: (duration - flatTime) / duration },
        { transform: "none" },
      ], { duration, easing: "linear" }, signal);
      if (signal.aborted) return;
      if (leaving.contains(document.activeElement)) restoreFocus();
      pastCursor.current += 1;
      flushSync(() => setPastFaces(faces => ({ ...faces, [cardIndex]: faceIndex })));
    }
  }

  async function showScene(next: ArenaScene, signal: AbortSignal) {
    const stage = root.current;
    if (!stage || signal.aborted || current.current === next) return;
    const nodes = (selector: string) => [...stage.querySelectorAll<HTMLElement>(selector)];
    const panel = (key: ArenaScene) => stage.querySelector<HTMLElement>(`[data-arena-scene="${key}"]`)!;
    const wipe = next === "past" && current.current === "today";
    const curtain = stage.querySelector<HTMLElement>("[data-arena-wipe]")!;
    if (wipe) {
      await animate(curtain, [{ transform: "translateX(-110%)" }, { transform: "translateX(0)" }], { duration: 420, easing: wipeEasing }, signal);
    } else {
      await animate(panel(current.current), [{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-in" }, signal);
    }
    if (signal.aborted) return;
    const todayHeight = current.current === "today" ? panel("today").getBoundingClientRect().height : undefined;
    restoreFocus(next);
    show(next, todayHeight);
    if (next === "past") {
      if (wipe) {
        // The curtain extends 14% beyond each edge and just clears the board at 90%.
        await animate(curtain, [{ transform: "translateX(0)" }, { transform: "translateX(90%)" }],
          { duration: 440, delay: 80, easing: "cubic-bezier(.42,0,.22,1)" }, signal);
      }
      if (mode !== "paused" && pastSteps.length) {
        await waitForArena(pastOverviewTime, signal);
        await playPastRanks(signal);
      }
    } else if (next === "overall") {
      await Promise.all(nodes("[data-arena-winner]").map(node => animate(node,
        [{ clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }], { duration: 480, easing: easeOut }, signal)));
    } else if (next === "closing") {
      const run = prepareClosing(panel(next));
      closingRun.current = run;
      await playClosingIntro(run.columns, signal);
    }
  }

  function start(next: ArenaScene, automatic = false, pastResumeDelay?: number) {
    playback.current?.controller.abort();
    const controller = new AbortController();
    playback.current = { controller, automatic };
    setTransitioning(true);
    const sequence = pastResumeDelay === undefined ? showScene(next, controller.signal) : playPastRanks(controller.signal, pastResumeDelay);
    void sequence.finally(() => {
      if (playback.current?.controller !== controller) return;
      playback.current = null;
      setTransitioning(false);
      if (!automatic && !controller.signal.aborted) announce(labels[next]);
    });
  }

  function changeMode(next: PlaybackMode) {
    if (next !== "rotation" && (playback.current?.automatic || current.current === "past" || current.current === "closing")) {
      playback.current?.controller.abort();
    }
    setMode(next);
  }

  const rotating = mode === "rotation";
  const repeating = mode === "scene";
  const rotationLabel = rotating ? "장면 자동 순환 일시 정지" : "장면 자동 순환 재개";
  const sceneLabel = repeating ? "현재 장면 일시 정지" : "현재 장면 재생";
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
      <dl className={styles.marketContext}>
        <div><dt className="max-md:sr-only">시장</dt><dd>{market}</dd></div>
        <div><dt className="max-md:sr-only">기준일</dt><dd><time dateTime={date}>{date.replaceAll("-", ".")}</time></dd></div>
      </dl>
      <div className={styles.playbackControls} role="group" aria-label="전광판 재생">
        <TooltipProvider delayDuration={280}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={sceneLabel} data-playing={repeating || undefined}
                onClick={() => changeMode(repeating ? "paused" : "scene")}>
                {repeating ? <CirclePause size={19} aria-hidden="true" /> : <CirclePlay size={19} aria-hidden="true" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="end">{repeating ? "현재 장면의 순위 재생을 멈춥니다." : "현재 장면에서만 순위를 반복 재생합니다."}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={rotationLabel} onClick={() => changeMode(rotating ? "paused" : "rotation")}>
                {rotating ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="end">{rotating ? "전체 장면의 자동 순환을 멈춥니다." : "네 장면을 차례대로 재생합니다."}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </header>
    <div className={styles.frame}>
      <div className={styles.stage}>
        {arenaScenes.map(key => <section key={key} id={`arena-panel-${key}`} hidden={key !== scene} tabIndex={0} className={styles.scene} data-arena-scene={key}
          style={key === "past" ? { minBlockSize: pastMinHeight } : undefined}
          aria-labelledby="arena-scene-title" data-arena-intro={key === "today" ? "" : undefined}>
          {key === "today" ? scene === "today" && <DashboardArenaToday cards={children.today} running={mode !== "paused" && !transitioning} repeat={repeating} restoreFocus={restoreFocus} />
            : key === "past" ? <div className={styles.pastGrid}>{children.past.map((card, index) => {
              const selected = pastFaces[index] ?? 0;
              return <article className={styles.pastRow} key={card.id} data-arena-past-row={card.faces.length > 1 ? index : undefined}>
                {card.faces.map((face, faceIndex) => <div className={styles.pastFace} key={faceIndex}
                  aria-hidden={faceIndex !== selected || undefined} inert={faceIndex !== selected}>{face}</div>)}
              </article>;
            })}</div>
            : key === "overall" ? scene === "overall" && <DashboardArenaOverall content={children.overall} running={mode !== "paused"} repeat={repeating} />
            : scene === "closing" && children.closing}
        </section>)}
        <div className={styles.wipe} data-arena-wipe aria-hidden="true" />
      </div>
      <footer className={styles.arenaFoot}>
        <p>{footnotes[scene]}</p>
        {scene === "closing" && closingCounts && <p className={styles.marketBreadth}>{closingCounts}</p>}
      </footer>
    </div>
    <p role="status" className="sr-only">{announcement}</p>
  </section>;
}
