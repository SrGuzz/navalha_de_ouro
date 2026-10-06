import type { ProvisioningStatus, ProvisioningStep } from '../api'

/** Percentual exibido: etapas concluídas + meia etapa pela que está em andamento. */
export function progresso(data: ProvisioningStatus | undefined): number {
  if (!data) return 0
  if (data.ready) return 100
  const total = data.steps.length || 1
  const feitas = data.steps.filter((s) => s.state === 'done').length
  const atual = data.steps.some((s) => s.state === 'current') ? 0.5 : 0
  return Math.min(99, Math.round(((feitas + atual) / total) * 100))
}

/** Etapa que merece destaque: a atual ou a que falhou. */
export function etapaEmFoco(steps: ProvisioningStep[]): ProvisioningStep | undefined {
  return steps.find((s) => s.state === 'current' || s.state === 'failed')
}

/** "agora", "há 12 s", "há 3 min", "há 1 h 05 min". */
export function tempoDecorrido(desde: string | number | null | undefined, agora: number): string {
  if (desde == null) return ''
  const inicio = typeof desde === 'number' ? desde : new Date(desde).getTime()
  if (Number.isNaN(inicio)) return ''
  const s = Math.max(0, Math.floor((agora - inicio) / 1000))
  if (s < 5) return 'agora'
  if (s < 60) return `há ${s} s`
  const min = Math.floor(s / 60)
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  return `há ${h} h ${String(min % 60).padStart(2, '0')} min`
}

/** Duração entre duas datas, para o resumo final ("em 4 min"). */
export function duracao(inicio: string | null, fim: string | null): string | null {
  if (!inicio || !fim) return null
  const s = Math.max(0, Math.round((new Date(fim).getTime() - new Date(inicio).getTime()) / 1000))
  if (Number.isNaN(s)) return null
  if (s < 60) return `${s} s`
  const min = Math.round(s / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}
