import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { useAuthStore } from '@/store/auth-store'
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
      const { token, user } = await loginPlatform(email.trim(), senha)
      // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
      qc.clear()
      setPlatform(token, user)
      navigate(params.get('redirect') || '/platform', { replace: true })
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível entrar.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-1">
      <motion.form
        onSubmit={handleSubmit}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-[360px] rounded-xl border border-border bg-surface-2 p-8"
      >
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full border-[1.5px] border-gold font-display text-xl text-gold">
            N
          </div>
          <div className="font-display text-[22px] text-ink">Administração da Plataforma</div>
          <div className="mt-1 text-xs tracking-[0.2em] text-muted-2 uppercase">Acesso restrito</div>
        </div>

        <Label htmlFor="email" className="mb-1.5 text-xs font-semibold text-foreground/80">E-mail</Label>
        <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />

        <Label htmlFor="senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">Senha</Label>
        <PasswordInput id="senha" value={senha} onChange={(e) => setSenha(e.target.value)} className="h-11" />

        {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

        <Button type="submit" disabled={enviando} className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
          {enviando ? 'Entrando…' : 'Entrar'}
        </Button>
      </motion.form>
    </div>
  )
}
