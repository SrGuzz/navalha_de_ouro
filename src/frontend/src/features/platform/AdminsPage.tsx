import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createAdmin, listAdmins, toggleAdmin } from './api'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { PageHeader, StatusBadge, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'

export function AdminsPage() {
  const qc = useQueryClient()
  const { data: admins, isLoading, isError, error, refetch } = useQuery({ queryKey: ['platform', 'admins'], queryFn: listAdmins })
  const [aberto, setAberto] = useState(false)
  const [form, setForm] = useState({ nome: '', email: '', password: '' })
  const [alvo, setAlvo] = useState<{ id: string; nome: string; ativo: boolean } | null>(null)

  const invalidate = () => qc.invalidateQueries({ queryKey: ['platform', 'admins'] })
  const onErr = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Erro.')

  const criar = useMutation({
    mutationFn: () => createAdmin(form),
    onSuccess: () => { toast.success('Platform admin criado.'); invalidate(); setAberto(false); setForm({ nome: '', email: '', password: '' }) },
    onError: onErr,
  })
  const toggle = useMutation({ mutationFn: (id: string) => toggleAdmin(id), onSuccess: () => { toast.success('Atualizado.'); setAlvo(null); invalidate() }, onError: onErr })

  return (
    <div>
      <PageHeader title="Platform Admins" subtitle="Contas administrativas da plataforma" action={<Button onClick={() => setAberto(true)}>Novo admin</Button>} />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !admins ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : admins.length === 0 ? (
        <EmptyState>Nenhum platform admin.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Nome</TableHead><TableHead>E-mail</TableHead><TableHead>Status</TableHead><TableHead>Criado em</TableHead><TableHead className="text-right">Ações</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {admins.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium text-ink">{a.nome}</TableCell>
                  <TableCell className="text-muted-foreground">{a.email}</TableCell>
                  <TableCell><StatusBadge status={a.ativo ? 'active' : 'inactive'} /></TableCell>
                  <TableCell className="text-muted-foreground">{a.criadoEm ? formatDateShort(new Date(a.criadoEm)) : '—'}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setAlvo({ id: a.id, nome: a.nome, ativo: a.ativo })}>
                      {a.ativo ? 'Desabilitar' : 'Habilitar'}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader><DialogTitle>Novo platform admin</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label className="mb-1 text-xs">Nome</Label><Input value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} /></div>
            <div><Label className="mb-1 text-xs">E-mail</Label><Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></div>
            <div><Label className="mb-1 text-xs">Senha</Label><PasswordInput value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button onClick={() => criar.mutate()} disabled={criar.isPending || !form.nome || !form.email || form.password.length < 8}>Criar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!alvo}
        onOpenChange={(aberto) => !aberto && setAlvo(null)}
        title={`${alvo?.ativo ? 'Desabilitar' : 'Habilitar'} ${alvo?.nome ?? ''}?`}
        description={alvo?.ativo
          ? 'O acesso desta pessoa ao painel da plataforma é bloqueado até ser habilitada de novo.'
          : 'A pessoa volta a acessar o painel da plataforma com o login atual.'}
        confirmLabel={alvo?.ativo ? 'Desabilitar' : 'Habilitar'}
        destructive={!!alvo?.ativo}
        onConfirm={() => alvo && toggle.mutate(alvo.id)}
        pending={toggle.isPending}
        closeOnConfirm={false}
      />
    </div>
  )
}
