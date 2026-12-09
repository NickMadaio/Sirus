import { z } from 'zod'
import type { AppRef } from '../deny-list.js'

/** One piece of text the accessibility tree gave us. */
export interface AxTextItem {
  readonly role?: string
  /** The field's label, used to spot password fields. */
  readonly label?: string
  readonly text: string
}

/** What the helper saw on screen, before any filtering. Never includes an image. */
export interface RawScreen {
  readonly app: AppRef
  readonly url?: string
  readonly axText: readonly AxTextItem[]
}

/** What the user is working on right now, as the router model needs to judge relevance. */
export interface TaskContext {
  readonly goal: string
  readonly recent?: readonly string[]
}

/** A screen after gathering and rule filtering, ready to score. */
export interface Candidate {
  readonly bundleId: string
  readonly appName: string
  readonly windowTitle?: string
  /** Without query string, fragment or credentials. */
  readonly url?: string
  readonly text: string
  readonly usedOcr: boolean
}

export const RelevanceScoreSchema = z.strictObject({
  score: z.number().int().min(0).max(3),
  reason: z.string(),
})
export type RelevanceScore = z.infer<typeof RelevanceScoreSchema>

/**
 * Asks the router model to rate a candidate and returns the model's raw reply, which must be
 * strict JSON `{"score": 0-3, "reason": "..."}`. Build the prompt with `buildRelevancePrompt`.
 * It may throw; that counts as score 0.
 */
export type RelevanceScorer = (task: TaskContext, candidate: Candidate) => Promise<string>

/** A kept item: relevant (score 1 to 3), small, and tied to one window. */
export interface AwarenessItem extends Candidate {
  readonly score: 1 | 2 | 3
  readonly reason: string
  readonly capturedAt: number
  readonly tokens: number
  readonly textHash: string
  /** The app and window this came from; a newer item with the same key replaces the old one. */
  readonly windowKey: string
}
