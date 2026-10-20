import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Loader2, TriangleAlert } from 'lucide-react'
import { useServicos } from '@/features/catalogo/api'
import { mensagemErro } from '@/lib/http'
import { formatBRL } from '@/lib/format'
import { formatarTempoRestante } from '@/lib/pagamento'
import { situacaoEstorno } from '@/lib/estorno'
import { formatarDiaLongo } from './days'
import { useBookingStore } from './store'
import { montarSelecao } from './selecao'
import { useCreatePixPayment, usePixPaymentStatus, type PixPayment } from './payment-api'

const CODIGO_DEMO = '00020126580014br.gov.bcb.pix0136a1f4-navalha520400005303986540575.00'

/**
 * Tela de pagamento PIX.
 *
 * REGRA CRÍTICA: quem gera a cobrança (QR/copia-e-cola) e confirma o pagamento é
 * o BACKEND (Asaas + webhook). O front cria a cobrança (POST), MOSTRA o QR que o
 * backend devolve e faz POLLING de LEITURA do status — nunca inventa QR nem
 * marca "pago". Em erro/expiração mostra estado claro (nunca spinner infinito).
 *
 * Em demo local (dev sem backend) usa um QR de exemplo e um atalho de simulação
 * que apenas navega — sem nenhuma escrita.
 */
