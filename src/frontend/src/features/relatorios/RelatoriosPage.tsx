import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/PageHeader'
import { cn } from '@/lib/utils'
import { relatorios } from './data'

function exportarCsv(tab: (typeof relatorios)[number]) {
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

export function RelatoriosPage() {
  const [tabId, setTabId] = useState(relatorios[0].id)
  const tab = relatorios.find((t) => t.id === tabId)!

  return (
    <div>
      <PageHeader
        title="Relatórios"
        subtitle="Período: 01/06 — 30/06"
        actions={
          <>
            <div className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80">Junho 2026 ▾</div>
            <button
              onClick={() => exportarCsv(tab)}
              className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold"
            >
              ↓ Exportar CSV
            </button>
          </>
        }
      />

      <div className="mb-4 flex w-fit gap-1.5 rounded-lg border border-border bg-surface-1 p-1">
        {relatorios.map((t) => (
          <button
            key={t.id}
            onClick={() => setTabId(t.id)}
            className={cn(
              'rounded-md px-4 py-1.5 text-[12.5px] font-semibold',
              t.id === tabId ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-xl border border-border bg-surface-2 p-4.5">
          <div className="mb-4 text-[13.5px] font-semibold">{tab.chartTitle}</div>
          <div className="flex flex-col gap-3.5">
            {tab.bars.map((b, i) => (
              <div key={b.label}>
                <div className="mb-1.5 flex justify-between text-[12.5px]">
                  <span className="text-foreground/90">{b.label}</span>
                  <span className="font-bold">{b.val}</span>
                </div>
                <div className="h-2 overflow-hidden rounded bg-surface-3">
                  <div
                    className={cn('h-full rounded', i === 0 ? 'bg-gold' : 'bg-[#8d7a3a]')}
                    style={{ width: `${b.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="self-start overflow-hidden rounded-xl border border-border bg-surface-1">
          <div className="border-b border-border px-4 py-3 text-[13.5px] font-semibold">{tab.tableTitle}</div>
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
        </div>
      </div>
    </div>
  )
}
