import { useEffect } from 'react'
import { useBarbearia } from '@/features/configuracoes/api'
import { fidelidadeDa } from '@/lib/fidelidade'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCreateServico, useUpdateServico } from '@/features/catalogo/api'
import type { Servico } from '@/types/domain'

const schema = z.object({
  nome: z.string().trim().min(2, 'Informe o nome do serviço'),
  duracaoMin: z.coerce.number().int('Use minutos inteiros').min(5, 'Duração mínima de 5 min').max(480, 'Duração máxima de 8h'),
  preco: z.coerce.number().min(0, 'Preço não pode ser negativo').max(100000, 'Preço fora da faixa'),
  comissaoPct: z.coerce.number().int('Use um percentual inteiro').min(0, 'Mínimo 0%').max(100, 'Máximo 100%'),
  tipo: z.enum(['servico', 'combo']),
  cobrePorAssinatura: z.boolean(),
  contaFidelidade: z.boolean(),
})

type FormInput = z.input<typeof schema>
type FormOutput = z.output<typeof schema>

const PADRAO: FormInput = {
  nome: '',
  duracaoMin: 30,
  preco: 0,
  comissaoPct: 40,
  tipo: 'servico',
  cobrePorAssinatura: false,
  contaFidelidade: true,
}

export function ServicoDialog({
  open,
  onOpenChange,
  servico,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** null = criar; preenchido = editar. */
  servico: Servico | null
}) {
  const editando = !!servico
  const fidelidade = fidelidadeDa(useBarbearia().data)
  const criar = useCreateServico()
  const atualizar = useUpdateServico()

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(schema), defaultValues: PADRAO })

  // Reabrir em outro serviço precisa recarregar o formulário.
  useEffect(() => {
    if (!open) return
    reset(
      servico
        ? {
            nome: servico.nome,
            duracaoMin: servico.duracaoMin,
            preco: servico.preco,
            comissaoPct: servico.comissaoPct,
            tipo: servico.tipo,
            cobrePorAssinatura: servico.cobrePorAssinatura,
            contaFidelidade: servico.contaFidelidade ?? true,
          }
        : PADRAO,
    )
  }, [open, servico, reset])

  function onSubmit(values: FormOutput) {
    const aoConcluir = {
      onSuccess: () => {
        toast.success(editando ? `${values.nome} atualizado` : `${values.nome} adicionado ao catálogo`)
        onOpenChange(false)
      },
      // O handler global de mutação já mostra a mensagem do backend; aqui só
      // mantemos o diálogo aberto para corrigir sem redigitar tudo.
      onError: () => {},
    }

    // `ativo` fica de fora: quem controla é o switch do card, para não haver
    // dois lugares mandando na mesma coisa.
    if (editando && servico) atualizar.mutate({ id: servico.id, patch: values }, aoConcluir)
    else criar.mutate({ ...values, ativo: true }, aoConcluir)
  }

  const salvando = criar.isPending || atualizar.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-105">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{editando ? 'Editar serviço' : 'Novo serviço'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label htmlFor="servico-nome" className="mb-1.5 text-xs font-semibold">
              Nome
            </Label>
            <Input id="servico-nome" {...register('nome')} />
            {errors.nome && <p className="mt-1 text-xs text-red-soft">{errors.nome.message}</p>}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="servico-duracao" className="mb-1.5 text-xs font-semibold">
                Duração (min)
              </Label>
              <Input id="servico-duracao" type="number" {...register('duracaoMin')} />
              {errors.duracaoMin && <p className="mt-1 text-xs text-red-soft">{errors.duracaoMin.message}</p>}
            </div>
            <div>
              <Label htmlFor="servico-preco" className="mb-1.5 text-xs font-semibold">
                Preço (R$)
              </Label>
              <Input id="servico-preco" type="number" step="0.01" {...register('preco')} />
              {errors.preco && <p className="mt-1 text-xs text-red-soft">{errors.preco.message}</p>}
            </div>
            <div>
              <Label htmlFor="servico-comissao" className="mb-1.5 text-xs font-semibold">
                Comissão %
              </Label>
              <Input id="servico-comissao" type="number" {...register('comissaoPct')} />
              {errors.comissaoPct && <p className="mt-1 text-xs text-red-soft">{errors.comissaoPct.message}</p>}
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

          <div className="flex items-center justify-between rounded-lg border border-border bg-surface-3 p-3">
            <div>
              <div className="text-[13px] font-semibold">Incluído nos planos</div>
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                Assinantes não pagam por este serviço.
              </div>
            </div>
            <Controller
              control={control}
              name="cobrePorAssinatura"
              render={({ field }) => (
                <Switch
                  aria-label="Incluído nos planos de assinatura"
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              )}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border bg-surface-3 p-3">
            <div>
              <div className="text-[13px] font-semibold">Conta selo de fidelidade</div>
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                {fidelidade.ativa
                  ? 'Concluir este serviço credita 1 selo no cartão do cliente.'
                  : 'O cartão fidelidade está desligado em Configurações → Fidelidade.'}
              </div>
            </div>
            <Controller
              control={control}
              name="contaFidelidade"
              render={({ field }) => (
                <Switch aria-label="Conta selo de fidelidade" checked={field.value} onCheckedChange={field.onChange} />
              )}
            />
          </div>

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {editando ? 'Salvar alterações' : 'Adicionar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
