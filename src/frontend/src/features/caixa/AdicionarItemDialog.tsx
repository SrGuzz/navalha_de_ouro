import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { formatBRL } from '@/lib/format'
import { useServicos } from '@/features/catalogo/api'
import { useProdutos } from '@/features/estoque/api'
import { useAddComandaItem } from './api'

export function AdicionarItemDialog({
  open,
  onOpenChange,
  comandaId,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  comandaId: string | null
}) {
  const { data: servicos = [] } = useServicos()
  const { data: produtos = [] } = useProdutos()
  const adicionar = useAddComandaItem()

  const [tipo, setTipo] = useState<'servico' | 'produto'>('servico')
  const [servicoId, setServicoId] = useState('')
  const [produtoId, setProdutoId] = useState('')
  const [quantidade, setQuantidade] = useState(1)

  useEffect(() => {
    if (open) {
      setTipo('servico')
      setServicoId('')
      setProdutoId('')
      setQuantidade(1)
    }
  }, [open])

  const servicosAtivos = servicos.filter((s) => s.ativo)
  const produtosComEstoque = produtos.filter((p) => p.quantidade > 0)

  function lancar() {
    if (!comandaId) return
    const item =
      tipo === 'servico'
        ? { tipo: 'servico' as const, servicoId, quantidade }
        : { tipo: 'produto' as const, produtoId, quantidade }
    if (tipo === 'servico' ? !servicoId : !produtoId) return

    adicionar.mutate(
      { comandaId, item },
      {
        onSuccess: () => {
          toast.success('Item lançado na comanda')
          onOpenChange(false)
        },
        onError: () => {},
      },
    )
  }

  const podeLancar = tipo === 'servico' ? !!servicoId : !!produtoId

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Lançar item</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3.5">
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setTipo('servico')}
              className={cn(
                'flex-1 rounded-lg border p-2.5 text-[13px] font-semibold',
                tipo === 'servico' ? 'border-[1.5px] border-gold bg-gold-soft text-ink-gold' : 'border-border',
              )}
            >
              Serviço
            </button>
            <button
              type="button"
              onClick={() => setTipo('produto')}
              className={cn(
                'flex-1 rounded-lg border p-2.5 text-[13px] font-semibold',
                tipo === 'produto' ? 'border-[1.5px] border-gold bg-gold-soft text-ink-gold' : 'border-border',
              )}
            >
              Produto
            </button>
          </div>

          {tipo === 'servico' ? (
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Serviço</Label>
              <Select value={servicoId} onValueChange={setServicoId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {servicosAtivos.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nome} — {formatBRL(s.preco)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Produto</Label>
              <Select value={produtoId} onValueChange={setProdutoId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={produtosComEstoque.length === 0 ? 'Sem produtos em estoque' : 'Selecione'} />
                </SelectTrigger>
                <SelectContent>
                  {produtosComEstoque.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome} — {p.venda ? formatBRL(p.venda) : 'sem preço'} ({p.quantidade} em estoque)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div>
            <Label htmlFor="item-qtd" className="mb-1.5 text-xs font-semibold">
              Quantidade
            </Label>
            <Input
              id="item-qtd"
              type="number"
              min={1}
              value={quantidade}
              onChange={(e) => setQuantidade(Math.max(1, Number(e.target.value) || 1))}
              className="w-28"
            />
          </div>
        </div>

        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={lancar} disabled={!podeLancar || adicionar.isPending}>
            Lançar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
