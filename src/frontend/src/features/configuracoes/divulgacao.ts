export interface DadosDivulgacao {
  nome: string
  link: string
  /** Confirmação e lembrete saem pelo WhatsApp. */
  whatsappAtivo?: boolean
  /** A barbearia vende planos de assinatura pelo app. */
  vendePlanos?: boolean
  endereco?: string | null
}

/**
 * Convite para agendar, pronto para o WhatsApp (*asteriscos* = negrito). Só
 * promete o que a barbearia oferece de fato: lembrete no WhatsApp quando o envio
 * está ativo, planos quando vende pelo app e o endereço quando está cadastrado.
 */
/**
 * Link que abre o WhatsApp com a mensagem pronta. `api.whatsapp.com/send` e não
 * `wa.me`: pelo wa.me os emojis chegavam como "�" no WhatsApp.
 */
export function linkDeCompartilhamento(mensagem: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(mensagem)}`
}

export function mensagemDeDivulgacao(d: DadosDivulgacao): string {
  const linhas = [
    `💈 *${d.nome}* agora tem agendamento online!`,
    '',
    'Escolha o serviço, o profissional e o horário que cabe na sua rotina, direto pelo celular — a qualquer hora, sem precisar ligar nem esperar resposta.',
    '',
    `📅 *Agende em poucos toques:* ${d.link}`,
  ]
  if (d.whatsappAtivo) linhas.push('✅ A confirmação e o lembrete do seu horário chegam aqui pelo WhatsApp.')
  if (d.vendePlanos) linhas.push('👑 Conheça nossos planos de assinatura: economize e garanta seu horário todo mês.')
  const endereco = d.endereco?.trim()
  if (endereco) linhas.push(`📍 ${endereco}`)
  linhas.push('', 'Te esperamos! ✂️')
  return linhas.join('\n')
}
