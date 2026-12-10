import { z } from 'zod'

/** Lenient views of Ollama's JSON: only the fields SIRUS reads, unknown fields pass through. */

const ToolCallWire = z.looseObject({
  id: z.string().optional(),
  function: z.looseObject({
    name: z.string(),
    arguments: z.record(z.string(), z.unknown()).optional(),
    index: z.number().optional(),
  }),
})

export const OllamaChatLine = z.looseObject({
  error: z.string().optional(),
  message: z
    .looseObject({
      content: z.string().optional(),
      thinking: z.string().optional(),
      tool_calls: z.array(ToolCallWire).optional(),
    })
    .optional(),
  done: z.boolean().optional(),
  done_reason: z.string().optional(),
  total_duration: z.number().optional(),
  load_duration: z.number().optional(),
  prompt_eval_count: z.number().optional(),
  prompt_eval_duration: z.number().optional(),
  eval_count: z.number().optional(),
  eval_duration: z.number().optional(),
})

export type OllamaChatLineData = z.output<typeof OllamaChatLine>

const Details = z
  .looseObject({
    family: z.string().optional(),
    families: z.array(z.string()).nullish(),
    parameter_size: z.string().optional(),
    quantization_level: z.string().optional(),
  })
  .optional()

export const OllamaTags = z.looseObject({
  models: z.array(
    z.looseObject({
      name: z.string(),
      digest: z.string(),
      size: z.number(),
      modified_at: z.string().optional(),
      details: Details,
      /** Set on a hosted (cloud) model. */
      remote_host: z.string().optional(),
      remote_model: z.string().optional(),
    }),
  ),
})

export const OllamaPs = z.looseObject({
  models: z.array(
    z.looseObject({
      name: z.string(),
      digest: z.string(),
      size: z.number(),
      size_vram: z.number().optional(),
      context_length: z.number().optional(),
      expires_at: z.string().optional(),
    }),
  ),
})

export const OllamaShow = z.looseObject({
  details: Details,
  model_info: z.record(z.string(), z.unknown()).optional(),
  capabilities: z.array(z.string()).optional(),
})
