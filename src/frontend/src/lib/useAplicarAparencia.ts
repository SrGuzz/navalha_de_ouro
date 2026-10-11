import { useEffect, useState } from 'react'
import { aplicarAparencia, lembrarAparencia, limparAparencia, prefereClaro, type Aparencia, type LugarDaAparencia } from './aparencia'

/**
 * Aplica a aparência (tema + cor) enquanto o componente estiver na tela e a
 * remove ao sair. "Automático" acompanha o modo do aparelho em tempo real; a
 * última aparência fica lembrada para a próxima abertura não piscar.
 * Sem aparência ainda (carregando), mantém a que já está aplicada.
 */
export function useAplicarAparencia(aparencia: Aparencia | null | undefined, lugar: LugarDaAparencia): void {
  const tema = aparencia?.tema
  const cor = aparencia?.corDestaque ?? null
  const [claro, setClaro] = useState(prefereClaro)

  useEffect(() => {
    if (tema !== 'automatico' || typeof window.matchMedia !== 'function') return
    const consulta = window.matchMedia('(prefers-color-scheme: light)')
    const aoMudar = (e: MediaQueryListEvent) => setClaro(e.matches)
    consulta.addEventListener('change', aoMudar)
    return () => consulta.removeEventListener('change', aoMudar)
  }, [tema])

  useEffect(() => {
    if (!tema) return
    aplicarAparencia({ tema, corDestaque: cor }, claro, lugar)
    lembrarAparencia({ tema, corDestaque: cor }, lugar)
  }, [tema, cor, claro, lugar])

  useEffect(() => () => limparAparencia(), [])
}
