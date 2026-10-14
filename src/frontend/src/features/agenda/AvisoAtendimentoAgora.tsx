import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { Scissors } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatarMinutos } from '@/lib/expediente'
import { useAuthStore } from '@/store/auth-store'
import { useAgendamentos } from './api'
import { atendimentoAgora } from './atendimentoAgora'

const CHAVE = 'navalha-aviso-atendimento'

function minutosAgora(): number {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

function jaAvisado(id: string): boolean {
  try {
    return sessionStorage.getItem(`${CHAVE}:${id}`) === '1'
  } catch {
    return false
  }
}

function marcarAvisado(id: string): void {
  try {
    sessionStorage.setItem(`${CHAVE}:${id}`, '1')
  } catch {
    // sem armazenamento: o aviso pode voltar ao reabrir o app
  }
}

/**
 * Ao abrir o painel (ou voltar para ele), o profissional vê um aviso quando
 * tem um atendimento naquele momento. Cada atendimento avisa uma vez por
 * sessão do app. Só para quem está ligado a um profissional (users.barbeiro_id).
 */
export function AvisoAtendimentoAgora() {
  const navigate = useNavigate()
  const barbeiroId = useAuthStore((s) => s.admin?.barbeiroId) ?? null
  const hoje = format(new Date(), 'yyyy-MM-dd')
  const { data: agendamentos = [] } = useAgendamentos(hoje, !!barbeiroId)
  const [agoraMin, setAgoraMin] = useState(minutosAgora)
  const [fechado, setFechado] = useState<string | null>(null)

  // Recalcula ao voltar para o app e de minuto em minuto.
  useEffect(() => {
    const atualizar = () => {
      if (document.visibilityState === 'visible') setAgoraMin(minutosAgora())
    }
    document.addEventListener('visibilitychange', atualizar)
    const id = window.setInterval(atualizar, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', atualizar)
      window.clearInterval(id)
    }
  }, [])

  const atual = useMemo(() => (barbeiroId ? atendimentoAgora(agendamentos, barbeiroId, agoraMin) : null), [agendamentos, barbeiroId, agoraMin])
  const aberto = !!atual && fechado !== atual.id && !jaAvisado(atual.id)

  useEffect(() => {
    if (aberto && atual) marcarAvisado(atual.id)
  }, [aberto, atual])

  if (!atual) return null

  const faltam = atual.inicioMin - agoraMin
  const titulo = faltam > 0 ? `Seu próximo atendimento começa em ${faltam} min` : 'Você tem um atendimento agora'

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && setFechado(atual.id)}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Scissors className="size-4 text-gold" aria-hidden />
            {titulo}
          </DialogTitle>
          <DialogDescription>
            {formatarMinutos(atual.inicioMin)} às {formatarMinutos(atual.inicioMin + atual.duracaoMin)}
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-border bg-surface-2 p-3.5">
          <div className="text-[15px] font-semibold text-ink">{atual.clienteNome || 'Cliente sem cadastro'}</div>
          <div className="mt-0.5 text-[13px] text-muted-foreground">{atual.servicoNome}</div>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setFechado(atual.id)}>
            Fechar
          </Button>
          <Button
            onClick={() => {
              setFechado(atual.id)
              navigate(`/admin/agenda?data=${hoje}&agendamento=${atual.id}`)
            }}
          >
            Ver na agenda
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
