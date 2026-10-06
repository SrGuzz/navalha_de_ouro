import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { formatBRL } from '@/lib/format'
import { useDeleteServico, useServicos, useUpdateServico } from '@/features/catalogo/api'
import { ServicoDialog } from './ServicoDialog'
import type { Servico } from '@/types/domain'

export function ServicosPage() {
  const { data: servicos = [] } = useServicos()
  const atualizar = useUpdateServico()
  const excluir = useDeleteServico()
  const [dialogOpen, setDialogOpen] = useState(false)
  // null = criar; preenchido = editar aquele serviço.
  const [emEdicao, setEmEdicao] = useState<Servico | null>(null)
  const [aExcluir, setAExcluir] = useState<Servico | null>(null)

  function confirmarExclusao(servico: Servico) {
    // Se o serviço estiver em algum plano, o backend recusa e o handler global
    // mostra o motivo (quais planos) — nada é apagado.
    excluir.mutate(servico.id, { onSuccess: () => toast.success(`${servico.nome} excluído`) })
  }

  function abrirServico(servico: Servico | null) {
    setEmEdicao(servico)
    setDialogOpen(true)
  }

  function toggle(id: string, ativo: boolean, nome: string) {
    atualizar.mutate(
      { id, patch: { ativo: !ativo } },
      { onSuccess: () => toast.success(!ativo ? `${nome} ativado` : `${nome} desativado`) },
    )
  }

  return (
    <div>
      <PageHeader
        title="Serviços e combos"
        subtitle="Catálogo oferecido no agendamento online e no balcão"
        actions={<Button onClick={() => abrirServico(null)}>+ Novo serviço</Button>}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {servicos.map((s) => (
          <div
            key={s.id}
            className={`rounded-xl border p-4 transition-opacity ${
              s.tipo === 'combo' ? 'border-gold/40 bg-gold-soft' : 'border-border bg-surface-2'
            } ${s.ativo ? 'opacity-100' : 'opacity-45'}`}
          >
            <div className="mb-2.5 flex items-start justify-between">
              <span
                className={`rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide ${
                  s.tipo === 'combo' ? 'bg-gold-soft text-gold' : 'bg-surface-3 text-muted-foreground'
                }`}
              >
                {s.tipo === 'combo' ? 'COMBO' : 'SERVIÇO'}
              </span>
              {/* O estado vem escrito ao lado: um toggle sozinho não diz o que
                  liga — aqui é "aparece no catálogo e no agendamento". */}
              <label className="flex cursor-pointer items-center gap-1.5" title="Disponível para agendamento">
                <span className={`text-[11px] font-semibold ${s.ativo ? 'text-green-soft' : 'text-muted-2'}`}>
                  {s.ativo ? 'Ativo' : 'Inativo'}
                </span>
                <Switch
                  aria-label={`Ativar ${s.nome}`}
                  checked={s.ativo}
                  onCheckedChange={() => toggle(s.id, s.ativo, s.nome)}
                />
              </label>
            </div>
            <div className="mb-1 text-[15px] font-bold">{s.nome}</div>
            <div className="text-xs text-muted-foreground">
              {s.duracaoMin} min · comissão {s.comissaoPct}%
            </div>
            {s.cobrePorAssinatura && <div className="mt-1 text-[11px] text-gold">⭐ Incluído nos planos</div>}
            {s.contaFidelidade === false && <div className="mt-1 text-[11px] text-muted-foreground">Não conta selo de fidelidade</div>}

            {/* Botão dedicado em vez de card clicável: o card já contém o
                switch, e um botão dentro de outro é HTML inválido. */}
            <div className="mt-3 flex items-end justify-between">
              <span className="text-xl font-extrabold text-ink-gold">{formatBRL(s.preco)}</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setAExcluir(s)}
                  aria-label={`Excluir ${s.nome}`}
                  className="rounded-md border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-red hover:text-red-soft"
                >
                  Excluir
                </button>
                <button
                  type="button"
                  onClick={() => abrirServico(s)}
                  className="rounded-md border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-gold hover:text-gold"
                >
                  Editar
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <ServicoDialog open={dialogOpen} onOpenChange={setDialogOpen} servico={emEdicao} />

      <ConfirmDialog
        open={!!aExcluir}
        onOpenChange={(aberto) => {
          if (!aberto) setAExcluir(null)
        }}
        title={`Excluir "${aExcluir?.nome ?? ''}"?`}
        description="O serviço sai do catálogo, do agendamento e da escolha de planos. Agendamentos, comandas e relatórios antigos continuam mostrando o serviço normalmente. Se ele estiver em algum plano, remova-o do plano antes."
        confirmLabel="Excluir serviço"
        onConfirm={() => aExcluir && confirmarExclusao(aExcluir)}
      />
    </div>
  )
}
