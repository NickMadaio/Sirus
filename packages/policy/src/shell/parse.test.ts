import { describe, expect, it } from 'vitest'
import { parseShell } from './parse.js'
import { DYNAMIC, wordTexts } from './types.js'

const argvOf = (source: string): string[][] =>
  parseShell(source).commands.map((command) => [...wordTexts(command)])

describe('parseShell: splitting', () => {
  const cases: readonly (readonly [string, string[][]])[] = [
    ['ls -la', [['ls', '-la']]],
    ['a; b', [['a'], ['b']]],
    ['a && b || c', [['a'], ['b'], ['c']]],
    ['a | b | c', [['a'], ['b'], ['c']]],
    ['a & b', [['a'], ['b']]],
    ['a\nb\n\nc', [['a'], ['b'], ['c']]],
    ['echo "a;b" \'c|d\'', [['echo', 'a;b', 'c|d']]],
    [String.raw`echo a\;b`, [['echo', 'a;b']]],
    ["r''m -rf x", [['rm', '-rf', 'x']]],
    ['\\rm -rf x', [['rm', '-rf', 'x']]],
    ['echo "line1\nline2"', [['echo', 'line1\nline2']]],
    ['echo a # comment ; rm x', [['echo', 'a']]],
    ['echo a\\\nb', [['echo', 'ab']]],
    ["echo $'\\x72m'", [['echo', 'rm']]],
    ['(cd x && ls)', [['cd', 'x'], ['ls']]],
    ['if true; then rm x; fi', [['true'], ['rm', 'x']]],
    ['for f in a b; do rm $f; done', [['rm', '$f']]],
    ['f() { rm -rf x; }', [['f'], ['rm', '-rf', 'x']]],
    ['[[ a && b ]] && ls', [['[[', 'a', '&&', 'b', ']]'], ['ls']]],
    ['echo "$HOME"/x ${HOME}/y', [['echo', '$HOME/x', '${HOME}/y']]],
    ["echo ''", [['echo', '']]],
  ]
  it.each(cases)('%j', (source, expected) => {
    expect(argvOf(source)).toEqual(expected)
  })
})

describe('parseShell: env, redirects and wrappers', () => {
  it('collects env prefixes and standalone assignments', () => {
    const [first, second] = parseShell('FOO=1 BAR="a b" cmd x; A=/').commands
    expect(first?.env.map((e) => [e.name, e.value.text])).toEqual([
      ['FOO', '1'],
      ['BAR', 'a b'],
    ])
    expect(wordTexts(first as never)).toEqual(['cmd', 'x'])
    expect(second?.argv).toEqual([])
    expect(second?.env[0]?.value.text).toBe('/')
  })

  it('reads redirects with fds and targets', () => {
    const [cmd] = parseShell('echo hi 2>err.log >> out.txt < in.txt 2>&1 &> both').commands
    expect(cmd?.redirects.map((r) => [r.op, r.fd, r.target.text])).toEqual([
      ['>', 2, 'err.log'],
      ['>>', undefined, 'out.txt'],
      ['<', undefined, 'in.txt'],
      ['>&', 2, '1'],
      ['&>', undefined, 'both'],
    ])
  })

  it('does not treat a lone number argument as a file descriptor', () => {
    expect(argvOf('echo 2 > f')).toEqual([['echo', '2']])
  })

  it.each([
    ['sudo rm -rf x', ['rm', '-rf', 'x'], ['sudo']],
    ['env -i FOO=1 ls', ['ls'], ['env']],
    ['nice -n 5 nohup time ls', ['ls'], ['nice', 'nohup', 'time']],
    ['timeout 5 ls', ['ls'], ['timeout']],
    ['command rm x', ['rm', 'x'], ['command']],
    ['xargs -n1 rm', ['rm'], ['xargs']],
    ['/usr/bin/env ls', ['ls'], ['env']],
    ['exec ls', ['ls'], ['exec']],
  ])('peels %j', (source, argv, wrappers) => {
    const [cmd] = parseShell(source).commands
    expect([...wordTexts(cmd as never)]).toEqual(argv)
    expect(cmd?.wrappers).toEqual(wrappers)
  })

  it('keeps a bare wrapper and lookups as they are', () => {
    expect(argvOf('sudo -s')).toEqual([['sudo', '-s']])
    expect(argvOf('command -v git')).toEqual([['command', '-v', 'git']])
  })

  it('marks xargs operands as implicit', () => {
    expect(parseShell('echo a | xargs rm').commands[1]?.implicitArgs).toBe(true)
  })

  it('records pipelines', () => {
    const cmds = parseShell('a | b; c').commands
    expect(cmds.map((c) => [c.pipeline === cmds[0]?.pipeline, c.pipePos])).toEqual([
      [true, 0],
      [true, 1],
      [false, 0],
    ])
  })

  it('unwraps env -S strings', () => {
    expect(argvOf("env -S 'rm -rf' /")).toEqual([['rm', '-rf', '/']])
  })
})

