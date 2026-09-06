/**
 * "Adicionar ao Google Agenda" no fim do agendamento. Em vez de baixar um .ics
 * (que no celular vira download + passos extras), montamos o link de criação de
 * evento do Google Calendar — ao abrir, cai direto na tela de "adicionar evento"
 * já preenchida (no Android abre o app; no resto, o Google Calendar web).
 */

export interface EventoAgenda {
  titulo: string
  /** Início no horário local da barbearia (combinado com ctz abaixo). */
  inicio: Date
  duracaoMin: number
  local?: string
  descricao?: string
}

/** Fuso da barbearia — os horários do evento são interpretados nele. */
const TIMEZONE = 'America/Sao_Paulo'

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** 'YYYYMMDDTHHMMSS' com os componentes locais (o Google usa junto do ctz). */
function fmtLocal(d: Date): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  )
}

/** Link de criação de evento no Google Agenda, já preenchido. */
export function gerarLinkGoogleAgenda(evento: EventoAgenda): string {
  const fim = new Date(evento.inicio.getTime() + evento.duracaoMin * 60_000)

  // '/' fica literal nas datas (formato que o Google espera); o resto é escapado.
  const partes = [
    'action=TEMPLATE',
    `text=${encodeURIComponent(evento.titulo)}`,
    `dates=${fmtLocal(evento.inicio)}/${fmtLocal(fim)}`,
    `ctz=${encodeURIComponent(TIMEZONE)}`,
  ]
  if (evento.descricao) partes.push(`details=${encodeURIComponent(evento.descricao)}`)
  if (evento.local) partes.push(`location=${encodeURIComponent(evento.local)}`)

  return `https://calendar.google.com/calendar/render?${partes.join('&')}`
}
