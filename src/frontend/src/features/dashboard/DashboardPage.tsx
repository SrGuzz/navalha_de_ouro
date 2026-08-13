import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard } from '@/components/shared/KpiCard'
import { StatusPill, contaComoAtendimento } from '@/components/shared/StatusPill'
import { useAgendamentos } from '@/features/agenda/api'
import { useBarbeiros } from '@/features/catalogo/api'
import { formatDateLong, formatMinutesToTime } from '@/lib/format'
import { alertas, gerarSerieFaturamento, kpis, topServicos } from './data'

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function DashboardPage() {
  const navigate = useNavigate()
  const hoje = new Date().toISOString().slice(0, 10)
  const { data: agendamentos = [] } = useAgendamentos(hoje)
  const { data: barbeiros = [] } = useBarbeiros()
  const serie = gerarSerieFaturamento()

  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()
  const proximos = agendamentos
    .filter((a) => contaComoAtendimento(a.status) && a.inicioMin >= nowMin - 60)
    .sort((a, b) => a.inicioMin - b.inicioMin)
    .slice(0, 5)

  function barbeiroNome(id: string) {
    return barbeiros.find((b) => b.id === id)?.nome.split(' ')[0] ?? '—'
  }

  return (
    <div>
      <PageHeader title="Dashboard" subtitle={`${capitalize(formatDateLong(new Date()))} — visão geral da unidade`} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <KpiCard key={k.label} label={k.label} value={k.val} delta={k.delta} deltaTone={k.tone} valueTone={k.valueTone} />
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1.6fr_1fr]">
        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-1.5 flex items-center justify-between">
            <div className="text-sm font-semibold">Faturamento — últimos 30 dias</div>
            <div className="flex gap-4 text-[11.5px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-2.5 rounded bg-gold" /> Avulso
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-2.5 rounded bg-blue" /> Assinaturas
              </span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={190}>
            <LineChart data={serie} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid stroke="#242424" vertical={false} />
              <XAxis dataKey="dia" hide />
              <Tooltip
                contentStyle={{ background: '#1d1d1d', border: '1px solid #2e2e2e', borderRadius: 8, fontSize: 12 }}
                labelFormatter={() => ''}
                formatter={(value, name) => [`R$ ${value}`, name === 'avulso' ? 'Avulso' : 'Assinaturas']}
              />
              <Line type="monotone" dataKey="avulso" stroke="#C9A227" strokeWidth={2.2} dot={false} />
              <Line type="monotone" dataKey="assinaturas" stroke="#5B8DEF" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
          <div className="mt-1 flex justify-between text-[10.5px] text-faint">
            <span>4 jun</span>
            <span>13 jun</span>
            <span>22 jun</span>
            <span>3 jul</span>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-3.5 text-sm font-semibold">Serviços mais vendidos</div>
          <div className="flex flex-col gap-3">
            {topServicos.map((s) => (
              <div key={s.nome}>
                <div className="mb-1 flex justify-between text-[12.5px]">
                  <span className="text-foreground/90">{s.nome}</span>
                  <span className="text-muted-foreground">{s.qtd}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-surface-3">
                  <div className="h-full rounded bg-gold" style={{ width: `${s.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1.6fr_1fr]">
        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Próximos atendimentos de hoje</div>
            <button onClick={() => navigate('/admin/agenda')} className="text-xs text-gold hover:underline">
              Abrir agenda →
            </button>
          </div>
          <div className="flex flex-col">
            {proximos.length === 0 && (
              <div className="py-6 text-center text-sm text-muted-foreground">Nenhum atendimento pendente hoje.</div>
            )}
            {proximos.map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-[52px_1.4fr_1fr_1fr_auto] items-center gap-2.5 rounded-md border-t border-[#232323] px-2 py-2.5 hover:bg-white/5"
              >
                <div className="text-[13px] font-bold text-foreground/90">{formatMinutesToTime(p.inicioMin)}</div>
                <div className="text-[13px]">
                  {p.clienteNome}{' '}
                  {p.assinante && <span className="text-[11px] text-gold">⭐ Assinante</span>}
                  {!p.assinante && p.pago && <span className="text-[11px] text-gold">💳 Pago</span>}
                </div>
                <div className="text-[12.5px] text-muted-foreground">{p.servicoNome}</div>
                <div className="text-[12.5px] text-muted-foreground">{barbeiroNome(p.barbeiroId)}</div>
                <StatusPill status={p.status} />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-3 text-sm font-semibold">Alertas</div>
          <div className="flex flex-col gap-2.5">
            {alertas.map((a) => (
              <button
                key={a.titulo}
                onClick={() => navigate(a.path)}
                className="flex items-start gap-2.5 rounded-lg border border-[#2a2a2a] p-3 text-left hover:border-[#3a3a3a] hover:bg-[#1e1e1e]"
              >
                <span className={`mt-1.5 size-2 flex-none rounded-full ${a.dot}`} />
                <div className="flex-1">
                  <div className="text-[13px] font-semibold">{a.titulo}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{a.desc}</div>
                </div>
                <span className="text-muted-2">→</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
