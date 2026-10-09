import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ApiError, apiPost } from '@/lib/http'
import { lerPlanilha, lerTexto, MODELO_CSV, type PlanilhaLida } from './planilha'

/** Linhas por envio (o servidor aceita até 500; menor para caber no limite do request). */
const LOTE = 200

interface ResultadoImportacao {
  criados: number
  ignorados: { linha: number; nome: string | null; motivo: string }[]
}

const ROTULOS: Record<string, string> = { nome: 'Nome', sobrenome: 'Sobrenome', telefone: 'Telefone', email: 'E-mail', cpf: 'CPF', observacoes: 'Observações' }

async function enviar(planilha: PlanilhaLida, simular: boolean): Promise<ResultadoImportacao> {
  const total: ResultadoImportacao = { criados: 0, ignorados: [] }
  for (let i = 0; i < planilha.linhas.length; i += LOTE) {
    const r = await apiPost<ResultadoImportacao>('/api/clientes/importar', { simular, linhas: planilha.linhas.slice(i, i + LOTE) })
    total.criados += r.criados
    total.ignorados.push(...r.ignorados)
  }
  return total
}

/**
 * Importação de clientes por planilha (CSV): escolhe o arquivo, confere a
 * prévia (colunas reconhecidas e o que será ignorado) e só então importa.
 * Telefones já cadastrados são ignorados — a ficha existente nunca é alterada.
 */
export function ImportarClientesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [planilha, setPlanilha] = useState<PlanilhaLida | null>(null)
  const [previa, setPrevia] = useState<ResultadoImportacao | null>(null)
  const [final, setFinal] = useState<ResultadoImportacao | null>(null)
  const [ocupado, setOcupado] = useState(false)

  function limpar() {
    setArquivo(null)
    setPlanilha(null)
    setPrevia(null)
    setFinal(null)
    if (input.current) input.current.value = ''
  }

  function fechar(v: boolean) {
    if (!v && !ocupado) limpar()
    if (!ocupado) onOpenChange(v)
  }

  function baixarModelo() {
    const url = URL.createObjectURL(new Blob([MODELO_CSV], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'modelo-clientes.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function escolher(file: File | undefined) {
    if (!file) return
    setPrevia(null)
    setFinal(null)
    try {
      const lida = lerPlanilha(await lerTexto(file))
      setArquivo(file.name)
      setPlanilha(lida)
      if (lida.mapa.nome === undefined || lida.mapa.telefone === undefined) {
        toast.error('Não encontramos as colunas de nome e telefone. Use o modelo como referência.')
        return
      }
      if (lida.linhas.length === 0) {
        toast.error('A planilha não tem clientes abaixo do cabeçalho.')
        return
      }
      setOcupado(true)
      setPrevia(await enviar(lida, true))
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Não foi possível ler o arquivo. Salve a planilha como CSV e tente de novo.')
    } finally {
      setOcupado(false)
    }
  }

  async function importar() {
    if (!planilha) return
    setOcupado(true)
    try {
      const r = await enviar(planilha, false)
      setFinal(r)
      qc.invalidateQueries({ queryKey: ['clientes'] })
      toast.success(`${r.criados} cliente(s) importado(s).`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'A importação foi interrompida. Confira a lista e tente de novo: quem já entrou não é duplicado.')
    } finally {
      setOcupado(false)
    }
  }

  const resultado = final ?? previa
  const colunasReconhecidas = planilha ? Object.entries(planilha.mapa).map(([campo, idx]) => `${ROTULOS[campo]} ← "${planilha.colunas[idx as number]}"`) : []

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar clientes</DialogTitle>
          <DialogDescription>
            Envie um arquivo CSV com nome e telefone (e-mail, CPF e observações são opcionais). No Excel ou Google
            Planilhas, use "Salvar como / Baixar" → CSV.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-[13px]">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={baixarModelo}>
              <Download className="size-4" />
              Baixar modelo
            </Button>
            <Button type="button" size="sm" onClick={() => input.current?.click()} disabled={ocupado}>
              <FileSpreadsheet className="size-4" />
              {arquivo ? 'Trocar arquivo' : 'Escolher arquivo'}
            </Button>
            <input
              ref={input}
              type="file"
              accept=".csv,text/csv,text/plain"
              aria-label="Arquivo da planilha"
              className="hidden"
              onChange={(e) => escolher(e.target.files?.[0])}
            />
          </div>

          {planilha && (
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              <div className="font-semibold">{arquivo}</div>
              <div className="text-[12px] text-muted-foreground">{planilha.linhas.length} linha(s) com dados</div>
              {colunasReconhecidas.length > 0 && (
                <div className="mt-1 text-[11.5px] text-muted-foreground">Colunas: {colunasReconhecidas.join(' · ')}</div>
              )}
            </div>
          )}

          {ocupado && <div className="text-[12.5px] text-muted-foreground">{final || !previa ? 'Conferindo a planilha…' : 'Importando…'}</div>}

          {resultado && !ocupado && (
            <div role="status" className="space-y-2 rounded-lg border border-border bg-surface-2 p-3">
              <div className="font-semibold">
                {final ? `${resultado.criados} cliente(s) importado(s).` : `${resultado.criados} cliente(s) serão importados.`}
              </div>
              {resultado.ignorados.length > 0 && (
                <div>
                  <div className="text-[12px] text-muted-foreground">{resultado.ignorados.length} linha(s) ignorada(s):</div>
                  <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto text-[12px]" aria-label="Linhas ignoradas">
                    {resultado.ignorados.map((i) => (
                      <li key={i.linha}>
                        Linha {i.linha}
                        {i.nome ? ` (${i.nome})` : ''}: {i.motivo}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {final ? (
            <Button type="button" onClick={() => fechar(false)}>
              Concluir
            </Button>
          ) : (
            <>
              <Button type="button" variant="ghost" onClick={() => fechar(false)} disabled={ocupado}>
                Cancelar
              </Button>
              <Button type="button" onClick={importar} disabled={ocupado || !previa || previa.criados === 0}>
                {previa ? `Importar ${previa.criados} cliente(s)` : 'Importar'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
