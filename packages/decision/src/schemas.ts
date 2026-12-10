import { z } from 'zod'

/** The most questions one call may carry (the `/v1/systemone` limit). */
export const MAX_QUESTIONS = 64

const OptionKeySchema = z.string().min(1).max(100)

/** Pick one of 2 to 255 named options; a description helps the model but may be null. */
export const ChoiceQuestionSchema = z.strictObject({
  type: z.literal('choice'),
  instructions: z.string().min(1),
  criteria: z
    .record(OptionKeySchema, z.string().nullable())
    .refine((options) => Object.keys(options).length >= 2 && Object.keys(options).length <= 255, {
      error: 'a choice needs 2 to 255 options',
    }),
})

/** The probability that the answer is yes. */
export const NoulQuestionSchema = z.strictObject({
  type: z.literal('noul'),
  instructions: z.string().min(1),
  criteria: z.strictObject({ false: z.string(), true: z.string() }).partial().optional(),
})

/** A level on an ordered scale, lowest first (2 to 10 descriptions). */
export const ScoreQuestionSchema = z.strictObject({
  type: z.literal('score'),
  instructions: z.string().min(1),
  criteria: z.array(z.string().min(1)).min(2).max(10),
})

export const DecisionQuestionSchema = z.discriminatedUnion('type', [
  ChoiceQuestionSchema,
  NoulQuestionSchema,
  ScoreQuestionSchema,
])
export type DecisionQuestion = z.infer<typeof DecisionQuestionSchema>
export type ChoiceQuestion = z.infer<typeof ChoiceQuestionSchema>

export const QuestionNameSchema = z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/)

export const DecisionRequestSchema = z.strictObject({
  model: z.string().trim().min(1),
  state: z.string().trim().min(1),
  questions: z
    .record(QuestionNameSchema, DecisionQuestionSchema)
    .refine((all) => Object.keys(all).length >= 1 && Object.keys(all).length <= MAX_QUESTIONS, {
      error: `a call carries 1 to ${String(MAX_QUESTIONS)} questions`,
    }),
  keep_alive: z.union([z.string(), z.number()]).optional(),
})
export type DecisionRequest = z.infer<typeof DecisionRequestSchema>

/** A runtime's rounding can put a probability a hair outside 0..1: clamp that, refuse the rest. */
const PROBABILITY_TOLERANCE = 0.01
const Probability = z
  .number()
  .min(-PROBABILITY_TOLERANCE)
  .max(1 + PROBABILITY_TOLERANCE)
  .transform((value) => Math.min(1, Math.max(0, value)))

/** The highest level a score can name (a question has at most 10 levels, counted from 0). */
const MAX_SCORE = 9

export const ChoiceAnswerSchema = z.object({
  type: z.literal('choice'),
  choice: z.string(),
  probabilities: z.record(z.string(), Probability),
  confidence: Probability,
})
export const NoulAnswerSchema = z.object({ type: z.literal('noul'), noul: Probability })
export const ScoreAnswerSchema = z.object({
  type: z.literal('score'),
  score: z.number().min(0).max(MAX_SCORE),
  legend: z.record(z.string(), z.string()).optional(),
  probabilities: z.record(z.string(), Probability),
  confidence: Probability,
})

export const DecisionAnswerSchema = z.discriminatedUnion('type', [
  ChoiceAnswerSchema,
  NoulAnswerSchema,
  ScoreAnswerSchema,
])
export type DecisionAnswer = z.infer<typeof DecisionAnswerSchema>
export type ChoiceAnswer = z.infer<typeof ChoiceAnswerSchema>
export type ScoreAnswer = z.infer<typeof ScoreAnswerSchema>

export const DecisionResponseSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), DecisionAnswerSchema),
  usage: z
    .object({ input_tokens: z.number().optional(), output_tokens: z.number().optional() })
    .optional(),
})
export type DecisionResponse = z.infer<typeof DecisionResponseSchema>
