import { createContext, useContext } from 'react'
import type { PwaContexto } from './head'

/** Como a instalação pode ser oferecida neste navegador. */
export type ModoInstalacao = 'prompt' | 'ios' | null

export interface PwaValor {
  contexto: PwaContexto
  /** Nome do app neste Host (nome da barbearia ou da administração), quando já conhecido. */
  nomeApp: string | null
  /** 'prompt' = Chromium com beforeinstallprompt; 'ios' = instruções do Safari. */
  modoInstalacao: ModoInstalacao
  standalone: boolean
  instalado: boolean
  online: boolean
  novaVersao: boolean
  instalar: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
  atualizarAgora: () => void
  adiarAtualizacao: () => void
}

/** Fora do provider (testes de página, por exemplo): online e nada a instalar. */
export const PWA_PADRAO: PwaValor = {
  contexto: 'tenant',
  nomeApp: null,
  modoInstalacao: null,
  standalone: false,
  instalado: false,
  online: true,
  novaVersao: false,
  instalar: async () => 'unavailable',
  atualizarAgora: () => {},
  adiarAtualizacao: () => {},
}

export const PwaContext = createContext<PwaValor>(PWA_PADRAO)

export function usePwa(): PwaValor {
  return useContext(PwaContext)
}

/** false enquanto o aparelho estiver sem conexão. */
export function useOnline(): boolean {
  return useContext(PwaContext).online
}
