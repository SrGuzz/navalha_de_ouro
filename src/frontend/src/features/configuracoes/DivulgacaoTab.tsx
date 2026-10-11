import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Camera, Copy, Download, Link2, MessageCircle, QrCode, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useBarbearia } from './api'
import { linkDeCompartilhamento, mensagemDeDivulgacao } from './divulgacao'
import { LayoutConfig, NotaConfig, ResumoConfig, SecaoConfig } from './ui'

const PASSOS_INSTAGRAM = [
  'Copie o link de agendamento acima.',
  'No Instagram, abra Editar perfil e cole o link no campo de links da bio.',
  'Em perfil comercial, use também os botões de ação do perfil para um botão de agendar com o mesmo link.',
  'Nos stories, use a figurinha de link com o mesmo endereço.',
]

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

      <LayoutConfig
        resumo={
          <>
            <ResumoConfig icone={QrCode} titulo="QR Code" descricao="Para o balcão, o espelho e o cartão de visita.">
              {/* Preto no branco mesmo no tema claro/escuro: é o que as câmeras leem. */}
              <div className="mx-auto aspect-square w-full max-w-56 overflow-hidden rounded-xl border border-border bg-white p-2.5">
                {qr ? <img src={qr} alt={`QR Code do agendamento da ${nome}`} className="size-full" /> : null}
              </div>
              <Button asChild className="mt-3 w-full" disabled={!qr}>
                <a href={qr ?? undefined} download={nomeArquivo(nome)} aria-disabled={!qr}>
                  <Download className="size-4" />
                  Baixar QR Code
                </a>
              </Button>
            </ResumoConfig>
            <NotaConfig tom="importante" titulo="Dica">
              Imprima o QR Code com pelo menos 3 cm de lado e deixe à vista: o cliente aponta a câmera e já cai na página de
              agendamento.
            </NotaConfig>
          </>
        }
      >
        <SecaoConfig
          id="divulgacao-link"
          icone={Link2}
          titulo="Link de agendamento"
          descricao="Seus clientes veem os serviços, escolhem o profissional e agendam sozinhos por este endereço."
        >
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-[13px]">{link}</code>
            <Button type="button" variant="outline" onClick={() => void copiar()}>
              <Copy className="size-4" />
              Copiar link
            </Button>
          </div>
        </SecaoConfig>

        <SecaoConfig id="divulgacao-instagram" icone={Camera} titulo="Instagram" descricao="Coloque o link onde o cliente procura: na bio e nos stories.">
          <ol className="space-y-2.5">
            {PASSOS_INSTAGRAM.map((passo, i) => (
              <li key={i} className="flex items-start gap-3 text-[12.5px]">
                <span aria-hidden className="flex size-6 flex-none items-center justify-center rounded-full bg-gold/12 text-[11.5px] font-bold text-gold">
                  {i + 1}
                </span>
                <span className="pt-0.5 leading-snug text-muted-foreground">{passo}</span>
              </li>
            ))}
          </ol>
        </SecaoConfig>

        <SecaoConfig
          id="divulgacao-whatsapp"
          icone={MessageCircle}
          tomIcone="verde"
          titulo="WhatsApp"
          descricao="Envie para seus clientes ou deixe na mensagem de saudação do WhatsApp Business."
        >
          <p
            aria-label="Prévia da mensagem"
            className="rounded-xl border border-border bg-surface-3 px-3.5 py-3 text-[12.5px] leading-relaxed whitespace-pre-line text-foreground/85"
          >
            {mensagemWhats.replace(/\*/g, '')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild size="sm">
              <a href={linkDeCompartilhamento(mensagemWhats)} target="_blank" rel="noopener noreferrer">
                <Send className="size-3.5" aria-hidden /> Compartilhar no WhatsApp
              </a>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void copiar(mensagemWhats, 'Mensagem copiada.')}>
              <Copy className="size-3.5" aria-hidden /> Copiar mensagem
            </Button>
          </div>
        </SecaoConfig>
      </LayoutConfig>
    </div>
  )
}
