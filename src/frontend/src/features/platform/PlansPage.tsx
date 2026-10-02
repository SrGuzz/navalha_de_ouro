import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { MultiSelect, type MultiSelectOption } from '@/components/ui/multi-select'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createPlan, listPlans, togglePlan, updatePlan, type PlanRow } from './api'
import { PageHeader, StatusBadge, Money, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'

interface FormState {
  nome: string; preco: string; billingInterval: string; trialDays: string
  maxUsers: string; maxBarbers: string; maxWhatsappMessages: string
  allowCustomWhatsapp: boolean; allowOnlinePayments: boolean; features: string[]
}

/**
 * Recursos que um plano pode liberar (SaasPlan.features). `online_payments` e
 * `custom_whatsapp` ficam de fora: têm colunas próprias no backend e são
 * controlados pelos interruptores do formulário.
 */
const CATALOGO_FEATURES: MultiSelectOption[] = [
  { value: 'agenda', label: 'Agenda', description: 'Agendamentos online e grade da equipe' },
  { value: 'clientes', label: 'Clientes', description: 'Cadastro e histórico de clientes' },
  { value: 'advanced_reports', label: 'Relatórios avançados', description: 'Comissões, ocupação e no-show' },
  { value: 'multiple_locations', label: 'Múltiplas unidades', description: 'Mais de uma barbearia na mesma conta' },
  { value: 'api_access', label: 'Acesso à API', description: 'Integrações externas via API' },
]
const FLAGS_COM_INTERRUPTOR = ['online_payments', 'custom_whatsapp']

const VAZIO: FormState = {
  nome: '', preco: '0', billingInterval: 'monthly', trialDays: '0',
  maxUsers: '', maxBarbers: '', maxWhatsappMessages: '', allowCustomWhatsapp: false, allowOnlinePayments: false, features: [],
}

function toBody(f: FormState) {
  const num = (v: string) => (v === '' ? null : Number(v))
  return {
    nome: f.nome, preco: Number(f.preco), billingInterval: f.billingInterval, trialDays: Number(f.trialDays),
    maxUsers: num(f.maxUsers), maxBarbers: num(f.maxBarbers), maxWhatsappMessages: num(f.maxWhatsappMessages),
    allowCustomWhatsapp: f.allowCustomWhatsapp, allowOnlinePayments: f.allowOnlinePayments,
    features: f.features,
  }
}

export function PlansPage() {
  const qc = useQueryClient()
  const { data: plans, isLoading, isError, error, refetch } = useQuery({ queryKey: ['platform', 'plans'], queryFn: listPlans })
  const [aberto, setAberto] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(VAZIO)

  const invalidate = () => qc.invalidateQueries({ queryKey: ['platform', 'plans'] })
  const onErr = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Erro.')

  const salvar = useMutation({
    mutationFn: () => (editId ? updatePlan(editId, toBody(form)) : createPlan(toBody(form))),
    onSuccess: () => { toast.success('Plano salvo.'); invalidate(); setAberto(false) },
    onError: onErr,
  })
  const toggle = useMutation({ mutationFn: (id: string) => togglePlan(id), onSuccess: invalidate, onError: onErr })

  function novo() { setEditId(null); setForm(VAZIO); setAberto(true) }
  function editar(p: PlanRow) {
    setEditId(p.id)
    setForm({
      nome: p.nome, preco: String(p.preco), billingInterval: p.billingInterval, trialDays: String(p.trialDays),
      maxUsers: p.maxUsers?.toString() ?? '', maxBarbers: p.maxBarbers?.toString() ?? '',
      maxWhatsappMessages: p.maxWhatsappMessages?.toString() ?? '',
      allowCustomWhatsapp: p.allowCustomWhatsapp, allowOnlinePayments: p.allowOnlinePayments,
      features: p.features.filter((f) => !FLAGS_COM_INTERRUPTOR.includes(f)),
    })
    setAberto(true)
  }
  const set = (k: keyof FormState, v: string | boolean | string[]) => setForm((f) => ({ ...f, [k]: v }))
  // Feature gravada que não está no catálogo continua visível (e não se perde ao salvar).
  const opcoesFeatures = [
    ...CATALOGO_FEATURES,
    ...form.features.filter((f) => !CATALOGO_FEATURES.some((o) => o.value === f)).map((f) => ({ value: f, label: f })),
  ]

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
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead><TableHead>Preço</TableHead><TableHead>Intervalo</TableHead>
                <TableHead>Trial</TableHead><TableHead>Limites (U/B/Wpp)</TableHead><TableHead>Status</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium text-ink">{p.nome}</TableCell>
                  <TableCell><Money value={p.preco} /></TableCell>
                  <TableCell className="text-muted-foreground">{p.billingInterval === 'yearly' ? 'Anual' : 'Mensal'}</TableCell>
                  <TableCell className="text-muted-foreground">{p.trialDays}d</TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">
                    {p.maxUsers ?? '∞'} / {p.maxBarbers ?? '∞'} / {p.maxWhatsappMessages ?? '∞'}
                  </TableCell>
                  <TableCell><StatusBadge status={p.ativo ? 'active' : 'inactive'} /></TableCell>
                  <TableCell className="text-right space-x-2">
                    <Button variant="outline" size="sm" onClick={() => editar(p)}>Editar</Button>
                    <Button variant="outline" size="sm" onClick={() => toggle.mutate(p.id)}>{p.ativo ? 'Desativar' : 'Ativar'}</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editId ? 'Editar plano' : 'Novo plano'}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Label className="mb-1 text-xs">Nome</Label><Input value={form.nome} onChange={(e) => set('nome', e.target.value)} /></div>
            <div><Label className="mb-1 text-xs">Preço (R$)</Label><Input type="number" value={form.preco} onChange={(e) => set('preco', e.target.value)} /></div>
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
            <div><Label className="mb-1 text-xs">Max WhatsApp/mês</Label><Input type="number" placeholder="∞" value={form.maxWhatsappMessages} onChange={(e) => set('maxWhatsappMessages', e.target.value)} /></div>
            <div className="col-span-2">
              <Label id="plan-features-label" className="mb-1 text-xs">Recursos do plano</Label>
              <MultiSelect
                aria-labelledby="plan-features-label"
                options={opcoesFeatures}
                value={form.features}
                onChange={(v) => set('features', v)}
                placeholder="Selecione os recursos"
                searchPlaceholder="Buscar recurso…"
              />
            </div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.allowCustomWhatsapp} onCheckedChange={(v) => set('allowCustomWhatsapp', v)} /> WhatsApp próprio</label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.allowOnlinePayments} onCheckedChange={(v) => set('allowOnlinePayments', v)} /> Pagamentos online</label>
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
