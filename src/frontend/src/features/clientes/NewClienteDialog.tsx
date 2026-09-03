import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCreateCliente } from './api'
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneValido } from '@/lib/phone'

const schema = z.object({
  nome: z.string().trim().min(3, 'Informe o nome completo'),
  telefone: z
    .string()
    .trim()
    .refine(telefoneValido, 'Telefone inválido — informe DDD + número válidos'),
  email: z.string().trim().email('E-mail inválido').optional().or(z.literal('')),
})

type FormValues = z.infer<typeof schema>

export function NewClienteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const criar = useCreateCliente()
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  function onSubmit(values: FormValues) {
    criar.mutate(
      { nome: values.nome, telefone: values.telefone, email: values.email || undefined },
      {
        onSuccess: () => {
          toast.success(`${values.nome} cadastrado com sucesso`)
          reset()
          onOpenChange(false)
        },
        onError: (err) => {
          // Ex.: 422 quando o telefone já pertence a outro cliente.
          toast.error(err instanceof Error ? err.message : 'Não foi possível cadastrar o cliente')
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Novo cliente</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Nome completo</Label>
            <Input {...register('nome')} />
            {errors.nome && <p className="mt-1 text-xs text-red-soft">{errors.nome.message}</p>}
          </div>
          <div>
            <Label className="mb-1.5 text-xs font-semibold">WhatsApp</Label>
            <Input
              placeholder="(11) 90000-0000"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={PHONE_MAX_LENGTH}
              onInput={(e) => { e.currentTarget.value = formatarTelefone(e.currentTarget.value) }}
              {...register('telefone')}
            />
            {errors.telefone && <p className="mt-1 text-xs text-red-soft">{errors.telefone.message}</p>}
          </div>
          <div>
            <Label className="mb-1.5 text-xs font-semibold">E-mail (opcional)</Label>
            <Input {...register('email')} />
            {errors.email && <p className="mt-1 text-xs text-red-soft">{errors.email.message}</p>}
          </div>
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending}>
              Cadastrar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
