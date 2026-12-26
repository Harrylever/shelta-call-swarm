'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Keeps a server-rendered page current while it is being looked at. */
export function Refresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, everyMs);
    return () => clearInterval(timer);
  }, [router, everyMs]);
  return null;
}
