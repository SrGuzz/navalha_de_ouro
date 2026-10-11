import { useBarbearia } from '@/features/configuracoes/api'
import { useAplicarAparencia } from '@/lib/useAplicarAparencia'

/**
 * Aplica o tema e a cor de destaque da barbearia enquanto o cliente está no
 * site (montado no layout do site e nas telas de entrar/cadastrar). Ao sair —
 * para o painel, por exemplo — o visual volta ao padrão. "Automático" segue a
 * preferência do aparelho e muda junto se o visitante trocar.
 */
export function AparenciaDoSite() {
  const { data } = useBarbearia()
  useAplicarAparencia(data?.aparencia, 'site')
  return null
}
