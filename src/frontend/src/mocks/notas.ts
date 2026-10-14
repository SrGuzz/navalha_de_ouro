import { http, HttpResponse } from 'msw'
import type { NotaCliente } from '@/features/clientes/api'

/**
 * Notas internas no modo demonstração: algumas de exemplo e o que for escrito
 * enquanto a página estiver aberta. Quem está logado na demo é "Você".
 */

const agora = () => new Date().toISOString()
const notas: Record<string, NotaCliente[]> = {
  c1: [
    { id: 'n1', texto: 'Prefere o fim da tarde. Sempre pede café.', privada: false, autor: 'Rafael Torres', minha: false, podeApagar: false, criadaEm: '2026-09-20T18:10:00-03:00', editadaEm: null },
    { id: 'n2', texto: 'Alergia a pós-barba com álcool.', privada: false, autor: 'Camila (recepção)', minha: false, podeApagar: true, criadaEm: '2026-08-02T10:00:00-03:00', editadaEm: null },
  ],
}

let proximo = 100

export const notasHandlers = [
  http.get('/api/clientes/:id/notas', ({ params }) => HttpResponse.json(notas[String(params.id)] ?? [])),
  http.post('/api/clientes/:id/notas', async ({ params, request }) => {
    const corpo = (await request.json()) as { texto: string; privada?: boolean }
    const nota: NotaCliente = { id: `n${proximo++}`, texto: corpo.texto.trim(), privada: !!corpo.privada, autor: 'Você', minha: true, podeApagar: true, criadaEm: agora(), editadaEm: null }
    notas[String(params.id)] = [nota, ...(notas[String(params.id)] ?? [])]
    return HttpResponse.json(nota, { status: 201 })
  }),
  http.patch('/api/clientes/:id/notas/:nota', async ({ params, request }) => {
    const corpo = (await request.json()) as { texto?: string; privada?: boolean }
    const lista = notas[String(params.id)] ?? []
    const i = lista.findIndex((n) => n.id === params.nota)
    if (i < 0) return HttpResponse.json({ message: 'Nota não encontrada.' }, { status: 404 })
    lista[i] = { ...lista[i], ...corpo, editadaEm: agora() }
    return HttpResponse.json(lista[i])
  }),
  http.delete('/api/clientes/:id/notas/:nota', ({ params }) => {
    notas[String(params.id)] = (notas[String(params.id)] ?? []).filter((n) => n.id !== params.nota)
    return new HttpResponse(null, { status: 204 })
  }),
]
