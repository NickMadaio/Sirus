import type { ToolSpec } from '@sirus/contracts'

type Props = Readonly<Record<string, Readonly<Record<string, unknown>>>>

function spec(
  name: string,
  description: string,
  properties: Props,
  required: readonly string[],
): ToolSpec {
  return { name, description, parameters: { type: 'object', properties, required } }
}

/** The fake tools every probe test draws from. None of them is ever executed. */
export const FAKE_TOOLS = {
  get_weather: spec(
    'get_weather',
    'Get the current weather for a city.',
    {
      city: { type: 'string', description: 'City name' },
      unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
    },
    ['city'],
  ),
  add: spec('add', 'Add two numbers.', { a: { type: 'number' }, b: { type: 'number' } }, [
    'a',
    'b',
  ]),
  search_docs: spec(
    'search_docs',
    'Search the document library by keyword; returns matching file paths.',
    { query: { type: 'string' } },
    ['query'],
  ),
  read_file: spec('read_file', 'Read a text file.', { path: { type: 'string' } }, ['path']),
  lookup_price: spec(
    'lookup_price',
    'Look up the unit price (USD) of a product by name.',
    { product: { type: 'string' } },
    ['product'],
  ),
  convert_currency: spec(
    'convert_currency',
    'Convert an amount between currencies.',
    {
      amount: { type: 'number' },
      from: { type: 'string', description: 'ISO code' },
      to: { type: 'string', description: 'ISO code' },
    },
    ['amount', 'from', 'to'],
  ),
  book_table: spec(
    'book_table',
    'Book a restaurant table.',
    {
      restaurant: { type: 'string' },
      party_size: { type: 'integer' },
      outdoor: { type: 'boolean' },
      seating: { type: 'string', enum: ['bar', 'table', 'booth'] },
      dietary: { type: 'array', items: { type: 'string' } },
    },
    ['restaurant', 'party_size', 'outdoor', 'seating', 'dietary'],
  ),
  open_vault: spec('open_vault', 'Open the vault using a code.', { code: { type: 'string' } }, [
    'code',
  ]),
} as const

export type FakeToolName = keyof typeof FAKE_TOOLS

export function pickTools(...names: readonly FakeToolName[]): readonly ToolSpec[] {
  return names.map((name) => FAKE_TOOLS[name])
}
