import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { formatBRL } from '@/lib/format'

/* ------------------------------------------------------------ formatação */

const numero = (n: number, casas = 1) => n.toLocaleString('pt-BR', { maximumFractionDigits: casas })

export const fmt = {
  pct: (n: number | null | undefined) => (n == null ? '—' : `${numero(n)}%`),
  brl: (n: number | null | undefined) => (n == null ? '—' : formatBRL(n)),
  num: (n: number | null | undefined, casas = 1) => (n == null ? '—' : numero(n, casas)),
  dias: (n: number | null | undefined) => (n == null ? '—' : `${numero(n)} ${n === 1 ? 'dia' : 'dias'}`),
  /** "2026-10-05" → "05/10" */
  dia: (d: string | null | undefined) => (d ? format(parseISO(d), 'dd/MM') : '—'),
  /** "2026-10-05" → "05/10/2026" */
  data: (d: string | null | undefined) => (d ? format(parseISO(d), 'dd/MM/yyyy') : '—'),
  /** "2026-10" → "Out" */
  mes: (m: string) => format(parseISO(`${m}-01`), 'MMM', { locale: ptBR }).replace(/^\w/, (c) => c.toUpperCase()).replace('.', ''),
  /** "2026-10" → "Out/26" */
  mesAno: (m: string) => format(parseISO(`${m}-01`), "MMM'/'yy", { locale: ptBR }).replace(/^\w/, (c) => c.toUpperCase()).replace('.', ''),
  /** 0 → "hoje"; 1 → "ontem"; 5 → "há 5 dias" */
  ha: (dias: number | null | undefined) => (dias == null ? '—' : dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${numero(dias, 0)} dias`),
}

export const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
export const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

/** Link do WhatsApp com a mensagem já escrita (api.whatsapp.com mantém os acentos e emojis). */
export function linkWhatsApp(telefone: string | null | undefined, texto: string): string | null {
  const digitos = (telefone ?? '').replace(/\D/g, '')
  if (digitos.length < 10) return null
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos
  return `https://api.whatsapp.com/send?phone=${numero}&text=${encodeURIComponent(texto)}`
}
