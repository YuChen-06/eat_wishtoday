export function shouldReloadAfterStaleChunk(lastReloadAt: string | null, now = Date.now()) {
  if (lastReloadAt === null) return true;
  const previous = Number(lastReloadAt);
  return !Number.isFinite(previous) || now - previous > 30_000;
}
