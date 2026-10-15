import { useMemo } from 'react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'

/* --------------------------------------------------------------- período */

export interface MesDoRelatorio {
  /** "2026-10" */
  key: string
  label: string
  de: string
  ate: string
}

function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Os últimos meses (o atual primeiro), que os relatórios oferecem no seletor. */
export function useMesesRecentes(quantidade = 6): MesDoRelatorio[] {
  return useMemo(
    () =>
      Array.from({ length: quantidade }, (_, i) => {
        const d = subMonths(startOfMonth(new Date()), i)
        return {
          key: format(d, 'yyyy-MM'),
          label: capitalizar(format(d, "MMMM 'de' yyyy", { locale: ptBR })),
          de: format(startOfMonth(d), 'yyyy-MM-dd'),
          ate: format(endOfMonth(d), 'yyyy-MM-dd'),
        }
      }),
    [quantidade],
  )
}

/** "Período: 01/10 — 31/10/2026" */
export function textoDoPeriodo(mes: MesDoRelatorio): string {
  return `Período: ${format(new Date(`${mes.de}T00:00:00`), 'dd/MM')} — ${format(new Date(`${mes.ate}T00:00:00`), 'dd/MM/yyyy')}`
}
