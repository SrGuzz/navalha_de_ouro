import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { ApiError, mensagemErro } from '@/lib/http'
import { buscarBarbearia, lembrarAcesso } from './api'
import { limparSubdominio } from './cadastro/validacao'

const DOMINIO = (import.meta.env.VITE_TENANT_DOMAIN as string | undefined) ?? 'meudominio.com.br'

/**
 * Entrada do dono pelo site da AW Code. O painel de cada barbearia fica no
 * endereço dela (<barbearia>.<domínio>/admin/login), onde também está o
 * "Esqueci minha senha". O login da plataforma é só da equipe AW Code.
 */
export function EntrarBarbeariaPage() {
  const [endereco, setEndereco] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)

  const [modoLembrete, setModoLembrete] = useState(false)
  const [email, setEmail] = useState('')
  const [lembrete, setLembrete] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function entrar(e: React.FormEvent) {
    e.preventDefault()
    // Aceita o endereço inteiro colado ("https://minha.dominio/...") ou só o nome.
    const semProtocolo = endereco.trim().replace(/^https?:\/\//i, '')
    const sub = limparSubdominio(semProtocolo.split('.')[0] ?? '')
    if (!sub) {
      setErro('Informe o endereço da sua barbearia.')
      return
    }
    setErro(null)
    setBuscando(true)
    try {
      const { loginUrl } = await buscarBarbearia(sub)
      window.location.assign(loginUrl)
    } catch (err) {
      setErro(err instanceof ApiError && err.status === 404 ? 'Não encontramos uma barbearia com esse endereço. Confira e tente de novo.' : mensagemErro(err))
      setBuscando(false)
    }
  }

  async function lembrar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const { message } = await lembrarAcesso(email.trim())
      setLembrete(message)
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout marca="AW Code" arteSubtitulo="Painel da sua barbearia">
      <div className="font-display text-[26px] text-ink">Entrar na sua barbearia</div>

      {!modoLembrete ? (
        <form onSubmit={entrar}>
          <p className="mt-1.5 mb-6 text-[13px] leading-relaxed text-muted-foreground">
            O painel fica no endereço da sua barbearia. Informe o endereço que você escolheu no cadastro.
          </p>
          <Label htmlFor="endereco" className="mb-1.5 text-xs font-semibold text-foreground/80">
            Endereço da barbearia
          </Label>
          <div className="flex h-11 items-center overflow-hidden rounded-md border border-input bg-transparent focus-within:ring-2 focus-within:ring-ring">
            <input
              id="endereco"
              value={endereco}
              onChange={(e) => setEndereco(e.target.value)}
              placeholder="suabarbearia"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
            />
            <span className="shrink-0 pr-3 text-sm text-muted-foreground">.{DOMINIO}</span>
          </div>

          {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

          <Button type="submit" disabled={buscando || !endereco.trim()} className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
            {buscando ? 'Procurando…' : 'Ir para o painel'}
          </Button>

          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            Não lembra o endereço?{' '}
            <button type="button" onClick={() => { setModoLembrete(true); setErro(null) }} className="font-semibold text-gold">
              Receber por e-mail
            </button>
          </p>
          <p className="mt-2 text-center text-[12.5px] text-muted-foreground">
            Ainda não tem barbearia?{' '}
            <Link to="/cadastrar-barbearia" className="font-semibold text-gold">
              Criar agora
            </Link>
          </p>
        </form>
      ) : lembrete ? (
        <div>
          <div className="mt-5 rounded-2xl border border-gold/35 bg-gold-soft p-4 text-[13px] leading-relaxed text-[#d8c98a]">
            {lembrete} Confira sua caixa de entrada (e o spam).
          </div>
          <Button type="button" onClick={() => { setModoLembrete(false); setLembrete(null) }} className="mt-5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
            Voltar
          </Button>
        </div>
      ) : (
        <form onSubmit={lembrar}>
          <p className="mt-1.5 mb-6 text-[13px] leading-relaxed text-muted-foreground">
            Informe o e-mail que você usa no painel. Enviamos o link de entrada de cada barbearia ligada a ele.
          </p>
          <Label htmlFor="email" className="mb-1.5 text-xs font-semibold text-foreground/80">
            E-mail
          </Label>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seu@email.com" autoComplete="email" className="h-11" />

          {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

          <Button type="submit" disabled={enviando || !email.trim()} className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
            {enviando ? 'Enviando…' : 'Enviar link do painel'}
          </Button>
          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            <button type="button" onClick={() => { setModoLembrete(false); setErro(null) }} className="font-semibold text-gold">
              Voltar
            </button>
          </p>
        </form>
      )}
    </AuthLayout>
  )
}
