import { useBarbearia } from '@/features/configuracoes/api'

/**
 * Barbearia ainda sem serviço, profissional ou horário (`pronto === false` em
 * GET /api/barbearia): o site só mostra o Início ("Em preparação"); nenhuma
 * outra tela do cliente fica acessível. Falha ao carregar não bloqueia — o
 * próprio backend recusa agendar numa barbearia que não está pronta.
 */
export function useEmPreparacao() {
  const { data, isLoading } = useBarbearia()
  return { emPreparacao: data?.pronto === false, carregando: isLoading }
}
