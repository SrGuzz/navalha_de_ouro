import { useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { horariosIniciais, PERFIL_STYLE, usuariosIniciais } from './data'

const TABS = [
  { id: 'dados', label: 'Dados da barbearia' },
  { id: 'horarios', label: 'Horários' },
  { id: 'regras', label: 'Regras de agendamento' },
  { id: 'integracoes', label: 'Integrações' },
  { id: 'usuarios', label: 'Usuários e permissões' },
]

export function ConfiguracoesPage() {
  const [tab, setTab] = useState('dados')
  const [horarios, setHorarios] = useState(horariosIniciais)
  const [antecedencia, setAntecedencia] = useState('2h')
  const [sinal, setSinal] = useState<'opcional' | 'obrigatorio' | 'faltas'>('faltas')
  const [percentual, setPercentual] = useState(50)

  return (
    <div>
      <h1 className="mb-4.5 font-display text-2xl text-ink">Configurações</h1>

      <div className="mb-4 flex w-fit flex-wrap gap-1.5 rounded-lg border border-border bg-surface-1 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-md px-3.5 py-1.5 text-[12.5px] font-semibold',
              t.id === tab ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'dados' && (
        <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1.5 text-xs font-semibold">Nome da barbearia</Label>
              <Input defaultValue="Barbearia Navalha de Ouro" />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">CNPJ</Label>
              <Input defaultValue="23.481.902/0001-77" />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">WhatsApp</Label>
              <Input defaultValue="(11) 97430-8821" />
            </div>
            <div className="sm:col-span-2">
              <Label className="mb-1.5 text-xs font-semibold">Endereço</Label>
              <Input defaultValue="Rua dos Pinheiros, 742 — Pinheiros, São Paulo/SP" />
            </div>
          </div>
          <Button className="mt-4.5" onClick={() => toast.success('Configurações salvas')}>
            Salvar alterações
          </Button>
        </div>
      )}

      {tab === 'horarios' && (
        <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5">
          {horarios.map((h, idx) => (
            <div key={h.dia} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 border-b border-[#222] py-2.5 last:border-0">
              <div className={cn('text-[13px] font-semibold', h.aberto ? 'text-foreground' : 'text-muted-2')}>{h.dia}</div>
              <div className="text-[13px] text-foreground/80">{h.aberto ? h.faixa : 'Fechado'}</div>
              <Switch
                checked={h.aberto}
                onCheckedChange={(v) =>
                  setHorarios((prev) => prev.map((d, i) => (i === idx ? { ...d, aberto: v } : d)))
                }
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'regras' && (
        <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-1.5 text-[13.5px] font-semibold">Cancelamento</div>
          <div className="mb-2.5 text-[12.5px] text-muted-foreground">Antecedência mínima para cancelar com crédito integral</div>
          <div className="mb-5.5 flex gap-2">
            {['1h', '2h', '4h', '24h'].map((v) => (
              <button
                key={v}
                onClick={() => setAntecedencia(v)}
                className={cn(
                  'rounded-lg border px-4 py-2 text-[13px]',
                  v === antecedencia ? 'border-[1.5px] border-gold bg-gold-soft font-semibold text-ink-gold' : 'border-border text-muted-foreground',
                )}
              >
                {v}
              </button>
            ))}
          </div>

          <div className="mb-1.5 text-[13.5px] font-semibold">Sinal antecipado (PIX)</div>
          <div className="mb-2.5 text-[12.5px] text-muted-foreground">Exigência de pagamento antecipado no agendamento online</div>
          <div className="mb-5.5 flex flex-col gap-2">
            {[
              { id: 'opcional' as const, label: 'Opcional', desc: 'Cliente escolhe pagar antes ou na barbearia' },
              { id: 'obrigatorio' as const, label: 'Obrigatório', desc: 'Todo agendamento online exige sinal' },
              { id: 'faltas' as const, label: 'Apenas para clientes com 2+ faltas', desc: 'Política antifaltas — recomendado' },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setSinal(s.id)}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg border-[1.5px] p-3 text-left',
                  s.id === sinal ? 'border-gold bg-gold-soft' : 'border-border',
                )}
              >
                <div
                  className={cn(
                    'flex size-4.5 flex-none items-center justify-center rounded-full border-[1.5px]',
                    s.id === sinal ? 'border-gold' : 'border-[#4a4a4a]',
                  )}
                >
                  {s.id === sinal && <div className="size-2.5 rounded-full bg-gold" />}
                </div>
                <div>
                  <div className="text-[13px] font-semibold">{s.label}</div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">{s.desc}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="mb-2.5 text-[13.5px] font-semibold">
            Percentual do sinal: <span className="text-gold">{percentual}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={percentual}
            onChange={(e) => setPercentual(Number(e.target.value))}
            className="max-w-75 accent-gold"
          />
        </div>
      )}

      {tab === 'integracoes' && (
        <div className="grid max-w-160 grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-2 p-4.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold">WhatsApp Business</span>
              <span className="rounded-full bg-green/12 px-2.5 py-0.5 text-[10.5px] font-bold text-green-soft">CONECTADO</span>
            </div>
            <div className="text-[12.5px] leading-relaxed text-muted-foreground">
              Confirmações, lembretes 24h antes e links de pagamento enviados automaticamente.
            </div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-4.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold">Gateway de pagamento</span>
              <span className="rounded-full bg-green/12 px-2.5 py-0.5 text-[10.5px] font-bold text-green-soft">CONECTADO</span>
            </div>
            <div className="text-[12.5px] leading-relaxed text-muted-foreground">
              PIX, cartão e cobrança recorrente das assinaturas. Repasse D+1.
            </div>
          </div>
        </div>
      )}

      {tab === 'usuarios' && (
        <div className="max-w-180 overflow-hidden rounded-xl border border-border bg-surface-1">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-surface-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
                <th className="px-4 py-2.5 text-left">Usuário</th>
                <th className="px-4 py-2.5 text-left">E-mail</th>
                <th className="px-4 py-2.5 text-left">Perfil</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {usuariosIniciais.map((u) => (
                <tr key={u.email} className="border-b border-[#202020] last:border-0">
                  <td className="px-4 py-3 font-semibold">{u.nome}</td>
                  <td className="px-4 py-3 text-[12.5px] text-muted-foreground">{u.email}</td>
                  <td className="px-4 py-3">
                    <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-semibold', PERFIL_STYLE[u.perfil])}>{u.perfil}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => toast.success(`Editando ${u.nome}`)} className="text-xs text-muted-foreground hover:text-gold">
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
