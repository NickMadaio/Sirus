import { describe, expect, it } from 'vitest'
import { createPathPolicy } from './paths.js'
import { FAKE_ENV, fakePaths, fakeRealpath, HOME, WORKSPACE } from './__fixtures__/env.js'

const paths = fakePaths(['/Users/tester/brain'])
const first = (raw: string, cwd = WORKSPACE) => {
  const located = paths.locate(raw, cwd)[0]
  if (!located) throw new Error('no reading')
  return located
}

describe('zones', () => {
  it.each([
    ['src/index.ts', 'workspace'],
    ['./a/../b', 'workspace'],
    ['/Users/tester/project', 'workspace'],
    ['/tmp/x', 'elsewhere'],
    ['/Users/tester/Documents/a.pdf', 'elsewhere'],
    ['/Users/tester/project-two/a', 'elsewhere'],
    ['/Users/tester/.ssh/id_rsa', 'protected'],
    ['~/.ssh/id_rsa', 'protected'],
    ['$HOME/.aws/credentials', 'protected'],
    ['${HOME}/.gnupg', 'protected'],
    ['~/Library/Keychains/login.keychain-db', 'protected'],
    ['~/.zshrc', 'protected'],
    ['/etc/hosts', 'protected'],
    ['/System/Library', 'protected'],
    ['/usr/bin/env', 'protected'],
    ['/Users/tester/brain/notes.md', 'protected'],
  ])('%s is %s', (raw, zone) => {
    expect(first(raw).zone).toBe(zone)
  })

  it('treats protected folders as case-insensitive, as the Mac file system is', () => {
    expect(first('~/.SSH/id_rsa').zone).toBe('protected')
    expect(first('/ETC/hosts').zone).toBe('protected')
  })

  it('only the credential places count as secret', () => {
    expect(first('~/.ssh/id_rsa').secret).toBe(true)
    expect(first('/etc/hosts').secret).toBe(false)
    expect(first('/Users/tester/brain/a.md').secret).toBe(false)
  })
})

describe('normalisation', () => {
  it('collapses .. and . and redundant slashes', () => {
    expect(first('a/../b//c/./d').lexical).toBe(`${WORKSPACE}/b/c/d`)
  })

  it('catches .. escapes out of the workspace', () => {
    expect(first('../.ssh/config').zone).toBe('protected')
    expect(first('../../../etc/hosts').zone).toBe('protected')
    expect(first('../other').zone).toBe('elsewhere')
  })

  it('expands ~ and $HOME from the given env, never the real one', () => {
    expect(first('~/x').lexical).toBe(`${HOME}/x`)
    expect(first('$HOME/x').lexical).toBe(`${HOME}/x`)
    expect(paths.locate('~/x', WORKSPACE, { HOME: '/elsewhere' })[0]?.lexical).toBe('/elsewhere/x')
  })

  it('marks unresolved variables and offers worst-case readings', () => {
    const readings = paths.locate('$UNSET/x', WORKSPACE)
    expect(readings[0]?.unresolved).toBe(true)
    expect(readings.map((r) => r.lexical)).toContain('/x')
  })

  it('treats a relative cwd as the root, the worst case', () => {
    expect(paths.locate('x', 'relative')[0]?.lexical).toBe('/x')
  })
})

describe('symlinks', () => {
  it('follows a link that escapes the workspace into a protected place', () => {
    const located = first('escape/id_rsa')
    expect(located.lexical).toBe(`${WORKSPACE}/escape/id_rsa`)
    expect(located.real).toBe('/Users/tester/.ssh/id_rsa')
    expect(located.zone).toBe('protected')
  })

  it('flags a link to elsewhere as outside, and says it came through a link', () => {
    const located = first('to-etc/passwd')
    expect(located.zone).toBe('protected')
    expect(located.viaLink).toBe(true)
  })

  it('keeps a link that stays inside the workspace inside', () => {
    expect(first('inside/a.ts').zone).toBe('workspace')
    expect(first('inside/a.ts').viaLink).toBe(false)
  })

  it('applies .. after following a link, as the operating system does', () => {
    const located = first('escape/../authorized')
    expect(located.real).toBe('/Users/tester/authorized')
    expect(located.lexical).toBe(`${WORKSPACE}/authorized`)
    expect(located.zone).toBe('elsewhere')
  })

  it('resolves workspace roots that are themselves links', () => {
    const policy = createPathPolicy({
      workspaceRoots: ['/tmp/work'],
      env: FAKE_ENV,
      realpath: fakeRealpath(),
    })
    expect(policy.locate('/private/tmp/work/a', '/tmp/work')[0]?.zone).toBe('workspace')
    expect(policy.locate('/tmp/work/a', '/tmp/work')[0]?.zone).toBe('workspace')
  })

  it('survives a realpath that throws for missing files', () => {
    const policy = createPathPolicy({
      workspaceRoots: [WORKSPACE],
      env: FAKE_ENV,
      realpath: () => {
        throw new Error('ENOENT')
      },
    })
    expect(policy.locate('new/file.ts', WORKSPACE)[0]?.zone).toBe('workspace')
  })
})

describe('globs and folders that hold protected places', () => {
  it('sees that a glob can reach a protected folder', () => {
    expect(first('~/.s*/id_rsa').zone).toBe('protected')
    expect(first('~/.*').zone).toBe('protected')
    expect(first('/Users/*/.ssh').zone).toBe('protected')
    expect(first('/u*').zone).toBe('protected')
  })

  it('does not let * match dotfiles, as the shell does', () => {
    const plain = fakePaths().locate('~/*', WORKSPACE)[0]
    expect(plain?.zone).toBe('elsewhere')
    expect(plain?.containsProtected).toBe(true)
    expect(first('~/*').zone).toBe('protected')
  })

  it('knows which folders hold protected places', () => {
    expect(first('~').containsProtected).toBe(true)
    expect(first('/').containsSecret).toBe(true)
    expect(first('~/Documents').containsProtected).toBe(false)
  })
})

describe('isCatastrophic', () => {
  it.each([
    ['/', true],
    ['~', true],
    ['/Users', true],
    ['/Users/*', true],
    ['~/*', true],
    ['~/.*', true],
    ['..', true],
    ['.', true],
    ['./', true],
    ['/*', true],
    ['/usr', true],
    ['build', false],
    ['../other', false],
    ['~/Documents', false],
    ['/tmp/x', false],
    ['*.log', false],
    ['./*', false],
  ])('%s -> %s', (raw, expected) => {
    const located = first(raw)
    expect(paths.isCatastrophic(located, WORKSPACE)).toBe(expected)
  })

  it('can leave the project itself out of the question', () => {
    expect(paths.isCatastrophic(first('.'), WORKSPACE, false)).toBe(false)
    expect(paths.isCatastrophic(first('~'), WORKSPACE, false)).toBe(true)
  })
})
