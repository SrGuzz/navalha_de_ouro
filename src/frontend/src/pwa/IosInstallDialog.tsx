import { Compass, Share, SquarePlus, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const PASSOS = [
  { Icon: Compass, texto: 'Abra esta página no Safari.' },
  { Icon: Share, texto: 'Toque em Compartilhar.' },
  { Icon: SquarePlus, texto: 'Escolha "Adicionar à Tela de Início".' },
  { Icon: Smartphone, texto: 'Deixe "Abrir como Web App" ativado e toque em Adicionar.' },
]

/**
 * iPhone/iPad não têm prompt de instalação: a instalação é manual, pelo menu
 * Compartilhar do Safari. Aqui só explicamos o caminho — sem prometer um botão
 * que o iOS não oferece.
 */
export function IosInstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (aberto: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Instalar no iPhone ou iPad</DialogTitle>
          <DialogDescription>
            O iOS não mostra um botão de instalação automático. Leva menos de um minuto pelo Safari:
          </DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {PASSOS.map(({ Icon, texto }, i) => (
            <li key={texto} className="flex items-center gap-3 text-sm text-foreground">
              <span className="flex size-8 flex-none items-center justify-center rounded-lg border border-gold/40 bg-gold-soft text-gold">
                <Icon className="size-4" aria-hidden />
              </span>
              <span>
                <span className="sr-only">Passo {i + 1}: </span>
                {texto}
              </span>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">
          Depois disso o app abre direto da Tela de Início, em tela cheia, sempre neste endereço.
        </p>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Entendi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
