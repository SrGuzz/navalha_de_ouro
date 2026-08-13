import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Star } from 'lucide-react'
import { useCliente } from '@/features/clientes/api'
import { useAssinantes } from '@/features/assinaturas/api'
import { useAgendamentos, useUpdateAgendamento } from '@/features/agenda/api'
import { useBarbeiros } from '@/features/catalogo/api'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { formatBRL, formatMinutesToTime, initials } from '@/lib/format'
import { DEMO_CLIENTE_ID } from './store'

function parseUso(label: string) {
  const matches = [...label.matchAll(/(\d+)\/(\d+)\s*([a-zçãáâéê]+)/gi)]
  return matches.map((m) => ({ usados: Number(m[1]), total: Number(m[2]), label: m[3] }))
}

export function ContaPage() {
  const navigate = useNavigate()
  const { data: cliente } = useCliente(DEMO_CLIENTE_ID)
  const { data: assinantes = [] } = useAssinantes()
  const { data: barbeiros = [] } = useBarbeiros()
  const hoje = new Date().toISOString().slice(0, 10)
  const { data: agendamentosHoje = [] } = useAgendamentos(hoje)
  const atualizarAgendamento = useUpdateAgendamento()
  const [cancelOpen, setCancelOpen] = useState(false)
  const [stars, setStars] = useState(0)
  const [comentario, setComentario] = useState('')

  const assinatura = assinantes.find((a) => a.clienteId === DEMO_CLIENTE_ID)
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()

  const meusAgendamentos = agendamentosHoje.filter((a) => a.clienteId === DEMO_CLIENTE_ID)
  const proximo = meusAgendamentos.find(
    (a) =>
      a.status !== 'concluido' &&
      a.status !== 'noshow' &&
      a.status !== 'cancelado' &&
      a.inicioMin >= nowMin,
  )
  const historico = meusAgendamentos.filter((a) => a.id !== proximo?.id)
  const barbeiroProximo = barbeiros.find((b) => b.id === proximo?.barbeiroId)

  const uso = useMemo(() => (assinatura ? parseUso(assinatura.usoCicloLabel) : []), [assinatura])

  function cancelar() {
    if (!proximo) return
    atualizarAgendamento.mutate(
      { id: proximo.id, patch: { status: 'cancelado' } },
      { onSuccess: () => toast.success('Agendamento cancelado — crédito devolvido à sua conta') },
    )
  }

  function enviarAvaliacao() {
    if (stars === 0) return
    toast.success(`Obrigado pela avaliação de ${stars} estrelas!`)
    setStars(0)
    setComentario('')
  }

  if (!cliente) return <div className="p-5 text-muted-foreground">Carregando…</div>

  return (
    <div className="p-5 pb-10">
      <div className="mb-5 flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-gold bg-surface-3 font-bold text-gold">
          {initials(cliente.nome)}
        </div>
        <div className="flex-1">
          <div className="text-base font-bold">Olá, {cliente.nome.split(' ')[0]}</div>
          {assinatura && <div className="text-[11.5px] text-gold">⭐ Assinante — {assinatura.planoNome}</div>}
        </div>
        <button
          onClick={() => navigate('/')}
          className="rounded-full border border-border px-2.5 py-1.5 text-[11.5px] text-muted-foreground hover:border-gold hover:text-gold"
        >
          ver site
        </button>
      </div>

      {proximo && (
        <div className="mb-3.5 rounded-2xl border border-gold/45 bg-gold-soft p-4">
          <div className="mb-2 text-[10.5px] font-bold tracking-wide text-gold-text uppercase">Próximo agendamento</div>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="text-[14.5px] font-bold">
                {proximo.servicoNome} · {formatMinutesToTime(proximo.inicioMin)}
              </div>
              <div className="mt-0.5 text-xs text-foreground/80">
                com {barbeiroProximo?.nome} {proximo.assinante && '· incluído no plano'}
              </div>
            </div>
          </div>
          <div className="mt-3.5 flex gap-2.5">
            <button
              onClick={() => navigate('/agendar')}
              className="flex-1 rounded-lg border border-gold/50 py-2 text-[12.5px] font-semibold text-ink-gold hover:bg-gold-soft"
            >
              Reagendar
            </button>
            <button
              onClick={() => setCancelOpen(true)}
              className="flex-1 rounded-lg border border-[#3a2626] py-2 text-[12.5px] font-semibold text-red-soft hover:bg-red/8"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {assinatura && uso.length > 0 && (
        <div className="mb-3.5 rounded-2xl border border-border bg-surface-2 p-4">
          <div className="mb-3 flex justify-between text-[13.5px] font-bold">
            <span>Meu plano</span>
            <span className="text-xs font-normal text-gold">gerenciar</span>
          </div>
          {uso.map((u, i) => (
            <div key={i} className={i > 0 ? 'mt-3' : ''}>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground capitalize">{u.label}</span>
                <span className="font-bold">
                  {u.usados} de {u.total} usados
                </span>
              </div>
              <div className="h-1.75 rounded bg-surface-3">
                <div className="h-full rounded bg-gold" style={{ width: `${(u.usados / u.total) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mb-3.5 grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-border bg-surface-2 p-3.5">
          <div className="mb-2 text-xs text-muted-foreground">Fidelidade</div>
          <div className="mb-2 flex gap-1">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className={`size-3.5 rounded-full ${i < cliente.fidelidadeSelos ? 'bg-gold' : 'border border-border bg-surface-3'}`} />
            ))}
          </div>
          <div className="text-sm font-extrabold text-ink-gold">
            {cliente.fidelidadeSelos} / 10 <span className="text-[10.5px] font-normal text-muted-foreground">→ corte grátis</span>
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-surface-2 p-3.5">
          <div className="mb-2 text-xs text-muted-foreground">Créditos</div>
          <div className="text-xl font-extrabold text-green-soft">{formatBRL(cliente.creditos)}</div>
        </div>
      </div>

      <div className="mb-3.5 rounded-2xl border border-border bg-surface-2 p-4">
        <div className="mb-1.5 text-[13.5px] font-bold">Como foi seu último atendimento?</div>
        <div className="mb-3 text-xs text-muted-foreground">Deixe sua avaliação para nos ajudar a melhorar</div>
        <div className="mb-3 flex gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} onClick={() => setStars(n)}>
              <Star className={`size-6.5 ${n <= stars ? 'fill-gold text-gold' : 'text-[#33333a]'}`} />
            </button>
          ))}
        </div>
        <input
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          placeholder="Deixe um comentário (opcional)…"
          className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold"
        />
        <button
          onClick={enviarAvaliacao}
          disabled={stars === 0}
          className={`mt-2.5 w-full rounded-lg py-2.5 text-sm font-bold ${stars > 0 ? 'bg-gold text-primary-foreground' : 'bg-surface-3 text-muted-2'}`}
        >
          Enviar avaliação
        </button>
      </div>

      <div className="rounded-2xl border border-border bg-surface-2 p-4">
        <div className="mb-2.5 text-[13.5px] font-bold">Histórico</div>
        {historico.length === 0 ? (
          <div className="py-4 text-center text-sm text-muted-foreground">Nenhum atendimento anterior ainda.</div>
        ) : (
          historico.map((h) => (
            <div key={h.id} className="flex items-center gap-2.5 border-t border-[#222] py-2.5">
              <div className="w-10 flex-none text-center text-[10.5px] leading-tight text-muted-foreground">HOJE</div>
              <div className="flex-1">
                <div className={`text-[13px] font-semibold ${h.status === 'cancelado' ? 'line-through opacity-70' : ''}`}>
                  {h.servicoNome}
                </div>
                <div className="text-[11px] text-muted-foreground">{barbeiros.find((b) => b.id === h.barbeiroId)?.nome}</div>
              </div>
              {h.status === 'cancelado' ? (
                <div className="text-xs font-bold text-muted-foreground">Cancelado</div>
              ) : (
                <div className="text-xs font-bold text-gold">{h.assinante ? 'Plano' : formatBRL(65)}</div>
              )}
            </div>
          ))
        )}
      </div>

      <button
        onClick={() => navigate('/agendar')}
        className="mt-4.5 w-full rounded-xl bg-gold py-3.5 text-[14.5px] font-bold text-primary-foreground hover:bg-gold-hover"
      >
        Agendar novo horário
      </button>

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancelar seu agendamento?"
        description={proximo ? `${proximo.servicoNome} — hoje às ${formatMinutesToTime(proximo.inicioMin)}.` : ''}
        confirmLabel="Cancelar"
        cancelLabel="Manter horário"
        onConfirm={cancelar}
      >
        <div className="rounded-lg border border-gold/35 bg-gold-soft p-3 text-[12.5px] leading-relaxed text-[#d8c98a]">
          Cancelamento com +2h de antecedência: <b>crédito integral na sua conta</b>. Este horário volta ao seu saldo do
          plano.
        </div>
      </ConfirmDialog>
    </div>
  )
}
