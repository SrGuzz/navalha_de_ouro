import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RouteObject } from 'react-router-dom'
import { rotasDoApp } from './router'

/**
 * O Laravel responde 404 (e noindex) para caminhos que o SPA não conhece
 * (src/backend/resources/seo/rotas.json). Rota nova no router precisa entrar
 * lá também, senão os buscadores a veem como página inexistente.
 */
const rotas = JSON.parse(readFileSync(resolve(__dirname, '../../../backend/resources/seo/rotas.json'), 'utf8')) as { todas: string[] }

function caminhos(lista: RouteObject[], prefixo = ''): string[] {
  return lista.flatMap((r) => {
    const atual = r.path ? (r.path.startsWith('/') ? r.path : `${prefixo}/${r.path}`).replace(/\/+/g, '/') : prefixo
    return [...(r.path ? [atual] : []), ...(r.children ? caminhos(r.children, atual) : [])]
  })
}

function casa(caminho: string, padrao: string): boolean {
  const regex = new RegExp(
    `^${padrao.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '§').replace(/\*/g, '[^/]+').replace(/§/g, '.+')}$`,
  )
  return padrao === caminho || regex.test(caminho)
}

describe('rotas conhecidas pelo servidor', () => {
  it('toda rota do router está em rotas.json', () => {
    const doRouter = caminhos(rotasDoApp)
      .filter((c) => c !== '/*')
      .map((c) => c.replace(/^\//, '').replace(/:[^/]+/g, 'x'))

    expect(doRouter.length).toBeGreaterThan(20)
    const faltando = doRouter.filter((c) => !rotas.todas.some((p) => casa(c, p)))
    expect(faltando).toEqual([])
  })
})
