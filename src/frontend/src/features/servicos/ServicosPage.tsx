import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { formatBRL } from '@/lib/format'
import { useServicos, useUpdateServico } from '@/features/catalogo/api'
import { NewServicoDialog } from './NewServicoDialog'

export function ServicosPage() {
  const { data: servicos = [] } = useServicos()
  const atualizar = useUpdateServico()
  const [novoOpen, setNovoOpen] = useState(false)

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
        actions={<Button onClick={() => setNovoOpen(true)}>+ Novo serviço</Button>}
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
              <Switch checked={s.ativo} onCheckedChange={() => toggle(s.id, s.ativo, s.nome)} />
            </div>
            <div className="mb-1 text-[15px] font-bold">{s.nome}</div>
            <div className="text-xs text-muted-foreground">
              {s.duracaoMin} min · comissão {s.comissaoPct}%
            </div>
            <div className="mt-3 text-xl font-extrabold text-ink-gold">{formatBRL(s.preco)}</div>
          </div>
        ))}
      </div>

      <NewServicoDialog open={novoOpen} onOpenChange={setNovoOpen} />
    </div>
  )
}
