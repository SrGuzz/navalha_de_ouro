/**
 * Leitura de planilha de clientes (CSV) no navegador. Aceita o que o Excel e o
 * Google Planilhas exportam: separador ";" ou "," (ou tab), aspas, BOM e
 * arquivos em UTF-8 ou Windows-1252 (Excel em português).
 */

export type CampoCliente = 'nome' | 'sobrenome' | 'telefone' | 'email' | 'cpf' | 'observacoes'

export interface LinhaImportacao {
  /** Número da linha na planilha (cabeçalho = 1). */
  linha: number
  nome: string
  telefone: string
  email?: string
  cpf?: string
  observacoes?: string
}

export interface PlanilhaLida {
  colunas: string[]
  /** Coluna da planilha usada para cada campo (índice), quando reconhecida. */
  mapa: Partial<Record<CampoCliente, number>>
  linhas: LinhaImportacao[]
}

const SINONIMOS: Record<CampoCliente, string[]> = {
  nome: ['nome', 'nome completo', 'cliente', 'name', 'full name', 'nome do cliente', 'primeiro nome', 'first name'],
  sobrenome: ['sobrenome', 'last name', 'ultimo nome'],
  telefone: ['telefone', 'celular', 'whatsapp', 'fone', 'tel', 'phone', 'mobile', 'telefone celular', 'contato', 'numero'],
  email: ['email', 'e-mail', 'e mail', 'mail', 'endereco de email'],
  cpf: ['cpf', 'documento'],
  observacoes: ['observacoes', 'observacao', 'obs', 'notas', 'nota', 'anotacoes', 'comentarios', 'notes'],
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_.:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Texto do arquivo: tenta UTF-8 e, se aparecer caractere inválido, Windows-1252. */
export async function lerTexto(arquivo: Blob): Promise<string> {
  const bytes = await arquivo.arrayBuffer()
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  const texto = utf8.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : utf8
  return texto.replace(/^﻿/, '')
}

function detectarSeparador(primeiraLinha: string): string {
  const contagem = [';', ',', '\t'].map((sep) => ({ sep, n: primeiraLinha.split(sep).length }))
  return contagem.sort((a, b) => b.n - a.n)[0].sep
}

/** CSV → matriz de células (respeita aspas, "" escapado e quebras dentro de aspas). */
export function parseCsv(texto: string, separador?: string): string[][] {
  const sep = separador ?? detectarSeparador(texto.split(/\r?\n/, 1)[0] ?? '')
  const linhas: string[][] = []
  let linha: string[] = []
  let celula = ''
  let aspas = false

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        celula += '"'
        i++
      } else if (c === '"') {
        aspas = false
      } else {
        celula += c
      }
      continue
    }
    if (c === '"') aspas = true
    else if (c === sep) {
      linha.push(celula)
      celula = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      linha.push(celula)
      linhas.push(linha)
      linha = []
      celula = ''
    } else celula += c
  }
  if (celula !== '' || linha.length > 0) {
    linha.push(celula)
    linhas.push(linha)
  }
  return linhas
}

function mapearColunas(cabecalho: string[]): Partial<Record<CampoCliente, number>> {
  const mapa: Partial<Record<CampoCliente, number>> = {}
  const normalizados = cabecalho.map(normalizar)
  for (const campo of Object.keys(SINONIMOS) as CampoCliente[]) {
    const idx = normalizados.findIndex((h, i) => SINONIMOS[campo].includes(h) && !Object.values(mapa).includes(i))
    if (idx >= 0) mapa[campo] = idx
  }
  return mapa
}

/** Lê o CSV: reconhece as colunas pelo cabeçalho e ignora linhas vazias. */
export function lerPlanilha(texto: string): PlanilhaLida {
  const matriz = parseCsv(texto)
  const [cabecalho = [], ...resto] = matriz
  const colunas = cabecalho.map((c) => c.trim())
  const mapa = mapearColunas(colunas)
  const celula = (cols: string[], campo: CampoCliente) => (mapa[campo] === undefined ? '' : (cols[mapa[campo]] ?? '').trim())

  const linhas: LinhaImportacao[] = []
  resto.forEach((cols, i) => {
    if (cols.every((c) => c.trim() === '')) return
    const nome = [celula(cols, 'nome'), celula(cols, 'sobrenome')].filter(Boolean).join(' ')
    const linha: LinhaImportacao = { linha: i + 2, nome, telefone: celula(cols, 'telefone') }
    const email = celula(cols, 'email')
    const cpf = celula(cols, 'cpf')
    const observacoes = celula(cols, 'observacoes')
    if (email) linha.email = email
    if (cpf) linha.cpf = cpf
    if (observacoes) linha.observacoes = observacoes
    linhas.push(linha)
  })

  return { colunas, mapa, linhas }
}

/** Modelo para baixar: separador ";" abre direto no Excel em português. */
export const MODELO_CSV = '﻿Nome;Telefone;E-mail;CPF;Observações\r\nMaria Silva;(11) 91234-5678;maria@email.com;;Prefere sábado de manhã\r\n'
