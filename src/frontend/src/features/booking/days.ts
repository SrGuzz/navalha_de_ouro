import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { janelaDoDia, slotsDaJanela, minutosAgora } from '@/lib/expediente'
import type { Barbearia, Barbeiro } from '@/types/domain'

export interface DiaDisponivel {
  key: string
  weekday: string
  num: string
  /** Mês abreviado ("out") — a faixa marca onde cada mês começa. */
  mes: string
}

/** Padrões quando a barbearia ainda não informou as regras (mesmos do backend). */
export const JANELA_PADRAO_DIAS = 60
export const PASSO_PADRAO_MIN = 30

/**
 * Próximos dias em que dá para agendar.
 *
 * Antes esta função pulava domingo e segunda com os índices escritos no código;
 * agora respeita o funcionamento configurado e, quando um profissional já foi
 * escolhido, também a escala dele — assim o wizard não oferece um dia que a API
 * recusaria.
 *
 * Cobre a janela inteira configurada pela barbearia (Regras › Janela de
 * agendamento): de hoje até hoje + `maxAdvanceDays`, como o backend aceita.
 * Antes eram só os 6 primeiros dias com horário, qualquer que fosse a janela.
 */
export function gerarDiasDisponiveis(barbearia?: Barbearia, barbeiro?: Barbeiro, duracaoMin = 30, agora = new Date()): DiaDisponivel[] {
  const regras = barbearia?.regras
  const janelaDias = regras?.maxAdvanceDays && regras.maxAdvanceDays > 0 ? regras.maxAdvanceDays : JANELA_PADRAO_DIAS
  const passo = regras?.slotMinutes || PASSO_PADRAO_MIN
  const antecedencia = regras?.minAdvanceMinutes ?? 0
  const dias: DiaDisponivel[] = []
  const cursor = new Date(agora)
  let percorridos = 0

  // Hoje + janelaDias, inclusive (o backend recusa só depois disso).
  while (percorridos <= janelaDias) {
    const janela = janelaDoDia(cursor.getDay(), barbearia, barbeiro)
    // Hoje só entra se ainda houver horário por vir; nos demais dias, "agora"
    // não corta nada.
    const ehHoje =
      cursor.getFullYear() === agora.getFullYear() &&
      cursor.getMonth() === agora.getMonth() &&
      cursor.getDate() === agora.getDate()
    const temHorario =
      !!janela && slotsDaJanela(janela, duracaoMin, passo, ehHoje ? minutosAgora(agora) + antecedencia : 0).length > 0

    if (temHorario) {
      dias.push({
        key: format(cursor, 'yyyy-MM-dd'),
        weekday: format(cursor, 'EEE', { locale: ptBR }).replace('.', '').toUpperCase(),
        num: String(cursor.getDate()),
        mes: format(cursor, 'MMM', { locale: ptBR }).replace('.', ''),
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
