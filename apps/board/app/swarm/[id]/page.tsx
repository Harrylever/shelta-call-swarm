import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { BoardState } from '../../../../api/src/board/board-state';
import { Board } from '../../../components/board';
import { fromApi } from '../../../lib/api';

export const metadata: Metadata = {
  title: 'Live search, Shelta',
  // Anyone with the link can watch, but it should not turn up in a search.
  robots: { index: false },
};

export default async function SwarmPage({ params }: PageProps<'/swarm/[id]'>) {
  const { id } = await params;
  const state = await fromApi<BoardState>(`/swarms/${encodeURIComponent(id)}`);
  if (!state) notFound();
  return <Board initial={state} />;
}
