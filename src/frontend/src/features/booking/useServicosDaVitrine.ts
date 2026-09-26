import { useNavigate } from 'react-router-dom'
import { useServicos, useServicosMaisUsados } from '@/features/catalogo/api'
import { useBookingStore } from './store'

/**
 * Serviços à venda na vitrine do cliente, dos mais agendados para os menos
 * (os sem histórico seguem a ordem do catálogo), e a ação de escolher um —
 * que já abre o agendamento com ele selecionado.
 */
export function useServicosDaVitrine() {
  const navigate = useNavigate()
  const { data: servicos = [], isLoading, error, refetch } = useServicos()
  const { data: maisUsados = [] } = useServicosMaisUsados()
  const { reset, setServico, setStep } = useBookingStore()

  const posicao = (id: string) => {
    const i = maisUsados.indexOf(id)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  const ativos = servicos
    .filter((s) => s.ativo)
    .map((s, ordemCatalogo) => ({ s, ordemCatalogo }))
    .sort((a, b) => posicao(a.s.id) - posicao(b.s.id) || a.ordemCatalogo - b.ordemCatalogo)
    .map(({ s }) => s)

  function escolher(servicoId: string) {
    reset()
    setServico(servicoId)
    setStep(2)
    navigate('/agendar')
  }

  return { servicos: ativos, isLoading, error, refetch, escolher }
}
