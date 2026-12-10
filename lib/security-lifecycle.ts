/** Listing periods are half-open [listingDate, delistingDate). Dates stay ISO business days. */
export interface SecurityListingPeriod {
  displayName?: string; displayExchange?: string;
  periodId: string; securityId: string; listingDate: string; delistingDate: string | null;
  lastPresentOn: string; listingSourceRef: string; delistingSourceRef: string | null;
}
export interface SecurityLifecycleEvent {
  eventId: string; securityId: string; companyId: string | null;
  eventType: 'security_name_change' | 'company_name_change' | 'market_transfer'; effectiveOn: string | null;
  datePrecision: 'day' | 'year' | 'unknown'; eventYear: number | null;
  oldName: string; newName: string; sourceRef: string;
  basis: 'roster_observed' | 'disclosure' | 'reviewed';
}
export const listingContains = (period: SecurityListingPeriod | null | undefined, date: string | null | undefined) =>
  !period || Boolean(date && date >= period.listingDate && (!period.delistingDate || date < period.delistingDate));
export function orderListingPeriods(periods: readonly SecurityListingPeriod[]) {
  return [...periods].sort((a, b) => a.listingDate.localeCompare(b.listingDate));
}
export function selectListingPeriod(periods: readonly SecurityListingPeriod[], periodId?: string) {
  if (periodId) return periods.find(period => period.periodId === periodId) ?? null;
  return orderListingPeriods(periods).at(-1) ?? null;
}
export function filterListingRows<Row extends {date?: unknown}>(rows: readonly Row[], period: SecurityListingPeriod | null | undefined) {
  return period ? rows.filter(row => listingContains(period, typeof row.date === 'string' ? row.date : null)) : [...rows];
}
export function nameForListingPeriod(currentName: string, events: readonly SecurityLifecycleEvent[], period: SecurityListingPeriod | null) {
  if (!period) return currentName;
  if (period.displayName) return period.displayName;
  const changes = events.filter(event => event.eventType === 'security_name_change' && event.datePrecision === 'day' && event.effectiveOn)
    .sort((a,b) => a.effectiveOn!.localeCompare(b.effectiveOn!) || a.eventId.localeCompare(b.eventId));
  const later = period.delistingDate ? changes.find(event => event.effectiveOn! >= period.delistingDate!) : undefined;
  if (later) return later.oldName;
  return changes.filter(event => listingContains(period, event.effectiveOn)).at(-1)?.newName ?? currentName;
}
const metrics = ['price','shares','marketcap','bps','per','pbr','eps','div','dps'] as const;
/** Official values retain publication semantics; an earlier episode cannot inherit the current quote or last-provided. */
export function isolateListingValues<Row extends object>(row: Row, period: SecurityListingPeriod | null, historical: boolean): Row {
  if (!period) return row;
  const safe = {...row} as Record<string, unknown>;
  for (const metric of metrics) {
    if (historical || !listingContains(period, typeof safe[`${metric}Date`] === 'string' ? safe[`${metric}Date`] as string : null)) {
      for (const field of [metric, `${metric}Date`, `${metric}SourceRef`]) safe[field] = null;
      safe[`${metric}State`] = 'no_observation';
    }
    if (historical || !listingContains(period, typeof safe[`${metric}LastProvidedDate`] === 'string' ? safe[`${metric}LastProvidedDate`] as string : null)) {
      for (const field of [`${metric}LastProvided`, `${metric}LastProvidedDate`, `${metric}LastProvidedSourceRef`]) safe[field] = null;
    }
  }
  if (historical) { safe.state = 'unpublished'; safe.publication = null; }
  return safe as Row;
}
type LifecycleTimelineEntry = {
  id: string;
  date: string | null;
  dateLabel: string;
  label: string;
  detail: string;
  sourceRefs: string[];
};

const lifecycleEventLabels = {
  market_transfer: '시장 이전',
  company_name_change: '회사명 변경',
  security_name_change: '종목명 변경',
};

function lifecycleEventEntry(event: SecurityLifecycleEvent): LifecycleTimelineEntry {
  const exactDate = event.datePrecision === 'day';
  const date = exactDate ? event.effectiveOn : event.eventYear ? String(event.eventYear) : null;
  return {
    id: event.eventId,
    date,
    dateLabel: date && !exactDate ? `${date}년 (일자 미확정)` : date || '날짜 미확정',
    label: lifecycleEventLabels[event.eventType],
    detail: `${event.oldName} → ${event.newName}`,
    sourceRefs: event.sourceRef ? [event.sourceRef] : [],
  };
}

export function lifecycleTimeline(periods: readonly SecurityListingPeriod[], events: readonly SecurityLifecycleEvent[]) {
  const timeline: LifecycleTimelineEntry[] = [];
  orderListingPeriods(periods).forEach((period, index) => {
    timeline.push({
      id: `${period.periodId}:listing`, date: period.listingDate, dateLabel: period.listingDate,
      label: index ? '재상장' : '상장', detail: '명단에서 확인한 상장 시작',
      sourceRefs: period.listingSourceRef ? [period.listingSourceRef] : [],
    });
    if (period.delistingDate) timeline.push({
      id: `${period.periodId}:delisting`, date: period.delistingDate, dateLabel: period.delistingDate,
      label: '상장폐지', detail: '완전한 명단에서 처음 확인한 부재',
      sourceRefs: period.delistingSourceRef ? [period.delistingSourceRef] : [],
    });
  });

  const nameChanges = new Map<string, SecurityLifecycleEvent[]>();
  for (const event of events) {
    const isNameChange = event.eventType === 'company_name_change' || event.eventType === 'security_name_change';
    if (!isNameChange || !event.companyId || event.datePrecision !== 'day' || !event.effectiveOn) {
      timeline.push(lifecycleEventEntry(event));
      continue;
    }
    const key = JSON.stringify([event.securityId, event.companyId, event.effectiveOn, event.oldName, event.newName]);
    const group = nameChanges.get(key);
    if (group) group.push(event);
    else nameChanges.set(key, [event]);
  }
  for (const group of nameChanges.values()) {
    const first = group[0];
    if (group.some(event => event.eventType !== first.eventType)) {
      timeline.push({
        ...lifecycleEventEntry(first),
        label: '회사명·종목명 변경',
        sourceRefs: [...new Set(group.map(event => event.sourceRef).filter(Boolean))],
      });
    } else {
      timeline.push(...group.map(lifecycleEventEntry));
    }
  }
  return timeline.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id));
}
