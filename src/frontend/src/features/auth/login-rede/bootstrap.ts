import { authIsCurrent, authSnapshot, useAuthStore, AUTH_CHANGED, commitNetworkAdmin, withAuthLock } from '@/store/auth-store'
import type { AdminUser } from '@/store/auth-store'
import { mensagemErro } from '@/lib/http'
import { DOCS, INTENT_KEY, PENDING_KEY, allowedHost, canonical, challenge, discard, post, randomSecret, readRecord, secret, supported, storeSnapshot, restoreSnapshot, type Intent, type Pending } from './protocol'

let started = false
export async function runLoginRede(path: string, fragment: string): Promise<void> {
  if (!allowedHost() || !supported()) throw new Error('A troca segura não está disponível neste endereço ou navegador.')
  const params = new URLSearchParams(fragment)
  if (path === DOCS.iniciar) {
    sessionStorage.removeItem(PENDING_KEY)
    const intencao = secret(params, 'intencao')
    const origem = canonical(`${params.get('origem') ?? ''}${DOCS.autorizar}`, DOCS.autorizar).origin
    const origemUnidadeId = new URLSearchParams(location.search).get('origemUnidadeId')
    if (!origemUnidadeId || origem === location.origin) throw new Error('Endereço de origem inválido.')
    const snapshot = authSnapshot('admin')
    const userId = useAuthStore.getState().admin?.id
    const verifier = randomSecret(), state = randomSecret(), deadline = Date.now() + 60_000
    const initial: Pending = { state, verifier, transacaoId: '', origem, snapshot: await storeSnapshot(snapshot), userId: userId == null ? null : String(userId), expires: deadline, consuming: false }
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(initial))
    const codeChallenge = await challenge(verifier)
    if (!authIsCurrent(snapshot) || readRecord<Pending>(PENDING_KEY).state !== state) throw new Error('A sessão mudou. Recomece a troca.')
    const result = await post<{ transacaoId: string; autorizarUrl: string; expiraEm: string }>('/api/auth/rede/iniciar', { origemUnidadeId, intencao, state, codeChallenge, codeChallengeMethod: 'S256' })
    const target = canonical(result.autorizarUrl, DOCS.autorizar, origem)
    const returned = new URLSearchParams(target.hash.slice(1))
    const expires = Math.min(Date.parse(result.expiraEm), deadline)
    if (!authIsCurrent(snapshot) || !result.transacaoId || returned.get('transacaoId') !== result.transacaoId || returned.get('state') !== state || returned.get('intencao') !== intencao || !Number.isFinite(expires) || expires <= Date.now() || expires > Date.now() + 60_000) throw new Error('A solicitação de troca expirou ou a sessão mudou.')
    const pending: Pending = { ...initial, transacaoId: result.transacaoId, expires }
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
    location.replace(target.href)
  } else if (path === DOCS.autorizar) {
    const intent = readRecord<Intent>(INTENT_KEY)
    const snapshot = await restoreSnapshot(intent.snapshot)
    const state = secret(params, 'state'), intencao = secret(params, 'intencao')
    const transacaoId = params.get('transacaoId')
    if (!transacaoId || params.getAll('transacaoId').length !== 1 || intencao !== intent.intencao || intent.origem !== location.origin || intent.expires <= Date.now() || !authIsCurrent(snapshot) || !snapshot.token) throw new Error('A sessão de origem mudou ou esta troca não pertence a esta aba.')
    sessionStorage.removeItem(INTENT_KEY)
    const { callbackUrl } = await post<{ callbackUrl: string }>('/api/auth/rede/autorizar', { transacaoId, state, intencao: intent.intencao, destinoUnidadeId: intent.destinoUnidadeId }, snapshot.token)
    const target = canonical(callbackUrl, DOCS.retorno, intent.destino)
    const returned = new URLSearchParams(target.hash.slice(1))
    if (!authIsCurrent(snapshot) || returned.get('transacaoId') !== transacaoId || returned.get('state') !== state || intent.expires <= Date.now()) throw new Error('A sessão mudou. A troca não foi concluída.')
    secret(returned, 'codigo')
    location.replace(target.href)
  } else if (path === DOCS.retorno) {
    const pending = readRecord<Pending>(PENDING_KEY)
    const snapshot = await restoreSnapshot(pending.snapshot)
    const codigo = secret(params, 'codigo'), state = secret(params, 'state')
    if (pending.consuming || pending.transacaoId !== params.get('transacaoId') || params.getAll('transacaoId').length !== 1 || state !== pending.state || pending.expires <= Date.now() || !authIsCurrent(snapshot)) throw new Error('Esta troca expirou, já foi usada ou a sessão mudou.')
    await withAuthLock(() => {
      const fresh = readRecord<Pending>(PENDING_KEY)
      if (fresh.consuming || fresh.transacaoId !== pending.transacaoId || !authIsCurrent(snapshot) || pending.expires <= Date.now()) throw new Error('A sessão mudou ou esta troca já foi usada.')
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...pending, consuming: true }))
    })
    let issued: string | null = null, applied = false
    try {
      const { token, user } = await post<{ token: string; user: AdminUser }>('/api/auth/rede/trocar', { transacaoId: pending.transacaoId, codigo, state, codeVerifier: pending.verifier })
      issued = typeof token === 'string' ? token : null
      if (!issued || !user || !['dono', 'gerente'].includes(user.perfil) || (pending.userId !== null && String(user.id) !== pending.userId) || !authIsCurrent(snapshot)) throw new Error('Já existe outra conta nesta unidade ou a sessão mudou. Nenhuma conta foi substituída.')
      const me = await fetch('/api/auth/me', { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } })
      if (!me.ok) throw new Error('A sessão da unidade não está mais válida.')
      const current = await me.json() as AdminUser
      if (String(current.id) !== String(user.id) || !['dono', 'gerente'].includes(current.perfil) || pending.expires <= Date.now()) throw new Error('A sessão da unidade mudou ou a troca expirou.')
      applied = await commitNetworkAdmin(token, current, { ...snapshot, deadline: pending.expires }, () => {
        const fresh = readRecord<Pending>(PENDING_KEY)
        return fresh.consuming && fresh.transacaoId === pending.transacaoId && fresh.state === state && fresh.verifier === pending.verifier
      })
      if (!applied) throw new Error('A sessão mudou. Nenhuma conta foi substituída.')
      location.replace('/admin')
    } finally {
      sessionStorage.removeItem(PENDING_KEY)
      if (issued && !applied) await discard(issued)
    }
  } else throw new Error('Endereço de acesso inválido.')
}
export async function startLoginRede(path: string, fragment: string): Promise<void> {
  if (started) return
  started = true
  const root = document.getElementById('root')!
  root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite'); root.setAttribute('aria-busy', 'true')
  root.textContent = 'Preparando a troca de unidade…'
  let back = '/admin'
  let backLabel = path === DOCS.autorizar ? ' Voltar à unidade de origem e recomeçar' : ' Voltar ao painel desta unidade'
  try {
    const pending = readRecord<Pending>(PENDING_KEY)
    if (path === DOCS.retorno && pending.transacaoId) {
      back = canonical(`${pending.origem}/admin`, '/admin').href
      backLabel = ' Voltar à unidade de origem e recomeçar'
    }
  } catch { /* no validated return transaction in this tab */ }
  const invalidate = (event?: Event) => {
    if (event && (event as CustomEvent<{context: string}>).detail?.context !== 'admin') return
    sessionStorage.removeItem(INTENT_KEY); sessionStorage.removeItem(PENDING_KEY)
  }
  window.addEventListener(AUTH_CHANGED, invalidate)
  try { await runLoginRede(path, fragment) }
  catch (error) {
    invalidate()
    root.removeAttribute('aria-busy'); root.setAttribute('role', 'alert')
    root.textContent = mensagemErro(error)
    const link = document.createElement('a'); link.href = '/admin/login'; link.textContent = ' Entrar nesta unidade'; root.append(link)
    const origin = document.createElement('a'); origin.href = back; origin.textContent = backLabel; root.append(origin)
  } finally { window.removeEventListener(AUTH_CHANGED, invalidate) }
}
