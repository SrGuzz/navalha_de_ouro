import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCreateServico } from '@/features/catalogo/api'

const schema = z.object({
  nome: z.string().min(2, 'Informe o nome do serviço'),
  duracaoMin: z.coerce.number().min(5, 'Duração mínima de 5 min'),
  preco: z.coerce.number().min(1, 'Informe um preço válido'),
  comissaoPct: z.coerce.number().min(0).max(100),
  tipo: z.enum(['servico', 'combo']),
})

type FormInput = z.input<typeof schema>
type FormOutput = z.output<typeof schema>

export function NewServicoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const criar = useCreateServico()
  const { control, register, handleSubmit, reset } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { nome: '', duracaoMin: 30, preco: 0, comissaoPct: 40, tipo: 'servico' },
  })

  function onSubmit(values: FormOutput) {
    criar.mutate(
      { ...values, ativo: true, cobrePorAssinatura: false },
      {
        onSuccess: () => {
          toast.success(`${values.nome} adicionado ao catálogo`)
          reset()
          onOpenChange(false)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Novo serviço</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Nome</Label>
            <Input {...register('nome')} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Duração (min)</Label>
              <Input type="number" {...register('duracaoMin')} />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Preço (R$)</Label>
              <Input type="number" {...register('preco')} />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Comissão %</Label>
              <Input type="number" {...register('comissaoPct')} />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Tipo</Label>
            <Controller
              control={control}
              name="tipo"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="servico">Serviço</SelectItem>
                    <SelectItem value="combo">Combo</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