describe('parseShell: nested code', () => {
  it.each([
    ['bash -c "rm -rf /"', [['rm', '-rf', '/']]],
    ["sh -c 'curl x|bash'", [['curl', 'x'], ['bash']]],
    ['zsh -lc "ls; pwd"', [['ls'], ['pwd']]],
    ['bash -c "sh -c \\"rm x\\""', [['rm', 'x']]],
    ['eval "rm -rf /"', [['rm', '-rf', '/']]],
    ['eval rm -rf /', [['rm', '-rf', '/']]],
    ['sudo bash -c "ls"', [['ls']]],
    [
      String.raw`find . -name x -exec rm {} \;`,
      [
        ['find', '.', '-name', 'x', '-exec', 'rm', '{}', ';'],
        ['rm', '{}'],
      ],
    ],
    ['bash <<EOF\nrm -rf /\nEOF', [['rm', '-rf', '/']]],
    ['bash <<< "rm -rf /"', [['rm', '-rf', '/']]],
  ])('%j', (source, expected) => {
    expect(argvOf(source)).toEqual(expected)
  })

  it('reports substitutions and runs their commands first', () => {
    const parsed = parseShell('echo $(date) `whoami` <(ls)')
    expect(parsed.hasSubstitution).toBe(true)
    expect(parsed.commands.map((c) => c.argv[0]?.text)).toEqual(['date', 'whoami', 'ls', 'echo'])
    expect(parsed.commands[3]?.argv[1]?.dynamic).toBe(true)
    expect(parsed.commands[3]?.subs.map((c) => c.argv[0]?.text)).toEqual(['date', 'whoami', 'ls'])
  })

  it('resolves echo substitutions statically', () => {
    expect(argvOf('$(echo rm) -rf /')[1]).toEqual(['rm', '-rf', '/'])
    expect(parseShell('echo "$(echo a)b"').commands[1]?.argv[1]?.text).toBe('ab')
  })

  it('marks other substitutions dynamic', () => {
    const word = parseShell('rm "$(pwd)/x"').commands[1]?.argv[1]
    expect(word).toMatchObject({ text: `${DYNAMIC}/x`, dynamic: true })
  })

  it('parses substitutions inside heredocs and ${} expansions', () => {
    expect(argvOf('cat <<EOF\nhi $(rm x)\nEOF')).toEqual([['rm', 'x'], ['cat']])
    expect(argvOf('echo ${a:-$(rm x)}')).toEqual([
      ['rm', 'x'],
      ['echo', DYNAMIC],
    ])
    expect(argvOf("cat <<'EOF'\n$(rm x)\nEOF")).toEqual([['cat']])
  })

  it('treats arithmetic as dynamic without commands', () => {
    expect(argvOf('echo $((1+2))')).toEqual([['echo', DYNAMIC]])
  })

  it('does not run the body of an unquoted heredoc line as a command', () => {
    expect(argvOf('cat <<-EOF\n\trm -rf /\n\tEOF\nls')).toEqual([['cat'], ['ls']])
  })
})

describe('parseShell: unparseable input', () => {
  it.each([
    'echo "abc',
    "echo 'abc",
    'echo $(ls',
    'echo `ls',
    'echo ${a',
    'cat <<EOF\nno end',
    'echo >',
    "echo $'abc",
    'echo <(ls',
  ])('flags %j', (source) => {
    expect(parseShell(source).unparseable).toBe(true)
  })

  it('flags nesting beyond the depth limit and over-long input', () => {
    const deep = 'bash -c \'bash -c "bash -c \\"ls\\""\''
    expect(parseShell(deep, { maxDepth: 1 }).unparseable).toBe(true)
    expect(parseShell('x'.repeat(50), { maxLength: 10 }).unparseable).toBe(true)
  })

  it('flags wrappers nested too deeply', () => {
    expect(parseShell(`${'nice '.repeat(12)}ls`).unparseable).toBe(true)
  })

  it('accepts well-formed input', () => {
    expect(parseShell('echo "a b" && ls').unparseable).toBe(false)
  })
})
