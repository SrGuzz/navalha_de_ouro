import { useEffect } from 'react'
import type { EnderecoDetalhado } from './endereco'

/**
 * Títulos das páginas públicas da barbearia, iguais aos que o servidor manda
 * no HTML inicial (src/backend/app/Support/Seo/TextosDaBarbearia.php). Ao trocar
 * de página pelo SPA, a aba e o histórico continuam com o título certo.
 */

interface DadosDoTitulo {
  nome: string
  enderecoDetalhado?: EnderecoDetalhado | null
}

/** "Centro, Belo Horizonte" ou "Belo Horizonte"; null sem cidade cadastrada. */
export function localDaBarbearia(endereco?: EnderecoDetalhado | null): string | null {
  const cidade = endereco?.cidade?.trim()
  if (!cidade) return null
  const bairro = endereco?.bairro?.trim()
  return bairro ? `${bairro}, ${cidade}` : cidade
}

export function tituloDaVitrine({ nome, enderecoDetalhado }: DadosDoTitulo): string {
  const local = localDaBarbearia(enderecoDetalhado)
  const temPalavra = nome.toLocaleLowerCase('pt-BR').includes('barbearia')
  const base = !local ? (temPalavra ? nome : `${nome} – Barbearia`) : temPalavra ? `${nome} em ${local}` : `${nome} – Barbearia em ${local}`
  return `${base} | Agende online`
}

export const tituloDosServicos = (nome: string) => `Serviços e preços | ${nome}`
export const tituloDosPlanos = (nome: string) => `Planos de assinatura | ${nome}`

/** Título usado quando nenhuma página define o seu (o nome da barbearia, no painel). */
let tituloPadrao: string | null = null
let paginasComTitulo = 0

export function definirTituloPadrao(titulo: string): void {
  tituloPadrao = titulo
  if (paginasComTitulo === 0) document.title = titulo
}

/** Título da página enquanto ela estiver aberta; ao sair, volta o padrão. */
export function useTituloDaPagina(titulo: string | null | undefined): void {
  useEffect(() => {
    if (!titulo) return
    paginasComTitulo++
    document.title = titulo
    return () => {
      paginasComTitulo--
      if (paginasComTitulo === 0 && tituloPadrao) document.title = tituloPadrao
    }
  }, [titulo])
}
