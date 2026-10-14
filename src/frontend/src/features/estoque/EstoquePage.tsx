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
          <div className="flex flex-wrap gap-2">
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
        <>
          {/* Celular: um cartão por produto (a tabela não cabe). */}
          <ul className="flex flex-col gap-2.5 md:hidden" aria-label="Produtos">
            {produtos.map((p) => {
              const low = p.quantidade < p.minimo
              return (
                <li key={p.id} className={`rounded-xl border p-3.5 ${low ? 'border-red/30 bg-red/5' : 'border-border bg-surface-1'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold break-words">{p.nome}</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <CategoriaBadge categoria={p.categoria} />
                        {low && <AbaixoDoMinimo />}
                      </div>
                    </div>
                    <Acoes produto={p} onEditar={editarProduto} onRemover={setARemover} />
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px] sm:grid-cols-4">
                    <Dado rotulo="Quantidade" valor={String(p.quantidade)} destaque={low} />
                    <Dado rotulo="Mínimo" valor={String(p.minimo)} />
                    <Dado rotulo="Custo" valor={formatBRL(p.custo)} />
                    <Dado rotulo="Venda" valor={p.venda ? formatBRL(p.venda) : '—'} />
                  </dl>
                </li>
              )
            })}
          </ul>

          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface-1 md:block">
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
                    <tr key={p.id} className={`border-b border-border/60 last:border-0 ${low ? 'bg-red/5' : ''}`}>
                      <td className="px-4 py-3 font-semibold">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {p.nome}
                          {low && <AbaixoDoMinimo />}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <CategoriaBadge categoria={p.categoria} />
                      </td>
                      <td className={`px-4 py-3 font-bold ${low ? 'text-red-soft' : ''}`}>{p.quantidade}</td>
                      <td className="px-4 py-3 text-muted-foreground">{p.minimo}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatBRL(p.custo)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{p.venda ? formatBRL(p.venda) : '—'}</td>
                      <td className="px-4 py-3">
                        <Acoes produto={p} onEditar={editarProduto} onRemover={setARemover} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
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

function CategoriaBadge({ categoria }: { categoria: Produto['categoria'] }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
        categoria === 'revenda' ? 'bg-blue/12 text-blue' : 'bg-surface-3 text-muted-foreground'
      }`}
    >
      {categoria === 'revenda' ? 'Revenda' : 'Insumo'}
    </span>
  )
}

function AbaixoDoMinimo() {
  return <span className="rounded-full bg-red/12 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-red-soft">ABAIXO DO MÍNIMO</span>
}

function Dado({ rotulo, valor, destaque = false }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{rotulo}</dt>
      <dd className={`font-semibold ${destaque ? 'text-red-soft' : ''}`}>{valor}</dd>
    </div>
  )
}

function Acoes({ produto, onEditar, onRemover }: { produto: Produto; onEditar: (p: Produto) => void; onRemover: (p: Produto) => void }) {
  return (
    <div className="flex flex-none justify-end gap-1">
      <button
        aria-label={`Editar ${produto.nome}`}
        onClick={() => onEditar(produto)}
        className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-3 hover:text-foreground md:size-8"
      >
        <Pencil className="size-4" strokeWidth={1.8} />
      </button>
      <button
        aria-label={`Remover ${produto.nome}`}
        onClick={() => onRemover(produto)}
        className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-red/10 hover:text-red-soft md:size-8"
      >
        <Trash2 className="size-4" strokeWidth={1.8} />
      </button>
    </div>
  )
}
