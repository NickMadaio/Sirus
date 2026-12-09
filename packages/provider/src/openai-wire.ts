import { z } from 'zod'

/** Lenient views of the OpenAI-compatible JSON: only the fields SIRUS reads. */

const ToolCallDelta = z.looseObject({
  index: z.number().optional(),
  id: z.string().nullish(),
  function: z
    .looseObject({
      name: z.string().nullish(),
      arguments: z.string().nullish(),
    })
    .optional(),
})

export const OpenAIStreamEvent = z.looseObject({
  error: z.union([z.string(), z.looseObject({ message: z.string().optional() })]).optional(),
  choices: z
    .array(
      z.looseObject({
        delta: z
          .looseObject({
            content: z.string().nullish(),
            reasoning_content: z.string().nullish(),
            reasoning: z.string().nullish(),
            tool_calls: z.array(ToolCallDelta).nullish(),
          })
          .optional(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
  usage: z
    .looseObject({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() })
    .nullish(),
  /** llama-server's own timing block, in milliseconds. */
  timings: z
    .looseObject({ prompt_ms: z.number().optional(), predicted_ms: z.number().optional() })
    .nullish(),
})

export type OpenAIStreamEventData = z.output<typeof OpenAIStreamEvent>

export const OpenAIModels = z.looseObject({
  data: z.array(z.looseObject({ id: z.string(), created: z.number().optional() })),
})
