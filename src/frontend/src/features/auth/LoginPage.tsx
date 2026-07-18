import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function LoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('ricardo@navalhadeouro.com.br')
  const [senha, setSenha] = useState('senha1234')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    navigate('/admin')
  }

  return (
    <div className="flex min-h-screen">
      <div className="relative hidden flex-[1.1] items-center justify-center bg-[repeating-linear-gradient(135deg,#181613_0_14px,#1d1a15_14px_28px)] md:flex">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center"
        >
          <div className="mx-auto mb-4.5 flex size-19 items-center justify-center rounded-full border-[1.5px] border-gold font-display text-3xl text-gold">
            N
          </div>
          <div className="font-display text-[34px] tracking-[0.14em] text-ink">NAVALHA DE OURO</div>
          <div className="mt-2 text-xs tracking-[0.32em] text-[#8d8676] uppercase">Barbearia · Est. 2018</div>
        </motion.div>
      </div>

      <div className="flex flex-1 items-center justify-center border-l border-border bg-surface-1">
        <motion.form
          onSubmit={handleSubmit}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="w-[340px]"
        >
          <div className="font-display text-[26px] text-ink">Entrar</div>
          <div className="mt-1.5 mb-6.5 text-muted-foreground">Acesse o painel de gestão da sua barbearia.</div>

          <Label htmlFor="email" className="mb-1.5 text-xs font-semibold text-foreground/80">
            E-mail
          </Label>
          <Input id="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />

          <Label htmlFor="senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            Senha
          </Label>
          <Input id="senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} className="h-11" />

          <div className="mt-2.5 flex justify-end">
            <button type="button" className="text-[12.5px] text-gold hover:underline">
              Esqueci minha senha
            </button>
          </div>

          <Button type="submit" className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover">
            Entrar
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/')}
            className="mt-3 h-11 w-full hover:border-gold hover:text-gold"
          >
            Ver página pública da barbearia
          </Button>
        </motion.form>
      </div>
    </div>
  )
}
