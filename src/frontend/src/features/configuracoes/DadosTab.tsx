import { useState } from 'react'
import { toast } from 'sonner'
import { MapPin, MapPinned, Store } from 'lucide-react'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/http'
import { maskCnpj, CNPJ_MAX_LENGTH } from '@/lib/masks'
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneValido } from '@/lib/phone'
import {
  ENDERECO_VAZIO,
  enderecoParaMapa,
  enderecoVazio,
  errosDoEndereco,
  mesmoPonto,
  type Coordenadas,
  type EnderecoDetalhado,
} from '@/lib/endereco'
import { useBarbearia, useUpdateBarbearia } from './api'
import { EnderecoForm } from './EnderecoForm'
import { LocalizacaoNoMapa } from './LocalizacaoNoMapa'
import { BarraDeAcoes, SecaoConfig } from './ui'

type Dados = {
  nome: string
  cnpj: string
  whatsapp: string
  endereco: EnderecoDetalhado
  localizacao: Coordenadas | null
}

const CAMPOS_DO_ENDERECO: (keyof EnderecoDetalhado)[] = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf']

function mesmoEndereco(a: EnderecoDetalhado, b: EnderecoDetalhado): boolean {
  return CAMPOS_DO_ENDERECO.every((c) => (a[c] ?? '').trim() === (b[c] ?? '').trim())
}

/**
 * Dados da barbearia: informações gerais e endereço à esquerda; localização
 * (prévia do mapa e ponto exato) à direita no desktop. Rascunho local salvo
 * de uma vez. O endereço daqui alimenta o mapa da página de agendamento.
 */
