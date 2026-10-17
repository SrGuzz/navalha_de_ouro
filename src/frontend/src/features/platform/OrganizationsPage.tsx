import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { QueryError } from '@/components/shared/QueryError'
import { mensagemErro } from '@/lib/http'
import {
  addOrganizationUnit, createOrganization, getOrganization, listOrganizations, listPlans, listTenants, removeOrganizationUnit, setUnitCoverage, updateOrganization,
  type OrganizationDetail, type OrganizationRow, type OrganizationUnit,
} from './api'
import { EmptyState, PageHeader, StatusBadge } from './components'
import { AcessosAoConsolidado, CopiarConfiguracoes } from './RedeConfiguracoes'
import { LoginGestores } from './LoginGestores'

const NOME_MIN = 3
const NOME_MAX = 120

/** Mesmo formato do subdomínio das barbearias (App\Rules\Subdomain). */
const FORMATO_ENDERECO = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])?$/

/** Enquanto digita: minúsculas, só letras, números e hífen (sem hífen duplicado). */
function normalizarEndereco(texto: string): string {
  return texto.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+/, '')
}

function erroDoNome(nome: string): string | null {
  const n = nome.trim()
  if (n.length < NOME_MIN) return `O nome precisa de pelo menos ${NOME_MIN} letras.`
  if (n.length > NOME_MAX) return `O nome pode ter no máximo ${NOME_MAX} caracteres.`
  return null
}

function erroDoEndereco(endereco: string): string | null {
  const e = endereco.replace(/-+$/, '')
  if (e === '') return null
  return FORMATO_ENDERECO.test(e) ? null : 'Use de 3 a 60 caracteres: letras minúsculas, números e hífen.'
}

const AVISO_ENDERECO =
  'Opcional. Reserva o endereço da rede no mesmo espaço dos subdomínios das barbearias. O site da rede ainda não funciona: cada unidade continua no próprio endereço.'

const AVISO_SITUACAO =
  'Desativar a rede encerra os acessos de troca entre unidades. A operação e a cobrança das unidades continuam independentes.'

const chaveLista = ['platform', 'organizations'] as const
const chaveDetalhe = (id: string) => ['platform', 'organization', id] as const

