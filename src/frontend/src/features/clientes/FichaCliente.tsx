import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatDateShort } from '@/lib/format'
import type { Cliente, PreferenciasCliente } from '@/types/domain'
import { useBloqueioCliente, useUpdateCliente } from './api'

const LIMITE_NOTAS = 2000

const CAMPOS_PREFERENCIA: { campo: 'maquina' | 'estilo' | 'barba'; rotulo: string; exemplo: string }[] = [
  { campo: 'maquina', rotulo: 'Máquina', exemplo: 'Ex.: pente 2 nas laterais' },
  { campo: 'estilo', rotulo: 'Estilo', exemplo: 'Ex.: degradê baixo' },
  { campo: 'barba', rotulo: 'Barba', exemplo: 'Ex.: toalha quente' },
]

function mensagemDeErro(erro: unknown): string {
  const e = erro as { message?: string } | null
  return e?.message && !/request failed/i.test(e.message) ? e.message : 'Não foi possível salvar. Tente novamente.'
}

/**
 * Notas internas da ficha: só a equipe vê (o backend não as envia ao cliente).
 * Um texto livre por cliente, com quem editou por último.
 */
export function NotasCliente({ cliente }: { cliente: Cliente }) {
  const salvar = useUpdateCliente()
  // null = espelha o servidor; string = rascunho em edição.
  const [rascunho, setRascunho] = useState<string | null>(null)
  const texto = rascunho ?? cliente.observacoes ?? ''
  const alterado = rascunho !== null && rascunho.trim() !== (cliente.observacoes ?? '').trim()

  function enviar() {
    salvar.mutate(
      { id: cliente.id, patch: { observacoes: texto.trim() } },
      {
        onSuccess: () => {
          toast.success(texto.trim() ? 'Notas salvas.' : 'Notas apagadas.')
          setRascunho(null)
        },
        onError: (erro) => toast.error(mensagemDeErro(erro)),
      },
    )
  }

  return (
    <section aria-labelledby="notas-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 id="notas-titulo" className="text-[13px] font-semibold">
          Notas internas
        </h2>
        <span className="text-[11px] text-muted-foreground">Só a equipe vê</span>
      </div>
      <Textarea
        aria-label="Notas internas do cliente"
        value={texto}
        maxLength={LIMITE_NOTAS}
        rows={4}
        placeholder="Ex.: prefere o fim da tarde, alergia a pós-barba com álcool, sempre pede café."
        onChange={(e) => setRascunho(e.target.value)}
        className="text-[13px]"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {cliente.observacoesAtualizadasEm
            ? `Atualizado em ${formatDateShort(new Date(cliente.observacoesAtualizadasEm))}${
                cliente.observacoesAtualizadasPor ? ` por ${cliente.observacoesAtualizadasPor}` : ''
              }`
            : `${texto.length}/${LIMITE_NOTAS}`}
        </span>
        <div className="flex gap-2">
          {alterado && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setRascunho(null)} disabled={salvar.isPending}>
              Descartar
            </Button>
          )}
          <Button type="button" size="sm" onClick={enviar} disabled={!alterado || salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar notas'}
          </Button>
        </div>
      </div>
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
        onError: (erro) => toast.error(mensagemDeErro(erro)),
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
        onError: (erro) => toast.error(mensagemDeErro(erro)),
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
