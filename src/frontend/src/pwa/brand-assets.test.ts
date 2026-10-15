import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APPLE_TOUCH_ICON } from './head'

const asset = (name: string) => readFileSync(resolve('public', name))

describe('identidade Navalha Grade', () => {
  it('usa a versão reduzida do N e não a tesoura no favicon SVG', () => {
    const svg = new DOMParser().parseFromString(asset('favicon.svg').toString(), 'image/svg+xml')
    expect(svg.querySelector('parsererror')).toBeNull()
    expect(svg.querySelector('title')?.textContent).toBe('Navalha')
    expect(svg.querySelectorAll('g rect')).toHaveLength(9)
    expect(svg.querySelector('rect[fill="#c9a227"]')).not.toBeNull()
    expect(svg.querySelector('path, circle, script, image')).toBeNull()
  })

  it('mantém as dimensões declaradas para instalação e compartilhamento', () => {
    for (const [name, size] of [
      ['favicon-32x32.png', 32],
      ['apple-touch-icon-180x180.png', 180],
      ['pwa-192x192.png', 192],
      ['pwa-512x512.png', 512],
      ['pwa-maskable-512x512.png', 512],
    ] as const) {
      const png = asset(name)
      expect(png.subarray(0, 8).toString('hex'), name).toBe('89504e470d0a1a0a')
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], name).toEqual([size, size])
    }
    expect(APPLE_TOUCH_ICON).toBe('/apple-touch-icon-180x180.png?v=navalha-grade-2')
  })

  it('o ICO de fallback contém exatamente o novo PNG 32px', () => {
    const ico = asset('favicon.ico')
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(1)
    expect(ico.subarray(ico.readUInt32LE(18))).toEqual(asset('favicon-32x32.png'))
  })
})
