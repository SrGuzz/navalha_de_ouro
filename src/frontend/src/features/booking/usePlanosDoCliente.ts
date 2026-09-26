import { usePlanos } from '@/features/catalogo/api'
import { useAssinantes } from '@/features/assinaturas/api'
import { useAuthStore } from '@/store/auth-store'

/**
 * Planos à venda do ponto de vista do cliente: qual é o plano atual dele, se
 * já assina algo (os demais viram "trocar") e qual é o mais popular.
 */
export function usePlanosDoCliente() {
  const { data: planos = [], isLoading, error, refetch } = usePlanos()
  const cliente = useAuthStore((s) => s.cliente)
  const { data: assinaturas = [], isLoading: carregandoAssinatura } = useAssinantes({ enabled: !!cliente })

  const assinaturaAtual = assinaturas.find(
    (assinatura) => assinatura.clienteId === cliente?.id && assinatura.status !== 'cancelado',
  )
  // A assinatura consultada é a fonte da verdade. O plano salvo na sessão é
  // fallback para não exibir "Assinar" enquanto a consulta ainda carrega.
  const planoAtualId = assinaturaAtual?.planoId ?? cliente?.planoId
  const temAssinaturaAtual = !!assinaturaAtual || !!cliente?.planoId
  const verificandoAssinatura = !!cliente && carregandoAssinatura && !planoAtualId

  // "Mais popular" é o plano com mais assinantes ativos — só quando há um
  // líder claro (sem assinantes ou empate, nenhum recebe o selo).
  const ranking = [...planos].sort((a, b) => b.assinantesAtivos - a.assinantesAtivos)
  const lider = ranking[0]
  const popularId =
    lider && lider.assinantesAtivos > 0 && lider.assinantesAtivos !== ranking[1]?.assinantesAtivos
      ? lider.id
      : undefined

  return { planos, isLoading, error, refetch, planoAtualId, temAssinaturaAtual, verificandoAssinatura, popularId }
}
