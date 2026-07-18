import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { KpiCard } from '@/components/shared/KpiCard'
import { formatBRL } from '@/lib/format'
import { useBarbeiros } from '@/features/catalogo/api'
import { useSessionStore, ROLE_INFO } from '@/store/session-store'
import { comissoes } from './data'

export function EquipePage() {
  const perfil = useSessionStore((s) => s.perfil)
  const { data: barbeiros = [] } = useBarbeiros()
  const isBarbeiro = perfil === 'barbeiro'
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
            : `${barbeiros.length} barbeiros ativos · comissões do mês em aberto`
        }
        actions={!isBarbeiro && <Button>+ Novo barbeiro</Button>}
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
            <div key={b.id} className="rounded-xl border border-border bg-surface-2 p-4.5 text-center">
              <div
                className="mx-auto mb-2.5 flex size-14 items-center justify-center rounded-full border-2 bg-surface-3 text-base font-bold"
                style={{ borderColor: b.cor, color: b.cor }}
              >
                {b.iniciais}
              </div>
              <div className="text-[14.5px] font-bold">{b.nome}</div>
              <div className="mt-1 text-xs text-gold">★ {b.notaMedia}</div>
              <div className="mt-1.5 text-[11.5px] text-muted-foreground">{b.especialidades}</div>
              <div className="mt-2 border-t border-border pt-2 text-[11px] text-muted-2">{b.horario}</div>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="text-[13.5px] font-semibold">Comissões — julho (parcial)</div>
          <div className="flex items-center gap-2.5">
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
    </div>
  )
}
