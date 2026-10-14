import { describe, expect, it } from 'vitest'
import { FotoInvalida, MAX_ORIGINAL_BYTES, recorteQuadrado, validarArquivoDeFoto } from './foto'

describe('foto: preparo no navegador', () => {
  it('recorta o quadrado do meio (retrato e paisagem)', () => {
    expect(recorteQuadrado(1200, 1600)).toEqual({ x: 0, y: 200, lado: 1200 })
    expect(recorteQuadrado(1600, 900)).toEqual({ x: 350, y: 0, lado: 900 })
    expect(recorteQuadrado(500, 500)).toEqual({ x: 0, y: 0, lado: 500 })
  })

  it('aceita só imagem e até 15 MB', () => {
    expect(() => validarArquivoDeFoto(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toThrow(FotoInvalida)
    const enorme = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    Object.defineProperty(enorme, 'size', { value: MAX_ORIGINAL_BYTES + 1 })
    expect(() => validarArquivoDeFoto(enorme)).toThrow(/até 15 MB/)
    expect(() => validarArquivoDeFoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).not.toThrow()
  })
})
