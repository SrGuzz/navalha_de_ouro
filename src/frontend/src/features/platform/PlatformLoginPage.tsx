import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { authSnapshot, useAuthStore } from '@/store/auth-store'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { loginPlatform } from './api'

export function PlatformLoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const setPlatform = useAuthStore((s) => s.setPlatform)
  const qc = useQueryClient()

  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const snapshot = authSnapshot('platform')
      const { token, user } = await loginPlatform(email.trim(), senha)
      // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
      qc.clear()
      if (!await setPlatform(token, user, snapshot)) throw new Error('A sessão mudou. Entre novamente.')
      navigate(params.get('redirect') || '/platform', { replace: true })
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível entrar.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout marca="AW Code" arteSubtitulo="Administração da plataforma">
      <div className="font-display text-[26px] text-ink">Entrar</div>
      <div className="mt-1.5 mb-6 text-muted-foreground">Acesso restrito à administração.</div>

      <form onSubmit={handleSubmit}>
        <Label htmlFor="email" className="mb-1.5 text-xs font-semibold text-foreground/80">
          E-mail
        </Label>
        <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />

        <Label htmlFor="senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
          Senha
        </Label>
        <PasswordInput id="senha" value={senha} onChange={(e) => setSenha(e.target.value)} className="h-11" />

        {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

        <Button type="submit" disabled={enviando} className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
          {enviando ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>

      <p className="mt-5 text-center text-[12.5px] leading-relaxed text-muted-foreground">
        Dono de barbearia? O seu painel, e o "Esqueci minha senha", ficam no endereço da barbearia.{' '}
        <Link to="/entrar" className="font-semibold text-gold">
          Entrar na minha barbearia
        </Link>
      </p>
    </AuthLayout>
  )
}
