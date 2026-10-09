import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { KpiCard } from '@/components/shared/KpiCard'
import { formatBRL } from '@/lib/format'
import { useBarbeiros, useBarbeirosTodos } from '@/features/catalogo/api'
import { useSessionStore, ROLE_INFO } from '@/store/session-store'
import { BarbeiroDialog } from './BarbeiroDialog'
import { FolgasSection } from './FolgasSection'
import { comissoes } from './data'
import type { Barbeiro } from '@/types/domain'

export function EquipePage() {
  const perfil = useSessionStore((s) => s.perfil)
  const isBarbeiro = perfil === 'barbeiro'

  // O barbeiro vê só a própria linha (lista de ativos); a gestão precisa
  // enxergar também os desligados para poder reativá-los.
  const { data: apenasAtivos = [] } = useBarbeiros()
  const { data: todos = [] } = useBarbeirosTodos()
  const barbeiros = isBarbeiro ? apenasAtivos : todos

  const [dialogOpen, setDialogOpen] = useState(false)
  const [emEdicao, setEmEdicao] = useState<Barbeiro | null>(null)

  function abrirBarbeiro(barbeiro: Barbeiro | null) {
    setEmEdicao(barbeiro)
    setDialogOpen(true)
  }

  const ativos = barbeiros.filter((b) => b.ativo)
  const meuBarbeiro = barbeiros.find((b) => b.nome === ROLE_INFO.barbeiro.nome)
  const minhaComissao = comissoes.find((c) => c.barbeiroId === meuBarbeiro?.id)
  const linhas = isBarbeiro ? comissoes.filter((c) => c.barbeiroId === meuBarbeiro?.id) : comissoes

  return (
    <div>
      <PageHeader
        title={isBarbeiro ? 'Minhas comissões' : 'Equipe'}
        subtitle={
          isBarbeiro
            ? `${ROLE_INFO.barbeiro.nome} · fechamento mensal todo dia 31`
            : `${ativos.length} barbeiros ativos · comissões do mês em aberto`
        }
        actions={!isBarbeiro && <Button onClick={() => abrirBarbeiro(null)}>+ Novo barbeiro</Button>}
      />

      {isBarbeiro && minhaComissao && (
        <div className="mb-3.5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <KpiCard label="Comissão acumulada no mês" value={formatBRL(minhaComissao.total)} valueTone="gold" />
          <KpiCard label="Atendimentos no mês" value={String(minhaComissao.atendimentos)} delta="↑ 8 vs. mês anterior" deltaTone="positive" />
          <KpiCard label="Avaliação média" value={`★ ${meuBarbeiro?.notaMedia}`} delta={`${meuBarbeiro?.avaliacoes} avaliações`} />
        </div>
      )}

      {!isBarbeiro && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {barbeiros.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => abrirBarbeiro(b)}
              title={`Editar ${b.nome}`}
              className={`group rounded-xl border border-border bg-surface-2 p-4.5 text-center hover:border-gold ${
                b.ativo ? '' : 'opacity-60'
              }`}
            >
              <div
                className="mx-auto mb-2.5 flex size-14 items-center justify-center rounded-full border-2 bg-surface-3 text-base font-bold"
                style={{ borderColor: b.cor, color: b.cor }}
              >
                {b.iniciais}
              </div>
              <div className="text-[14.5px] font-bold">{b.nome}</div>
              {b.ativo ? (
                <div className="mt-1 text-xs text-gold">★ {b.notaMedia}</div>
              ) : (
                <div className="mt-1 text-xs text-muted-2">Desligado</div>
              )}
              <div className="mt-1.5 text-[11.5px] text-muted-foreground">{b.especialidades}</div>
              <div className="mt-2 border-t border-border pt-2 text-[11px] text-muted-2">{b.horario}</div>
              <div className="mt-2 text-[11px] text-muted-2 group-hover:text-gold">Editar</div>
            </button>
          ))}
        </div>
      )}

      {!isBarbeiro && <FolgasSection barbeiros={todos} />}

      <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-4 py-3">
          <div className="text-[13.5px] font-semibold">Comissões — julho (parcial)</div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-md border border-border px-3 py-1.5 text-xs text-foreground/80">01/07 — 03/07 ▾</div>
            {!isBarbeiro && (
              <Button size="sm" onClick={() => toast.success('Período fechado — comissões marcadas a pagar')}>
                Fechar período
              </Button>
            )}
          </div>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-surface-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
              <th className="px-4 py-2.5 text-left">Barbeiro</th>
              <th className="px-4 py-2.5 text-left">Atend.</th>
              <th className="px-4 py-2.5 text-left">Avulso</th>
              <th className="px-4 py-2.5 text-left">Assinatura</th>
              <th className="px-4 py-2.5 text-left">% Com.</th>
              <th className="px-4 py-2.5 text-left">Total a pagar</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((c) => (
              <tr key={c.barbeiroId} className="border-b border-[#202020] last:border-0">
                <td className="px-4 py-3 font-semibold">{c.nome}</td>
                <td className="px-4 py-3 text-muted-foreground">{c.atendimentos}</td>
                <td className="px-4 py-3">{formatBRL(c.avulso)}</td>
                <td className="px-4 py-3 text-gold-text">{formatBRL(c.assinatura)}</td>
                <td className="px-4 py-3 text-muted-foreground">{c.percentual}%</td>
                <td className="px-4 py-3 font-bold text-gold">{formatBRL(c.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <BarbeiroDialog open={dialogOpen} onOpenChange={setDialogOpen} barbeiro={emEdicao} />
    </div>
  )
}
