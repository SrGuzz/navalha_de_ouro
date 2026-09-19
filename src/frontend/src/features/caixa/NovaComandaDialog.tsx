import { useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Combobox } from '@/components/ui/combobox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { formatMinutesToTime } from '@/lib/format'
import { useAgendamentos } from '@/features/agenda/api'
import { useClientes } from '@/features/clientes/api'
import { useBarbeiros } from '@/features/catalogo/api'
import { useComandas, useCreateComanda } from './api'

export function NovaComandaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const hoje = format(new Date(), 'yyyy-MM-dd')
  const { data: agendamentos = [] } = useAgendamentos(hoje)
  const { data: comandas = [] } = useComandas()
  const { data: clientes = [] } = useClientes()
  const { data: barbeiros = [] } = useBarbeiros()
  const criar = useCreateComanda()

  const [modo, setModo] = useState<'agendamento' | 'avulsa'>('agendamento')
  const [agendamentoId, setAgendamentoId] = useState('')
  const [clienteId, setClienteId] = useState('')
  const [barbeiroId, setBarbeiroId] = useState('')

  useEffect(() => {
    if (open) {
      setModo('agendamento')
      setAgendamentoId('')
      setClienteId('')
      setBarbeiroId('')
    }
  }, [open])

  // Atendimentos de hoje que ainda não têm comanda aberta.
  const comComandaAberta = useMemo(
    () => new Set(comandas.filter((c) => c.status === 'aberta').map((c) => c.agendamentoId).filter(Boolean)),
    [comandas],
  )
  const atendimentos = agendamentos.filter(
    (a) => a.clienteId && !['cancelado', 'noshow'].includes(a.status) && !comComandaAberta.has(a.id),
  )

  function abrir() {
    if (modo === 'agendamento') {
      if (!agendamentoId) return
      criar.mutate(
        { agendamentoId },
        {
          onSuccess: () => {
            toast.success('Comanda aberta')
            onOpenChange(false)
          },
          onError: () => {},
        },
      )
      return
    }

    if (!clienteId) return
    criar.mutate(
      { clienteId, barbeiroId: barbeiroId || undefined },
      {
        onSuccess: () => {
          toast.success('Comanda aberta')
          onOpenChange(false)
        },
        onError: () => {},
      },
    )
  }

  const podeAbrir = modo === 'agendamento' ? !!agendamentoId : !!clienteId

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Nova comanda</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3.5">
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setModo('agendamento')}
              className={cn(
                'flex-1 rounded-lg border p-2.5 text-left text-[13px] font-semibold',
                modo === 'agendamento' ? 'border-[1.5px] border-gold bg-gold-soft text-ink-gold' : 'border-border',
              )}
            >
              De um agendamento
            </button>
            <button
              type="button"
              onClick={() => setModo('avulsa')}
              className={cn(
                'flex-1 rounded-lg border p-2.5 text-left text-[13px] font-semibold',
                modo === 'avulsa' ? 'border-[1.5px] border-gold bg-gold-soft text-ink-gold' : 'border-border',
              )}
            >
              Avulsa (walk-in)
            </button>
          </div>

          {modo === 'agendamento' ? (
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Atendimento de hoje</Label>
              <Select value={agendamentoId} onValueChange={setAgendamentoId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={atendimentos.length === 0 ? 'Nenhum atendimento disponível' : 'Selecione'} />
                </SelectTrigger>
                <SelectContent>
                  {atendimentos.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {formatMinutesToTime(a.inicioMin)} · {a.clienteNome} — {a.servicoNome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {atendimentos.length === 0 && (
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  Todos os atendimentos de hoje já têm comanda — use a opção avulsa.
                </p>
              )}
            </div>
          ) : (
            <>
              <div>
                <Label className="mb-1.5 text-xs font-semibold">Cliente</Label>
                <Combobox
                  options={clientes.map((c) => ({ value: c.id, label: c.nome, keywords: c.telefone ?? undefined }))}
                  value={clienteId}
                  onChange={setClienteId}
                  placeholder="Buscar por nome…"
                  searchPlaceholder="Nome ou telefone…"
                  emptyText="Nenhum cliente encontrado"
                />
              </div>
              <div>
                <Label className="mb-1.5 text-xs font-semibold">Barbeiro (opcional)</Label>
                <Select value={barbeiroId} onValueChange={setBarbeiroId}>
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
              </div>
            </>
          )}
        </div>

        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={abrir} disabled={!podeAbrir || criar.isPending}>
            Abrir comanda
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
