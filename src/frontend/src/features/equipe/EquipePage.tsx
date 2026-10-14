import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { KpiCard } from '@/components/shared/KpiCard'
import { formatBRL, formatNota } from '@/lib/format'
import { useBarbeiros, useBarbeirosTodos } from '@/features/catalogo/api'
import { useSessionStore } from '@/store/session-store'
import { useAuthStore } from '@/store/auth-store'
import { QueryError } from '@/components/shared/QueryError'
import { BarbeiroDialog } from './BarbeiroDialog'
import { FolgasSection } from './FolgasSection'
import { useComissoes } from './comissoes-api'
import type { Barbeiro } from '@/types/domain'
import { ConteudoDoAvatar } from '@/components/shared/FotoAvatar'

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
  // O barbeiro logado é o profissional vinculado ao login (antes: nome fixo da demo).
  const meuBarbeiroId = useAuthStore((s) => s.admin?.barbeiroId)
  const meuBarbeiro = barbeiros.find((b) => b.id === meuBarbeiroId)
  // Comissões do mês até hoje, calculadas no servidor (o barbeiro recebe só a dele).
  const { data: comissoes, isLoading: carregandoComissoes, isError: erroComissoes, error, refetch } = useComissoes()
  const linhas = comissoes?.barbeiros ?? []
  const minhaComissao = isBarbeiro ? linhas[0] : undefined
  const periodo = comissoes
    ? `${format(parseISO(comissoes.periodo.de), 'dd/MM')} — ${format(parseISO(comissoes.periodo.ate), 'dd/MM')}`
    : ''
  const mes = comissoes ? format(parseISO(comissoes.periodo.ate), 'MMMM', { locale: ptBR }) : ''

  return (
    <div>
      <PageHeader
        title={isBarbeiro ? 'Minhas comissões' : 'Equipe'}
        subtitle={
          isBarbeiro
            ? `${meuBarbeiro?.nome ?? 'Seu perfil'} · comissões do mês até hoje`
            : `${ativos.length} barbeiro(s) ativo(s) · comissões do mês até hoje`
        }
        actions={!isBarbeiro && <Button onClick={() => abrirBarbeiro(null)}>+ Novo barbeiro</Button>}
      />

      {isBarbeiro && !meuBarbeiroId && (
        <div role="status" className="mb-3.5 rounded-xl border border-gold/40 bg-gold/5 p-3.5 text-[13px]">
          Seu login ainda não está ligado a um profissional da equipe. Peça ao dono para editar seu cadastro em Equipe.
        </div>
      )}

      {isBarbeiro && minhaComissao && (
        <div className="mb-3.5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <KpiCard label="Comissão acumulada no mês" value={formatBRL(minhaComissao.total)} valueTone="gold" />
          <KpiCard label="Atendimentos concluídos no mês" value={String(minhaComissao.atendimentos)} />
          <KpiCard
            label="Avaliação média"
            value={meuBarbeiro ? `★ ${formatNota(meuBarbeiro.notaMedia)}` : '—'}
            delta={meuBarbeiro ? `${meuBarbeiro.avaliacoes} avaliação(ões)` : undefined}
          />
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
                <ConteudoDoAvatar fotoUrl={b.fotoUrl}>{b.iniciais}</ConteudoDoAvatar>
              </div>
              <div className="text-[14.5px] font-bold">{b.nome}</div>
              {b.ativo ? (
                <div className="mt-1 text-xs text-gold">★ {formatNota(b.notaMedia)}</div>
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
          <div className="text-[13.5px] font-semibold">Comissões{mes ? ` — ${mes} (até hoje)` : ''}</div>
          {periodo && <div className="rounded-md border border-border px-3 py-1.5 text-xs text-foreground/80">{periodo}</div>}
        </div>
        {erroComissoes && (
          <div className="p-4">
            <QueryError error={error} onRetry={() => refetch()} />
          </div>
        )}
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
            {!carregandoComissoes && !erroComissoes && linhas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                  Nenhum profissional com comissão no período.
                </td>
              </tr>
            )}
            {linhas.map((c) => (
              <tr key={c.barbeiroId} className="border-b border-border/60 last:border-0">
                <td className="px-4 py-3 font-semibold">{c.nome}</td>
                <td className="px-4 py-3 text-muted-foreground">{c.atendimentos}</td>
                <td className="px-4 py-3">{formatBRL(c.avulso)}</td>
                <td className="px-4 py-3 text-gold-text">{formatBRL(c.assinatura)}</td>
                <td className="px-4 py-3 text-muted-foreground">{String(c.percentual).replace('.', ',')}%</td>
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
