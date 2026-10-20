import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { baixarCsv } from './csv'

let blobs: Blob[]
const criarUrl = vi.fn((blob: Blob) => {
  blobs.push(blob)
  return 'blob:csv'
})
const revogarUrl = vi.fn()
let descritorCriarUrl: PropertyDescriptor | undefined
let descritorRevogarUrl: PropertyDescriptor | undefined

beforeEach(() => {
  blobs = []
  criarUrl.mockClear()
  revogarUrl.mockClear()
  descritorCriarUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  descritorRevogarUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: criarUrl })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revogarUrl })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

afterEach(() => {
  if (descritorCriarUrl) Object.defineProperty(URL, 'createObjectURL', descritorCriarUrl)
  else Reflect.deleteProperty(URL, 'createObjectURL')
  if (descritorRevogarUrl) Object.defineProperty(URL, 'revokeObjectURL', descritorRevogarUrl)
  else Reflect.deleteProperty(URL, 'revokeObjectURL')
  vi.restoreAllMocks()
})

function lerBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result)
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
      resolve(Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0)))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

describe('baixarCsv', () => {
  it('mantém conteúdo textual com indicadores de fórmula como texto', async () => {
    baixarCsv('perigos', ['=Nome'], [[
      '=1+1', '+1+1', '-2', '@SUM(A1:A2)', '  =1+1', '\t@SUM(A1)', '\r=1+1', '\n=1+1',
      '\ttexto', '\rtexto', '\ntexto',
      "'=1+1", -2, null, undefined,
    ]])

    const bytes = await lerBytes(blobs[0])
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(
      "\"'=Nome\"\r\n\"'=1+1\";\"'+1+1\";\"'-2\";\"'@SUM(A1:A2)\";\"'  =1+1\";\"'\t@SUM(A1)\";\"'\r=1+1\";\"'\n=1+1\";\"'\ttexto\";\"'\rtexto\";\"'\ntexto\";\"'=1+1\";\"-2\";\"\";\"\"",
    )
    expect(criarUrl).toHaveBeenCalledOnce()
    expect(revogarUrl).toHaveBeenCalledWith('blob:csv')
  })

  it('preserva quoting, aspas, separadores, linhas, BOM e números negativos', async () => {
    baixarCsv('detalhes.csv', ['Nome', 'Observação'], [['João; "Ouro"', 'linha 1\r\nlinha 2'], [-10, null]])

    const bytes = await lerBytes(blobs[0])
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(
      '"Nome";"Observação"\r\n"João; ""Ouro""";"linha 1\r\nlinha 2"\r\n"-10";""',
    )
  })
})
