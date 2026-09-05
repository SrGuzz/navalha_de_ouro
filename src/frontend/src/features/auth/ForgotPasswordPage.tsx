import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mensagemErro } from '@/lib/http'
import { solicitarResetSenhaAdmin, solicitarResetSenhaCliente } from './api'
import { AuthLayout } from './AuthLayout'

/**
 * "Esqueci a senha" — pede o e-mail e dispara o envio do link de redefinição.
 * Serve ao cliente e ao painel (prop `tipo`); a resposta é sempre genérica (não
 * revela se o e-mail tem conta), então mostramos a mesma confirmação em êxito.
 */
export function ForgotPasswordPage({ tipo }: { tipo: 'cliente' | 'admin' }) {
  const navigate = useNavigate()
  const loginPath = tipo === 'admin' ? '/admin/login' : '/login'

  const [email, setEmail] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const fn = tipo === 'admin' ? solicitarResetSenhaAdmin : solicitarResetSenhaCliente
      await fn(email.trim())
      setEnviado(true)
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout arteSubtitulo="Recuperação de senha">
      <div className="font-display text-[26px] text-ink">Esqueci minha senha</div>

      {enviado ? (
        <div>
          <div className="mt-5 rounded-2xl border border-gold/35 bg-gold-soft p-4 text-[13px] leading-relaxed text-[#d8c98a]">
            Se existe uma conta com esse e-mail, enviamos um link para redefinir a senha. Confira sua caixa de entrada (e
            o spam).
          </div>
          <Button
            type="button"
            onClick={() => navigate(loginPath)}
            className="mt-5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            Voltar ao login
          </Button>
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
