import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Telas do site do cliente seguem o tema da barbearia (claro/escuro): cor fixa
 * em classe ([#hex], rgba(), branco/preto translúcido) fica igual nos dois
 * temas e quebra o contraste no claro. Use as variáveis do tema
 * (bg-background, bg-site-surface, border-site-line, bg-highlight, --hero-a/b…).
 */
// Os testes rodam a partir de src/frontend (raiz do Vite).
const SRC = join(process.cwd(), 'src')

const PASTAS = ['features/booking', 'features/auth', 'features/extrato', 'components/shared', 'components/ui']
const ARQUIVOS = ['app/layouts/ClientLayout.tsx', 'app/GuardaBarbearia.tsx']

/** Exceções de propósito: o desenho não muda com o tema. */
const EXCECOES: Record<string, string> = {
  'components/shared/CartaoVisual.tsx': 'o cartão imita o plástico do cartão de verdade',
  'features/booking/PixPage.tsx': 'o QR do PIX fica sempre em fundo branco para a leitura',
  'components/ui/dialog.tsx': 'o véu atrás do diálogo escurece a página nos dois temas',
  'components/ui/sheet.tsx': 'o véu atrás da gaveta escurece a página nos dois temas',
}

const COR_FIXA = /-\[(?:#[0-9a-fA-F]{3,8}|rgba?\()|\b(?:bg|border|from|via|to)-(?:white|black)\/(?:\d+|\[[\d.]+\])/

function arquivosTsx(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome)
    if (statSync(caminho).isDirectory()) return arquivosTsx(caminho)
    return nome.endsWith('.tsx') && !nome.includes('.test.') ? [caminho] : []
  })
}

describe('cores do site do cliente', () => {
  it('não usam cor fixa (seguem o tema claro/escuro da barbearia)', () => {
    const arquivos = [...PASTAS.flatMap((p) => arquivosTsx(join(SRC, p))), ...ARQUIVOS.map((a) => join(SRC, a))]
    const problemas: string[] = []
    for (const arquivo of arquivos) {
      const rel = relative(SRC, arquivo).replaceAll('\\', '/')
      if (EXCECOES[rel]) continue
      readFileSync(arquivo, 'utf-8')
        .split('\n')
        .forEach((linha, i) => {
          if (COR_FIXA.test(linha)) problemas.push(`${rel}:${i + 1}: ${linha.trim().slice(0, 120)}`)
        })
    }
    expect(problemas).toEqual([])
  })
})
