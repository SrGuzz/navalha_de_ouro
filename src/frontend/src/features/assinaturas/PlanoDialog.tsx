import { useEffect } from 'react'
import { useFieldArray, useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { X } from 'lucide-react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useServicos } from '@/features/catalogo/api'
import { useCreatePlano, useUpdatePlano } from './api'
import type { PlanoAssinatura } from '@/types/domain'

const schema = z.object({
  nome: z.string().min(2, 'Informe o nome do plano'),
  precoMensal: z.coerce.number().min(1, 'Informe um preço válido'),
  ciclo: z.enum(['mensal', 'trimestral', 'anual']),
  beneficiosExtras: z.string().optional(),
  itens: z.array(
    z.object({
      servicoId: z.string().min(1),
      // "ilimitado" ou inteiro de 1 a 99 (o backend valida o mesmo). Antes,
      // qualquer texto virava 0 em silêncio e o serviço ficava inutilizável.
      quantidade: z
        .string()
        .refine(
          (v) => v === 'ilimitado' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 99),
          'Use um número de 1 a 99 ou marque "Ilimitado".',
        ),
    }),
  ),
})

type FormInput = z.input<typeof schema>
type FormOutput = z.output<typeof schema>

export function PlanoDialog({
  open,
  onOpenChange,
  plano,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  plano?: PlanoAssinatura
}) {
  const { data: servicos = [] } = useServicos()
  const criar = useCreatePlano()
  const atualizar = useUpdatePlano()

  // Só serviço ativo e marcado como "Incluído nos planos" pode entrar num plano
  // (o backend valida o mesmo). Os que já estão no plano — ex.: desativados
  // depois — continuam na lista para não sumirem da edição.
  const idsNoPlano = new Set(plano?.servicosIncluidos.map((i) => i.servicoId) ?? [])
  const elegiveis = servicos.filter((s) => (s.ativo && s.cobrePorAssinatura) || idsNoPlano.has(s.id))

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { nome: '', precoMensal: 0, ciclo: 'mensal', beneficiosExtras: '', itens: [] },
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'itens' })

  useEffect(() => {
    if (open) {
      reset({
        nome: plano?.nome ?? '',
        precoMensal: plano?.precoMensal ?? 0,
        ciclo: plano?.ciclo ?? 'mensal',
        beneficiosExtras: plano?.beneficiosExtras ?? '',
        itens: plano?.servicosIncluidos.map((i) => ({ servicoId: i.servicoId, quantidade: String(i.quantidade) })) ?? [],
      })
    }
  }, [open, plano, reset])

  function onSubmit(values: FormOutput) {
    const servicosIncluidos = values.itens.map((i) => {
      const s = servicos.find((sv) => sv.id === i.servicoId)
      const quantidade = i.quantidade === 'ilimitado' ? ('ilimitado' as const) : Number(i.quantidade)
      return { servicoId: i.servicoId, servicoNome: s?.nome ?? '', quantidade }
    })
    const payload = {
      nome: values.nome,
      precoMensal: values.precoMensal,
      ciclo: values.ciclo,
      beneficiosExtras: values.beneficiosExtras,
      servicosIncluidos,
    }
    if (plano) {
      atualizar.mutate(
        { id: plano.id, patch: payload },
        { onSuccess: () => { toast.success(`${values.nome} atualizado`); onOpenChange(false) } },
      )
    } else {
      criar.mutate(payload, { onSuccess: () => { toast.success(`${values.nome} criado`); onOpenChange(false) } })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{plano ? 'Editar plano' : 'Novo plano'}</DialogTitle>
        </DialogHeader>
        {/* noValidate: a validação é a do schema (mensagens em português no
            próprio item), não o balão nativo do navegador. */}
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Label className="mb-1.5 text-xs font-semibold">Nome do plano</Label>
              <Input {...register('nome')} />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Preço/mês</Label>
              <Input type="number" step="1" {...register('precoMensal')} />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Ciclo</Label>
            <Controller
              control={control}
              name="ciclo"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mensal">Mensal</SelectItem>
                    <SelectItem value="trimestral">Trimestral</SelectItem>
                    <SelectItem value="anual">Anual</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div>
            <Label className="mb-2 text-xs font-semibold">Serviços incluídos</Label>
            <div className="flex flex-col gap-2">
              {fields.map((field, idx) => (
                <div key={field.id}>
                <div className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-3 px-3 py-2">
                  <Controller
                    control={control}
                    name={`itens.${idx}.servicoId`}
                    render={({ field: f }) => (
                      <Select onValueChange={f.onChange} value={f.value}>
                        <SelectTrigger className="w-full flex-1 border-none bg-transparent shadow-none">
                          <SelectValue placeholder="Selecione um serviço" />
                        </SelectTrigger>
                        <SelectContent>
                          {elegiveis.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <Controller
                    control={control}
                    name={`itens.${idx}.quantidade`}
                    render={({ field: f }) => {
                      const ilimitado = f.value === 'ilimitado'
                      return (
                        <div className="flex flex-none items-center gap-2">
                          <Input
                            type="number"
                            min={1}
                            max={99}
                            step={1}
                            inputMode="numeric"
                            aria-label="Quantidade de usos por ciclo"
                            className="w-16 bg-background text-center"
                            disabled={ilimitado}
                            placeholder={ilimitado ? '∞' : ''}
                            value={ilimitado ? '' : f.value}
                            onChange={(e) => f.onChange(e.target.value)}
                          />
                          <label className="flex cursor-pointer items-center gap-1 text-[11.5px] text-muted-foreground">
                            <input
                              type="checkbox"
                              checked={ilimitado}
                              onChange={(e) => f.onChange(e.target.checked ? 'ilimitado' : '1')}
                            />
                            Ilimitado
                          </label>
                        </div>
                      )
                    }}
                  />
                  <button type="button" onClick={() => remove(idx)} className="text-muted-2 hover:text-red" aria-label="Remover serviço do plano">
                    <X className="size-4" />
                  </button>
                </div>
                {errors.itens?.[idx]?.quantidade && (
                  <p className="mt-1 text-[11.5px] text-red-soft">{errors.itens[idx]?.quantidade?.message}</p>
                )}
                </div>
              ))}
              {elegiveis.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line-strong px-3 py-2 text-[12.5px] text-muted-2">
                  Nenhum serviço disponível para planos. Em <b>Serviços</b>, edite o serviço e marque
                  “Incluído nos planos”.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => append({ servicoId: elegiveis[0]?.id ?? '', quantidade: '1' })}
                  className="rounded-lg border border-dashed border-line-strong py-2 text-[12.5px] text-muted-2 hover:border-gold hover:text-gold"
                >
                  + Adicionar serviço
                </button>
              )}
            </div>
          </div>

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Benefícios extras</Label>
            <Input {...register('beneficiosExtras')} />
          </div>

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending || atualizar.isPending}>
              Salvar plano
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
