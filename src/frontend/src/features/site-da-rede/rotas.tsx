import { QueryClient } from '@tanstack/react-query'
import type { RouteObject } from 'react-router-dom'
import { DiretorioDaRedePage, PaginaNaoEncontradaDaRede } from './DiretorioDaRedePage'

/**
 * Rotas do endereço de uma rede. Só o diretório na raiz; todo o resto é 404 —
 * agendar, login, conta, painel e plataforma pertencem aos endereços das
 * unidades e da AW Code, nunca a este Host.
 */
export const rotasDoSiteDaRede: RouteObject[] = [
  { path: '/', element: <DiretorioDaRedePage /> },
  { path: '*', element: <PaginaNaoEncontradaDaRede /> },
]

/** Cliente de dados só deste site: nada compartilhado com o app das barbearias. */
export function criarQueryClientDaRede(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })
}
