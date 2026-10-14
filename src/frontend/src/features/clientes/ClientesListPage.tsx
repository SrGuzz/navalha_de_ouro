import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { Search } from 'lucide-react'
import { PageHeader } from '@/components/shared/PageHeader'
import { contaComoAtendimento } from '@/components/shared/StatusPill'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatDateShort, initials } from '@/lib/format'
import { useClientes, useLimiteClientes } from './api'
import { AvisoLimiteClientes } from './AvisoLimiteClientes'
import { useAgendamentos } from '@/features/agenda/api'
import { usePlanos } from '@/features/catalogo/api'
import { NewClienteDialog } from './NewClienteDialog'
import { ImportarClientesDialog } from './ImportarClientesDialog'
import { useAuthStore } from '@/store/auth-store'
import type { Cliente } from '@/types/domain'
import { ConteudoDoAvatar } from '@/components/shared/FotoAvatar'

const columnHelper = createColumnHelper<Cliente>()

export function ClientesListPage() {
  const navigate = useNavigate()
  const { data: clientes = [] } = useClientes()
  const { data: limite } = useLimiteClientes()
  const lotado = !!limite && limite.limit !== null && limite.used >= limite.limit
  const { data: planos = [] } = usePlanos()
  // Data local: em UTC, depois das 21h "hoje" virava amanhã.
  const hoje = format(new Date(), 'yyyy-MM-dd')
  const { data: agendamentosHoje = [] } = useAgendamentos(hoje)
  const [busca, setBusca] = useState('')
  const [apenasAssinantes, setApenasAssinantes] = useState(false)
  const [apenasFaltas, setApenasFaltas] = useState(false)
  const [novoOpen, setNovoOpen] = useState(false)
  const [importarOpen, setImportarOpen] = useState(false)
  // Importação: os mesmos papéis que o backend libera (dono, gerente, recepção).
  const perfil = useAuthStore((s) => s.admin?.perfil)
  const podeImportar = perfil === 'dono' || perfil === 'gerente' || perfil === 'recepcao'

  const ultimoAtendimentoPorCliente = useMemo(() => {
    const map = new Map<string, string>()
    agendamentosHoje.forEach((a) => {
      if (!contaComoAtendimento(a.status)) return
      const h = Math.floor(a.inicioMin / 60)
      const m = String(a.inicioMin % 60).padStart(2, '0')
      map.set(a.clienteId, `Hoje, ${h}:${m}`)
    })
    return map
  }, [agendamentosHoje])

  function nomePlano(planoId?: string) {
    return planos.find((p) => p.id === planoId)?.nome
  }

  const linhas = useMemo(() => {
    return clientes.filter((c) => {
      if (apenasAssinantes && !c.planoId) return false
      if (apenasFaltas && c.faltas === 0) return false
      if (busca && !`${c.nome} ${c.telefone}`.toLowerCase().includes(busca.toLowerCase())) return false
      return true
    })
  }, [clientes, busca, apenasAssinantes, apenasFaltas])

  const columns = useMemo(
    () => [
      columnHelper.accessor('nome', {
        header: 'Cliente',
        cell: (info) => (
          <div className="flex items-center gap-2.5">
            <div className="flex size-7.5 flex-none items-center justify-center rounded-full bg-surface-3 text-[11px] font-bold text-gold">
              <ConteudoDoAvatar fotoUrl={info.row.original.fotoUrl}>{initials(info.getValue())}</ConteudoDoAvatar>
            </div>
            <span className="font-semibold">{info.getValue()}</span>
          </div>
        ),
      }),
      columnHelper.accessor('telefone', { header: 'WhatsApp', cell: (i) => <span className="whitespace-nowrap text-muted-foreground">{i.getValue()}</span> }),
      columnHelper.display({
        id: 'ultimo',
        header: 'Último atendimento',
        cell: (info) => (
          <span className="text-muted-foreground">
            {ultimoAtendimentoPorCliente.get(info.row.original.id) ?? formatDateShort(new Date(info.row.original.clienteDesde))}
          </span>
        ),
      }),
      columnHelper.accessor('faltas', {
        header: 'Faltas',
        cell: (info) => (
          <span className={cn('font-semibold', info.getValue() >= 2 ? 'text-red-soft' : info.getValue() === 1 ? 'text-amber' : 'text-muted-foreground')}>
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.display({
        id: 'plano',
        header: 'Plano',
        cell: (info) => {
          const nome = nomePlano(info.row.original.planoId)
          return nome ? (
            <span className="rounded-full bg-gold-soft px-2.5 py-1 text-[11px] font-semibold text-gold">⭐ {nome}</span>
          ) : (
            <span className="text-muted-2">—</span>
          )
        },
      }),
    ],
    [ultimoAtendimentoPorCliente, planos],
  )

  const table = useReactTable({ data: linhas, columns, getCoreRowModel: getCoreRowModel() })

  return (
    <div>
      <PageHeader
        title="Clientes"
        subtitle={`${clientes.length} clientes cadastrados · ${clientes.filter((c) => c.planoId).length} assinantes`}
        actions={
          <div className="flex flex-wrap gap-2">
            {podeImportar && (
              <Button variant="outline" onClick={() => setImportarOpen(true)} disabled={lotado}>
                Importar planilha
              </Button>
            )}
            <Button onClick={() => setNovoOpen(true)} disabled={lotado}>+ Novo cliente</Button>
          </div>
        }
      />
      <AvisoLimiteClientes uso={limite} />

      <div className="mb-3.5 flex flex-wrap gap-2.5">
        <div className="flex basis-full items-center gap-2 rounded-lg border border-border bg-surface-3 px-3 py-2 sm:max-w-80 sm:flex-1 sm:basis-auto">
          <Search className="size-3.5 text-muted-2" strokeWidth={2} />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou telefone…"
            className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-2"
          />
        </div>
        <button
          onClick={() => setApenasAssinantes((v) => !v)}
          className={cn(
            'rounded-lg border px-3.5 py-2 text-[12.5px]',
            apenasAssinantes ? 'border-gold text-gold' : 'border-border text-foreground/80 hover:border-gold',
          )}
        >
          Assinantes
        </button>
        <button
          onClick={() => setApenasFaltas((v) => !v)}
          className={cn(
            'rounded-lg border px-3.5 py-2 text-[12.5px]',
            apenasFaltas ? 'border-gold text-gold' : 'border-border text-foreground/80 hover:border-gold',
          )}
        >
          Com faltas
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
        <table className="w-full text-[13px]">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="bg-surface-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
                {hg.headers.map((h) => (
                  <th key={h.id} className="border-b border-border px-4 py-2.5 text-left">
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
                <th className="border-b border-border px-4 py-2.5" />
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                onClick={() => navigate(`/admin/clientes/${row.original.id}`)}
                className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-highlight-soft"
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-4 py-3">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
                <td className="px-4 py-3 text-right text-muted-2">→</td>
              </tr>
            ))}
            {linhas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                  Nenhum cliente encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <NewClienteDialog open={novoOpen} onOpenChange={setNovoOpen} />
      {podeImportar && <ImportarClientesDialog open={importarOpen} onOpenChange={setImportarOpen} />}
    </div>
  )
}
