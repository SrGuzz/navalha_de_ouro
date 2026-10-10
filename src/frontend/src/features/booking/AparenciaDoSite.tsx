import { useEffect, useState } from 'react'
import { useBarbearia } from '@/features/configuracoes/api'
import { aplicarAparencia, lembrarAparencia, limparAparencia, prefereClaro } from '@/lib/aparencia'

/**
 * Aplica o tema e a cor de destaque da barbearia enquanto o cliente está no
 * site (montado no layout do site e nas telas de entrar/cadastrar). Ao sair —
 * para o painel, por exemplo — o visual volta ao padrão. "Automático" segue a
 * preferência do aparelho e muda junto se o visitante trocar.
 */
export function AparenciaDoSite() {
  const { data } = useBarbearia()
  const tema = data?.aparencia?.tema
  const cor = data?.aparencia?.corDestaque ?? null
  const [claro, setClaro] = useState(prefereClaro)

  useEffect(() => {
    if (tema !== 'automatico' || typeof window.matchMedia !== 'function') return
    const consulta = window.matchMedia('(prefers-color-scheme: light)')
    const aoMudar = (e: MediaQueryListEvent) => setClaro(e.matches)
    consulta.addEventListener('change', aoMudar)
    return () => consulta.removeEventListener('change', aoMudar)
  }, [tema])

  useEffect(() => {
    if (!tema) return // ainda carregando: mantém a aparência lembrada
    aplicarAparencia({ tema, corDestaque: cor }, claro)
    lembrarAparencia({ tema, corDestaque: cor })
  }, [tema, cor, claro])

  useEffect(() => () => limparAparencia(), [])

  return null
}
