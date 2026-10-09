import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useClientes } from '@/features/clientes/api'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { ApiError } from '@/lib/http'
import { formatDateLong } from '@/lib/format'
import { PERIODOS, useAtualizarListaEspera, useEntrarListaEspera, useListaEspera, type PeriodoEspera, type PedidoEspera } from './api'

const SELECT = 'w-full rounded-md border border-border bg-surface-3 px-2 py-1.5 text-[13px] outline-none focus:border-gold'

function erroDaApi(erro: unknown): string {
  if (erro instanceof ApiError) return (erro.errors && Object.values(erro.errors)[0]?.[0]) || erro.message
  return 'Não foi possível salvar. Tente novamente.'
}

function soDigitos(telefone: string | null): string {
  return (telefone ?? '').replace(/\D/g, '')
}

/** Lista de espera do dia na agenda da equipe: quem quer horário, contato e ações. */
export function ListaEsperaSheet({ data, open, onOpenChange }: { data: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: pedidos = [], isLoading } = useListaEspera(data, open)
  const atualizar = useAtualizarListaEspera()
  const [incluindo, setIncluindo] = useState(false)

  function marcar(pedido: PedidoEspera, status: 'atendido' | 'cancelado') {
    atualizar.mutate(
      { id: pedido.id, status },
      {
        onSuccess: () => toast.success(status === 'atendido' ? 'Marcado como atendido.' : 'Removido da lista.'),
        onError: (e) => toast.error(erroDaApi(e)),
      },
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Lista de espera</SheetTitle>
          <SheetDescription>{formatDateLong(new Date(`${data}T12:00:00`))}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-3 px-4 pb-6">
          <p className="text-[12px] text-muted-foreground">
            Quando um horário do dia é liberado, quem cabe nele recebe um e-mail. Quem agendar primeiro leva a vaga.
          </p>

          {incluindo ? (
            <IncluirNaLista data={data} onDone={() => setIncluindo(false)} />
          ) : (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setIncluindo(true)}>
              + Incluir cliente
            </Button>
          )}

          {isLoading ? (
            <div className="py-6 text-center text-sm text-muted-foreground">Carregando…</div>
          ) : pedidos.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">Ninguém na lista de espera deste dia.</div>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Pedidos da lista de espera">
              {pedidos.map((p, i) => (
                <li key={p.id} className="rounded-xl border border-border bg-surface-2 p-3 text-[12.5px]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold">
                        {i + 1}. {p.clienteNome ?? 'Cliente'}
                      </div>
                      <div className="text-muted-foreground">
                        {[p.servicoNome, p.barbeiroNome ?? 'Qualquer profissional', PERIODOS[p.periodo]].filter(Boolean).join(' · ')}
                      </div>
                      {p.observacao && <div className="mt-1 text-foreground/80">“{p.observacao}”</div>}
                    </div>
                    {p.status === 'avisado' && (
                      <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-[10.5px] font-semibold text-gold">Avisado</span>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {soDigitos(p.clienteTelefone) && (
                      <Button asChild variant="outline" size="sm">
                        <a href={`https://wa.me/55${soDigitos(p.clienteTelefone)}`} target="_blank" rel="noopener noreferrer">
                          WhatsApp
                        </a>
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="outline" disabled={atualizar.isPending} onClick={() => marcar(p, 'atendido')}>
                      Atendido
                    </Button>
                    <Button type="button" size="sm" variant="ghost" disabled={atualizar.isPending} onClick={() => marcar(p, 'cancelado')}>
                      Remover
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function IncluirNaLista({ data, onDone }: { data: string; onDone: () => void }) {
  const { data: clientes = [] } = useClientes()
  const { data: servicos = [] } = useServicos()
  const { data: barbeiros = [] } = useBarbeiros()
  const entrar = useEntrarListaEspera()
  const [clienteId, setClienteId] = useState('')
  const [servicoId, setServicoId] = useState('')
  const [barbeiroId, setBarbeiroId] = useState('')
  const [periodo, setPeriodo] = useState<PeriodoEspera>('qualquer')

  function salvar() {
    if (!clienteId) {
      toast.error('Escolha o cliente.')
      return
    }
    entrar.mutate(
      { clienteId, data, servicoId: servicoId || null, barbeiroId: barbeiroId || null, periodo },
      {
        onSuccess: () => {
          toast.success('Cliente incluído na lista de espera.')
          onDone()
        },
        onError: (e) => toast.error(erroDaApi(e)),
      },
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 p-3 text-[12px]">
      <div>
        <div className="mb-1 font-semibold">Cliente</div>
        <Combobox
          options={clientes.map((c) => ({ value: c.id, label: c.nome, keywords: c.telefone ?? undefined }))}
          value={clienteId}
          onChange={setClienteId}
          placeholder="Buscar por nome…"
          searchPlaceholder="Nome ou telefone…"
          emptyText="Nenhum cliente encontrado"
        />
      </div>
      <label>
        Serviço
        <select aria-label="Serviço" className={SELECT} value={servicoId} onChange={(e) => setServicoId(e.target.value)}>
          <option value="">Qualquer serviço</option>
          {servicos.filter((s) => s.ativo !== false).map((s) => (
            <option key={s.id} value={s.id}>
              {s.nome}
            </option>
          ))}
        </select>
      </label>
      <label>
        Profissional
        <select aria-label="Profissional" className={SELECT} value={barbeiroId} onChange={(e) => setBarbeiroId(e.target.value)}>
          <option value="">Qualquer profissional</option>
          {barbeiros.filter((b) => b.ativo).map((b) => (
            <option key={b.id} value={b.id}>
              {b.nome}
            </option>
          ))}
        </select>
      </label>
      <label>
        Período
        <select aria-label="Período" className={SELECT} value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoEspera)}>
          {(Object.keys(PERIODOS) as PeriodoEspera[]).map((p) => (
            <option key={p} value={p}>
              {PERIODOS[p]}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-1 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={entrar.isPending}>
          Cancelar
        </Button>
        <Button type="button" size="sm" onClick={salvar} disabled={entrar.isPending}>
          {entrar.isPending ? 'Salvando…' : 'Incluir'}
        </Button>
      </div>
    </div>
  )
}
