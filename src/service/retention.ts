import { RunStore } from './runStore';

export function purgeExpiredRuns(store: RunStore, ttlDays: number): number {
  if (ttlDays <= 0) return 0;
  const cutoff = Date.now() - ttlDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const run of store.list()) {
    const created = Date.parse(run.createdAt);
    if (!Number.isNaN(created) && created < cutoff) {
      store.deleteRun(run.id);
      removed++;
    }
  }
  return removed;
}

export function startRetentionLoop(
  store: RunStore,
  ttlDays: number,
  intervalMs = 6 * 60 * 60 * 1000
): NodeJS.Timeout | null {
  if (ttlDays <= 0) return null;
  purgeExpiredRuns(store, ttlDays);
  return setInterval(() => purgeExpiredRuns(store, ttlDays), intervalMs);
}
