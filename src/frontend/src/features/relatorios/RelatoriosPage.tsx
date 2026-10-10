import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Lock } from 'lucide-react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { PageHeader } from '@/components/shared/PageHeader'
import { QueryError } from '@/components/shared/QueryError'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { relatorios, type RelatorioTab } from './data'
import { useRelatorios, type RelatorioData, type RelatoriosResponse } from './api'

function exportarCsv(tab: RelatorioTab) {
  const linhas = [tab.headers.join(','), ...tab.rows.map((r) => r.join(','))]
  const blob = new Blob([linhas.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `relatorio_${tab.id}.csv`
  a.click()
  URL.revokeObjectURL(url)
  toast.success(`Relatório exportado — relatorio_${tab.id}.csv`)
}

/** O que cada relatório avançado entrega — mostrado no lugar dos dados quando bloqueado. */
const DESCRICAO_AVANCADO: Record<string, string> = {
  clientes: 'Veja quantos clientes são novos, quantos voltaram e quem parou de vir há mais de 45 dias — com a lista de quem chamar de volta.',
  assinaturas: 'Acompanhe a receita recorrente de cada plano e o movimento do mês: assinaturas novas, canceladas e inadimplentes.',
  produtos: 'Descubra os produtos mais vendidos e o lucro de cada um, descontado o custo.',
  noshow: 'Acompanhe a taxa de faltas mês a mês e compare quem pagou sinal, quem assina e quem não pagou nada.',
}

function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function RelatoriosPage() {
  const meses = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const d = subMonths(startOfMonth(new Date()), i)
        return {
          key: format(d, 'yyyy-MM'),
          label: capitalizar(format(d, "MMMM 'de' yyyy", { locale: ptBR })),
          de: format(startOfMonth(d), 'yyyy-MM-dd'),
          ate: format(endOfMonth(d), 'yyyy-MM-dd'),
        }
      }),
    [],
  )

  const [mesKey, setMesKey] = useState(meses[0].key)
  const [tabId, setTabId] = useState(relatorios[0].id)
  const mes = meses.find((m) => m.key === mesKey)!

  const { data: apiData, isError: falhou, error: erroRelatorio, refetch } = useRelatorios(mes.de, mes.ate)

  // Mescla os dados reais do backend sobre o exemplo estático (por aba). Aba
  // bloqueada pelo plano não mostra exemplo: mostra o que ela faz e como liberar.
  const bloqueados = apiData?.bloqueados ?? []
  const tabs = relatorios.map((t) => {
    const real = apiData?.[t.id as keyof RelatoriosResponse] as RelatorioData | undefined
    const bloqueado = bloqueados.includes(t.id)
    return real ? { ...t, ...real, real: true, bloqueado } : { ...t, real: false, bloqueado }
  })
  const tab = tabs.find((t) => t.id === tabId)!

  return (
    <div>
      <PageHeader
        title="Relatórios"
        subtitle={`Período: ${format(new Date(`${mes.de}T00:00:00`), 'dd/MM')} — ${format(new Date(`${mes.ate}T00:00:00`), 'dd/MM/yyyy')}`}
        actions={
            <>
              <Select value={mesKey} onValueChange={setMesKey}>
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {meses.map((m) => (
                    <SelectItem key={m.key} value={m.key}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                onClick={() => exportarCsv(tab)}
                disabled={tab.bloqueado}
                className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold disabled:pointer-events-none disabled:opacity-40"
              >
                ↓ Exportar CSV
              </button>
        </>
        }
      />

      <div className="mb-4 flex w-fit max-w-full flex-wrap gap-1.5 rounded-lg border border-border bg-surface-1 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTabId(t.id)}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold whitespace-nowrap sm:px-4',
              t.id === tabId ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.bloqueado && <Lock className="size-3" aria-label="Relatório avançado" />}
            {t.label}
          </button>
        ))}
      </div>

      {falhou ? (
        // Falha da consulta não pode virar "dados de exemplo": diz que falhou.
        <QueryError error={erroRelatorio} onRetry={() => refetch()} />
      ) : tab.bloqueado ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-gold/30 bg-gold-soft px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full border border-gold/40 text-gold">
            <Lock className="size-5" />
          </span>
          <div className="font-display text-lg text-ink">Relatório avançado</div>
          <p className="max-w-md text-[13px] leading-relaxed text-muted-foreground">{DESCRICAO_AVANCADO[tab.id]}</p>
          <p className="text-[12px] text-ink-gold">Disponível nos planos com relatórios avançados — altere o plano da barbearia para liberar.</p>
        </div>
      ) : (
        <>
          {!tab.real && (
            <div className="mb-3 rounded-lg border border-[#3a3320] bg-amber-warn/10 px-3.5 py-2 text-[12px] text-amber-warn">
              Dados de exemplo — este relatório ainda não é calculado dos dados reais.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.3fr_1fr]">
            <div className="rounded-xl border border-border bg-surface-2 p-4.5">
              <div className="mb-4 text-[13.5px] font-semibold">{tab.chartTitle}</div>
              {tab.bars.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-muted-foreground">Sem dados no período.</div>
              ) : (
                <div className="flex flex-col gap-3.5">
                  {tab.bars.map((b, i) => (
                    <div key={`${b.label}-${i}`}>
                      <div className="mb-1.5 flex justify-between text-[12.5px]">
                        <span className="text-foreground/90">{b.label}</span>
                        <span className="font-bold">{b.val}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded bg-surface-3">
                        <div className={cn('h-full rounded', i === 0 ? 'bg-gold' : 'bg-[#8d7a3a]')} style={{ width: `${b.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="self-start overflow-hidden rounded-xl border border-border bg-surface-1">
              <div className="border-b border-border px-4 py-3 text-[13.5px] font-semibold">{tab.tableTitle}</div>
              {tab.rows.length === 0 ? (
                <div className="px-4 py-8 text-center text-[13px] text-muted-foreground">Sem dados no período.</div>
              ) : (
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr className="bg-surface-2 text-[10.5px] font-semibold tracking-wide text-muted-2 uppercase">
                      {tab.headers.map((h) => (
                        <th key={h} className="px-4 py-2 text-left">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tab.rows.map((r, i) => (
                      <tr key={i} className="border-b border-[#202020] last:border-0">
                        <td className="px-4 py-2.5 font-semibold">{r[0]}</td>
                        <td className="px-4 py-2.5 text-muted-foreground">{r[1]}</td>
                        <td className="px-4 py-2.5 font-semibold">{r[2]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
