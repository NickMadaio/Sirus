const GB = 1e9

/**
 * Heuristic cold-load time: a fixed start-up cost plus the model's size at an
 * assumed read-and-upload speed. Defaults are provisional: about 1 second per
 * GB on a fast SSD with unified memory (a 17 GB model takes about 20 s), and
 * 2 seconds of runtime start-up. Pass `msPerGB` measured on this machine (from
 * a profile's `coldLoadSec` and `memoryGB`) to replace the guess.
 */
export const DEFAULT_LOAD_MS_PER_GB = 1000
export const LOAD_STARTUP_MS = 2000

export function estimateColdLoadMs(
  sizeBytes: number,
  msPerGB: number = DEFAULT_LOAD_MS_PER_GB,
): number {
  return Math.round(LOAD_STARTUP_MS + (sizeBytes / GB) * msPerGB)
}
