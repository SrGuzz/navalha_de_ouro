import { createContext, useContext, useEffect } from 'react'

/* -------------------------------------------------------------- exportar */

export interface Csv {
  nome: string
  cabecalho: string[]
  linhas: (string | number | null | undefined)[][]
}

/** A aba aberta informa o que o "Exportar CSV" do topo da página baixa. */
const ExportarContexto = createContext<((csv: Csv | null) => void) | null>(null)
export const ProvedorDeExportacao = ExportarContexto.Provider

export function useCsv(csv: Csv | null) {
  const registrar = useContext(ExportarContexto)
  const chave = csv ? JSON.stringify(csv) : ''
  useEffect(() => {
    registrar?.(csv)
    return () => registrar?.(null)
    // A chave cobre o conteúdo; o objeto muda a cada renderização.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registrar, chave])
}
