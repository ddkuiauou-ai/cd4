'use client';

import { use } from 'react';
import { CompanyDetailClient } from './company-detail-client';
import { DetailSurface, type DetailSurfaceProps } from './detail-surface';
import { asRows } from './detail-types';

type Bytes = Uint8Array<ArrayBuffer>;
// React can retry a suspended render. Reuse the same promise only for this payload.
const snapshots = new WeakMap<Bytes, Promise<DetailSurfaceProps>>();

async function unpack(bytes: Bytes): Promise<DetailSurfaceProps> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const props: DetailSurfaceProps = await new Response(stream).json();
  if (props.company) {
    const rows = props.company.registeredHistory;
    props.company.aggregatedHistory ??= rows;
    if (props.companyPage && !props.sourceHistory) {
      props.sourceHistory = asRows(rows);
      props.history = rows.map(row => ({ ...row, value: row.totalMarketcap }));
    }
  }
  return props;
}

export function PackedDetail({ data }: { data: Bytes }) {
  let snapshot = snapshots.get(data);
  if (!snapshot) {
    snapshot = unpack(data);
    snapshots.set(data, snapshot);
  }
  const props = use(snapshot);
  return props.companyPage ? <CompanyDetailClient {...props} /> : <DetailSurface {...props} />;
}
