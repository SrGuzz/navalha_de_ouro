import type { Barbeiro, HorarioFuncionamento } from '@/types/domain'

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
/** Semana como o cliente lê: de segunda a domingo. */
const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0]

/** 480 → "8h"; 510 → "8h30". */
export function formatarHora(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`
}

export interface StatusFuncionamento {
  aberto: boolean
  texto: string
}

/** "Aberto agora · fecha às 20h" / "Fechado · abre amanhã às 8h". Null sem horários cadastrados. */
export function statusFuncionamento(horarios: HorarioFuncionamento[] | undefined, agora = new Date()): StatusFuncionamento | null {
  if (!horarios || horarios.length !== 7 || !horarios.some((h) => h.aberto)) return null

  const dia = agora.getDay()
  const minuto = agora.getHours() * 60 + agora.getMinutes()
  const hoje = horarios[dia]

  if (hoje.aberto && minuto >= hoje.inicioMin && minuto < hoje.fimMin) {
    return { aberto: true, texto: `Aberto agora · fecha às ${formatarHora(hoje.fimMin)}` }
  }
  if (hoje.aberto && minuto < hoje.inicioMin) {
    return { aberto: false, texto: `Fechado · abre hoje às ${formatarHora(hoje.inicioMin)}` }
  }
  for (let i = 1; i <= 7; i++) {
    const proximo = horarios[(dia + i) % 7]
    if (proximo.aberto) {
      const quando = i === 1 ? 'amanhã' : DIAS[(dia + i) % 7].toLowerCase()
      return { aberto: false, texto: `Fechado · abre ${quando} às ${formatarHora(proximo.inicioMin)}` }
    }
  }
  return null
}

export interface LinhaHorario {
  dias: string
  /** Null = fechado. */
  horario: string | null
}

/**
 * Quadro de horários agrupado: dias seguidos com o mesmo expediente viram uma
 * linha ("Ter – Sex · 8h — 20h") e os dias fechados ficam juntos no fim.
 */
export function resumoHorarios(horarios: HorarioFuncionamento[] | undefined): LinhaHorario[] {
  if (!horarios || horarios.length !== 7) return []

  const linhas: LinhaHorario[] = []
  let grupo: number[] = []
  const mesmo = (a: HorarioFuncionamento, b: HorarioFuncionamento) => a.inicioMin === b.inicioMin && a.fimMin === b.fimMin

  const fechar = () => {
    if (!grupo.length) return
    const h = horarios[grupo[0]]
    const dias = grupo.length === 1 ? DIAS[grupo[0]] : `${DIAS_CURTOS[grupo[0]]} – ${DIAS_CURTOS[grupo[grupo.length - 1]]}`
    linhas.push({ dias, horario: `${formatarHora(h.inicioMin)} — ${formatarHora(h.fimMin)}` })
    grupo = []
  }

  for (const dia of ORDEM_SEMANA) {
    const h = horarios[dia]
    if (!h.aberto) {
      fechar()
      continue
    }
    if (grupo.length && !mesmo(horarios[grupo[grupo.length - 1]], h)) fechar()
    grupo.push(dia)
  }
  fechar()

  const fechados = [0, ...ORDEM_SEMANA.slice(0, 6)].filter((d) => !horarios[d].aberto)
  if (fechados.length) {
    linhas.push({ dias: fechados.map((d) => DIAS_CURTOS[d]).join(' / '), horario: null })
  }
  return linhas
}

/** Nota geral da casa a partir das avaliações dos profissionais (média ponderada). */
export function notaGeral(barbeiros: Barbeiro[]): { nota: number; total: number } | null {
  const total = barbeiros.reduce((soma, b) => soma + (b.avaliacoes || 0), 0)
  if (!total) return null
  const nota = barbeiros.reduce((soma, b) => soma + (b.notaMedia || 0) * (b.avaliacoes || 0), 0) / total
  return { nota: Math.round(nota * 10) / 10, total }
}
