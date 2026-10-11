import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MapaLocalizacao, mapsDirectionsUrl } from '@/components/shared/MapaLocalizacao'
import { ApiError } from '@/lib/http'
import { UFS, enderecoParaMapa, maskCep, type Coordenadas, type EnderecoDetalhado } from '@/lib/endereco'
import { googleMapsConfigurado } from '@/lib/googleMaps'
import { cn } from '@/lib/utils'
import { AjustarNoMapaDialog } from './AjustarNoMapaDialog'
import { buscarCep } from './api'

type Campo = keyof EnderecoDetalhado
type Busca = { estado: 'parado' | 'buscando' | 'ok' | 'erro'; mensagem?: string; podeTentarDeNovo?: boolean }

const FALHA_GENERICA = 'Não foi possível consultar o CEP agora. Preencha o endereço manualmente.'

/**
 * Endereço da barbearia: o CEP busca rua, bairro, cidade e UF (ViaCEP, pelo
 * servidor); o dono completa número e complemento e pode corrigir qualquer
 * campo. CEP inválido, não encontrado ou falha na consulta não travam nada —
 * o preenchimento manual continua. A prévia usa o mesmo mapa do site; com o
 * Google Maps configurado, o dono marca a entrada exata em "Marcar no mapa".
 */
export function EnderecoForm({
  valor,
  onChange,
  erros = {},
  desabilitado = false,
  ponto = null,
  onPontoChange,
  pontoDescartado = false,
}: {
  valor: EnderecoDetalhado
  onChange: (valor: EnderecoDetalhado) => void
  erros?: Partial<Record<Campo, string>>
  desabilitado?: boolean
  /** Ponto exato marcado no mapa (null = o mapa localiza pelo endereço). */
  ponto?: Coordenadas | null
  onPontoChange?: (ponto: Coordenadas | null) => void
  /** O endereço mudou e o ponto salvo deixou de valer. */
  pontoDescartado?: boolean
}) {
  const [busca, setBusca] = useState<Busca>({ estado: 'parado' })
  const [marcando, setMarcando] = useState(false)
  const atual = useRef(valor)
  atual.current = valor
  const cepConsultado = useRef<string | null>(null)
  const numeroRef = useRef<HTMLInputElement>(null)
  const ruaRef = useRef<HTMLInputElement>(null)

  // Prévia do mapa só com o endereço já reconhecível, e sem recarregar a cada tecla.
  const paraMapa = valor.logradouro.trim() && valor.cidade.trim() && valor.uf ? enderecoParaMapa(valor) : ''
  const [mapa, setMapa] = useState(paraMapa)
  const podeMarcar = !!onPontoChange && !!paraMapa && googleMapsConfigurado()
  useEffect(() => {
    const t = window.setTimeout(() => setMapa(paraMapa), 700)
    return () => window.clearTimeout(t)
  }, [paraMapa])

  function set(campo: Campo, v: string) {
    onChange({ ...atual.current, [campo]: v })
  }

  async function consultar(digitos: string) {
    cepConsultado.current = digitos
    setBusca({ estado: 'buscando' })
    try {
      const r = await buscarCep(digitos)
      if (cepConsultado.current !== digitos) return // o CEP mudou durante a consulta
      onChange({
        ...atual.current,
        cep: r.cep,
        logradouro: r.logradouro || atual.current.logradouro,
        bairro: r.bairro || atual.current.bairro,
        cidade: r.cidade,
        uf: r.uf,
      })
      if (r.logradouro) {
        setBusca({ estado: 'ok', mensagem: 'Endereço encontrado. Confira e informe o número.' })
        numeroRef.current?.focus()
      } else {
        // CEP geral da cidade: o ViaCEP não traz rua nem bairro.
        setBusca({ estado: 'ok', mensagem: 'CEP geral da cidade: informe a rua e o bairro.' })
        ruaRef.current?.focus()
      }
    } catch (e) {
      if (cepConsultado.current !== digitos) return
      const indisponivel = !(e instanceof ApiError) || (e.status !== 404 && e.status !== 422)
      setBusca({
        estado: 'erro',
        mensagem: e instanceof ApiError && !indisponivel ? e.message : FALHA_GENERICA,
        podeTentarDeNovo: indisponivel,
      })
    }
  }

  function alterarCep(texto: string) {
    const cep = maskCep(texto)
    set('cep', cep)
    const digitos = cep.replace(/\D/g, '')
    if (digitos.length === 8) {
      if (digitos !== cepConsultado.current) void consultar(digitos)
    } else {
      cepConsultado.current = null
      setBusca({ estado: 'parado' })
    }
  }

  const campo = (id: Campo, rotulo: string, props: React.ComponentProps<typeof Input> = {}, className = '') => (
    <div className={className}>
      <Label htmlFor={`endereco-${id}`} className="mb-1.5 text-xs font-semibold">
        {rotulo}
      </Label>
      <Input
        id={`endereco-${id}`}
        value={valor[id] ?? ''}
        onChange={(e) => set(id, e.target.value)}
        disabled={desabilitado}
        aria-invalid={!!erros[id] || undefined}
        aria-describedby={erros[id] ? `endereco-${id}-erro` : undefined}
        className={cn(erros[id] && 'border-red')}
        {...props}
      />
      {erros[id] && (
        <p id={`endereco-${id}-erro`} className="mt-1 text-[11.5px] text-red-soft">
          {erros[id]}
        </p>
      )}
    </div>
  )

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-6">
      <div className="sm:col-span-2">
        <Label htmlFor="endereco-cep" className="mb-1.5 text-xs font-semibold">
          CEP
        </Label>
        <div className="relative">
          <Input
            id="endereco-cep"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            maxLength={9}
            value={valor.cep}
            onChange={(e) => alterarCep(e.target.value)}
            disabled={desabilitado}
            aria-invalid={!!erros.cep || busca.estado === 'erro' || undefined}
            aria-describedby="endereco-cep-ajuda"
            aria-busy={busca.estado === 'buscando' || undefined}
            className={cn('pr-8', (erros.cep || busca.estado === 'erro') && 'border-red')}
          />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center" aria-hidden>
            {busca.estado === 'buscando' && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            {busca.estado === 'ok' && <CheckCircle2 className="size-4 text-green-soft" />}
          </span>
        </div>
        <div id="endereco-cep-ajuda" role="status" className="mt-1 text-[11.5px] leading-snug">
          {busca.estado === 'buscando' && <span className="text-muted-foreground">Buscando endereço…</span>}
          {busca.estado === 'ok' && <span className="text-green-soft">{busca.mensagem}</span>}
          {busca.estado === 'erro' && (
            <span className="text-red-soft">
              {busca.mensagem}{' '}
              {busca.podeTentarDeNovo && (
                <button type="button" className="font-semibold underline" onClick={() => void consultar(valor.cep.replace(/\D/g, ''))}>
                  Tentar de novo
                </button>
              )}
            </span>
          )}
          {busca.estado === 'parado' && erros.cep && <span className="text-red-soft">{erros.cep}</span>}
          {busca.estado === 'parado' && !erros.cep && (
            <a
              href="https://buscacepinter.correios.com.br/app/endereco/index.php"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Não sei o CEP
            </a>
          )}
        </div>
      </div>
      {campo('logradouro', 'Rua / avenida', { ref: ruaRef, autoComplete: 'address-line1' }, 'sm:col-span-4')}
      {campo('numero', 'Número', { ref: numeroRef, placeholder: 'Ex.: 120 ou S/N', maxLength: 20 }, 'sm:col-span-2')}
      {campo('complemento', 'Complemento (opcional)', { placeholder: 'Sala, loja, bloco…', maxLength: 80, autoComplete: 'address-line2' }, 'sm:col-span-4')}
      {campo('bairro', 'Bairro', { maxLength: 80 }, 'sm:col-span-3')}
      {campo('cidade', 'Cidade', { maxLength: 80, autoComplete: 'address-level2' }, 'sm:col-span-2')}
      <div className="sm:col-span-1">
        <Label htmlFor="endereco-uf" className="mb-1.5 text-xs font-semibold">
          UF
        </Label>
        <select
          id="endereco-uf"
          value={valor.uf}
          onChange={(e) => set('uf', e.target.value)}
          disabled={desabilitado}
          aria-invalid={!!erros.uf || undefined}
          className={cn(
            'h-9 w-full rounded-md border bg-transparent px-2 text-sm outline-none focus:border-gold disabled:opacity-50',
            erros.uf ? 'border-red' : 'border-input',
          )}
        >
          <option value="">—</option>
          {UFS.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </select>
        {erros.uf && <p className="mt-1 text-[11.5px] text-red-soft">{erros.uf}</p>}
      </div>

      <div className="sm:col-span-6">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">Prévia no mapa</span>
          {mapa && (
            <a href={mapsDirectionsUrl(mapa, ponto)} target="_blank" rel="noopener noreferrer" className="text-[11.5px] font-semibold text-gold hover:underline">
              Abrir no Google Maps
            </a>
          )}
        </div>
        {mapa ? (
          <MapaLocalizacao endereco={mapa} ponto={ponto} />
        ) : (
          <div className="flex h-40 items-center justify-center gap-2 rounded-xl border border-dashed border-border text-[12.5px] text-muted-foreground">
            <MapPin className="size-4" aria-hidden /> Preencha o endereço para ver a prévia no mapa.
          </div>
        )}
        {podeMarcar && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Button type="button" size="sm" variant="outline" onClick={() => setMarcando(true)} disabled={desabilitado}>
              <MapPin className="size-3.5" aria-hidden /> {ponto ? 'Ajustar no mapa' : 'Marcar no mapa'}
            </Button>
            {ponto && (
              <button
                type="button"
                onClick={() => onPontoChange?.(null)}
                disabled={desabilitado}
                className="text-[11.5px] font-semibold text-muted-foreground hover:text-foreground"
              >
                Usar só o endereço
              </button>
            )}
          </div>
        )}
        {ponto ? (
          <p className="mt-1.5 flex items-center gap-1 text-[11.5px] text-green">
            <CheckCircle2 className="size-3.5 flex-none" aria-hidden /> Ponto marcado no mapa: o cliente vê exatamente este
            local, com o botão “Como chegar”.
          </p>
        ) : pontoDescartado && podeMarcar ? (
          <p role="status" className="mt-1.5 text-[11.5px] text-ink-gold">
            O endereço mudou: marque o ponto no mapa de novo.
          </p>
        ) : (
          <p className="mt-1.5 text-[11.5px] text-muted-foreground">
            {podeMarcar
              ? 'O mapa localiza pelo endereço e pode errar o ponto. Use “Marcar no mapa” para indicar a entrada exata.'
              : 'É este mapa que o cliente vê na página de agendamento, com o botão “Como chegar”.'}
          </p>
        )}
      </div>
      {podeMarcar && (
        <AjustarNoMapaDialog
          aberto={marcando}
          onFechar={() => setMarcando(false)}
          endereco={valor}
          inicial={ponto}
          onConfirmar={(novo) => {
            onPontoChange?.(novo)
            setMarcando(false)
          }}
        />
      )}
    </div>
  )
}
