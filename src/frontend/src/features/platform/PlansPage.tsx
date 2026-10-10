import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { createPlan, listPlans, togglePlan, updatePlan, type PlanRow } from './api'
import { PageHeader, StatusBadge, Money, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'

interface FormState {
  nome: string; preco: string; priceOnRequest: boolean; billingInterval: string; trialDays: string
  maxUsers: string; maxBarbers: string; maxClients: string; maxWhatsappMessages: string
  allowCustomWhatsapp: boolean; allowOnlinePayments: boolean; advancedReports: boolean; customBranding: boolean
  /** Recursos gravados no plano — preservados ao salvar (só alternamos os do formulário). */
  features: string[]
}


const VAZIO: FormState = {
  nome: '', preco: '0', priceOnRequest: false, billingInterval: 'monthly', trialDays: '0',
  maxUsers: '', maxBarbers: '', maxClients: '', maxWhatsappMessages: '', allowCustomWhatsapp: false, allowOnlinePayments: false, advancedReports: false, customBranding: false, features: [],
}

function toBody(f: FormState) {
  const num = (v: string) => (v === '' ? null : Number(v))
  return {
    nome: f.nome, preco: Number(f.preco), priceOnRequest: f.priceOnRequest, billingInterval: f.billingInterval, trialDays: Number(f.trialDays),
    maxUsers: num(f.maxUsers), maxBarbers: num(f.maxBarbers), maxClients: num(f.maxClients), maxWhatsappMessages: num(f.maxWhatsappMessages),
    allowCustomWhatsapp: f.allowCustomWhatsapp, allowOnlinePayments: f.allowOnlinePayments,
    features: [
      ...f.features.filter((x) => x !== 'advanced_reports' && x !== 'custom_branding'),
      ...(f.advancedReports ? ['advanced_reports'] : []),
      ...(f.customBranding ? ['custom_branding'] : []),
    ],
  }
}

export function PlansPage() {
  const qc = useQueryClient()
  const { data: plans, isLoading, isError, error, refetch } = useQuery({ queryKey: ['platform', 'plans'], queryFn: listPlans })
  const [aberto, setAberto] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(VAZIO)

  const invalidate = () => qc.invalidateQueries({ queryKey: ['platform', 'plans'] })

  const salvar = useMutation({
    mutationFn: () => (editId ? updatePlan(editId, toBody(form)) : createPlan(toBody(form))),
    onSuccess: () => { toast.success('Plano salvo.'); invalidate(); setAberto(false) },
  })
  const toggle = useMutation({ mutationFn: (id: string) => togglePlan(id), onSuccess: invalidate })

  function novo() { setEditId(null); setForm(VAZIO); setAberto(true) }
  function editar(p: PlanRow) {
    setEditId(p.id)
    setForm({
      nome: p.nome, preco: String(p.preco), priceOnRequest: p.priceOnRequest, billingInterval: p.billingInterval, trialDays: String(p.trialDays),
      maxUsers: p.maxUsers?.toString() ?? '', maxBarbers: p.maxBarbers?.toString() ?? '', maxClients: p.maxClients?.toString() ?? '',
      maxWhatsappMessages: p.maxWhatsappMessages?.toString() ?? '',
      allowCustomWhatsapp: p.allowCustomWhatsapp, allowOnlinePayments: p.allowOnlinePayments,
      advancedReports: p.features.includes('advanced_reports'), customBranding: p.features.includes('custom_branding'), features: p.features,
    })
    setAberto(true)
  }
  const set = (k: keyof FormState, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }))

  return (
    <div>
      <PageHeader title="Planos SaaS" subtitle="Planos comerciais da plataforma" action={<Button onClick={novo}>Novo plano</Button>} />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !plans ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : plans.length === 0 ? (
        <EmptyState>Nenhum plano cadastrado.</EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <CardPlano key={p.id} plano={p} onEditar={() => editar(p)} onAlternar={() => toggle.mutate(p.id)} />
          ))}
        </div>
      )}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editId ? 'Editar plano' : 'Novo plano'}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Label className="mb-1 text-xs">Nome</Label><Input value={form.nome} onChange={(e) => set('nome', e.target.value)} /></div>
            <label className="col-span-2 flex items-start gap-3 rounded-lg border border-border p-3">
              <Switch className="mt-0.5" checked={form.priceOnRequest} onCheckedChange={(v) => set('priceOnRequest', v)} />
              <span>
                <span className="block text-sm font-medium text-ink">Preço sob consulta</span>
                <span className="block text-xs text-muted-foreground">
                  O site e o cadastro mostram "Sob consulta" e pedem para a empresa entrar em contato. O autocadastro neste plano fica bloqueado.
                </span>
              </span>
            </label>
            <div>
              <Label className="mb-1 text-xs">{form.priceOnRequest ? 'Valor de cobrança (R$)' : 'Preço (R$)'}</Label>
              <Input type="number" value={form.preco} onChange={(e) => set('preco', e.target.value)} />
              {form.priceOnRequest && <p className="mt-1 text-[11px] text-muted-foreground">Não aparece para o público.</p>}
            </div>
            <div>
              <Label className="mb-1 text-xs">Intervalo</Label>
              <Select value={form.billingInterval} onValueChange={(v) => set('billingInterval', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="monthly">Mensal</SelectItem><SelectItem value="yearly">Anual</SelectItem></SelectContent>
              </Select>
            </div>
            <div><Label className="mb-1 text-xs">Trial (dias)</Label><Input type="number" value={form.trialDays} onChange={(e) => set('trialDays', e.target.value)} /></div>
            <div><Label className="mb-1 text-xs">Max usuários</Label><Input type="number" placeholder="∞" value={form.maxUsers} onChange={(e) => set('maxUsers', e.target.value)} /></div>
            <div><Label className="mb-1 text-xs">Max barbeiros</Label><Input type="number" placeholder="∞" value={form.maxBarbers} onChange={(e) => set('maxBarbers', e.target.value)} /></div>
            <div>
              <Label className="mb-1 text-xs">Max clientes</Label>
              <Input type="number" placeholder="∞" value={form.maxClients} onChange={(e) => set('maxClients', e.target.value)} />
              <p className="mt-1 text-[11px] text-muted-foreground">Ao atingir, a barbearia não cadastra mais clientes até trocar de plano.</p>
            </div>
            <div><Label className="mb-1 text-xs">Max WhatsApp/mês</Label><Input type="number" placeholder="∞" value={form.maxWhatsappMessages} onChange={(e) => set('maxWhatsappMessages', e.target.value)} /></div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.allowCustomWhatsapp} onCheckedChange={(v) => set('allowCustomWhatsapp', v)} /> WhatsApp próprio</label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.allowOnlinePayments} onCheckedChange={(v) => set('allowOnlinePayments', v)} /> Pagamentos online</label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.advancedReports} onCheckedChange={(v) => set('advancedReports', v)} /> Relatórios avançados</label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.customBranding} onCheckedChange={(v) => set('customBranding', v)} /> Cores e tema do site</label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending || !form.nome}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const RECURSOS_DO_CARD: { chave: 'allowCustomWhatsapp' | 'allowOnlinePayments' | 'advancedReports' | 'customBranding'; label: string }[] = [
  { chave: 'allowOnlinePayments', label: 'Pagamentos online' },
  { chave: 'allowCustomWhatsapp', label: 'WhatsApp próprio' },
  { chave: 'advancedReports', label: 'Relatórios avançados' },
  { chave: 'customBranding', label: 'Cores e tema do site' },
]