/** Redes de barbearias: agrupam unidades existentes; cada uma continua com o próprio endereço e operação. */
export function OrganizationsPage() {
  const qc = useQueryClient()
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: chaveLista, queryFn: listOrganizations })
  const [nome, setNome] = useState('')
  const [endereco, setEndereco] = useState('')
  const [tentou, setTentou] = useState(false)

  const criar = useMutation({
    mutationFn: () => {
      const slug = endereco.replace(/-+$/, '')
      return createOrganization({ nome: nome.trim(), ...(slug ? { slug } : {}) })
    },
    onSuccess: () => {
      toast.success('Rede criada. Agora inclua as unidades.')
      setNome('')
      setEndereco('')
      setTentou(false)
      qc.invalidateQueries({ queryKey: chaveLista })
    },
    meta: { erroTratado: true },
  })

  const problemaNome = erroDoNome(nome)
  const problemaEndereco = erroDoEndereco(endereco)
  const mostrarNome = tentou && problemaNome
  const mostrarEndereco = (tentou || endereco.length >= 3) && problemaEndereco

  return (
    <div>
      <PageHeader title="Redes" subtitle="Barbearias com mais de uma unidade. Cada unidade continua com o próprio endereço, equipe e agenda." />

      <form
        className="mb-4 flex flex-wrap items-start gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setTentou(true)
          if (!problemaNome && !problemaEndereco && !criar.isPending) criar.mutate()
        }}
      >
        <div>
          <label htmlFor="nova-rede" className="mb-1 block text-[12px] text-muted-foreground">Nova rede</label>
          <Input
            id="nova-rede"
            value={nome}
            maxLength={NOME_MAX}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Barbearias Premium"
            className="h-9 w-72 max-w-full"
            aria-invalid={mostrarNome ? true : undefined}
            aria-describedby={mostrarNome ? 'nova-rede-erro' : undefined}
          />
          {mostrarNome && <p id="nova-rede-erro" className="mt-1 text-[12px] text-red-soft">{problemaNome}</p>}
        </div>
        <div>
          <label htmlFor="nova-rede-endereco" className="mb-1 block text-[12px] text-muted-foreground">Endereço da rede</label>
          <Input
            id="nova-rede-endereco"
            value={endereco}
            maxLength={60}
            onChange={(e) => setEndereco(normalizarEndereco(e.target.value))}
            placeholder="ex.: premium"
            className="h-9 w-56 max-w-full"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={mostrarEndereco ? true : undefined}
            aria-describedby={mostrarEndereco ? 'nova-rede-endereco-erro nova-rede-endereco-ajuda' : 'nova-rede-endereco-ajuda'}
          />
          {mostrarEndereco && <p id="nova-rede-endereco-erro" className="mt-1 text-[12px] text-red-soft">{problemaEndereco}</p>}
        </div>
        <Button type="submit" size="sm" className="mt-[22px]" disabled={criar.isPending} aria-busy={criar.isPending || undefined}>
          Criar rede
        </Button>
        <p id="nova-rede-endereco-ajuda" className="w-full max-w-2xl text-[11.5px] text-muted-2">{AVISO_ENDERECO}</p>
        {criar.isError && <p role="alert" className="w-full text-[12px] text-red-soft">{mensagemErro(criar.error)}</p>}
      </form>

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.length === 0 ? (
        <EmptyState>Nenhuma rede ainda.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rede</TableHead>
                <TableHead>Endereço</TableHead>
                <TableHead>Matriz</TableHead>
                <TableHead className="text-right">Unidades</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((o) => (
                <TableRow key={o.id}>
                  <TableCell><Link to={`/platform/redes/${o.id}`} className="font-semibold text-ink hover:text-gold">{o.nome}</Link></TableCell>
                  <TableCell className="text-muted-foreground">{o.slug ?? '—'}</TableCell>
                  <TableCell className="text-muted-foreground">{o.matrizNome ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.unidades}</TableCell>
                  <TableCell><StatusDaRede status={o.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function StatusDaRede({ status }: { status: OrganizationRow['status'] }) {
  return <StatusBadge status={status === 'active' ? 'active' : 'inactive'} />
}

export function OrganizationDetailPage() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const { data: org, isLoading, isError, error, refetch } = useQuery({
    queryKey: chaveDetalhe(id),
    queryFn: () => getOrganization(id),
    enabled: id !== '',
  })
  const [busca, setBusca] = useState('')
  const [tirando, setTirando] = useState<OrganizationUnit | null>(null)
  /** Troca de matriz aguardando confirmação: `novaMatriz` null = deixar a rede sem matriz. */
  const [matrizPedida, setMatrizPedida] = useState<{ unidade: OrganizationUnit; novaMatriz: string | null } | null>(null)
  const [confirmarDesativar, setConfirmarDesativar] = useState(false)
  /** Mudança de quem paga a unidade aguardando confirmação. */
  const [coberturaPedida, setCoberturaPedida] = useState<{ unidade: OrganizationUnit; cobrir: boolean } | null>(null)
  const [planoProprio, setPlanoProprio] = useState('')
  const planos = useQuery({ queryKey: ['platform', 'plans'], queryFn: listPlans, enabled: coberturaPedida?.cobrir === false })

  const termo = busca.trim()
  // semRede: só barbearias independentes; quem está em outra rede não é candidata.
  const paramsBusca = { busca: termo, semRede: 1, page: 1, perPage: 8 }
  const candidatas = useQuery({
    queryKey: ['platform', 'tenants', paramsBusca],
    queryFn: () => listTenants(paramsBusca),
    enabled: termo.length >= 2,
    placeholderData: keepPreviousData,
  })

  const atualizar = () => {
    qc.invalidateQueries({ queryKey: chaveDetalhe(id) })
    qc.invalidateQueries({ queryKey: chaveLista })
    // O detalhe de cada barbearia mostra a rede dela.
    qc.invalidateQueries({ queryKey: ['platform', 'tenant'] })
  }

  const incluir = useMutation({
    mutationFn: (tenantId: string) => addOrganizationUnit(id, tenantId),
    onSuccess: () => { toast.success('Unidade incluída na rede.'); setBusca(''); atualizar() },
    meta: { erroTratado: true },
  })
  const tirar = useMutation({
    mutationFn: (tenantId: string) => removeOrganizationUnit(id, tenantId),
    onSuccess: () => { toast.success('Unidade tirada da rede.'); setTirando(null); atualizar() },
    meta: { erroTratado: true },
  })
  const trocarMatriz = useMutation({
    mutationFn: (matrizId: string | null) => updateOrganization(id, { matrizId }),
    onSuccess: (_d, matrizId) => {
      toast.success(matrizId === null ? 'A rede ficou sem matriz.' : 'Matriz atualizada.')
      setMatrizPedida(null)
      atualizar()
    },
    meta: { erroTratado: true },
  })
  const cobertura = useMutation({
    mutationFn: ({ tenantId, cobrir, saasPlanId }: { tenantId: string; cobrir: boolean; saasPlanId?: string }) =>
      setUnitCoverage(id, tenantId, cobrir ? { cobrir: true } : { cobrir: false, saasPlanId: saasPlanId ?? '' }),
    onSuccess: (_d, { cobrir }) => {
      toast.success(cobrir ? 'A matriz passou a pagar esta unidade.' : 'A unidade voltou a pagar a própria mensalidade.')
      setCoberturaPedida(null)
      atualizar()
    },
    meta: { erroTratado: true },
  })
  const pedirCobertura = (unidade: OrganizationUnit, cobrir: boolean) => {
    cobertura.reset()
    setPlanoProprio('')
    setCoberturaPedida({ unidade, cobrir })
  }
  const pedirMatriz = (unidade: OrganizationUnit, novaMatriz: string | null) => {
    trocarMatriz.reset()
    setMatrizPedida({ unidade, novaMatriz })
  }
  const mudarStatus = useMutation({
    mutationFn: (status: OrganizationRow['status']) => updateOrganization(id, { status }),
    onSuccess: (_d, status) => {
      toast.success(status === 'active' ? 'Rede reativada.' : 'Rede desativada.')
      setConfirmarDesativar(false)
      atualizar()
    },
    meta: { erroTratado: true },
  })

  if (isError) {
    return (
      <div className="space-y-3">
        <QueryError error={error} onRetry={() => refetch()} />
        <Button asChild variant="outline" size="sm"><Link to="/platform/redes">← Voltar para redes</Link></Button>
      </div>
    )
  }
  if (isLoading || !org) return <div className="text-sm text-muted-foreground">Carregando…</div>

  const naRede = new Set(org.unidadesLista.map((u) => u.id))
  const resultados = (candidatas.data?.data ?? []).filter((t) => !naRede.has(t.id))
  const unidadeOcupada = trocarMatriz.isPending || tirar.isPending || cobertura.isPending
  const matrizNome = org.matrizNome ?? 'a matriz'

  return (
    <div>
      <PageHeader
        title={org.nome}
        subtitle={`${org.unidades} ${org.unidades === 1 ? 'unidade' : 'unidades'}${org.status !== 'active' ? ' · desativada' : ''}`}
        action={<Button asChild variant="outline" size="sm"><Link to="/platform/redes">← Voltar</Link></Button>}
      />

      <div className="grid gap-4 md:grid-cols-3">
        <section aria-labelledby="unidades-titulo" className="rounded-xl border border-border bg-surface-2 p-4 md:col-span-2">
          <h2 id="unidades-titulo" className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Unidades</h2>
          {org.unidadesLista.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Nenhuma unidade ainda. Busque ao lado as barbearias que fazem parte da rede.</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {org.unidadesLista.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <Link to={`/platform/tenants/${u.id}`} className="font-semibold text-ink hover:text-gold">{u.nome}</Link>
                    {u.matriz && <span className="ml-2 rounded-full bg-gold/10 px-2 py-0.5 text-[11px] font-semibold text-gold">Matriz</span>}
                    {u.coberta && <span className="ml-2 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-semibold text-ink">Paga pela matriz</span>}
                    <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                      <span>{u.subdomain}</span>
                      <StatusBadge status={u.status} />
                    </div>
                  </div>
                  {u.matriz && org.unidadesLista.length === 1 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={unidadeOcupada}
                      onClick={() => pedirMatriz(u, null)}
                      aria-label={`Deixar a rede sem matriz (${u.nome})`}
                    >
                      Deixar sem matriz
                    </Button>
                  )}
                  {!u.matriz && (
                    <div className="flex flex-wrap gap-1.5">
                      {org.matrizId && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={unidadeOcupada}
                          onClick={() => pedirCobertura(u, !u.coberta)}
                          aria-label={u.coberta ? `Deixar de cobrir ${u.nome}` : `A matriz paga ${u.nome}`}
                        >
                          {u.coberta ? 'Deixar de cobrir' : 'Matriz paga esta unidade'}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={unidadeOcupada}
                        onClick={() => pedirMatriz(u, u.id)}
                        aria-label={`Tornar ${u.nome} a matriz`}
                      >
                        Tornar matriz
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={unidadeOcupada}
                        onClick={() => { tirar.reset(); setTirando(u) }}
                        aria-label={`Tirar ${u.nome} da rede`}
                      >
                        Tirar da rede
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {org.unidadesLista.length > 0 && (
            <p className="mt-2 text-[11.5px] text-muted-2">
              A matriz não sai da rede diretamente: escolha outra matriz antes. Se ela for a única unidade (por exemplo, incluída por engano), deixe a rede sem matriz e depois tire a unidade.
            </p>
          )}
        </section>

        <div className="space-y-4">
          <section aria-labelledby="incluir-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
            <h2 id="incluir-titulo" className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Incluir unidade</h2>
            <label htmlFor="busca-unidade" className="mb-1 block text-[12px] text-muted-foreground">Buscar barbearia</label>
            <Input
              id="busca-unidade"
              type="search"
              value={busca}
              onChange={(e) => { setBusca(e.target.value); incluir.reset() }}
              placeholder="Nome ou subdomínio"
              className="h-9"
            />
            {incluir.isError && <p role="alert" className="mt-2 text-[12px] text-red-soft">{mensagemErro(incluir.error)}</p>}
            {termo.length >= 2 && (
              <div className="mt-2" aria-live="polite">
                {candidatas.isError ? (
                  <p className="text-[12px] text-red-soft">{mensagemErro(candidatas.error)}</p>
                ) : candidatas.isLoading ? (
                  <p className="text-[12px] text-muted-foreground">Buscando…</p>
                ) : resultados.length === 0 ? (
                  <p className="text-[12px] text-muted-foreground">Nenhuma barbearia independente encontrada.</p>
                ) : (
                  <ul className="space-y-1">
                    {resultados.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="min-w-0 truncate">{t.nome} <span className="text-muted-2">· {t.subdomain}</span></span>
                        <Button size="sm" variant="outline" disabled={incluir.isPending} onClick={() => incluir.mutate(t.id)} aria-label={`Incluir ${t.nome}`}>
                          Incluir
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <p className="mt-2 text-[11.5px] text-muted-2">Só aparecem barbearias que não estão em nenhuma rede. Incluir não muda a operação, a equipe nem a cobrança dela.</p>
          </section>

          <DadosDaRede key={`${org.id}:${org.nome}:${org.slug ?? ''}`} org={org} onSalvo={atualizar} />

          <section aria-labelledby="situacao-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
            <h2 id="situacao-titulo" className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Situação</h2>
            <div className="mb-2"><StatusDaRede status={org.status} /></div>
            {org.status === 'active' ? (
              <Button size="sm" variant="outline" disabled={mudarStatus.isPending} onClick={() => { mudarStatus.reset(); setConfirmarDesativar(true) }}>
                Desativar rede
              </Button>
            ) : (
              <Button size="sm" disabled={mudarStatus.isPending} aria-busy={mudarStatus.isPending || undefined} onClick={() => mudarStatus.mutate('active')}>
                Reativar rede
              </Button>
            )}
            {mudarStatus.isError && !confirmarDesativar && (
              <p role="alert" className="mt-2 text-[12px] text-red-soft">{mensagemErro(mudarStatus.error)}</p>
            )}
            <p className="mt-2 text-[11.5px] text-muted-2">{AVISO_SITUACAO}</p>
          </section>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div className="md:col-span-2">
          <CopiarConfiguracoes key={org.id} org={org} />
        </div>
        <AcessosAoConsolidado key={org.id} org={org} />
      </div>

      <LoginGestores key={org.id} org={org} />

      <ConfirmDialog
        open={tirando !== null}
        onOpenChange={(aberto) => { if (!aberto) setTirando(null) }}
        title="Tirar unidade da rede?"
        description={tirando ? `${tirando.nome} volta a ser uma barbearia independente. A operação dela não muda.` : ''}
        confirmLabel="Tirar da rede"
        pending={tirar.isPending}
        closeOnConfirm={false}
        onConfirm={() => { if (tirando) tirar.mutate(tirando.id) }}
      >
        {tirar.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(tirar.error)}</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={matrizPedida !== null}
        onOpenChange={(aberto) => { if (!aberto) setMatrizPedida(null) }}
        title={matrizPedida?.novaMatriz === null ? 'Deixar a rede sem matriz?' : 'Trocar a matriz da rede?'}
        description={
          !matrizPedida
            ? ''
            : matrizPedida.novaMatriz === null
              ? `${matrizPedida.unidade.nome} deixa de ser a matriz e poderá ser tirada da rede. A operação dela não muda.`
              : `${matrizPedida.unidade.nome} passa a ser a matriz da rede. A operação e a cobrança das unidades não mudam.`
        }
        confirmLabel={matrizPedida?.novaMatriz === null ? 'Deixar sem matriz' : 'Tornar matriz'}
        destructive={false}
        pending={trocarMatriz.isPending}
        closeOnConfirm={false}
        onConfirm={() => { if (matrizPedida) trocarMatriz.mutate(matrizPedida.novaMatriz) }}
      >
        {trocarMatriz.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(trocarMatriz.error)}</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={coberturaPedida !== null}
        onOpenChange={(aberto) => { if (!aberto) setCoberturaPedida(null) }}
        title={coberturaPedida?.cobrir ? 'A matriz vai pagar esta unidade?' : 'Deixar de cobrir esta unidade?'}
        description={
          !coberturaPedida
            ? ''
            : coberturaPedida.cobrir
              ? `${coberturaPedida.unidade.nome} passa a usar o plano de ${matrizNome}, que paga a mensalidade. ${
                  coberturaPedida.unidade.assinaturaPropria
                    ? 'A assinatura própria dela será encerrada e as cobranças em aberto dela, canceladas no Asaas.'
                    : 'Ela não tem assinatura própria em andamento.'
                } Lembre de ajustar o valor combinado da matriz.`
              : `${coberturaPedida.unidade.nome} volta a pagar a própria mensalidade, sem teste grátis. Escolha o plano dela.`
        }
        confirmLabel={coberturaPedida?.cobrir ? 'Matriz paga' : 'Deixar de cobrir'}
        destructive={!coberturaPedida?.cobrir}
        pending={cobertura.isPending}
        closeOnConfirm={false}
        onConfirm={() => {
          if (!coberturaPedida || (!coberturaPedida.cobrir && !planoProprio)) return
          cobertura.mutate({ tenantId: coberturaPedida.unidade.id, cobrir: coberturaPedida.cobrir, saasPlanId: planoProprio })
        }}
      >
        {coberturaPedida?.cobrir === false && (
          <div>
            <label htmlFor="plano-proprio" className="mb-1 block text-[12px] text-muted-foreground">Plano da unidade</label>
            <Select value={planoProprio} onValueChange={setPlanoProprio}>
              <SelectTrigger id="plano-proprio" className="h-9 w-full"><SelectValue placeholder="Selecionar plano" /></SelectTrigger>
              <SelectContent>
                {(planos.data ?? []).filter((p) => p.ativo).map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!planoProprio && <p className="mt-1 text-[11.5px] text-muted-2">Escolha o plano para continuar.</p>}
          </div>
        )}
        {cobertura.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(cobertura.error)}</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmarDesativar}
        onOpenChange={setConfirmarDesativar}
        title="Desativar a rede?"
        description={`${AVISO_SITUACAO} A rede pode ser reativada depois.`}
        confirmLabel="Desativar rede"
        pending={mudarStatus.isPending}
        closeOnConfirm={false}
        onConfirm={() => mudarStatus.mutate('disabled')}
      >
        {mudarStatus.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(mudarStatus.error)}</p>}
      </ConfirmDialog>
    </div>
  )
}

/** Nome e endereço reservado da rede. Endereço vazio libera o que estava reservado. */
function DadosDaRede({ org, onSalvo }: { org: OrganizationDetail; onSalvo: () => void }) {
  const [nome, setNome] = useState(org.nome)
  const [endereco, setEndereco] = useState(org.slug ?? '')
  const [tentou, setTentou] = useState(false)

  const slug = endereco.replace(/-+$/, '')
  const patch: { nome?: string; slug?: string | null } = {}
  if (nome.trim() !== org.nome) patch.nome = nome.trim()
  if (slug !== (org.slug ?? '')) patch.slug = slug === '' ? null : slug
  const mudou = Object.keys(patch).length > 0

  const salvar = useMutation({
    mutationFn: () => updateOrganization(org.id, patch),
    onSuccess: () => { toast.success('Rede atualizada.'); onSalvo() },
    meta: { erroTratado: true },
  })

  const problemaNome = erroDoNome(nome)
  const problemaEndereco = erroDoEndereco(endereco)
  const mostrarNome = tentou && problemaNome
  const mostrarEndereco = (tentou || endereco.length >= 3) && problemaEndereco

  return (
    <section aria-labelledby="dados-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <h2 id="dados-titulo" className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Dados da rede</h2>
      <form
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setTentou(true)
          if (mudou && !problemaNome && !problemaEndereco && !salvar.isPending) salvar.mutate()
        }}
      >
        <div>
          <label htmlFor="rede-nome" className="mb-1 block text-[12px] text-muted-foreground">Nome</label>
          <Input
            id="rede-nome"
            value={nome}
            maxLength={NOME_MAX}
            onChange={(e) => setNome(e.target.value)}
            className="h-9"
            aria-invalid={mostrarNome ? true : undefined}
            aria-describedby={mostrarNome ? 'rede-nome-erro' : undefined}
          />
          {mostrarNome && <p id="rede-nome-erro" className="mt-1 text-[12px] text-red-soft">{problemaNome}</p>}
        </div>
        <div>
          <label htmlFor="rede-endereco" className="mb-1 block text-[12px] text-muted-foreground">Endereço da rede</label>
          <Input
            id="rede-endereco"
            value={endereco}
            maxLength={60}
            onChange={(e) => setEndereco(normalizarEndereco(e.target.value))}
            placeholder="ex.: premium"
            className="h-9"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={mostrarEndereco ? true : undefined}
            aria-describedby={mostrarEndereco ? 'rede-endereco-erro rede-endereco-ajuda' : 'rede-endereco-ajuda'}
          />
          {mostrarEndereco && <p id="rede-endereco-erro" className="mt-1 text-[12px] text-red-soft">{problemaEndereco}</p>}
          <p id="rede-endereco-ajuda" className="mt-1 text-[11.5px] text-muted-2">
            {AVISO_ENDERECO} Deixe vazio para liberar o endereço.
          </p>
        </div>
        <Button type="submit" size="sm" disabled={!mudou || salvar.isPending} aria-busy={salvar.isPending || undefined}>
          Salvar dados
        </Button>
        {salvar.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(salvar.error)}</p>}
      </form>
    </section>
  )
}
