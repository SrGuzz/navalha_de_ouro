import { describe, expect, it } from 'vitest'
import { lerPlanilha, lerTexto, parseCsv } from './planilha'

describe('planilha de clientes', () => {
  it('lê CSV do Excel em português (";", aspas, BOM e linhas vazias)', () => {
    const texto = '﻿Nome;Sobrenome;Celular;E-mail;Obs\r\n"Silva; Maria";Souza;(11) 91234-5678;maria@x.com;"Diz ""oi"""\r\n;;;;\r\nJoão;;11 98888-7777;;\r\n'
    const { linhas, mapa } = lerPlanilha(texto.replace(/^﻿/, ''))

    expect(mapa).toMatchObject({ nome: 0, sobrenome: 1, telefone: 2, email: 3, observacoes: 4 })
    expect(linhas).toEqual([
      { linha: 2, nome: 'Silva; Maria Souza', telefone: '(11) 91234-5678', email: 'maria@x.com', observacoes: 'Diz "oi"' },
      { linha: 4, nome: 'João', telefone: '11 98888-7777' },
    ])
  })

  it('reconhece cabeçalhos em inglês e separador vírgula', () => {
    const { linhas, mapa } = lerPlanilha('Full Name,Phone,Email,Notes\nAna,+55 21 97777-6666,ana@x.com,VIP\n')
    expect(mapa).toMatchObject({ nome: 0, telefone: 1, email: 2, observacoes: 3 })
    expect(linhas[0]).toMatchObject({ nome: 'Ana', telefone: '+55 21 97777-6666' })
  })

  it('quebra de linha dentro de aspas fica na mesma célula', () => {
    expect(parseCsv('a;b\n"linha 1\nlinha 2";x\n')).toEqual([['a', 'b'], ['linha 1\nlinha 2', 'x']])
  })

  it('arquivo em Windows-1252 (Excel antigo) mantém os acentos', async () => {
    // "João" em latin-1: J o ã(0xE3) o
    const bytes = new Uint8Array([0x4e, 0x6f, 0x6d, 0x65, 0x0a, 0x4a, 0x6f, 0xe3, 0x6f, 0x0a])
    expect(await lerTexto(new Blob([bytes]))).toBe('Nome\nJoão\n')
  })
})
