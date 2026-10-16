import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, apiDelete, apiGet, apiPost, apiPut } from '@/lib/http'

/*
 * Plano em várias unidades da rede (Fase 7). Contrato combinado com o backend
 * na nota "Contratos Fase 7". O servidor é a única fonte da autorização: estas
 * consultas só exibem; reserva, vínculo e geração de código são revalidados lá.
 *
 * O código de vínculo nunca sai da memória: não entra em query key, URL,
 * localStorage nem log. As mutações que o carregam usam `gcTime: 0` e marcam
 * `erroTratado` (o erro aparece no próprio formulário, sem toast global).
 */

// ---------------------------------------------------------------- dono (origem)

export interface ServicoDaUnidade {
  id: string
  nome: string
  duracaoMin: number
  ativo: boolean
}

export interface UnidadeDoPlano {
  id: string
  nome: string
  /** Catálogo local da unidade (só o necessário para o mapeamento). */
  servicos: ServicoDaUnidade[]
  /** Clientes vinculados hoje a este plano nesta unidade (só o número). */
  vinculosAtivos: number
}

export interface MapeamentoServico {
  unidadeId: string
  servicoOrigemId: string
  servicoLocalId: string
}

export interface PlanoNaRede {
  /** null = barbearia independente: a seção não aparece. */
  rede: { id: string; nome: string } | null
  servicosDoPlano: Array<{ id: string; nome: string }>
  unidades: UnidadeDoPlano[]
  mapeamentos: MapeamentoServico[]
}

const chavePlanoNaRede = (planoId: string) => ['rede', 'plano', planoId] as const

export function usePlanoNaRede(planoId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chavePlanoNaRede(planoId ?? ''),
    queryFn: () => apiGet<PlanoNaRede>(`/api/planos/${encodeURIComponent(planoId ?? '')}/rede`),
    enabled: enabled && !!planoId,
    // A lista de unidades/serviços muda fora daqui: sempre a versão do servidor ao abrir.
    staleTime: 0,
  })
}

export function useSalvarPlanoNaRede() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ planoId, mapeamentos }: { planoId: string; mapeamentos: MapeamentoServico[] }) =>
      apiPut<PlanoNaRede>(`/api/planos/${encodeURIComponent(planoId)}/rede`, { mapeamentos }),
    onSuccess: (dados, { planoId }) => qc.setQueryData(chavePlanoNaRede(planoId), dados),
    meta: { erroTratado: true },
  })
}

// ------------------------------------------------------------ cliente na origem

export interface UnidadeParaUso {
  id: string
  nome: string
  /** Login de cliente da unidade, montado pelo servidor (sem código). */
  url: string
  servicos: Array<{ servicoOrigemNome: string; servicoLocalNome: string }>
  vinculado: boolean
}

export interface AssinaturaNaRede {
  disponivel: boolean
  motivo: string | null
  assinaturaId: string | null
  planoNome: string | null
  /** Último dia coberto pelo ciclo pago (inclusivo), no fuso da origem (YYYY-MM-DD). */
  fimDoCicloPago: string | null
  unidades: UnidadeParaUso[]
}

export interface CodigoGerado {
  /** Exibido como XXXX-XXXX; vale 15 min, uma vez, só na unidade escolhida. */
  codigo: string
  /** Instante ISO-8601 em que o código deixa de valer. */
  expiraEm: string
  unidade: { id: string; nome: string; url: string }
}

export const CHAVE_ASSINATURA_NA_REDE = ['rede', 'assinatura'] as const

export function useAssinaturaNaRede(enabled = true) {
  return useQuery({
    queryKey: CHAVE_ASSINATURA_NA_REDE,
    queryFn: () => apiGet<AssinaturaNaRede>('/api/assinatura/rede'),
    enabled,
    staleTime: 0,
    gcTime: 0,
  })
}

