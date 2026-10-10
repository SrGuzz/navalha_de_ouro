import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

export function formatBRL(value: number): string {
  return currencyFormatter.format(value)
}

export function formatDateLong(date: Date | number): string {
  return format(date, "EEEE, d 'de' MMMM", { locale: ptBR })
}

export function formatDateShort(date: Date | number): string {
  return format(date, 'dd/MM/yyyy', { locale: ptBR })
}

/** Nota de avaliação com uma casa decimal, no formato brasileiro (5,0 · 4,9). */
export function formatNota(nota: number | null | undefined): string {
  return Number(nota ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

export function formatMinutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h}:${String(m).padStart(2, '0')}`
}

export function initials(nome: string): string {
  return nome
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}
