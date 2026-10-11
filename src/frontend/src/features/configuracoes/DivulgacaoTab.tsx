import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Camera, Copy, Download, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useBarbearia } from './api'
import { linkDeCompartilhamento, mensagemDeDivulgacao } from './divulgacao'

/** Endereço público da barbearia (o painel roda no mesmo endereço). */
function linkDaBarbearia(): string {
  return typeof window === 'undefined' ? '' : `${window.location.origin}/`
}

/** Nome de arquivo seguro para o PNG do QR Code. */
function nomeArquivo(nome: string): string {
  const base = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
  return `qrcode-${base || 'barbearia'}.png`
}

/**
 * Divulgação do agendamento online: o link do site da barbearia, o QR Code
 * para balcão, cartão e espelho, e como colocar o link no Instagram e no
 * WhatsApp. O QR é gerado no navegador (nenhum serviço externo).
 */
export function DivulgacaoTab() {
  const { data: barbearia } = useBarbearia()
  const link = linkDaBarbearia()
  const nome = barbearia?.nome ?? 'sua barbearia'
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    // Preto no branco e margem padrão: o contraste que as câmeras leem melhor.
    QRCode.toDataURL(link, { width: 1024, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } })
      .then((url) => ativo && setQr(url))
      .catch(() => ativo && setQr(null))
    return () => {
      ativo = false
    }
  }, [link])

  async function copiar(texto = link, aviso = 'Link copiado.') {
    try {
      await navigator.clipboard.writeText(texto)
      toast.success(aviso)
    } catch {
      toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.')
    }
  }

  const mensagemWhats = mensagemDeDivulgacao({
    nome,
    link,
    whatsappAtivo: barbearia?.regras?.whatsappAtivo,
    vendePlanos: barbearia?.regras?.vendePlanos,
    endereco: barbearia?.endereco,
  })

  return (
    <div className="space-y-4">
      {barbearia && barbearia.pronto === false && (
        <div role="status" className="rounded-xl border border-gold/40 bg-gold/5 p-3.5 text-[13px]">
          Seu site ainda aparece como "em preparação". Cadastre serviços, profissionais e os horários de funcionamento antes
          de divulgar o link.
        </div>
      )}

      <section className="rounded-xl border border-border bg-surface-1 p-4">
        <div className="text-[13.5px] font-semibold">Link de agendamento</div>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          Seus clientes veem os serviços, escolhem o profissional e agendam sozinhos por este endereço.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-surface-3 px-3 py-2 text-[13px]">{link}</code>
          <Button type="button" variant="outline" onClick={() => void copiar()}>
            <Copy className="size-4" />
            Copiar link
          </Button>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-[minmax(0,260px)_1fr]">
        <section className="rounded-xl border border-border bg-surface-1 p-4 text-center">
          <div className="text-[13.5px] font-semibold">QR Code</div>
          <p className="mt-0.5 text-[12px] text-muted-foreground">Para o balcão, o espelho e o cartão de visita.</p>
          <div className="mx-auto mt-3 aspect-square w-full max-w-52 overflow-hidden rounded-lg bg-white p-2">
            {qr ? <img src={qr} alt={`QR Code do agendamento da ${nome}`} className="size-full" /> : null}
          </div>
          <Button asChild className="mt-3 w-full" disabled={!qr}>
            <a href={qr ?? undefined} download={nomeArquivo(nome)} aria-disabled={!qr}>
              <Download className="size-4" />
              Baixar QR Code
            </a>
          </Button>
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-surface-1 p-4">
          <div className="flex items-start gap-3">
            <Camera className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold">Instagram</div>
              <ol className="mt-1 list-decimal space-y-1 pl-4 text-[12.5px] text-muted-foreground">
                <li>Copie o link de agendamento acima.</li>
                <li>No Instagram, abra Editar perfil e cole o link no campo de links da bio.</li>
                <li>Em perfil comercial, use também os botões de ação do perfil para um botão de agendar com o mesmo link.</li>
                <li>Nos stories, use a figurinha de link com o mesmo endereço.</li>
              </ol>
            </div>
          </div>

          <div className="flex items-start gap-3 border-t border-border pt-3">
            <MessageCircle className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold">WhatsApp</div>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                Envie para seus clientes ou deixe na mensagem de saudação do WhatsApp Business.
              </p>
              <p
                aria-label="Prévia da mensagem"
                className="mt-2 rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-line text-foreground/85"
              >
                {mensagemWhats.replace(/\*/g, '')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <a href={linkDeCompartilhamento(mensagemWhats)} target="_blank" rel="noopener noreferrer">
                    Compartilhar no WhatsApp
                  </a>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => void copiar(mensagemWhats, 'Mensagem copiada.')}>
                  <Copy className="size-3.5" aria-hidden /> Copiar mensagem
                </Button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
