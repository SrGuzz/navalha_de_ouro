import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { mensagemErro } from '@/lib/http'
import { redefinirSenhaAdmin, redefinirSenhaCliente } from './api'
import { AuthLayout } from './AuthLayout'

/**
 * Redefinição de senha a partir do link do e-mail. Lê token/email/tipo da query
 * (montados pelo backend). O `tipo` decide o endpoint e para qual login voltar.
 * A senha nunca é marcada como válida no front — quem valida o token é o backend.
 */
export function ResetPasswordPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()

  const token = params.get('token') ?? ''
  const email = params.get('email') ?? ''
  const admin = params.get('tipo') === 'admin'
  const loginPath = admin ? '/admin/login' : '/login'
  const linkInvalido = !token || !email

  const [senha, setSenha] = useState('')
  const [confirma, setConfirma] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [ok, setOk] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha.length < 8) {
      setErro('A senha deve ter ao menos 8 caracteres.')
      return
    }
    if (senha !== confirma) {
      setErro('As senhas não coincidem.')
      return
    }
    setEnviando(true)
    try {
      const fn = admin ? redefinirSenhaAdmin : redefinirSenhaCliente
      await fn({ email, token, password: senha })
      setOk(true)
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout arteSubtitulo="Definir nova senha">
      <div className="font-display text-[26px] text-ink">Nova senha</div>

      {linkInvalido ? (
        <div>
          <div className="mt-5 rounded-2xl border border-[#3a2626] bg-red/8 p-4 text-[13px] leading-relaxed text-red-soft">
            Link inválido ou incompleto. Solicite uma nova redefinição de senha.
          </div>
          <Button
            type="button"
            onClick={() => navigate(loginPath)}
            className="mt-5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            Voltar ao login
          </Button>
        </div>
      ) : ok ? (
        <div>
          <div className="mt-5 rounded-2xl border border-gold/35 bg-gold-soft p-4 text-[13px] leading-relaxed text-[#d8c98a]">
            Senha redefinida com sucesso. Você já pode entrar com a nova senha.
          </div>
          <Button
            type="button"
            onClick={() => navigate(loginPath)}
            className="mt-5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            Ir para o login
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <p className="mt-1.5 mb-6 text-[13px] leading-relaxed text-muted-foreground">
            Redefinindo a senha de <span className="font-semibold text-foreground/90">{email}</span>.
          </p>

          <Label htmlFor="senha" className="mb-1.5 text-xs font-semibold text-foreground/80">
            Nova senha
          </Label>
          <PasswordInput
            id="senha"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoComplete="new-password"
            placeholder="Ao menos 8 caracteres"
            className="h-11"
          />

          <Label htmlFor="confirma" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            Confirmar nova senha
          </Label>
          <PasswordInput
            id="confirma"
            value={confirma}
            onChange={(e) => setConfirma(e.target.value)}
            autoComplete="new-password"
            className="h-11"
          />

          {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

          <Button
            type="submit"
            disabled={enviando}
            className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            {enviando ? 'Salvando…' : 'Redefinir senha'}
          </Button>

          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            <Link to={loginPath} className="font-semibold text-gold">
              Voltar ao login
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  )
}
