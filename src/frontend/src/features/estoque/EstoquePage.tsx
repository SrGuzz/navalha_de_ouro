import { useState } from 'react'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { formatBRL } from '@/lib/format'
import { useProdutos } from './api'
import { EntradaEstoqueDialog } from './EntradaEstoqueDialog'

export function EstoquePage() {
  const { data: produtos = [] } = useProdutos()
  const [open, setOpen] = useState(false)
  const abaixoMinimo = produtos.filter((p) => p.quantidade < p.minimo).length

  return (
    <div>
      <PageHeader
        title="Estoque"
        subtitle={
          <>
            Produtos de revenda e insumos ·{' '}
            <span className="text-red-soft">{abaixoMinimo} itens abaixo do mínimo</span>
          </>
        }
        actions={<Button onClick={() => setOpen(true)}>+ Entrada de estoque</Button>}
      />

      <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-surface-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
              <th className="px-4 py-2.5 text-left">Produto</th>
              <th className="px-4 py-2.5 text-left">Categoria</th>
              <th className="px-4 py-2.5 text-left">Qtd.</th>
              <th className="px-4 py-2.5 text-left">Mínimo</th>
              <th className="px-4 py-2.5 text-left">Custo</th>
              <th className="px-4 py-2.5 text-left">Venda</th>
            </tr>
          </thead>
          <tbody>
            {produtos.map((p) => {
              const low = p.quantidade < p.minimo
              return (
                <tr key={p.id} className={`border-b border-[#202020] last:border-0 ${low ? 'bg-red/5' : ''}`}>
                  <td className="px-4 py-3 font-semibold">
                    <div className="flex items-center gap-2">
                      {p.nome}
                      {low && (
                        <span className="rounded-full bg-red/12 px-2 py-0.5 text-[10px] font-bold text-red-soft">ABAIXO DO MÍNIMO</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        p.categoria === 'revenda' ? 'bg-blue/12 text-blue' : 'bg-surface-3 text-muted-foreground'
                      }`}
                    >
                      {p.categoria === 'revenda' ? 'Revenda' : 'Insumo'}
                    </span>
                  </td>
                  <td className={`px-4 py-3 font-bold ${low ? 'text-red-soft' : ''}`}>{p.quantidade}</td>
                  <td className="px-4 py-3 text-muted-foreground">{p.minimo}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatBRL(p.custo)}</td>
                  <td className="px-4 py-3">{p.venda ? formatBRL(p.venda) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <EntradaEstoqueDialog open={open} onOpenChange={setOpen} />
    </div>
  )
}
