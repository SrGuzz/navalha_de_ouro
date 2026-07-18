import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useProdutos, useUpdateProduto } from './api'

const schema = z.object({
  produtoId: z.string().min(1, 'Selecione um produto'),
  quantidade: z.coerce.number().min(1, 'Informe uma quantidade válida'),
})

type FormInput = z.input<typeof schema>
type FormOutput = z.output<typeof schema>

export function EntradaEstoqueDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: produtos = [] } = useProdutos()
  const atualizar = useUpdateProduto()
  const { control, register, handleSubmit, reset } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { quantidade: 1 },
  })

  function onSubmit(values: FormOutput) {
    const produto = produtos.find((p) => p.id === values.produtoId)
    if (!produto) return
    atualizar.mutate(
      { id: produto.id, patch: { quantidade: produto.quantidade + values.quantidade } },
      {
        onSuccess: () => {
          toast.success(`+${values.quantidade} em ${produto.nome}`)
          reset()
          onOpenChange(false)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Entrada de estoque</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Produto</Label>
            <Controller
              control={control}
              name="produtoId"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {produtos.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Quantidade recebida</Label>
            <Input type="number" {...register('quantidade')} />
          </div>
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit">Registrar entrada</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