/** Recursos do array `features` mostrados como chave do formulário. */
const FEATURE_DO_CARD: Partial<Record<(typeof RECURSOS_DO_CARD)[number]['chave'], string>> = {
  advancedReports: 'advanced_reports',
  customBranding: 'custom_branding',
}

function CardPlano({ plano: p, onEditar, onAlternar }: { plano: PlanRow; onEditar: () => void; onAlternar: () => void }) {
  const periodo = p.billingInterval === 'yearly' ? '/ano' : '/mês'
  const recursos = RECURSOS_DO_CARD.filter(({ chave }) =>
    FEATURE_DO_CARD[chave] ? p.features.includes(FEATURE_DO_CARD[chave] as string) : p[chave as 'allowCustomWhatsapp' | 'allowOnlinePayments'],
  )
  const limites = [
    { label: 'Usuários', valor: p.maxUsers },
    { label: 'Barbeiros', valor: p.maxBarbers },
    { label: 'Clientes', valor: p.maxClients },
    { label: 'WhatsApp/mês', valor: p.maxWhatsappMessages },
  ]

  return (
    <article className={cn('flex flex-col rounded-xl border border-border bg-surface-2 p-5', !p.ativo && 'opacity-70')}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display text-xl text-ink">{p.nome}</h2>
        <StatusBadge status={p.ativo ? 'active' : 'inactive'} />
      </div>

      <div className="mt-3">
        {p.priceOnRequest ? (
          <>
            <Badge className="border-gold/40 bg-gold/10 text-ink-gold">Sob consulta</Badge>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Cobrança: <Money value={p.preco} />
              {periodo} · não aparece para o público
            </p>
          </>
        ) : (
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-semibold text-ink tabular-nums"><Money value={p.preco} /></span>
            <span className="text-sm text-muted-foreground">{periodo}</span>
          </div>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {p.trialDays > 0 ? `${p.trialDays} dias de trial` : 'Sem trial'} · {p.billingInterval === 'yearly' ? 'Anual' : 'Mensal'}
        </p>
      </div>

      <dl className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
        {limites.map((l) => (
          <div key={l.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{l.label}</dt>
            <dd className="font-medium text-ink tabular-nums">{l.valor ?? 'Ilimitado'}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 flex flex-1 flex-wrap content-start gap-1.5">
        {recursos.length > 0 ? (
          recursos.map((r) => (
            <span key={r.chave} className="rounded-md bg-surface-3 px-2 py-1 text-[11.5px] text-foreground/80">{r.label}</span>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">Recursos básicos</span>
        )}
      </div>

      <div className="mt-5 flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={onEditar}>Editar</Button>
        <Button variant="outline" size="sm" className="flex-1" onClick={onAlternar}>{p.ativo ? 'Desativar' : 'Ativar'}</Button>
      </div>
    </article>
  )
}
