/**
 * Geração de evento de calendário (.ics / iCalendar) para "Adicionar ao
 * calendário" no fim do agendamento. Um arquivo .ics é o formato universal —
 * o app de calendário padrão do aparelho (Apple, Google, Outlook) importa o
 * evento ao abri-lo.
 */

export interface EventoAgenda {
  titulo: string
  /** Início no horário LOCAL da pessoa (o .ics usa horário flutuante). */
  inicio: Date
  duracaoMin: number
  local?: string
  descricao?: string
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** 'YYYYMMDDTHHMMSS' no horário local (flutuante — sem fuso, "esteja lá às HH:MM"). */
function fmtLocal(d: Date): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  )
}

/** 'YYYYMMDDTHHMMSSZ' em UTC — usado só no DTSTAMP. */
function fmtUtc(d: Date): string {
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  )
}

/** Escapa os caracteres especiais do texto iCalendar (RFC 5545). */
function escaparTexto(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

/** Monta o conteúdo de um arquivo .ics com um único evento. */
export function gerarIcs(evento: EventoAgenda): string {
  const fim = new Date(evento.inicio.getTime() + evento.duracaoMin * 60_000)
  const uid = `${fmtLocal(evento.inicio)}-${Math.random().toString(36).slice(2)}@navalhadeouro`

  const linhas = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Navalha de Ouro//Agendamento//PT-BR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${fmtUtc(new Date())}`,
    `DTSTART:${fmtLocal(evento.inicio)}`,
    `DTEND:${fmtLocal(fim)}`,
    `SUMMARY:${escaparTexto(evento.titulo)}`,
    ...(evento.local ? [`LOCATION:${escaparTexto(evento.local)}`] : []),
    ...(evento.descricao ? [`DESCRIPTION:${escaparTexto(evento.descricao)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]

  // O iCalendar exige CRLF entre as linhas.
  return linhas.join('\r\n')
}

/** Gera o arquivo .ics e dispara o download (o SO abre no app de calendário). */
export function baixarIcs(nomeArquivo: string, conteudo: string): void {
  const blob = new Blob([conteudo], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Libera o blob depois de um tick (Safari precisa do link vivo no clique).
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
