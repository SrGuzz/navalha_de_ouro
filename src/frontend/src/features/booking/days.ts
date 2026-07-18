import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'

export interface DiaDisponivel {
  key: string
  weekday: string
  num: string
}

export function gerarDiasDisponiveis(count = 6): DiaDisponivel[] {
  const dias: DiaDisponivel[] = []
  const cursor = new Date()
  while (dias.length < count) {
    const dow = cursor.getDay()
    if (dow !== 0 && dow !== 1) {
      dias.push({
        key: cursor.toISOString().slice(0, 10),
        weekday: format(cursor, 'EEE', { locale: ptBR }).replace('.', '').toUpperCase(),
        num: String(cursor.getDate()),
      })
    }
    cursor.setDate(cursor.getDate() + 1)
  }
  return dias
}

export function formatarDiaLongo(key: string): string {
  return format(new Date(`${key}T00:00:00`), "EEE, d 'de' MMMM", { locale: ptBR })
}
