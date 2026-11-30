export function parseRange(header: string, length: number) {
  const bounds = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!bounds || (!bounds[1] && !bounds[2])) return;

  const start = bounds[1] ? Number(bounds[1]) : Math.max(0, length - Number(bounds[2]));
  const end = bounds[1] && bounds[2] ? Math.min(length - 1, Number(bounds[2])) : length - 1;
  if (start > end || start >= length) return;
  return { start, end };
}
