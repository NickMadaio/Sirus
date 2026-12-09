import { describe, expect, it } from 'vitest'
import { decodeAnsiC } from './ansi-c.js'
import { parseShell } from './parse.js'
import { looksArithmetic, matchBacktick, matchBrace, matchParen } from './scan.js'
import { wordTexts } from './types.js'

const argv = (source: string): string[][] =>
  parseShell(source).commands.map((command) => [...wordTexts(command)])

describe('decodeAnsiC', () => {
  it.each([
    ['\\n\\t\\r', '\n\t\r'],
    ['\\x72\\x6d', 'rm'],
    ['\\162\\155', 'rm'],
    ['\\u0041\\U00000042', 'AB'],
    ['\\e\\a\\b\\f\\v', '\u001b\u0007\b\f\v'],
    ['\\\'\\"\\\\\\?', '\'"\\?'],
    ['\\q', '\\q'],
    ['plain', 'plain'],
    ['\\xZ', '\\x' + 'Z'],
  ])('%j', (input, expected) => {
    expect(decodeAnsiC(input)).toBe(expected)
  })

  it('works inside commands', () => {
    expect(argv("$'r\\x6d' -rf /")).toEqual([['rm', '-rf', '/']])
    expect(argv("echo $'a\\'b'")).toEqual([['echo', "a'b"]])
    expect(parseShell("echo $'unclosed").unparseable).toBe(true)
  })
})

describe('scanners', () => {
  it('matchParen skips quotes, escapes and nested groups', () => {
    expect(matchParen('(a (b) c)', 0)).toBe(8)
    expect(matchParen('(a ")" b)', 0)).toBe(8)
    expect(matchParen("(a ')' b)", 0)).toBe(8)
    expect(matchParen('(a \\) b)', 0)).toBe(7)
    expect(matchParen('(a "$(b ")")" c)', 0)).toBe(15)
    expect(matchParen('(a b', 0)).toBe(-1)
    expect(matchParen('(a "b', 0)).toBe(-1)
    expect(matchParen("(a 'b", 0)).toBe(-1)
    expect(matchParen('(a "$(b" c)', 0)).toBe(-1)
  })

  it('matchBrace and matchBacktick find their closers', () => {
    expect(matchBrace('{a{b}c}', 0)).toBe(6)
    expect(matchBrace('{a\\}b}', 0)).toBe(5)
    expect(matchBrace('{a', 0)).toBe(-1)
    expect(matchBacktick('`a\\`b`', 0)).toBe(5)
    expect(matchBacktick('`a', 0)).toBe(-1)
  })

  it('tells arithmetic from commands', () => {
    expect(looksArithmetic('1+2')).toBe(true)
    expect(looksArithmetic('x * (y + 1)')).toBe(true)
    expect(looksArithmetic('rm -rf /')).toBe(false)
    expect(looksArithmetic('echo hi')).toBe(false)
  })
})

describe('lexing corner cases', () => {
  it.each([
    ['echo a\\\nb', [['echo', 'ab']]],
    ['echo "a\\\nb"', [['echo', 'ab']]],
    ['echo "a\\qb"', [['echo', 'a\\qb']]],
    ['echo "a\\$b"', [['echo', 'a$b']]],
    ['echo a\\', [['echo', 'a\\']]],
    ['echo "$"', [['echo', '$']]],
    ['echo $"x"', [['echo', 'x']]],
    ['ls; ; ls', [['ls'], ['ls']]],
    ['ls;; ls', [['ls'], ['ls']]],
    ['ls |& cat', [['ls'], ['cat']]],
    ['a=1', [[]]],
    ['! ls', [['ls']]],
    ['case x in a) rm y ;; esac', [['rm', 'y']]],
    ['echo $((1 + 2)) done', [['echo', '￼', 'done']]],
    [
      'echo `echo hi`',
      [
        ['echo', 'hi'],
        ['echo', 'hi'],
      ],
    ],
  ])('%j', (source, expected) => {
    expect(argv(source)).toEqual(expected)
  })

  it('handles heredocs with tabs, several at once, and quoted delimiters', () => {
    expect(argv('cat <<-EOF\n\tbody\n\tEOF\nls')).toEqual([['cat'], ['ls']])
    expect(argv('cat <<A <<B\none\nA\ntwo\nB\nls')).toEqual([['cat'], ['ls']])
    expect(argv('cat <<"EOF"\n$(rm x)\nEOF')).toEqual([['cat']])
    expect(argv('cat <<\\EOF\n$(rm x)\nEOF')).toEqual([['cat']])
    expect(parseShell('cat <<EOF\nbody').unparseable).toBe(true)
    expect(parseShell('cat <<').commands).toHaveLength(1)
  })

  it('reads fd redirects without eating plain numbers', () => {
    const [cmd] = parseShell('echo 1 2>&1 3<&0 >&2').commands
    expect(wordTexts(cmd as never)).toEqual(['echo', '1'])
    expect(cmd?.redirects.map((r) => r.op)).toEqual(['>&', '<&', '>&'])
  })

  it('keeps || and && inside [[ ]] and splits after it', () => {
    expect(argv('[[ -n a || ( -n b && -n c ) ]] && ls')[1]).toEqual(['ls'])
  })

  it('marks a redirect with no target', () => {
    expect(parseShell('echo >').unparseable).toBe(true)
    expect(parseShell('echo > > x').unparseable).toBe(true)
  })

  it('treats $() containing a subshell as a command, not arithmetic', () => {
    expect(argv('echo $((rm -rf /))')).toContainEqual(['rm', '-rf', '/'])
  })

  it('flags unclosed process substitution', () => {
    expect(parseShell('cat <(ls').unparseable).toBe(true)
  })

  it('reads here-strings and dynamic scripts without running them', () => {
    expect(argv('bash <<< "$X"')).toEqual([['$X']])
    expect(argv('bash -c "$X"')).toEqual([['$X']])
    expect(argv('bash -c "$(cat x)"')).toEqual([
      ['cat', 'x'],
      ['bash', '-c', '\uFFFC'],
    ])
    expect(argv('bash -c')).toEqual([['bash', '-c']])
    expect(argv('bash -o pipefail -c "ls"')).toEqual([['ls']])
    expect(argv('bash -- -c')).toEqual([['bash', '--', '-c']])
    expect(argv('bash --norc -c "ls"')).toEqual([['ls']])
    expect(argv('bash script.sh <<< "rm x"')).toEqual([['bash', 'script.sh']])
  })

  it('unwraps find -exec chains and nested wrappers inside them', () => {
    const commands = argv(String.raw`find . -exec sudo rm {} \; -exec ls {} +`)
    expect(commands.map((c) => c[0])).toEqual(['find', 'rm', 'ls'])
  })
})
