/**
 * Baixa um CSV que o Excel em português abre direto: separador ";", BOM para
 * os acentos e aspas em volta de cada campo (com as aspas internas dobradas).
 */
export function baixarCsv(nomeArquivo: string, cabecalho: string[], linhas: (string | number | null | undefined)[][]): void {
  const campo = (v: string | number | null | undefined) => {
    const texto = String(v ?? '')
    const seguro = typeof v === 'string' && (/^[\s]*[=+\-@]/.test(v) || /^[\t\r\n]/.test(v)) ? `'${v}` : texto
    return `"${seguro.replace(/"/g, '""')}"`
  }
  const texto = [cabecalho, ...linhas].map((l) => l.map(campo).join(';')).join('\r\n')
  const blob = new Blob(['﻿' + texto], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivo.endsWith('.csv') ? nomeArquivo : `${nomeArquivo}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
