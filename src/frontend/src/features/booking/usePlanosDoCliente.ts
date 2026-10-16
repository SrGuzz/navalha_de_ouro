import { usePlanos } from '@/features/catalogo/api'
import { useAssinantes } from '@/features/assinaturas/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { useVinculoDeRede } from '@/features/rede/plano-rede-api'
import { useAuthStore } from '@/store/auth-store'

/**
 * Planos à venda do ponto de vista do cliente: qual é o plano atual dele, se
 * já assina algo (os demais viram "trocar") e qual é o mais popular. Sem venda
 * pelo app (plano da plataforma sem pagamento online), só quem já assina vê os
 * planos — para acompanhar a própria assinatura.
 */
export function usePlanosDoCliente() {
  const { data: catalogo = [], isLoading, error, refetch } = usePlanos()
  const { data: barbearia } = useBarbearia()
  const vendaFechada = barbearia?.regras?.vendePlanos === false
  const cliente = useAuthStore((s) => s.cliente)
  const { data: assinaturas = [], isLoading: carregandoAssinatura } = useAssinantes({ enabled: !!cliente })
  // Plano de outra unidade da rede vinculado a esta conta: não se contrata plano
  // local ao mesmo tempo. A tela só explica; quem recusa de fato é o servidor.
  const { data: rede, isSuccess: redeConhecida, isFetching: buscandoRede, isFetchedAfterMount: redeConferida, error: erroRede, refetch: refetchRede } = useVinculoDeRede(!!cliente)
  const verificandoRede = !!cliente && (buscandoRede || !redeConhecida || !redeConferida || typeof rede?.impedePlanoLocal !== 'boolean')
  const impedePlanoLocal = !!cliente && rede?.impedePlanoLocal === true
  const planoDeRede = rede?.vinculo ? { planoNome: rede.vinculo.planoNome, origemNome: rede.vinculo.origemNome } : null

  const assinaturaAtual = assinaturas.find(
    (assinatura) => assinatura.clienteId === cliente?.id && assinatura.status !== 'cancelado',
  )
  // A assinatura consultada é a fonte da verdade. O plano salvo na sessão é
  // fallback para não exibir "Assinar" enquanto a consulta ainda carrega.
  const planoAtualId = assinaturaAtual?.planoId ?? cliente?.planoId
  const temAssinaturaAtual = !!assinaturaAtual || !!cliente?.planoId
  const verificandoAssinatura = !!cliente && ((carregandoAssinatura && !planoAtualId) || verificandoRede)
  const planos = vendaFechada && !temAssinaturaAtual ? [] : catalogo

  // "Mais popular" é o plano com mais assinantes ativos — só quando há um
  // líder claro (sem assinantes ou empate, nenhum recebe o selo).
  const ranking = [...planos].sort((a, b) => b.assinantesAtivos - a.assinantesAtivos)
  const lider = ranking[0]
  const popularId =
    lider && lider.assinantesAtivos > 0 && lider.assinantesAtivos !== ranking[1]?.assinantesAtivos
      ? lider.id
      : undefined

  return { planos, isLoading, error, refetch, planoAtualId, temAssinaturaAtual, verificandoAssinatura, popularId, vendaFechada, planoDeRede, impedePlanoLocal, erroRede, refetchRede }
}