export function useGerarCodigoDeUnidade() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (unidadeId: string) => apiPost<CodigoGerado>('/api/assinatura/rede/codigos', { unidadeId }),
    // O código não fica guardado no cache de mutações depois de usado.
    gcTime: 0,
    onError: (erro) => {
      if (erro instanceof ApiError && erro.status === 422) {
        qc.invalidateQueries({ queryKey: CHAVE_ASSINATURA_NA_REDE })
      }
    },
    meta: { erroTratado: true },
  })
}

/** Na origem: revoga o vínculo (e o código pendente) da unidade escolhida. */
export function useDesvincularUnidade() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (unidadeId: string) =>
      apiDelete(`/api/assinatura/rede/vinculos/${encodeURIComponent(unidadeId)}`),
    onSettled: () => {
      // Não esperar o GET para o componente apagar o código já revogado.
      qc.invalidateQueries({ queryKey: CHAVE_ASSINATURA_NA_REDE })
    },
    meta: { erroTratado: true },
  })
}

// ------------------------------------------------------------ cliente na filial

/** Um benefício do plano de origem; variantes locais compartilham o mesmo saldo. */
export interface SaldoDoServico {
  /** Primeiro serviço LOCAL desta unidade ligado ao benefício. */
  servicoId: string
  /** Todos os serviços LOCAIS que consomem este benefício. */
  servicoIds: string[]
  /** Nomes locais unidos por " ou ". */
  servicoNome: string
  ilimitado: boolean
  limite: number | null
  usados: number
  restantes: number | null
}

export interface VinculoDeRede {
  origemNome: string
  planoNome: string
  /** bloqueado = não pago, estorno, inadimplência, ciclo encerrado ou unidade retirada do plano. */
  status: 'ativo' | 'bloqueado'
  motivo: string | null
  /** Último dia coberto (inclusivo), no fuso da origem. */
  fimDoCicloPago: string | null
  servicos: SaldoDoServico[]
}

export interface VinculoNaUnidade {
  vinculo: VinculoDeRede | null
  podeVincular: boolean
  motivo: string | null
  impedePlanoLocal: boolean
}

export const CHAVE_VINCULO_DE_REDE = ['rede', 'vinculo'] as const

/**
 * Vínculo do cliente desta unidade com um plano de outra unidade. Sem cache
 * entre visitas (staleTime/gcTime 0): revogação, estorno ou fim do ciclo pago
 * aparecem na próxima abertura, nunca um saldo antigo.
 */
export function useVinculoDeRede(enabled = true) {
  return useQuery({
    queryKey: CHAVE_VINCULO_DE_REDE,
    queryFn: () => apiGet<VinculoNaUnidade>('/api/rede/vinculo'),
    enabled,
    staleTime: 0,
    gcTime: 0,
  })
}

export function useUsarCodigoDeUnidade() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (codigo: string) => apiPost<VinculoNaUnidade>('/api/rede/vinculo', { codigo }),
    gcTime: 0,
    onSuccess: () => {
      // Invalidar não recria dados privados se a sessão saiu e limpou o cache
      // enquanto o POST ainda estava em andamento.
      qc.invalidateQueries({ queryKey: CHAVE_VINCULO_DE_REDE })
      // O benefício do agendamento e a vitrine de planos dependem do vínculo.
      qc.invalidateQueries({ queryKey: ['membership-benefit'] })
      qc.invalidateQueries({ queryKey: ['assinantes'] })
    },
    meta: { erroTratado: true },
  })
}

/** Na filial: desfaz o vínculo desta conta (necessário para assinar um plano local). */
export function useDesfazerVinculoDeRede() {
  const qc = useQueryClient()
  return useMutation({
    // A resposta (forma do GET) é refeita pela consulta: o servidor decide o estado.
    mutationFn: () => apiDelete('/api/rede/vinculo'),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: CHAVE_VINCULO_DE_REDE })
      qc.invalidateQueries({ queryKey: ['membership-benefit'] })
      qc.invalidateQueries({ queryKey: ['assinantes'] })
    },
    meta: { erroTratado: true },
  })
}
