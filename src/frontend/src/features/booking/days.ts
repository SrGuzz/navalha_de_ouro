import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { janelaDoDia, slotsDaJanela, minutosAgora } from '@/lib/expediente'
import type { Barbearia, Barbeiro } from '@/types/domain'

export interface DiaDisponivel {
  key: string
  weekday: string
  num: string
}

/**
 * Próximos dias em que dá para agendar.
 *
 * Antes esta função pulava domingo e segunda com os índices escritos no código;
 * agora respeita o funcionamento configurado e, quando um profissional já foi
 * escolhido, também a escala dele — assim o wizard não oferece um dia que a API
 * recusaria.
 *
 * `janelaMaxDias` limita a varredura para não girar infinito caso a barbearia
 * esteja com todos os dias fechados.
 */
export function gerarDiasDisponiveis(
  barbearia?: Barbearia,
  barbeiro?: Barbeiro,
  duracaoMin = 30,
  count = 6,
  janelaMaxDias = 60,
): DiaDisponivel[] {
  const dias: DiaDisponivel[] = []
  const cursor = new Date()
  const agora = new Date()
  let percorridos = 0

  while (dias.length < count && percorridos < janelaMaxDias) {
    const janela = janelaDoDia(cursor.getDay(), barbearia, barbeiro)
    // Hoje só entra se ainda houver horário por vir; nos demais dias, "agora"
    // não corta nada.
    const ehHoje =
      cursor.getFullYear() === agora.getFullYear() &&
      cursor.getMonth() === agora.getMonth() &&
      cursor.getDate() === agora.getDate()
    const temHorario =
      !!janela && slotsDaJanela(janela, duracaoMin, 30, ehHoje ? minutosAgora(agora) : 0).length > 0

    if (temHorario) {
      dias.push({
        key: format(cursor, 'yyyy-MM-dd'),
        weekday: format(cursor, 'EEE', { locale: ptBR }).replace('.', '').toUpperCase(),
        num: String(cursor.getDate()),
      })
    }
    cursor.setDate(cursor.getDate() + 1)
    percorridos++
  }

  return dias
}

export function formatarDiaLongo(key: string): string {
  return format(new Date(`${key}T00:00:00`), "EEE, d 'de' MMMM", { locale: ptBR })
}
