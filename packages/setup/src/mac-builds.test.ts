import { describe, expect, it } from 'vitest'
import { atLeastVersion, buildOf, familyOf, prefersMlx, sameFamily } from './mac-builds.js'

const GIB = 1024 ** 3
const mac = (gb: number, arch = 'arm64') => ({
  platform: 'darwin' as const,
  arch,
  totalMemBytes: gb * GIB,
})

describe('which Macs get the MLX build', () => {
  it('prefers MLX on an Apple-silicon Mac with 32 GB or more', () => {
    expect(prefersMlx(mac(32))).toBe(true)
    expect(prefersMlx(mac(48))).toBe(true)
    expect(prefersMlx(mac(128))).toBe(true)
  })

  it('keeps the GGUF build below 32 GB, where Ollama falls back to llama.cpp', () => {
    expect(prefersMlx(mac(8))).toBe(false)
    expect(prefersMlx(mac(16))).toBe(false)
    expect(prefersMlx(mac(24))).toBe(false)
    expect(prefersMlx(mac(31))).toBe(false)
  })

  it('never prefers MLX on an Intel Mac, or when the chip is unknown', () => {
    expect(prefersMlx(mac(64, 'x64'))).toBe(false)
    expect(prefersMlx({ platform: 'darwin', totalMemBytes: 64 * GIB })).toBe(false)
  })

  it('never prefers MLX on Windows or Linux, whatever the memory', () => {
    for (const platform of ['win32', 'linux'] as const)
      expect(prefersMlx({ platform, arch: 'arm64', totalMemBytes: 128 * GIB })).toBe(false)
  })
})

describe('model families', () => {
  it('drops :latest, the -mlx and -mtp builds and what follows them', () => {
    expect(familyOf('qwen3.5:9b')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.5:9b:latest')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.5:9b-mlx')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.5:9b-mlx-bf16')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.5:9b-mtp-q4_K_M')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.6:27b-coding-mtp-q4_K_M')).toBe('qwen3.6:27b-coding')
    expect(familyOf('qwen3.5:9b-nvfp4')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.5:9b-mxfp8')).toBe('qwen3.5:9b')
    expect(familyOf('qwen3.5:9b-mtp-nvfp4')).toBe('qwen3.5:9b')
  })

  it('names the build: mlx, mtp or plain gguf', () => {
    expect(buildOf('qwen3.5:9b')).toBe('gguf')
    expect(buildOf('qwen3.5:9b-q4_K_M')).toBe('gguf')
    expect(buildOf('qwen3.5:9b-mlx')).toBe('mlx')
    expect(buildOf('qwen3.5:9b-mlx-bf16')).toBe('mlx')
    expect(buildOf('qwen3.5:9b-mtp-q8_0')).toBe('mtp')
    expect(buildOf('qwen3.5:9b-nvfp4')).toBe('mlx')
    expect(buildOf('qwen3.5:9b-mxfp8')).toBe('mlx')
    expect(buildOf('qwen3.5:9b-mtp-nvfp4')).toBe('mtp')
  })

  it('treats the GGUF, MLX and MTP builds of one size as the same model, both ways round', () => {
    expect(sameFamily('qwen3.5:9b-mlx', 'qwen3.5:9b')).toBe(true)
    expect(sameFamily('qwen3.5:9b', 'qwen3.5:9b-mlx')).toBe(true)
    expect(sameFamily('qwen3.5:9b-mtp-q4_K_M', 'qwen3.5:9b-mlx')).toBe(true)
    expect(sameFamily('qwen3.5:9b-q4_K_M', 'qwen3.5:9b-mlx')).toBe(true)
    expect(sameFamily('qwen3.5:9b:latest', 'qwen3.5:9b')).toBe(true)
  })

  it('does not match another size, another model, or a longer tag name', () => {
    expect(sameFamily('qwen3.5:4b-mlx', 'qwen3.5:9b')).toBe(false)
    expect(sameFamily('qwen3.5:2bx', 'qwen3.5:2b')).toBe(false)
    expect(sameFamily('qwen3.5:2bx-mlx', 'qwen3.5:2b-mlx')).toBe(false)
    expect(sameFamily('qwen3-vl:4b', 'qwen3.5:4b')).toBe(false)
    expect(sameFamily('mlx', 'qwen3.5:4b')).toBe(false)
  })
})

describe('Ollama versions', () => {
  it('compares dotted versions number by number', () => {
    expect(atLeastVersion('0.40.21', '0.22.0')).toBe(true)
    expect(atLeastVersion('0.22.0', '0.22.0')).toBe(true)
    expect(atLeastVersion('0.22', '0.22.0')).toBe(true)
    expect(atLeastVersion('0.21.9', '0.22.0')).toBe(false)
    expect(atLeastVersion('1.0.0-rc1', '0.22.0')).toBe(true)
  })

  it('treats an unknown or unreadable version as too old', () => {
    expect(atLeastVersion(undefined, '0.22.0')).toBe(false)
    expect(atLeastVersion('dev', '0.22.0')).toBe(false)
  })
})
