import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatBusinessValue } from "@/lib/business-analysis";
import { arenaTodayWindowSize, type ArenaEntry } from "@/lib/dashboard-arena";
import { formatRankingValue, type RankingMetric } from "@/lib/ranking-view";
import { Name, Quote } from "./dashboard-arena-stock";
import styles from "./dashboard-arena.module.css";

export type TodayCard = {
  id: string;
  label: string;
  date: string | null;
  metric: RankingMetric;
  heading: ReactNode;
  note: ReactNode;
  empty: string;
  entries: readonly Pick<ArenaEntry, "id" | "name" | "href" | "rank" | "value" | "quote" | "logoKey">[];
};

export const todaySceneTime = 10500;
const lastTodayOffset = 2;
const cardStepTime = 3200;
const cardStepSpread = 78;
const rowStagger = 320;
const foldTime = 210;
const openTime = 260;
const flipTime = foldTime + openTime + (arenaTodayWindowSize - 1) * rowStagger;
const flipStyle = {
  "--rank-fold-time": `${foldTime}ms`,
  "--rank-open-time": `${openTime}ms`,
} as CSSProperties;

function RankFace({ entry, card, leader }: {
  entry: TodayCard["entries"][number]; card: TodayCard; leader: boolean;
}) {
  const rank = <span className={styles.eventRank} data-rank={entry.rank}><span>{entry.rank}</span>위</span>;
  if (!leader) return <>{rank} <Name entry={entry} /></>;
  return <div className={styles.leader}>
    <div className={styles.eventLead}>{rank}<strong><Name entry={entry} size={28} /></strong></div>
    <p className={styles.eventValue} title={formatBusinessValue(entry.value)}>{formatRankingValue(card.metric, entry.value)}</p>
    <p><Quote quote={entry.quote} date={card.date} /></p>
  </div>;
}

function RankSlot({ card, entry, previous, slot }: {
  card: TodayCard;
  entry: TodayCard["entries"][number];
  previous?: TodayCard["entries"][number];
  slot: number;
}) {
  return <div className={styles.rankSlot} data-arena-slot={slot} style={{ "--rank-delay": `${slot * rowStagger}ms` } as CSSProperties}>
    <div key={`current-${entry.id}`} className={styles.rankFace} data-arena-entry={entry.id}><RankFace entry={entry} card={card} leader={slot === 0} /></div>
    {previous && <div key={`outgoing-${previous.id}`} className={styles.rankFace} data-arena-outgoing aria-hidden="true" inert>
      <RankFace entry={previous} card={card} leader={slot === 0} />
    </div>}
  </div>;
}

function RotatingCard({ card, index, running, repeat, restoreFocus }: {
  card: TodayCard;
  index: number;
  running: boolean;
  repeat: boolean;
  restoreFocus: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const [frame, setFrame] = useState({ offset: 0, previous: null as number | null });
  const availableOffset = card.entries.length - arenaTodayWindowSize;
  const lastOffset = repeat ? availableOffset : Math.min(lastTodayOffset, availableOffset);
  const rotate = useEffectEvent(() => {
    if (!repeat && frame.offset >= lastOffset) return;
    const activeSlot = document.activeElement?.closest("[data-arena-slot]");
    if (activeSlot && root.current?.contains(activeSlot)) restoreFocus();
    const offset = frame.offset >= lastOffset ? 0 : frame.offset + 1;
    setFrame({ offset, previous: frame.offset });
    return offset;
  });

  useEffect(() => {
    if (!running || lastOffset <= 0) return;
    let finish: number | undefined;
    const settle = () => setFrame(current => current.previous === null ? current : { ...current, previous: null });
    const timer = window.setInterval(() => {
      const offset = rotate();
      if (offset !== undefined) finish = window.setTimeout(settle, flipTime);
      if (offset === undefined || (!repeat && offset === lastOffset)) window.clearInterval(timer);
    }, cardStepTime + index * cardStepSpread);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(finish);
      settle();
    };
  }, [running, repeat, lastOffset, index]);

  const [leader, ...runners] = card.entries.slice(frame.offset, frame.offset + arenaTodayWindowSize);
  const previous = running && frame.previous !== null ? card.entries.slice(frame.previous, frame.previous + arenaTodayWindowSize) : [];
  return <section ref={root} className={styles.event} data-arena-card={card.id}>
    <div className={styles.rotor} style={{ "--arena-flip-delay": `${index * 250}ms` } as CSSProperties}>
      <div className={styles.rotorFront} aria-hidden="true">{card.label}</div>
      <div className={styles.rotorFace}>
        <h3>{card.heading}</h3>
        {leader ? <RankSlot card={card} entry={leader} previous={previous[0]} slot={0} /> : <p className={styles.muted}>{card.empty}</p>}
        {runners.length > 0 && <ul className={styles.runners}>{runners.map((entry, index) => <li className={styles.runner} key={index}>
          <RankSlot card={card} entry={entry} previous={previous[index + 1]} slot={index + 1} />
        </li>)}</ul>}
        {card.note}
      </div>
    </div>
  </section>;
}

export function DashboardArenaToday({ cards, running, repeat, restoreFocus }: {
  cards: readonly TodayCard[];
  running: boolean;
  repeat: boolean;
  restoreFocus: () => void;
}) {
  return <div className={styles.todayGrid} style={flipStyle}>
    {cards.map((card, index) => <RotatingCard key={card.id} card={card} index={index} running={running} repeat={repeat} restoreFocus={restoreFocus} />)}
  </div>;
}
