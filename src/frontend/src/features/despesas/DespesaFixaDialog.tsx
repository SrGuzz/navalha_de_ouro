import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAtualizarFixa, useCriarFixa, type DespesaFixa } from './api'
import { CATEGORIAS, FORMAS, lerValor, type CategoriaDespesa, type FormaDespesa } from './categorias'

const SEM_FORMA = 'nenhuma'

const schema = z.object({
  descricao: z.string().trim().min(2, 'Descreva a despesa'),
  categoria: z.string().min(1, 'Escolha a categoria'),
  valor: z.string().refine((v) => lerValor(v) > 0, 'Informe um valor maior que zero'),
  dia: z.coerce.number().int('Dia inválido').min(1, 'De 1 a 31').max(31, 'De 1 a 31'),
  forma: z.string(),
  ativa: z.boolean(),
  lancarNoMes: z.boolean(),
})

type Entrada = z.input<typeof schema>
type Saida = z.output<typeof schema>

export function DespesaFixaDialog({
  open,
  onOpenChange,
  fixa,
  mes,
  nomeMes,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** null = nova; preenchida = editar. */
  fixa: DespesaFixa | null
  /** Mês aberto na tela ("2026-10"), para lançar a nova fixa nele. */
  mes: string
  nomeMes: string
}) {
  const editando = !!fixa
  const criar = useCriarFixa()
  const atualizar = useAtualizarFixa()
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Entrada, unknown, Saida>({ resolver: zodResolver(schema) })

  useEffect(() => {
    if (!open) return
    reset(
      fixa
        ? { descricao: fixa.descricao, categoria: fixa.categoria, valor: fixa.valor.toFixed(2).replace('.', ','), dia: fixa.dia, forma: fixa.forma ?? SEM_FORMA, ativa: fixa.ativa, lancarNoMes: false }
        : { descricao: '', categoria: '', valor: '', dia: 10, forma: SEM_FORMA, ativa: true, lancarNoMes: true },
    )
  }, [open, fixa, reset])

  function salvar(v: Saida) {
    const payload = {
      descricao: v.descricao,
      categoria: v.categoria as CategoriaDespesa,
      valor: lerValor(v.valor),
      dia: v.dia,
      forma: v.forma === SEM_FORMA ? null : (v.forma as FormaDespesa),
    }
    const fim = {
      onSuccess: () => {
        toast.success(editando ? 'Despesa fixa atualizada' : v.lancarNoMes ? `Despesa fixa criada e lançada em ${nomeMes}` : 'Despesa fixa criada')
        onOpenChange(false)
      },
      onError: () => {},
    }
    if (fixa) atualizar.mutate({ id: fixa.id, patch: { ...payload, ativa: v.ativa } }, fim)
    else criar.mutate({ ...payload, lancarNoMes: v.lancarNoMes ? mes : null }, fim)
  }

  const erro = (campo: keyof Entrada) => errors[campo] && <p className="mt-1 text-xs text-red-soft">{errors[campo]?.message}</p>

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{editando ? 'Editar despesa fixa' : 'Nova despesa fixa'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(salvar)} className="flex flex-col gap-3.5">
          <p className="-mt-1 text-[12.5px] text-muted-foreground">Uma conta que se repete todo mês, como aluguel ou internet. Ela entra no mês quando você lança.</p>
          <div>
            <Label htmlFor="fixa-descricao" className="mb-1.5 text-xs font-semibold">
              Descrição
            </Label>
            <Input id="fixa-descricao" placeholder="Ex.: Aluguel" {...register('descricao')} />
            {erro('descricao')}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="fixa-categoria" className="mb-1.5 text-xs font-semibold">
                Categoria
              </Label>
              <Controller
                control={control}
                name="categoria"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="fixa-categoria" className="w-full">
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
              <Label htmlFor="fixa-valor" className="mb-1.5 text-xs font-semibold">
                Valor (R$)
              </Label>
              <Input id="fixa-valor" inputMode="decimal" placeholder="0,00" {...register('valor')} />
              {erro('valor')}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="fixa-dia" className="mb-1.5 text-xs font-semibold">
                Vence todo dia
              </Label>
              <Input id="fixa-dia" type="number" min={1} max={31} {...register('dia')} />
              {erro('dia')}
            </div>
            <div>
              <Label htmlFor="fixa-forma" className="mb-1.5 text-xs font-semibold">
                Forma de pagamento
              </Label>
              <Controller
                control={control}
                name="forma"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="fixa-forma" className="w-full">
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
          {editando ? (
            <Controller
              control={control}
              name="ativa"
              render={({ field }) => (
                <label htmlFor="fixa-ativa" className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">Ativa</span>
                    <span id="fixa-ativa-ajuda" className="block text-[11.5px] text-muted-2">Pausada, ela não aparece para lançar. O que já foi lançado continua.</span>
                  </span>
                  <Switch id="fixa-ativa" aria-label="Ativa" aria-describedby="fixa-ativa-ajuda" checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          ) : (
            <Controller
              control={control}
              name="lancarNoMes"
              render={({ field }) => (
                <label htmlFor="fixa-lancar" className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                  <span className="block text-[13px] font-semibold text-ink">Lançar também em {nomeMes}</span>
                  <Switch id="fixa-lancar" checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          )}
          {editando && <p className="text-[11.5px] text-muted-2">Mudar o valor vale para os próximos lançamentos. Os meses já lançados não mudam.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending || atualizar.isPending}>
              {editando ? 'Salvar' : 'Criar despesa fixa'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
