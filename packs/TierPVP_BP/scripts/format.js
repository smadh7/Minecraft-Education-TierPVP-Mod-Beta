// =============================================================================
//  Small pure formatting helpers (unit tested in Node).
// =============================================================================

/** 0 -> "0m", 59 -> "0m", 3600 -> "1h 00m", 90061 -> "25h 01m". */
export function fmtDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** Long form for profile screens: "3 hours 5 minutes". */
export function fmtDurationLong(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const hs = `${h} hour${h === 1 ? "" : "s"}`;
  const ms = `${m} minute${m === 1 ? "" : "s"}`;
  return h > 0 ? `${hs} ${ms}` : ms;
}

/** Simple text progress bar: bar(0.5, 10) -> "§a|||||§7|||||". */
export function bar(fraction, width = 20, on = "§a", off = "§8") {
  const f = Math.max(0, Math.min(1, fraction || 0));
  const n = Math.round(f * width);
  return `${on}${"|".repeat(n)}${off}${"|".repeat(width - n)}§r`;
}

/** Pad a string to visible width ignoring § colour codes. */
export function visibleLength(text) {
  return String(text).replace(/§./g, "").length;
}
