import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { formatBRL } from '@/lib/format'
import { useProdutos, useDeleteProduto } from './api'
import { EntradaEstoqueDialog } from './EntradaEstoqueDialog'
import { ProdutoDialog } from './ProdutoDialog'
import type { Produto } from '@/types/domain'

export function EstoquePage() {
  const { data: produtos = [] } = useProdutos()
  const remover = useDeleteProduto()
  const [entradaOpen, setEntradaOpen] = useState(false)
  const [produtoEdit, setProdutoEdit] = useState<Produto | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [aRemover, setARemover] = useState<Produto | null>(null)
  const abaixoMinimo = produtos.filter((p) => p.quantidade < p.minimo).length

  function novoProduto() {
    setProdutoEdit(null)
    setDialogOpen(true)
  }

  function editarProduto(p: Produto) {
    setProdutoEdit(p)
    setDialogOpen(true)
  }

  function confirmarRemocao() {
    if (!aRemover) return
    remover.mutate(aRemover.id, {
      onSuccess: () => {
        toast.success(`${aRemover.nome} removido`)
        setARemover(null)
      },
    })
  }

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
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEntradaOpen(true)} disabled={produtos.length === 0}>
              + Entrada de estoque
            </Button>
            <Button onClick={novoProduto}>+ Novo produto</Button>
          </div>
        }
      />

      {produtos.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface-1 px-6 py-14 text-center">
          <div className="text-sm font-semibold text-foreground">Nenhum produto cadastrado</div>
          <div className="max-w-xs text-[13px] text-muted-foreground">
            Cadastre os produtos de revenda e insumos para controlar o estoque e receber alertas de mínimo.
          </div>
          <Button className="mt-1" onClick={novoProduto}>
            Cadastrar primeiro produto
          </Button>
        </div>
      ) : (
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
                <th className="px-4 py-2.5 text-right">Ações</th>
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
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button
                          aria-label={`Editar ${p.nome}`}
                          onClick={() => editarProduto(p)}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                        >
                          <Pencil className="size-4" strokeWidth={1.8} />
                        </button>
                        <button
                          aria-label={`Remover ${p.nome}`}
                          onClick={() => setARemover(p)}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-red/10 hover:text-red-soft"
                        >
                          <Trash2 className="size-4" strokeWidth={1.8} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <EntradaEstoqueDialog open={entradaOpen} onOpenChange={setEntradaOpen} />
      <ProdutoDialog open={dialogOpen} onOpenChange={setDialogOpen} produto={produtoEdit} />

      <ConfirmDialog
        open={!!aRemover}
        onOpenChange={(aberto) => {
          if (!aberto) setARemover(null)
        }}
        title="Remover produto?"
        description={aRemover ? `${aRemover.nome} será removido do estoque. Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Remover"
        cancelLabel="Cancelar"
        onConfirm={confirmarRemocao}
      />
    </div>
  )
}
