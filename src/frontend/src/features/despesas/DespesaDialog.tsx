import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAtualizarDespesa, useCriarDespesa, type Despesa } from './api'
import { CATEGORIAS, FORMAS, lerValor, type CategoriaDespesa, type FormaDespesa } from './categorias'

const SEM_FORMA = 'nenhuma'

const schema = z.object({
  descricao: z.string().trim().min(2, 'Descreva a despesa'),
  categoria: z.string().min(1, 'Escolha a categoria'),
  // O valor é digitado como texto ("320,50") e convertido no envio.
  valor: z.string().refine((v) => lerValor(v) > 0, 'Informe um valor maior que zero'),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Escolha o dia'),
  forma: z.string(),
  paga: z.boolean(),
  repetirTodoMes: z.boolean(),
  observacao: z.string().max(300, 'Até 300 caracteres'),
})

type Valores = z.infer<typeof schema>

export function DespesaDialog({
  open,
  onOpenChange,
  despesa,
  diaPadrao,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** null = lançar uma nova; preenchida = editar. */
  despesa: Despesa | null
  /** Dia sugerido para uma despesa nova (hoje, ou o 1º dia do mês aberto). */
  diaPadrao: string
}) {
  const editando = !!despesa
  const criar = useCriarDespesa()
  const atualizar = useAtualizarDespesa()
  const {
    control,
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<Valores>({ resolver: zodResolver(schema) })

  useEffect(() => {
    if (!open) return
    reset(
      despesa
        ? {
            descricao: despesa.descricao,
            categoria: despesa.categoria,
            valor: despesa.valor.toFixed(2).replace('.', ','),
            data: despesa.data,
            forma: despesa.forma ?? SEM_FORMA,
            paga: despesa.paga,
            repetirTodoMes: false,
            observacao: despesa.observacao ?? '',
          }
        : { descricao: '', categoria: '', valor: '', data: diaPadrao, forma: SEM_FORMA, paga: true, repetirTodoMes: false, observacao: '' },
    )
  }, [open, despesa, diaPadrao, reset])

  function salvar(v: Valores) {
    const payload = {
      descricao: v.descricao,
      categoria: v.categoria as CategoriaDespesa,
      valor: lerValor(v.valor),
      data: v.data,
      forma: v.forma === SEM_FORMA ? null : (v.forma as FormaDespesa),
      paga: v.paga,
      observacao: v.observacao.trim() || null,
    }
    const fim = {
      onSuccess: () => {
        toast.success(editando ? 'Despesa atualizada' : v.repetirTodoMes ? 'Despesa lançada e guardada como fixa' : 'Despesa lançada')
        onOpenChange(false)
      },
      onError: () => {},
    }
    if (despesa) atualizar.mutate({ id: despesa.id, patch: payload }, fim)
    else criar.mutate({ ...payload, repetirTodoMes: v.repetirTodoMes }, fim)
  }

  const salvando = criar.isPending || atualizar.isPending
  const erro = (campo: keyof Valores) => errors[campo] && <p className="mt-1 text-xs text-red-soft">{errors[campo]?.message}</p>

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{editando ? 'Editar despesa' : 'Nova despesa'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(salvar)} className="flex flex-col gap-3.5">
          <div>
            <Label htmlFor="despesa-descricao" className="mb-1.5 text-xs font-semibold">
              Descrição
            </Label>
            <Input id="despesa-descricao" placeholder="Ex.: Conta de luz de outubro" {...register('descricao')} />
            {erro('descricao')}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="despesa-categoria" className="mb-1.5 text-xs font-semibold">
                Categoria
              </Label>
              <Controller
                control={control}
                name="categoria"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="despesa-categoria" className="w-full">
                      <SelectValue placeholder="Escolha" />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIAS.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {erro('categoria')}
            </div>
            <div>
              <Label htmlFor="despesa-valor" className="mb-1.5 text-xs font-semibold">
                Valor (R$)
              </Label>
              <Input id="despesa-valor" inputMode="decimal" placeholder="0,00" {...register('valor')} />
              {erro('valor')}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="despesa-data" className="mb-1.5 text-xs font-semibold">
                Dia (vencimento ou pagamento)
              </Label>
              <Controller control={control} name="data" render={({ field }) => <DatePicker id="despesa-data" value={field.value} onChange={field.onChange} />} />
              {erro('data')}
            </div>
            <div>
              <Label htmlFor="despesa-forma" className="mb-1.5 text-xs font-semibold">
                Forma de pagamento
              </Label>
              <Controller
                control={control}
                name="forma"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="despesa-forma" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SEM_FORMA}>Não informar</SelectItem>
                      {FORMAS.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>
          <Controller
            control={control}
            name="paga"
            render={({ field }) => (
              <label htmlFor="despesa-paga" className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                <span>
                  <span className="block text-[13px] font-semibold text-ink">Já está paga</span>
                  <span id="despesa-paga-ajuda" className="block text-[11.5px] text-muted-2">Desligue para lembrar que ainda vai vencer.</span>
                </span>
                <Switch id="despesa-paga" aria-label="Já está paga" aria-describedby="despesa-paga-ajuda" checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
          {!editando && (
            <Controller
              control={control}
              name="repetirTodoMes"
              render={({ field }) => (
                <label htmlFor="despesa-repetir" className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">Repetir todo mês</span>
                    <span id="despesa-repetir-ajuda" className="block text-[11.5px] text-muted-2">
                      Guarda como despesa fixa, no dia {Number((watch('data') ?? diaPadrao).slice(8, 10))}, para lançar nos próximos meses com um clique.
                    </span>
                  </span>
                  <Switch id="despesa-repetir" aria-label="Repetir todo mês" aria-describedby="despesa-repetir-ajuda" checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          )}
          <div>
            <Label htmlFor="despesa-observacao" className="mb-1.5 text-xs font-semibold">
              Observação <span className="font-normal text-muted-2">(opcional)</span>
            </Label>
            <Textarea id="despesa-observacao" rows={2} {...register('observacao')} />
            {erro('observacao')}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {editando ? 'Salvar' : 'Lançar despesa'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
