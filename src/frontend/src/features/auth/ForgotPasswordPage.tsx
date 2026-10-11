import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mensagemErro } from '@/lib/http'
import { useContagem } from '@/features/onboarding/cadastro/hooks'
import { solicitarResetSenhaAdmin, solicitarResetSenhaCliente, type RespostaPedidoReset } from './api'
import { AparenciaDoPainel } from '@/features/configuracoes/AparenciaDoPainel'
import { AuthLayout } from './AuthLayout'

const ENVIADO_PADRAO = 'Se existe uma conta com esse e-mail, enviamos um link para redefinir a senha.'

/**
 * "Esqueci a senha" — pede o e-mail e dispara o envio do link de redefinição.
 * Serve ao cliente e ao painel (prop `tipo`); a resposta é sempre genérica (não
 * revela se o e-mail tem conta), então mostramos a mesma confirmação em êxito.
 * Pedido repetido em pouco tempo não gera outro e-mail: o backend avisa que o
 * link já enviado continua valendo e quando dá para pedir outro.
 */
export function ForgotPasswordPage({ tipo }: { tipo: 'cliente' | 'admin' }) {
  const navigate = useNavigate()
  const loginPath = tipo === 'admin' ? '/admin/login' : '/login'

  const [email, setEmail] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [resposta, setResposta] = useState<(RespostaPedidoReset & { em: number }) | null>(null)
  const restante = useContagem(resposta?.reenviarEm ?? 0, resposta?.em ?? null)

  async function enviar() {
    if (enviando) return
    setErro(null)
    setEnviando(true)
    try {
      const fn = tipo === 'admin' ? solicitarResetSenhaAdmin : solicitarResetSenhaCliente
      setResposta({ ...(await fn(email.trim())), em: Date.now() })
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    void enviar()
  }

  return (
    <AuthLayout arteSubtitulo="Recuperação de senha">
      {tipo === 'admin' && <AparenciaDoPainel />}
      <div className="font-display text-[26px] text-ink">Esqueci minha senha</div>

      {resposta ? (
        <div>
          <div role="status" className="mt-5 rounded-2xl border border-gold/35 bg-gold-soft p-4 text-[13px] leading-relaxed text-ink-gold">
            {resposta.message || ENVIADO_PADRAO}
            {!resposta.jaEnviado && ' Confira sua caixa de entrada (e o spam).'}
          </div>
          {erro && (
            <p role="alert" className="mt-3 text-[12.5px] text-red-soft">
              {erro}
            </p>
          )}
          <Button
            type="button"
            onClick={() => navigate(loginPath)}
            className="mt-5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            Voltar ao login
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void enviar()}
            disabled={enviando || restante > 0}
            aria-busy={enviando || undefined}
            className="mt-2.5 h-11 w-full"
          >
            {enviando
              ? 'Enviando…'
              : restante > 0
                ? `Reenviar em ${Math.floor(restante / 60)}:${String(restante % 60).padStart(2, '0')}`
                : 'Reenviar link'}
          </Button>
          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            <button
              type="button"
              onClick={() => {
                setResposta(null)
                setErro(null)
              }}
              className="font-semibold text-gold"
            >
              Usar outro e-mail
            </button>
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <p className="mt-1.5 mb-6 text-[13px] leading-relaxed text-muted-foreground">
            Informe o e-mail da sua conta. Enviaremos um link para você criar uma nova senha.
          </p>

          <Label htmlFor="email" className="mb-1.5 text-xs font-semibold text-foreground/80">
            E-mail
          </Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu@email.com"
            autoComplete="email"
            className="h-11"
          />

          {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

          <Button
            type="submit"
            disabled={enviando || !email.trim()}
            aria-busy={enviando || undefined}
            className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            {enviando ? 'Enviando…' : 'Enviar link de redefinição'}
          </Button>

          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            Lembrou a senha?{' '}
            <Link to={loginPath} className="font-semibold text-gold">
              Voltar ao login
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  )
}
