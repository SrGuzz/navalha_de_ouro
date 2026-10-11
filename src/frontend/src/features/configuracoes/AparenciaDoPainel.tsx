import { useBarbearia } from '@/features/configuracoes/api'
import { aparenciaLembrada } from '@/lib/aparencia'
import { useAplicarAparencia } from '@/lib/useAplicarAparencia'
import { useAuthStore } from '@/store/auth-store'

/**
 * Aparência do painel da barbearia: o modo (escuro, claro ou automático) é a
 * preferência de quem está logado; a cor de destaque é a do tema que está no
 * site (padrão dourado sem o recurso Pro). Antes do login — ou com
 * `buscarCor` desligado (painel restrito ou carregando, que não buscam dados)
 * — vale o que este aparelho usou da última vez. A plataforma não usa.
 */
export function AparenciaDoPainel({ buscarCor = true }: { buscarCor?: boolean }) {
  const temaPainel = useAuthStore((s) => s.admin?.temaPainel)
  const { data } = useBarbearia(buscarCor)
  const barbearia = buscarCor ? data : undefined
  const lembrada = aparenciaLembrada('painel')

  useAplicarAparencia(
    {
      tema: temaPainel ?? lembrada?.tema ?? 'escuro',
      corDestaque: barbearia?.aparencia ? barbearia.aparencia.corDestaque : (lembrada?.corDestaque ?? null),
    },
    'painel',
  )
  return null
}
