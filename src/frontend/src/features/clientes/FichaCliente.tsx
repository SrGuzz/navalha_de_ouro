import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatDateShort } from '@/lib/format'
import type { Cliente, PreferenciasCliente } from '@/types/domain'
import { Lock } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { useApagarNota, useBloqueioCliente, useNotasCliente, useSalvarNota, useUpdateCliente, type NotaCliente } from './api'

const LIMITE_NOTAS = 2000

const CAMPOS_PREFERENCIA: { campo: 'maquina' | 'estilo' | 'barba'; rotulo: string; exemplo: string }[] = [
  { campo: 'maquina', rotulo: 'Máquina', exemplo: 'Ex.: pente 2 nas laterais' },
  { campo: 'estilo', rotulo: 'Estilo', exemplo: 'Ex.: degradê baixo' },
  { campo: 'barba', rotulo: 'Barba', exemplo: 'Ex.: toalha quente' },
]


/**
 * Notas internas da ficha: só a equipe vê (o cliente nunca). Várias por
 * cliente, cada uma com quem escreveu e quando. Quem escreve escolhe se a
 * equipe vê ou só ele; só o autor edita.
 */
export function NotasCliente({ cliente }: { cliente: Cliente }) {
  const { data: notas, isLoading, isError, refetch } = useNotasCliente(cliente.id)
  const salvar = useSalvarNota(cliente.id)
  const apagar = useApagarNota(cliente.id)
  const [texto, setTexto] = useState('')
  const [privada, setPrivada] = useState(false)
  const [editando, setEditando] = useState<{ id: string; texto: string; privada: boolean } | null>(null)
  const [paraApagar, setParaApagar] = useState<NotaCliente | null>(null)

  function adicionar() {
    const limpo = texto.trim()
    if (!limpo || salvar.isPending) return
    salvar.mutate(
      { texto: limpo, privada },
      {
        onSuccess: () => {
          toast.success(privada ? 'Nota salva. Só você vê.' : 'Nota salva.')
          setTexto('')
          setPrivada(false)
        },
      },
    )
  }

  function salvarEdicao() {
    if (!editando || !editando.texto.trim() || salvar.isPending) return
    salvar.mutate(
      { id: editando.id, texto: editando.texto.trim(), privada: editando.privada },
      { onSuccess: () => { toast.success('Nota atualizada.'); setEditando(null) } },
    )
  }

  return (
    <section aria-labelledby="notas-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 id="notas-titulo" className="text-[13px] font-semibold">
          Notas internas
        </h2>
        <span className="text-[11px] text-muted-foreground">O cliente não vê</span>
      </div>

      <Textarea
        aria-label="Nova nota sobre o cliente"
        value={texto}
        maxLength={LIMITE_NOTAS}
        rows={3}
        placeholder="Ex.: prefere o fim da tarde, alergia a pós-barba com álcool, sempre pede café."
        onChange={(e) => setTexto(e.target.value)}
        className="text-[13px]"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
          <Switch checked={privada} onCheckedChange={setPrivada} aria-label="Só eu vejo a nova nota" />
          {privada ? 'Só você vê' : 'A equipe vê'}
        </label>
        <Button type="button" size="sm" onClick={adicionar} disabled={!texto.trim() || salvar.isPending}>
          {salvar.isPending && !editando ? 'Salvando…' : 'Adicionar nota'}
        </Button>
      </div>

      {isError ? (
        <p className="mt-3 text-[12px] text-red-soft">
          Não foi possível carregar as notas.{' '}
          <button type="button" onClick={() => refetch()} className="font-semibold underline">
            Tentar de novo
          </button>
        </p>
      ) : isLoading ? (
        <p className="mt-3 text-[12px] text-muted-foreground">Carregando notas…</p>
      ) : notas && notas.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2" aria-label="Notas do cliente">
          {notas.map((n) => (
            <li key={n.id} className="rounded-lg border border-border bg-surface-1 p-3">
              <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                <span className="font-semibold text-ink">{n.minha ? 'Você' : n.autor}</span>
                <span>{formatDateShort(new Date(n.criadaEm))}</span>
                {n.editadaEm && <span>· editada</span>}
                {n.privada && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border px-1.5 py-px">
                    <Lock className="size-3" aria-hidden /> Só você vê
                  </span>
                )}
              </div>
              {editando?.id === n.id ? (
                <div className="flex flex-col gap-2">
                  <Textarea
                    aria-label="Editar nota"
                    value={editando.texto}
                    maxLength={LIMITE_NOTAS}
                    rows={3}
                    onChange={(e) => setEditando({ ...editando, texto: e.target.value })}
                    className="text-[13px]"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                      <Switch
                        checked={editando.privada}
                        onCheckedChange={(v) => setEditando({ ...editando, privada: v })}
                        aria-label="Só eu vejo esta nota"
                      />
                      {editando.privada ? 'Só você vê' : 'A equipe vê'}
                    </label>
                    <div className="flex gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEditando(null)} disabled={salvar.isPending}>
                        Cancelar
                      </Button>
                      <Button type="button" size="sm" onClick={salvarEdicao} disabled={!editando.texto.trim() || salvar.isPending}>
                        Salvar
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-[13px] leading-relaxed break-words whitespace-pre-line">{n.texto}</p>
                  {(n.minha || n.podeApagar) && (
                    <div className="mt-1.5 flex gap-3">
                      {n.minha && (
                        <button
                          type="button"
                          onClick={() => setEditando({ id: n.id, texto: n.texto, privada: n.privada })}
                          className="text-[12px] font-semibold text-gold hover:underline"
                        >
                          Editar
                        </button>
                      )}
                      {n.podeApagar && (
                        <button type="button" onClick={() => setParaApagar(n)} className="text-[12px] font-semibold text-red-soft hover:underline">
                          Apagar
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[12px] text-muted-foreground">Nenhuma nota ainda.</p>
      )}

      <ConfirmDialog
        open={!!paraApagar}
        onOpenChange={(aberto) => !aberto && setParaApagar(null)}
        title="Apagar nota?"
        description="A nota sai da ficha do cliente para todo mundo."
        confirmLabel="Apagar"
        destructive
        onConfirm={() => {
          if (!paraApagar) return
          apagar.mutate(paraApagar.id, { onSuccess: () => toast.success('Nota apagada.') })
          setParaApagar(null)
        }}
      />
    </section>
  )
}

/** Preferências de atendimento (máquina, estilo, barba), editáveis pela equipe. */
export function PreferenciasClienteCard({ cliente }: { cliente: Cliente }) {
  const salvar = useUpdateCliente()
  const [editando, setEditando] = useState<PreferenciasCliente | null>(null)

  function enviar() {
    if (!editando) return
    const preferencias: PreferenciasCliente = { ...cliente.preferencias }
    for (const { campo } of CAMPOS_PREFERENCIA) {
      const valor = editando[campo]?.trim()
      if (valor) preferencias[campo] = valor
      else delete preferencias[campo]
    }
    salvar.mutate(
      { id: cliente.id, patch: { preferencias } },
      {
        onSuccess: () => {
          toast.success('Preferências salvas.')
          setEditando(null)
        },
      },
    )
  }

  return (
    <section aria-labelledby="preferencias-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="preferencias-titulo" className="text-[13px] font-semibold">
          Preferências
        </h2>
        {!editando && (
          <button
            type="button"
            onClick={() => setEditando({ ...cliente.preferencias })}
            className="text-[12px] font-semibold text-gold hover:underline"
          >
            Editar
          </button>
        )}
      </div>

      {editando ? (
        <div className="flex flex-col gap-2">
          {CAMPOS_PREFERENCIA.map(({ campo, rotulo, exemplo }) => (
            <label key={campo} className="text-[12px] text-muted-foreground">
              {rotulo}
              <Input
                value={editando[campo] ?? ''}
                maxLength={80}
                placeholder={exemplo}
                onChange={(e) => setEditando({ ...editando, [campo]: e.target.value })}
                className="mt-1 h-8 text-[13px]"
              />
            </label>
          ))}
          <div className="mt-1 flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditando(null)} disabled={salvar.isPending}>
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={enviar} disabled={salvar.isPending}>
              {salvar.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 text-[12.5px]">
          {CAMPOS_PREFERENCIA.map(({ campo, rotulo }) => (
            <div key={campo} className="flex justify-between gap-3">
              <span className="text-muted-foreground">{rotulo}</span>
              <span className="text-right">{cliente.preferencias?.[campo] ?? '—'}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/**
 * Agendamento online do cliente (proteção contra faltas): faltas registradas e
 * bloqueio manual ou automático. Bloqueado não agenda pelo site; a equipe ainda
 * encaixa pelo balcão.
 */
export function BloqueioCliente({ cliente }: { cliente: Cliente }) {
  const bloqueio = useBloqueioCliente()
  const [motivo, setMotivo] = useState('')
  const [confirmando, setConfirmando] = useState(false)

  function enviar(bloqueado: boolean) {
    bloqueio.mutate(
      { id: cliente.id, bloqueado, motivo: bloqueado ? motivo.trim() || undefined : undefined },
      {
        onSuccess: () => {
          toast.success(bloqueado ? 'Cliente bloqueado para agendar online.' : 'Cliente desbloqueado.')
          setConfirmando(false)
          setMotivo('')
        },
      },
    )
  }

  return (
    <section aria-labelledby="bloqueio-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 id="bloqueio-titulo" className="text-[13px] font-semibold">
          Agendamento online
        </h2>
        <span className="text-[11.5px] text-muted-foreground">{cliente.faltas} falta(s)</span>
      </div>

      {cliente.bloqueado ? (
        <div className="space-y-2 text-[12.5px]">
          <div role="status" className="rounded-lg border border-red-500/35 bg-red-500/10 p-2.5">
            <div className="font-semibold text-red-300">Bloqueado</div>
            {cliente.bloqueioMotivo && <div className="mt-0.5 text-muted-foreground">{cliente.bloqueioMotivo}</div>}
            {cliente.bloqueadoEm && (
              <div className="mt-0.5 text-[11px] text-muted-foreground">desde {formatDateShort(new Date(cliente.bloqueadoEm))}</div>
            )}
          </div>
          <Button type="button" size="sm" variant="outline" disabled={bloqueio.isPending} onClick={() => enviar(false)}>
            Desbloquear
          </Button>
        </div>
      ) : confirmando ? (
        <div className="space-y-2 text-[12.5px]">
          <label className="block text-muted-foreground">
            Motivo (opcional)
            <Input
              value={motivo}
              maxLength={200}
              placeholder="Ex.: faltou 3 vezes sem avisar"
              onChange={(e) => setMotivo(e.target.value)}
              className="mt-1 h-8 text-[13px]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmando(false)} disabled={bloqueio.isPending}>
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={() => enviar(true)} disabled={bloqueio.isPending}>
              Confirmar bloqueio
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2 text-[12.5px]">
          <p className="text-muted-foreground">Liberado para agendar pelo site.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirmando(true)}>
            Bloquear agendamento online
          </Button>
        </div>
      )}
    </section>
  )
}
