/** ANSI styling behind one switch, so every renderer works with or without colour. */
export interface Style {
  readonly bold: (text: string) => string
  readonly dim: (text: string) => string
  readonly red: (text: string) => string
  readonly green: (text: string) => string
  readonly yellow: (text: string) => string
  readonly cyan: (text: string) => string
}

const wrap =
  (open: number, close: number) =>
  (text: string): string =>
    `\u001B[${String(open)}m${text}\u001B[${String(close)}m`

const plain = (text: string): string => text

const PLAIN_STYLE: Style = Object.freeze({
  bold: plain,
  dim: plain,
  red: plain,
  green: plain,
  yellow: plain,
  cyan: plain,
})

const COLOR_STYLE: Style = Object.freeze({
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  cyan: wrap(36, 39),
})

export function createStyle(color: boolean): Style {
  return color ? COLOR_STYLE : PLAIN_STYLE
}

export interface ColorChoice {
  /** True when `--no-color` was passed. */
  readonly noColorFlag: boolean
  readonly vars: Readonly<Record<string, string | undefined>>
  readonly isTty: boolean
}

/** Colour is on only for a terminal, unless `--no-color` or a non-empty `NO_COLOR` turns it off. */
export function colorEnabled(choice: ColorChoice): boolean {
  if (choice.noColorFlag) return false
  const noColor = choice.vars.NO_COLOR
  if (noColor !== undefined && noColor !== '') return false
  return choice.isTty
}
