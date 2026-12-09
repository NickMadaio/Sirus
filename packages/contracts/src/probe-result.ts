import { z } from 'zod'
import { JsonObjectSchema, type Contract } from './primitives.js'

/**
 * The capability probe's tests: T0 speed, T1 native call, T2 restraint,
 * T3 typed args, T4 parallel, T5 dependent sequence, T6 schema JSON,
 * T7 text protocol, T8 thinking control, T9 context stress, T10 vision.
 */
export const PROBE_TEST_IDS = [
  'T0',
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T6',
  'T7',
  'T8',
  'T9',
  'T10',
] as const

export const ProbeTestIdSchema = z.enum(PROBE_TEST_IDS)

export type ProbeTestId = z.infer<typeof ProbeTestIdSchema>

export const ProbeTestResultSchema = z.strictObject({
  id: ProbeTestIdSchema,
  name: z.string().min(1),
  /** `null` when the test was skipped (e.g. T10 on a model without vision). */
  pass: z.boolean().nullable(),
  /** Raw measurements, kept for reports and re-tiering. Shape is per test. */
  measure: JsonObjectSchema,
  notes: z.array(z.string()),
})

export type ProbeTestResult = Contract<typeof ProbeTestResultSchema>
