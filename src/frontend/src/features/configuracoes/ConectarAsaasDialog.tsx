import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { mensagemErro } from '@/lib/http'
import { useConnectPaymentAccount } from './api'

/**
 * O dono cola a chave de API da própria conta Asaas. O servidor valida a chave
 * e cadastra o aviso automático de pagamento antes de ativar a conta; a chave
 * nunca volta para a tela.
 */
export function ConectarAsaasDialog({
  open,
  onOpenChange,
  ambiente,
  trocar,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  ambiente: 'sandbox' | 'production'
  trocar: boolean
}) {
  const conectar = useConnectPaymentAccount()
  const [chave, setChave] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const sandbox = ambiente !== 'production'

  useEffect(() => {
    if (open) {
      setChave('')
      setErro(null)
    }
  }, [open])

  function confirmar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    conectar.mutate(chave.trim(), {
      onSuccess: () => {
        toast.success('Conta Asaas conectada')
        onOpenChange(false)
      },
      onError: (err) => setErro(mensagemErro(err)),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{trocar ? 'Trocar conta Asaas' : 'Conectar conta Asaas'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={confirmar} className="flex flex-col gap-3.5">
          <ol className="list-decimal space-y-1 pl-4 text-[12.5px] leading-relaxed text-muted-foreground">
            <li>
              Entre na sua conta em{' '}
              <a
                href={sandbox ? 'https://sandbox.asaas.com' : 'https://www.asaas.com'}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-ink-gold underline underline-offset-2"
              >
                {sandbox ? 'sandbox.asaas.com' : 'asaas.com'}
              </a>
              {sandbox && ' (ambiente de testes)'}.
            </li>
            <li>
              Abra <b className="text-foreground">Integrações › Chaves de API</b> e gere uma chave.
            </li>
            <li>Copie a chave inteira e cole abaixo.</li>
          </ol>
          <div>
            <Label htmlFor="asaas-chave" className="mb-1.5 text-xs font-semibold">
              Chave de API do Asaas
            </Label>
            <PasswordInput
              id="asaas-chave"
              value={chave}
              onChange={(e) => setChave(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="$aact_..."
              aria-invalid={!!erro}
              aria-describedby={erro ? 'asaas-chave-erro' : 'asaas-chave-ajuda'}
            />
            {erro ? (
              <p id="asaas-chave-erro" role="alert" className="mt-1.5 text-[11.5px] leading-relaxed text-red-soft">
                {erro}
              </p>
            ) : (
              <p id="asaas-chave-ajuda" className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                Os pagamentos dos clientes caem direto na sua conta. Também cadastramos nela o aviso automático que
                confirma cada pagamento.
              </p>
            )}
          </div>
          {trocar && (
            <p className="text-[11.5px] leading-relaxed text-muted-2">
              Os pagamentos já feitos continuam ligados à conta anterior (estornos incluídos).
            </p>
          )}
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!chave.trim() || conectar.isPending}>
              {conectar.isPending ? 'Conectando…' : 'Conectar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