export function DadosTab() {
  const { data: barbearia } = useBarbearia()
  const salvarBarbearia = useUpdateBarbearia()
  const [dados, setDados] = useState<Dados | null>(null)
  const [errosEndereco, setErrosEndereco] = useState<Partial<Record<keyof EnderecoDetalhado, string>>>({})

  const enderecoSalvo = barbearia?.enderecoDetalhado
    ? { ...barbearia.enderecoDetalhado, complemento: barbearia.enderecoDetalhado.complemento ?? '' }
    : ENDERECO_VAZIO
  const salvos: Dados = {
    nome: barbearia?.nome ?? '',
    cnpj: barbearia?.cnpj ?? '',
    whatsapp: barbearia?.whatsapp ?? '',
    endereco: enderecoSalvo,
    localizacao: barbearia?.localizacao ?? null,
  }
  const dadosEditaveis = dados ?? salvos
  const alterado =
    dados !== null &&
    (dados.nome !== salvos.nome ||
      dados.cnpj !== salvos.cnpj ||
      dados.whatsapp !== salvos.whatsapp ||
      !mesmoEndereco(dados.endereco, salvos.endereco) ||
      !mesmoPonto(dados.localizacao, salvos.localizacao))
  // O endereço mudou de lugar e o ponto salvo no mapa deixou de valer.
  const pontoDescartado =
    !!barbearia?.localizacao &&
    !dadosEditaveis.localizacao &&
    enderecoParaMapa(dadosEditaveis.endereco) !== enderecoParaMapa(enderecoSalvo)
  // Endereço antigo em texto livre (antes do formulário com CEP): continua
  // valendo até o dono preencher o novo.
  const enderecoLivre = !barbearia?.enderecoDetalhado ? barbearia?.endereco?.trim() || null : null

  function alterarDado(campo: 'nome' | 'cnpj' | 'whatsapp', valor: string) {
    setDados({ ...dadosEditaveis, [campo]: valor })
  }

  function alterarEndereco(endereco: EnderecoDetalhado) {
    setErrosEndereco({})
    setDados((atual) => {
      const base = atual ?? dadosEditaveis
      // Outro lugar (não só o complemento): o ponto marcado não vale mais.
      const mesmoLugar = enderecoParaMapa(base.endereco) === enderecoParaMapa(endereco)
      return { ...base, endereco, localizacao: mesmoLugar ? base.localizacao : null }
    })
  }

  function alterarPonto(localizacao: Coordenadas | null) {
    setDados((atual) => ({ ...(atual ?? dadosEditaveis), localizacao }))
  }

  /** O que mandar do endereço: as partes, null para limpar ou nada (mantém o texto antigo). */
  function enderecoParaEnviar(): { enderecoDetalhado?: EnderecoDetalhado | null } | 'invalido' {
    const e = dadosEditaveis.endereco
    if (enderecoVazio(e)) return barbearia?.enderecoDetalhado ? { enderecoDetalhado: null } : {}
    const erros = errosDoEndereco(e)
    if (Object.keys(erros).length > 0) {
      setErrosEndereco(erros)
      return 'invalido'
    }
    return { enderecoDetalhado: { ...e, complemento: e.complemento?.trim() || null } }
  }

  function salvarDados() {
    if (salvarBarbearia.isPending) return
    if (dadosEditaveis.whatsapp.trim() && !telefoneValido(dadosEditaveis.whatsapp)) {
      toast.error('WhatsApp inválido. Informe um DDD e número válidos.')
      return
    }
    const endereco = enderecoParaEnviar()
    if (endereco === 'invalido') {
      toast.error('Complete o endereço para salvar.')
      return
    }

    salvarBarbearia.mutate(
      {
        nome: dadosEditaveis.nome,
        cnpj: dadosEditaveis.cnpj || null,
        whatsapp: dadosEditaveis.whatsapp || null,
        ...endereco,
        // O ponto só vai quando mudou (o servidor apaga sozinho se o endereço mudar de lugar).
        ...(mesmoPonto(dadosEditaveis.localizacao, barbearia?.localizacao) ? {} : { localizacao: dadosEditaveis.localizacao }),
      },
      {
        onSuccess: () => {
          toast.success('Dados da barbearia salvos')
          setDados(null) // volta a espelhar o servidor
          setErrosEndereco({})
        },
        // Erros do endereço vindos do servidor aparecem nos próprios campos; o
        // rascunho fica para corrigir e tentar de novo.
        onError: (err) => {
          if (!(err instanceof ApiError) || !err.errors) return
          const doServidor: Partial<Record<keyof EnderecoDetalhado, string>> = {}
          for (const [chave, mensagens] of Object.entries(err.errors)) {
            const campo = chave.replace('enderecoDetalhado.', '') as keyof EnderecoDetalhado
            if (chave.startsWith('enderecoDetalhado.') && mensagens[0]) doServidor[campo] = mensagens[0]
          }
          setErrosEndereco(doServidor)
        },
      },
    )
  }

  return (
    <div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-start">
        <div className="min-w-0 space-y-4">
          <SecaoConfig id="dados-gerais" icone={Store} titulo="Informações gerais" descricao="Identificação e contato da barbearia.">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label htmlFor="barbearia-nome" className="mb-1.5 text-xs font-semibold">
                  Nome da barbearia
                </Label>
                <Input id="barbearia-nome" value={dadosEditaveis.nome} onChange={(e) => alterarDado('nome', e.target.value)} />
              </div>
              <div>
                <Label htmlFor="barbearia-cnpj" className="mb-1.5 text-xs font-semibold">
                  CNPJ
                </Label>
                <Input
                  id="barbearia-cnpj"
                  inputMode="numeric"
                  maxLength={CNPJ_MAX_LENGTH}
                  placeholder="00.000.000/0000-00"
                  value={maskCnpj(dadosEditaveis.cnpj)}
                  onChange={(e) => alterarDado('cnpj', maskCnpj(e.target.value))}
                />
              </div>
              <div>
                <Label htmlFor="barbearia-whatsapp" className="mb-1.5 text-xs font-semibold">
                  WhatsApp
                </Label>
                <Input
                  id="barbearia-whatsapp"
                  value={dadosEditaveis.whatsapp}
                  onChange={(e) => alterarDado('whatsapp', formatarTelefone(e.target.value))}
                  placeholder="(11) 90000-0000"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={PHONE_MAX_LENGTH}
                />
              </div>
            </div>
          </SecaoConfig>

          <SecaoConfig
            id="endereco"
            icone={MapPin}
            titulo="Endereço"
            descricao="Digite o CEP para preencher rua, bairro e cidade. Depois, informe o número e confira no mapa."
          >
            {enderecoLivre && enderecoVazio(dadosEditaveis.endereco) && (
              <div role="status" className="mb-3.5 rounded-lg border border-gold/40 bg-gold/5 px-3 py-2.5 text-[12.5px] text-foreground/90">
                Endereço atual: <b className="text-ink">{enderecoLivre}</b>. Preencha o CEP para organizá-lo e deixar o
                mapa mais preciso — até lá, este continua aparecendo no site.
              </div>
            )}
            <EnderecoForm
              valor={dadosEditaveis.endereco}
              onChange={alterarEndereco}
              erros={errosEndereco}
              desabilitado={salvarBarbearia.isPending}
            />
          </SecaoConfig>
        </div>

        {/* No desktop o mapa acompanha a rolagem ao lado do formulário. */}
        <SecaoConfig
          id="localizacao"
          icone={MapPinned}
          titulo="Localização"
          descricao="É este mapa que o cliente vê na página de agendamento, com o botão “Como chegar”."
          className="xl:sticky xl:top-20"
        >
          <LocalizacaoNoMapa
            endereco={dadosEditaveis.endereco}
            ponto={dadosEditaveis.localizacao}
            onPontoChange={alterarPonto}
            pontoDescartado={pontoDescartado}
            desabilitado={salvarBarbearia.isPending}
          />
        </SecaoConfig>
      </div>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvarBarbearia.isPending}
        onSalvar={salvarDados}
        onCancelar={() => {
          setDados(null)
          setErrosEndereco({})
        }}
        rotuloSalvar="Salvar alterações"
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou os dados da barbearia e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />
    </div>
  )
}
