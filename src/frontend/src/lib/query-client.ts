import { MutationCache, QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, mensagemErro } from './http'
import { AUTH_CHANGED, authContext, authIsCurrent, authSnapshot, type AuthSnapshot } from '@/store/auth-store'
import { useBookingStore } from '@/features/booking/store'

const mutationSessions = new WeakMap<object, AuthSnapshot>()

export const queryClient = new QueryClient({
  // Rede de segurança para escritas: sem isto, uma mutação que falha (422 de
  // validação, 500 do backend, rede fora) não deixa rastro nenhum na tela — a
  // ação simplesmente parece não ter acontecido. Os call sites continuam
  // livres para tratar o erro por conta própria quando quiserem algo melhor.
  mutationCache: new MutationCache({
    onMutate: (_variables, mutation) => { mutationSessions.set(mutation, authSnapshot(authContext())) },
    onSuccess: (_data, _variables, _context, mutation) => {
      const snapshot = mutationSessions.get(mutation)
      if (snapshot && !authIsCurrent(snapshot)) throw new ApiError(409, 'A sessão mudou.', undefined, 'auth_context_changed')
    },
    onError: (error, _vars, _ctx, mutation) => {
      const snapshot = mutationSessions.get(mutation)
      if ((snapshot && !authIsCurrent(snapshot)) || (error instanceof ApiError && error.code === 'auth_context_changed')) return
      // Quem já mostra o erro no próprio formulário marca `meta.erroTratado`.
      if (mutation.meta?.erroTratado) return
      // Mensagem traduzida por tipo de erro: nunca o texto cru do servidor
      // ("Server Error", "Too Many Attempts.") nem nomes internos.
      toast.error(mensagemErro(error))
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
      // Ao voltar a conexão as consultas são refeitas (padrão do React Query).
    },
    mutations: {
      // Offline, a mutation FALHA na hora (ver exigirConexao em lib/http) em vez
      // de ficar pausada e ser reenviada sozinha quando a rede voltar — nada de
      // agendamento ou pagamento "enfileirado".
      networkMode: 'always',
    },
  },
})

// Fires before adopting a changed identity, in this tab and through storage
// events in other tabs. Cancelled queries cannot refill the cleared cache.
window.addEventListener(AUTH_CHANGED, () => {
  void queryClient.cancelQueries()
  queryClient.clear()
  useBookingStore.getState().reset()
})
