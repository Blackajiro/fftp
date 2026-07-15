import type { DownloadConflictStrategy } from "./types";

export function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[index]}`;
}

export type DownloadResolution = DownloadConflictStrategy | "skip";
export type DownloadCandidate = { remoteToken: string; conflict: boolean };

export function formatPermissions(permissions: number | undefined) {
  if (permissions === undefined) return "—";
  const bits = permissions & 0o777;
  const entries: Array<[number, string]> = [
    [0o400, "r"], [0o200, "w"], [0o100, "x"],
    [0o040, "r"], [0o020, "w"], [0o010, "x"],
    [0o004, "r"], [0o002, "w"], [0o001, "x"]
  ];
  return entries.map(([bit, label]) => bits & bit ? label : "-").join("");
}

export function resolveDownloadConflict(
  candidates: DownloadCandidate[],
  resolutions: Record<string, DownloadResolution>,
  resolution: DownloadResolution,
  applyToAll: boolean,
) {
  const active = candidates.find((item) => item.conflict && !resolutions[item.remoteToken]);
  if (!active) return resolutions;
  const next = { ...resolutions, [active.remoteToken]: resolution };
  if (applyToAll) for (const item of candidates) if (item.conflict) next[item.remoteToken] = resolution;
  return next;
}
