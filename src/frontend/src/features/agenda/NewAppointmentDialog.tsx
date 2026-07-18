import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useClientes } from '@/features/clientes/api'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { useCreateAgendamento } from './api'
import { gerarSlots, horaParaMinutos } from './constants'
import { cn } from '@/lib/utils'

const schema = z.object({
  clienteId: z.string().min(1, 'Selecione um cliente'),
  servicoId: z.string().min(1, 'Selecione um serviço'),
  barbeiroId: z.string().min(1, 'Selecione um barbeiro'),
  data: z.string().min(1),
  horario: z.string().min(1, 'Selecione um horário'),
  formaPagamento: z.enum(['antecipado', 'local']),
})

type FormValues = z.infer<typeof schema>

export function NewAppointmentDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: clientes = [] } = useClientes()
  const { data: servicos = [] } = useServicos()
  const { data: barbeiros = [] } = useBarbeiros()
  const criar = useCreateAgendamento()
  const slots = gerarSlots()

  const {
    control,
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      data: new Date().toISOString().slice(0, 10),
      formaPagamento: 'antecipado',
    },
  })

  const formaPagamento = watch('formaPagamento')

  function onSubmit(values: FormValues) {
    const cliente = clientes.find((c) => c.id === values.clienteId)
    const servico = servicos.find((s) => s.id === values.servicoId)
    if (!cliente || !servico) return
    criar.mutate(
      {
        clienteId: cliente.id,
        clienteNome: cliente.nome,
        servicoId: servico.id,
        servicoNome: servico.nome,
        barbeiroId: values.barbeiroId,
        data: values.data,
        inicioMin: horaParaMinutos(values.horario),
        duracaoMin: servico.duracaoMin,
        status: 'agendado',
        pago: values.formaPagamento === 'antecipado',
        assinante: !!cliente.planoId,
      },
      {
        onSuccess: () => {
          toast.success(
            values.formaPagamento === 'antecipado'
              ? 'Agendamento criado — link PIX enviado por WhatsApp'
              : 'Agendamento criado',
          )
          reset()
          onOpenChange(false)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Novo agendamento</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Cliente</Label>
            <Controller
              control={control}
              name="clienteId"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Buscar por nome…" />
                  </SelectTrigger>
                  <SelectContent>
                    {clientes.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.clienteId && <p className="mt-1 text-xs text-red-soft">{errors.clienteId.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Serviço ou combo</Label>
              <Controller
                control={control}
                name="servicoId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {servicos
                        .filter((s) => s.ativo)
                        .map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.nome} — R$ {s.preco}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.servicoId && <p className="mt-1 text-xs text-red-soft">{errors.servicoId.message}</p>}
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Barbeiro</Label>
              <Controller
                control={control}
                name="barbeiroId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {barbeiros.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.barbeiroId && <p className="mt-1 text-xs text-red-soft">{errors.barbeiroId.message}</p>}
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Data</Label>
              <Input type="date" {...register('data')} />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Horário</Label>
              <Controller
                control={control}
                name="horario"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {slots.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.horario && <p className="mt-1 text-xs text-red-soft">{errors.horario.message}</p>}
            </div>
          </div>

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Pagamento</Label>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setValue('formaPagamento', 'antecipado')}
                className={cn(
                  'flex-1 rounded-lg border p-2.5 text-left',
                  formaPagamento === 'antecipado' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
                )}
              >
                <div className={cn('text-[13px] font-semibold', formaPagamento === 'antecipado' && 'text-ink-gold')}>
                  Link de pagamento antecipado
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">Enviar PIX por WhatsApp — garante o horário</div>
              </button>
              <button
                type="button"
                onClick={() => setValue('formaPagamento', 'local')}
                className={cn(
                  'flex-1 rounded-lg border p-2.5 text-left',
                  formaPagamento === 'local' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
                )}
              >
                <div className={cn('text-[13px] font-semibold', formaPagamento === 'local' && 'text-ink-gold')}>
                  Pagar na hora
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">Cobrança na comanda</div>
              </button>
            </div>
          </div>

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending}>
              {formaPagamento === 'antecipado' ? 'Agendar e enviar link' : 'Agendar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
