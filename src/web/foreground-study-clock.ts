export function foregroundStudyClock(now: () => number) {
  let started: number | undefined;
  let completed = 0;
  return {
    setActive(active: boolean) {
      if (active && started === undefined) started = now();
      if (!active && started !== undefined) {
        completed += now() - started;
        started = undefined;
      }
    },
    elapsed() {
      const duration = completed + (started === undefined ? 0 : now() - started);
      return Math.max(0, Math.min(86_400_000, Math.round(duration)));
    },
  };
}
