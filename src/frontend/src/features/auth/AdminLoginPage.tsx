import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { authSnapshot, useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'
import { loginAdmin } from './api'
import { AparenciaDoPainel } from '@/features/configuracoes/AparenciaDoPainel'
import { AuthLayout } from './AuthLayout'
import { GoogleButton } from './GoogleButton'

const ERROS_GOOGLE: Record<string, string> = {
  google: 'Não foi possível entrar com o Google. Tente novamente.',
  google_indisponivel: 'Login com Google ainda não está configurado.',
  google_sem_conta: 'Esta conta Google não tem acesso ao painel desta barbearia. Entre com o e-mail cadastrado.',
}

export function AdminLoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const setAdmin = useAuthStore((s) => s.setAdmin)
  const setPerfil = useSessionStore((s) => s.setPerfil)
  const qc = useQueryClient()

  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(() => ERROS_GOOGLE[params.get('erro') ?? ''] ?? null)
  const [enviando, setEnviando] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const snapshot = authSnapshot('admin')
      const { token, user } = await loginAdmin(email.trim(), senha)
      // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
      qc.clear()
      if (!await setAdmin(token, user, snapshot)) throw new Error('A sessão mudou. Entre novamente.')
      setPerfil(user.perfil)
      navigate(params.get('redirect') || '/admin', { replace: true })
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível entrar.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout arteSubtitulo="Painel de gestão · Est. 2018">
      <AparenciaDoPainel />
      <div className="font-display text-[26px] text-ink">Entrar</div>
      <div className="mt-1.5 mb-6 text-muted-foreground">Acesse o painel de gestão da sua barbearia.</div>

      <form onSubmit={handleSubmit}>
        <Label htmlFor="email" className="mb-1.5 text-xs font-semibold text-foreground/80">
          E-mail
        </Label>
        <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />

        <Label htmlFor="senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
          Senha
        </Label>
        <PasswordInput id="senha" value={senha} onChange={(e) => setSenha(e.target.value)} className="h-11" />

        <div className="mt-2 text-right">
          <Link to="/admin/recuperar-senha" className="text-[12px] font-semibold text-gold hover:underline">
            Esqueci minha senha
          </Link>
        </div>

        {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

        <Button type="submit" disabled={enviando} className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
          {enviando ? 'Entrando…' : 'Entrar'}
        </Button>
        <GoogleButton destino="equipe" />
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate('/')}
          className="mt-3 h-auto min-h-11 w-full whitespace-normal text-center hover:border-gold hover:text-gold"
        >
          Ver página pública da barbearia
        </Button>
      </form>
    </AuthLayout>
  )
}
