import { useEffect, useState } from 'react'
import { Bell, BellOff, BellRing } from 'lucide-react'
import { toast } from 'sonner'
import { mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { IosInstallDialog } from './IosInstallDialog'
import { ativarPush, desativarPush, estadoDoPush, type EstadoPush } from './push'

type Variante = 'menu' | 'linha'
type Publico = 'equipe' | 'cliente'

const DESCRICAO: Record<Publico, string> = {
  equipe: 'Aviso de horário novo, cancelado ou remarcado na sua agenda.',
  cliente: 'Lembrete do horário e avisos da barbearia neste celular.',
}

/**
 * Liga e desliga as notificações do app neste aparelho. Some quando o
 * navegador não oferece (ou o servidor ainda não tem as chaves). No iPhone
 * fora do app instalado, leva às instruções de instalação.
 */
export function NotificacoesButton({
  variante = 'linha',
  publico,
  compacto = false,
  className,
}: {
  variante?: Variante
  publico: Publico
  /** Só o ícone (menu lateral recolhido). */
  compacto?: boolean
  className?: string
}) {
  const [estado, setEstado] = useState<EstadoPush>('indisponivel')
  const [ocupado, setOcupado] = useState(false)
  const [instrucoesIos, setInstrucoesIos] = useState(false)

  useEffect(() => {
    let vivo = true
    estadoDoPush()
      .then((e) => vivo && setEstado(e))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [])

  if (estado === 'indisponivel') return null

  const ativo = estado === 'ativo'
  const rotulo = ativo ? 'Notificações ativadas' : estado === 'bloqueado' ? 'Notificações bloqueadas' : 'Ativar notificações'
  const apoio = ativo
    ? 'Toque para desativar neste aparelho.'
    : estado === 'bloqueado'
      ? 'Libere nas configurações do navegador.'
      : estado === 'instalar-ios'
        ? 'No iPhone, instale o app para receber.'
        : DESCRICAO[publico]

  async function aoClicar() {
    if (ocupado) return
    if (estado === 'instalar-ios') {
      setInstrucoesIos(true)
      return
    }
    if (estado === 'bloqueado') {
      toast.info('As notificações foram bloqueadas neste aparelho. Libere nas configurações do site, no navegador, e tente de novo.')
      return
    }
    setOcupado(true)
    try {
      const novo = ativo ? await desativarPush() : await ativarPush()
      setEstado(novo)
      if (novo === 'ativo') toast.success('Notificações ativadas neste aparelho.')
      else if (novo === 'bloqueado') toast.error('As notificações foram bloqueadas. Libere nas configurações do navegador para receber.')
      else if (ativo && novo === 'inativo') toast.success('Notificações desativadas neste aparelho.')
    } catch (e) {
      toast.error(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const Icone = ativo ? BellRing : estado === 'bloqueado' ? BellOff : Bell
  const estilos: Record<Variante, string> = {
    menu: 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-[13.5px] text-foreground/80 transition-colors hover:bg-highlight-soft disabled:opacity-60',
    linha: 'flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3.5 text-left hover:border-gold disabled:opacity-60',
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void aoClicar()}
        disabled={ocupado}
        aria-pressed={estado === 'ativo' || estado === 'inativo' ? ativo : undefined}
        aria-label={compacto ? rotulo : undefined}
        title={compacto ? rotulo : undefined}
        className={cn(estilos[variante], className)}
      >
        <Icone className={cn('size-4 flex-none', ativo || variante === 'linha' ? 'text-gold' : '')} strokeWidth={1.8} aria-hidden />
        {!compacto && (
          <span className="min-w-0">
            <span className={cn('block', variante === 'linha' ? 'text-sm font-semibold text-ink' : '')}>{rotulo}</span>
            {variante === 'linha' && <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">{apoio}</span>}
          </span>
        )}
      </button>
      <IosInstallDialog open={instrucoesIos} onOpenChange={setInstrucoesIos} />
    </>
  )
}
