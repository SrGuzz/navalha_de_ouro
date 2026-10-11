import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { ApiError, mensagemErro } from '@/lib/http'
import { AparenciaDoSite } from '@/features/booking/AparenciaDoSite'
import { AparenciaDoPainel } from '@/features/configuracoes/AparenciaDoPainel'
import { ForcaSenha } from '@/features/onboarding/cadastro/ForcaSenha'
import { validarSenha } from '@/features/onboarding/cadastro/validacao'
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
  const recuperarPath = admin ? '/admin/recuperar-senha' : '/recuperar-senha'
  const linkIncompleto = !token || !email

  const [senha, setSenha] = useState('')
  const [confirma, setConfirma] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [ok, setOk] = useState(false)
  // O backend recusou o link (expirou, já foi usado ou foi trocado por um novo).
  const [linkRecusado, setLinkRecusado] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (enviando) return
    setErro(null)
    const erroSenha = validarSenha(senha)
    if (erroSenha) {
      setErro(erroSenha)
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
      if (err instanceof ApiError && err.status === 422 && err.errors?.email) setLinkRecusado(true)
      else setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout arteSubtitulo="Definir nova senha">
      {admin ? <AparenciaDoPainel /> : <AparenciaDoSite />}
      <div className="font-display text-[26px] text-ink">Nova senha</div>

      {linkIncompleto || linkRecusado ? (
        <div>
          <div className="mt-5 rounded-2xl border border-red/30 bg-red/8 p-4 text-[13px] leading-relaxed text-red-soft">
            {linkIncompleto
              ? 'Link inválido ou incompleto. Solicite uma nova redefinição de senha.'
              : 'Link inválido ou expirado: ele já foi usado ou passou do prazo. Peça um novo link para continuar.'}
          </div>
          <Button
            type="button"
            onClick={() => navigate(recuperarPath)}
            className="mt-5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            Pedir novo link
          </Button>
          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            <Link to={loginPath} className="font-semibold text-gold">
              Voltar ao login
            </Link>
          </p>
        </div>
      ) : ok ? (
        <div>
          <div className="mt-5 rounded-2xl border border-gold/35 bg-gold-soft p-4 text-[13px] leading-relaxed text-ink-gold">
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
            placeholder="Ao menos 8 caracteres, com letras e números"
            className="h-11"
          />
          <ForcaSenha senha={senha} />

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
          {confirma && confirma === senha && !validarSenha(senha) && (
            <p className="flex items-center gap-1 pt-1.5 text-[12px] text-green">
              <Check className="size-3.5" strokeWidth={3} aria-hidden /> As senhas conferem
            </p>
          )}

          {erro && (
            <p role="alert" className="mt-3 text-[12.5px] text-red-soft">
              {erro}
            </p>
          )}

          <Button
            type="submit"
            disabled={enviando}
            aria-busy={enviando || undefined}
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
