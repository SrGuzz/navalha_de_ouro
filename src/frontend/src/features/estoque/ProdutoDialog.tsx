import { useEffect } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCreateProduto, useUpdateProduto } from './api'
import type { Produto } from '@/types/domain'

const schema = z
  .object({
    nome: z.string().trim().min(2, 'Informe o nome do produto'),
    categoria: z.enum(['revenda', 'insumo']),
    quantidade: z.coerce.number().int('Quantidade inválida').min(0, 'Quantidade inválida'),
    minimo: z.coerce.number().int('Mínimo inválido').min(0, 'Mínimo inválido'),
    custo: z.coerce.number().min(0, 'Custo inválido'),
    // Venda é opcional (insumos costumam não ter preço de revenda). Fica como
    // texto e é convertida no envio — em branco vira null.
    venda: z.string().optional(),
  })
  .refine((v) => !v.venda || v.venda.trim() === '' || !Number.isNaN(Number(v.venda)), {
    path: ['venda'],
    message: 'Preço de venda inválido',
  })

type FormInput = z.input<typeof schema>
type FormOutput = z.output<typeof schema>

const PADRAO: FormInput = { nome: '', categoria: 'revenda', quantidade: 0, minimo: 0, custo: 0, venda: '' }

export function ProdutoDialog({
  open,
  onOpenChange,
  produto,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** null = criar; preenchido = editar. */
  produto: Produto | null
}) {
  const editando = !!produto
  const criar = useCreateProduto()
  const atualizar = useUpdateProduto()

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(schema), defaultValues: PADRAO })

  // Reabrir em outro produto recarrega o formulário.
  useEffect(() => {
    if (!open) return
    reset(
      produto
        ? {
            nome: produto.nome,
            categoria: produto.categoria,
            quantidade: produto.quantidade,
            minimo: produto.minimo,
            custo: produto.custo,
            venda: produto.venda != null ? String(produto.venda) : '',
          }
        : PADRAO,
    )
  }, [open, produto, reset])

  function onSubmit(values: FormOutput) {
    const payload = {
      nome: values.nome,
      categoria: values.categoria,
      quantidade: values.quantidade,
      minimo: values.minimo,
      custo: values.custo,
      venda: values.venda && values.venda.trim() !== '' ? Number(values.venda) : null,
    }

    const aoConcluir = {
      onSuccess: () => {
        toast.success(editando ? `${values.nome} atualizado` : `${values.nome} cadastrado`)
        reset()
        onOpenChange(false)
      },
      // O handler global de mutação já exibe a mensagem do backend.
      onError: () => {},
    }

    if (editando && produto) atualizar.mutate({ id: produto.id, patch: payload }, aoConcluir)
    else criar.mutate(payload, aoConcluir)
  }

  const salvando = criar.isPending || atualizar.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{editando ? 'Editar produto' : 'Novo produto'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label htmlFor="produto-nome" className="mb-1.5 text-xs font-semibold">
              Nome
            </Label>
            <Input id="produto-nome" {...register('nome')} />
            {errors.nome && <p className="mt-1 text-xs text-red-soft">{errors.nome.message}</p>}
          </div>

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Categoria</Label>
            <Controller
              control={control}
              name="categoria"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="revenda">Revenda</SelectItem>
                    <SelectItem value="insumo">Insumo</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="produto-quantidade" className="mb-1.5 text-xs font-semibold">
                Quantidade
              </Label>
              <Input id="produto-quantidade" type="number" min={0} {...register('quantidade')} />
              {errors.quantidade && <p className="mt-1 text-xs text-red-soft">{errors.quantidade.message}</p>}
            </div>
            <div>
              <Label htmlFor="produto-minimo" className="mb-1.5 text-xs font-semibold">
                Estoque mínimo
              </Label>
              <Input id="produto-minimo" type="number" min={0} {...register('minimo')} />
              {errors.minimo && <p className="mt-1 text-xs text-red-soft">{errors.minimo.message}</p>}
            </div>
            <div>
              <Label htmlFor="produto-custo" className="mb-1.5 text-xs font-semibold">
                Custo (R$)
              </Label>
              <Input id="produto-custo" type="number" min={0} step="0.01" {...register('custo')} />
              {errors.custo && <p className="mt-1 text-xs text-red-soft">{errors.custo.message}</p>}
            </div>
            <div>
              <Label htmlFor="produto-venda" className="mb-1.5 text-xs font-semibold">
                Venda (R$) · opcional
              </Label>
              <Input id="produto-venda" type="number" min={0} step="0.01" placeholder="—" {...register('venda')} />
              {errors.venda && <p className="mt-1 text-xs text-red-soft">{errors.venda.message}</p>}
            </div>
          </div>

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {editando ? 'Salvar alterações' : 'Cadastrar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
