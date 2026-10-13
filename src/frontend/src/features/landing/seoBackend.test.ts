import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMO_FUNCIONA, DESCRICAO_DA_PAGINA, EMPRESA, PERGUNTAS_FREQUENTES, PRODUTO, RECURSOS, RECURSOS_DO_PLANO, TITULO_DA_PAGINA } from './content'

/**
 * O backend repete o texto da landing no HTML inicial (para buscadores e IAs
 * que não rodam JavaScript) e nos dados estruturados. Este teste impede que o
 * texto do servidor fique diferente do que a página mostra.
 */
const landing = JSON.parse(readFileSync(resolve(__dirname, '../../../../backend/resources/seo/landing.json'), 'utf8')) as {
  titulo: string
  descricao: string
  produto: string
  empresa: string
  h1: string
  apoio: string
  recursos: { titulo: string; texto: string }[]
  passos: { titulo: string; texto: string }[]
  perguntas: { pergunta: string; resposta: string }[]
  recursosDoPlano: Record<string, string>
}
const hero = readFileSync(resolve(__dirname, 'components/Hero.tsx'), 'utf8').replace(/\s+/g, ' ')

describe('texto da landing no servidor', () => {
  it('título, descrição e marcas são os mesmos', () => {
    expect(landing.titulo).toBe(TITULO_DA_PAGINA)
    expect(landing.descricao).toBe(DESCRICAO_DA_PAGINA)
    expect(landing.produto).toBe(PRODUTO)
    expect(landing.empresa).toBe(EMPRESA)
  })

  it('o título e o texto de apoio do hero são os mesmos', () => {
    expect(landing.h1).toBe('A tecnologia que coloca sua barbearia no controle.')
    expect(hero).toContain('A tecnologia que coloca')
    expect(hero).toContain('sua barbearia <span className="lp-gold-text">no controle.</span>')
    expect(hero).toContain(landing.apoio.replace(/\s+/g, ' '))
  })

  it('recursos, passos e perguntas frequentes são os mesmos', () => {
    expect(landing.recursos).toEqual(RECURSOS.map(({ titulo, texto }) => ({ titulo, texto })))
    expect(landing.passos).toEqual(COMO_FUNCIONA.map(({ titulo, texto }) => ({ titulo, texto })))
    expect(landing.perguntas).toEqual(PERGUNTAS_FREQUENTES)
    expect(landing.recursosDoPlano).toEqual(RECURSOS_DO_PLANO)
  })
})
