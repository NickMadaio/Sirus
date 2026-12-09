const GB = 1e9
const MB = 1e6

/** A size in decimal units, e.g. `2.5 GB`. */
export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`
  return `${Math.round(bytes / MB)} MB`
}
