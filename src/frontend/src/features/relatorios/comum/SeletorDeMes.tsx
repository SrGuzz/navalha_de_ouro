import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { MesDoRelatorio } from './periodo'

/** Mês dos relatórios (os últimos meses de `useMesesRecentes`). */
export function SeletorDeMes({ meses, value, onChange }: { meses: MesDoRelatorio[]; value: string; onChange: (key: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-44" aria-label="Mês do relatório">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {meses.map((m) => (
          <SelectItem key={m.key} value={m.key}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