export function PixPage() {
  const navigate = useNavigate()
  const { data: servicos = [] } = useServicos()
  const { servicoId, adicionais, dia, horario, agendamentoCriadoId: noStore } = useBookingStore()
  // Recarregar a página apaga o estado em memória; o id do agendamento também
  // vai na URL para a cobrança poder ser retomada (o backend reaproveita o PIX
  // pendente em vez de gerar outro).
  const [params] = useSearchParams()
  const agendamentoCriadoId = noStore ?? params.get('agendamento') ?? undefined
  // Diferença de um horário pelo plano: o horário já está confirmado; se o PIX
  // expirar, a diferença só passa a ser paga na barbearia.
  const diferenca = params.get('diferenca') === '1'
  const selecao = montarSelecao(servicos, servicoId, adicionais)
  const servico = selecao.servico

  // Demo local = mesma condição do MSW (dev sem backend real). Falso em HML/prod.
  const demo = import.meta.env.DEV && !import.meta.env.VITE_API_URL

  // --- Cobrança real (produção) ---
  const criar = useCreatePixPayment()
  const [payment, setPayment] = useState<PixPayment | null>(null)
  const [erroCobranca, setErroCobranca] = useState<string | null>(null)
  const criadoRef = useRef(false)

  function gerarCobranca() {
    if (!agendamentoCriadoId) return
    setErroCobranca(null)
    criar.mutate(agendamentoCriadoId, {
      onSuccess: (p) => setPayment(p),
      onError: (e) => setErroCobranca(mensagemErro(e)),
    })
  }

  useEffect(() => {
    if (demo || criadoRef.current || !agendamentoCriadoId) return
    criadoRef.current = true
    gerarCobranca()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, agendamentoCriadoId])

  // Polling de leitura enquanto a cobrança está pendente.
  const { data: statusAtual } = usePixPaymentStatus(payment?.id, {
    refetchInterval: !demo && payment?.status === 'pending' ? 5000 : false,
  })
  const atual = statusAtual ?? payment
  const estorno = situacaoEstorno(atual, atual?.status)
  const temEstorno = !!estorno

  // Avança para o sucesso SOMENTE quando o backend confirma o pagamento.
  useEffect(() => {
    if (atual?.status === 'paid' && !temEstorno) navigate('/agendar/sucesso', { replace: true })
  }, [atual?.status, temEstorno, navigate])

  // Tempo para pagar: conta até a validade da cobrança (não um valor fixo), para
  // continuar certo quando o cliente volta à tela depois.
  const [abertaEm] = useState(() => Date.now())
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  // Sem validade informada (demo), os 15 minutos padrão a partir da abertura.
  const expiraEm = atual?.expiresAt ? new Date(atual.expiresAt).getTime() : abertaEm + 15 * 60_000
  const segundos = Math.max(0, Math.floor((expiraEm - agora) / 1000))
  const tempoRestante = formatarTempoRestante(segundos)

  // Chegou aqui sem um agendamento (link direto / reload) — não há o que cobrar.
  const semAgendamento = !demo && !agendamentoCriadoId
  const expirado = !demo && (atual?.status === 'expired' || atual?.status === 'cancelled' || atual?.status === 'failed')
  // Prazo no fim e o servidor ainda liberando o horário (alguns segundos).
  const tempoEsgotado = !demo && !expirado && atual?.status === 'pending' && segundos === 0

  // Cobrança encerrada = horário liberado: volta à escolha do horário, com
  // serviço, profissional e dia mantidos.
  function escolherHorarioDeNovo() {
    useBookingStore.setState({ step: 3, horario: undefined, agendamentoCriadoId: undefined })
    navigate('/agendar')
  }
  const qrSrc = atual?.pixQrCode
    ? atual.pixQrCode.startsWith('data:')
      ? atual.pixQrCode
      : `data:image/png;base64,${atual.pixQrCode}`
    : null
  const valorLabel = demo
    ? formatBRL(selecao.preco)
    : atual
      ? formatBRL(Number(atual.amount))
      : servico
        ? formatBRL(selecao.preco)
        : ''

  function copiar(codigo: string) {
    navigator.clipboard?.writeText(codigo)
    toast.success('Código PIX copiado')
  }

  return (
    <div className="flex flex-col items-center p-5 pb-10 text-center">
      <div className="mb-5.5 flex w-full items-center gap-3 text-left">
        <button
          onClick={() => navigate('/agendar')}
          className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80"
        >
          ←
        </button>
        <div className="text-[15px] font-bold">{diferenca ? 'Diferença do plano via PIX' : 'Pagamento via PIX'}</div>
      </div>

      <div className="text-2xl font-extrabold text-ink">{valorLabel}</div>
      <div className="mt-1 text-[12.5px] text-muted-foreground">
        {servico?.nome} · {dia && formatarDiaLongo(dia)} {horario}
      </div>

      {demo ? (
        <>
          {/* QR + copia-e-cola de DEMONSTRAÇÃO — só em dev sem backend. */}
          <div className="my-6 rounded-2xl bg-white p-3.5">
            <div className="flex size-47.5 items-center justify-center bg-[repeating-linear-gradient(0deg,#111_0_6px,#fff_6px_12px),repeating-linear-gradient(90deg,#111_0_6px,#fff_6px_12px)] [background-blend-mode:screen]">
              <div className="rounded bg-white p-1.5 font-mono text-[8px] text-[#666]">[ QR PIX · demo ]</div>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 rounded-xl border border-border bg-surface-2 p-3">
            <div className="flex-1 truncate text-left font-mono text-[10.5px] text-muted-foreground">{CODIGO_DEMO}</div>
            <button onClick={() => copiar(CODIGO_DEMO)} className="flex-none rounded-md bg-gold px-3 py-1.5 text-xs font-bold text-primary-foreground">
              Copiar
            </button>
          </div>
        </>
      ) : semAgendamento ? (
        <div className="my-6 flex w-full flex-col items-center gap-3 rounded-2xl border border-border bg-surface-2 p-6">
          <TriangleAlert className="size-7 text-muted-foreground" />
          <div className="text-sm font-semibold text-ink">Nenhuma cobrança em andamento</div>
          <div className="max-w-70 text-[12.5px] leading-relaxed text-muted-foreground">
            Comece um agendamento para gerar a cobrança PIX.
          </div>
          <button
            onClick={() => navigate('/agendar')}
            className="mt-1 rounded-lg bg-gold px-4 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            Ir para o agendamento
          </button>
        </div>
      ) : erroCobranca ? (
        <div className="my-6 flex w-full flex-col items-center gap-3 rounded-2xl border border-red/40 bg-red/5 p-6" role="alert">
          <TriangleAlert className="size-7 text-red-soft" />
          <div className="text-sm font-semibold text-red-soft">Não foi possível gerar a cobrança PIX</div>
          <div className="max-w-70 text-[12.5px] leading-relaxed text-muted-foreground">
            {erroCobranca}
            {diferenca && ' Seu horário continua marcado pelo plano; a diferença pode ser paga na barbearia.'}
          </div>
          <div className="mt-1 flex flex-col gap-2">
            <button
              onClick={() => navigate(diferenca ? '/agendamentos' : '/agendar')}
              className="rounded-lg bg-gold px-4 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
            >
              {diferenca ? 'Ver meus agendamentos' : 'Voltar e escolher um horário'}
            </button>
          </div>
        </div>
      ) : estorno ? (
        <div className="my-6 flex w-full flex-col items-center gap-3 rounded-2xl border border-border bg-surface-2 p-6" role="status">
          <div className="text-sm font-semibold text-ink">{estorno.rotulo}</div>
          <p className="text-[12.5px] text-muted-foreground">{estorno.descricao}</p>
          <button onClick={() => navigate('/conta/extrato')} className="rounded-lg bg-gold px-4 py-2 text-sm font-bold text-primary-foreground">
            Acompanhar no extrato
          </button>
        </div>
      ) : expirado ? (
        <div className="my-6 flex w-full flex-col items-center gap-3 rounded-2xl border border-border bg-surface-2 p-6">
          <TriangleAlert className="size-7 text-muted-foreground" />
          <div className="text-sm font-semibold text-ink">
            {atual?.status === 'failed' ? 'Não foi possível gerar o PIX' : 'A cobrança PIX expirou'}
          </div>
          <div className="max-w-70 text-[12.5px] leading-relaxed text-muted-foreground">
            {diferenca
              ? 'Seu horário continua marcado pelo plano. A diferença fica para pagar na barbearia.'
              : `${atual?.status === 'failed' ? 'A cobrança não foi criada' : 'O tempo para pagar terminou'} e o horário foi liberado. Escolha o horário de novo para agendar.`}
          </div>
          <button
            onClick={diferenca ? () => navigate('/agendamentos') : escolherHorarioDeNovo}
            className="mt-1 rounded-lg bg-gold px-4 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            {diferenca ? 'Ver meus agendamentos' : 'Escolher o horário de novo'}
          </button>
        </div>
      ) : !atual || !qrSrc ? (
        <div className="my-6 flex w-full flex-col items-center gap-3 rounded-2xl border border-border bg-surface-2 p-8">
          <Loader2 className="size-8 animate-spin text-gold" />
          <div className="text-sm font-semibold text-ink">Gerando cobrança PIX…</div>
        </div>
      ) : (
        <>
          <div className="my-6 rounded-2xl bg-white p-3.5">
            <img src={qrSrc} alt="QR Code do PIX" className="size-47.5" />
          </div>
          {atual.pixPayload && (
            <div className="flex w-full items-center gap-2 rounded-xl border border-border bg-surface-2 p-3">
              <div className="flex-1 truncate text-left font-mono text-[10.5px] text-muted-foreground">{atual.pixPayload}</div>
              <button
                onClick={() => copiar(atual.pixPayload as string)}
                className="flex-none rounded-md bg-gold px-3 py-1.5 text-xs font-bold text-primary-foreground"
              >
                Copiar
              </button>
            </div>
          )}
        </>
      )}

      {/* Timer + aviso só quando há uma cobrança ativa (ou demo). */}
      {(demo || (atual && !estorno && !expirado && !erroCobranca)) && (
        <div className="mt-5 flex flex-col items-center gap-1.5">
          <div className={`text-3xl font-extrabold tabular-nums ${segundos < 120 ? 'text-red' : 'text-ink'}`}>
            {tempoRestante}
          </div>
          {tempoEsgotado ? (
            <div role="status" className="max-w-65 text-[12.5px] leading-relaxed text-muted-foreground">
              {diferenca ? 'O tempo para pagar terminou. A diferença fica para pagar na barbearia.' : 'O tempo para pagar terminou. Liberando o horário…'}
            </div>
          ) : diferenca ? (
            <div className="max-w-65 text-[12.5px] leading-relaxed text-muted-foreground">
              Seu horário <b className="text-foreground/90">já está confirmado pelo plano</b>. Pague aqui só os serviços extras
              que o plano não cobre — ou pague na barbearia.
            </div>
          ) : (
            <div className="max-w-65 text-[12.5px] leading-relaxed text-muted-foreground">
              Seu horário está <b className="text-foreground/90">reservado até o fim do tempo</b>. Após o pagamento, a
              confirmação é automática.
            </div>
          )}
          <div className="max-w-65 text-[11.5px] leading-relaxed text-muted-2">
            Se o agendamento for cancelado, o estorno será solicitado via PIX. A conclusão depende da confirmação do provedor.
          </div>
        </div>
      )}

      {demo && (
        <button
          onClick={() => navigate('/agendar/sucesso')}
          className="mt-6.5 w-full rounded-xl border border-dashed border-line-strong p-3 text-xs text-muted-2 hover:border-green hover:text-green-soft"
        >
          ▸ simular pagamento confirmado (demo)
        </button>
      )}
    </div>
  )
}
