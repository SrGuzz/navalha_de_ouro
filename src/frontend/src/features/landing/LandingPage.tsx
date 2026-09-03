import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { BarChart3, Boxes, Calendar, Check, ReceiptText, Smartphone, UserRound } from 'lucide-react'

/**
 * Landing da PLATAFORMA (domínio raiz, sem subdomínio). Marketing do SaaS de
 * gestão para barbearias — mostrado só no apex; nos subdomínios aparece o site
 * do tenant. Recriada a partir do design do Claude Design, adaptada à marca
 * "Navalha de Ouro" e aos tokens do projeto (dourado, Marcellus/Inter, escuros).
 */

const MARCA = 'NAVALHA DE OURO' // wordmark (logo/nav/rodapé)
const MARCA_TITULO = 'Navalha de Ouro' // nome em texto corrido
const ONBOARDING = '/cadastrar-barbearia'
const DOMINIO = (import.meta.env.VITE_TENANT_DOMAIN as string | undefined) ?? 'seudominio.com.br'
const CONTATO = `mailto:contato@${DOMINIO}`

const provas = [
  { num: 'R$ 12.470', label: 'de receita recorrente por mês numa unidade com 4 cadeiras' },
  { num: '4,2%', label: 'de no-show, contra 7,8% antes do sinal por PIX' },
  { num: '82%', label: 'de ocupação média da agenda' },
  { num: '41', label: 'assinantes ativos em quatro meses de clube' },
]

const dores = [
  { titulo: 'Agenda no caderno', desc: 'Horário marcado no WhatsApp que ninguém confirma e some no meio da conversa.' },
  { titulo: 'Falta sem aviso', desc: 'Cadeira parada às 18h no sábado, a hora mais cara do seu dia.' },
  { titulo: 'Comissão na calculadora', desc: 'Fechamento do mês refeito três vezes porque avulso e assinatura se misturam.' },
  { titulo: 'Mês imprevisível', desc: 'Faturamento que depende de quem aparecer na porta, sem nenhuma base garantida.' },
]

const assinBullets = [
  'Planos por ciclo mensal, trimestral ou anual, com quantidade por serviço ou uso ilimitado',
  'Cobrança recorrente no cartão, com régua de inadimplência e reenvio de cobrança',
  'Uso abatido automaticamente na comanda: “Incluído no plano — R$ 0,00”',
  'MRR, churn e inadimplência calculados no dashboard, sem planilha',
]

const pixBullets = [
  'Sinal opcional, obrigatório ou só para quem tem duas faltas ou mais',
  'Percentual do sinal e antecedência de cancelamento definidos por você',
  'Cancelou com mais de 2h? O valor volta como crédito na conta do cliente',
]

const recursos = [
  { Icon: Calendar, titulo: 'Agenda por barbeiro', desc: 'Colunas por profissional das 8h às 20h, status coloridos, bloqueios de almoço e folga, arrastar para reagendar.' },
  { Icon: Smartphone, titulo: 'Agendamento online', desc: 'Mini-site próprio da barbearia com serviços, equipe, planos e reserva em quatro toques — sem app para baixar.' },
  { Icon: ReceiptText, titulo: 'Comanda e caixa', desc: 'Serviços, produtos e bebidas na mesma comanda. Divide formas de pagamento, usa créditos, registra sangria e fecha o dia.' },
  { Icon: UserRound, titulo: 'Ficha do cliente', desc: 'Preferência de máquina e estilo, fotos dos cortes anteriores, histórico, créditos, faltas e cartão de fidelidade.' },
  { Icon: Boxes, titulo: 'Comissões e estoque', desc: 'Fechamento por período separando avulso e assinatura. Produtos com estoque mínimo e alerta antes de faltar.' },
  { Icon: BarChart3, titulo: 'Relatórios e WhatsApp', desc: 'Faturamento, ocupação, no-show e produtos em abas exportáveis. Confirmação e lembrete de 24h automáticos.' },
]

const perfis = [
  { nome: 'Dono', cor: '#c9a227', itens: ['Visão completa', 'Faturamento e MRR', 'Comissões e fechamento', 'Configurações e usuários'] },
  { nome: 'Gerente', cor: '#9db9f2', itens: ['Agenda e equipe', 'Caixa e comandas', 'Estoque', 'Sem relatórios financeiros'] },
  { nome: 'Barbeiro', cor: '#b9b9b4', itens: ['Só a própria agenda', 'Comissão acumulada', 'Seus clientes', 'Sem acesso ao caixa'] },
  { nome: 'Recepção', cor: '#7fcaa3', itens: ['Agenda geral', 'Abrir e fechar caixa', 'Cadastro de clientes', 'Sem faturamento'] },
]

const passos = [
  { n: '01', titulo: 'Monte sua operação', desc: 'Cadastre cadeiras, serviços com duração e comissão, horário de funcionamento e a equipe. Seus clientes e a agenda atual entram por importação.' },
  { n: '02', titulo: 'Abra o agendamento online', desc: 'Sua barbearia ganha um mini-site com serviços, equipe e reserva em quatro toques. Você decide quando exigir sinal por PIX.' },
  { n: '03', titulo: 'Lance seu clube', desc: 'Publique os planos, defina o que cada um inclui por ciclo e deixe a cobrança recorrente rodando. O MRR aparece no dashboard desde o primeiro assinante.' },
]

const precos = [
  {
    nome: 'Cadeira Única', para: 'Barbeiro autônomo', preco: 'R$ 79', unidade: '/mês', destaque: false,
    btn: 'Começar grátis', itens: ['1 cadeira', 'Agenda e agendamento online', 'Comanda e caixa', 'Sinal por PIX', 'Ficha de clientes'],
  },
  {
    nome: 'Barbearia', para: 'De 2 a 6 cadeiras', preco: 'R$ 59', unidade: '/cadeira/mês', destaque: true,
    btn: 'Testar 14 dias grátis', itens: ['Tudo do Cadeira Única', 'Clube de assinaturas e MRR', 'Comissões por período', 'Estoque com alerta', 'Relatórios completos', 'Perfis de acesso'],
  },
  {
    nome: 'Rede', para: 'Duas unidades ou mais', preco: 'Sob consulta', unidade: '', destaque: false,
    btn: 'Falar com vendas', itens: ['Tudo do Barbearia', 'Painel consolidado por unidade', 'Metas e ranking entre lojas', 'API e integrações sob medida', 'Gerente de conta dedicado'],
  },
]

// Mock da agenda no hero (mesmos status/cores do app).
const S = {
  concluido: { bg: 'rgba(63,169,111,.12)', bc: '#3FA96F', tx: '#7fcaa3' },
  andamento: { bg: 'rgba(91,141,239,.13)', bc: '#5B8DEF', tx: '#9db9f2' },
  confirmado: { bg: 'rgba(201,162,39,.13)', bc: '#C9A227', tx: '#e8cf7a' },
  agendado: { bg: '#26262a', bc: '#63636d', tx: '#c9c9cf' },
} as const
type StKey = keyof typeof S
const mk = (hora: string, cli: string, srv: string, st: StKey, badge = '', h = 54) => ({ hora, cli, srv, badge, h, ...S[st] })
const mockCols = [
  { nome: 'Rafael', ini: 'RT', cor: '#C9A227', blocos: [mk('9:00', 'Lucas Ferreira', 'Corte Degradê', 'concluido', '💳 Pago'), mk('10:15', 'Thiago Prado', 'Corte + Barba', 'andamento', '⭐ Assinante', 72), mk('11:45', 'Marcos Vidal', 'Corte Clássico', 'confirmado', '💳 Pago')] },
  { nome: 'Diego', ini: 'DN', cor: '#5B8DEF', blocos: [mk('8:30', 'Otávio Lima', 'Barba Completa', 'concluido', '💳 Pago'), mk('11:00', 'Henrique Alves', 'Corte + Barba', 'concluido', '', 72), mk('14:00', 'Pedro Zanetti', 'Sobrancelha', 'andamento', '💳 Pago')] },
  { nome: 'André', ini: 'AL', cor: '#B36AE2', blocos: [mk('9:00', 'Sérgio Tavares', 'Camuflagem', 'concluido', '💳 Pago'), mk('10:30', 'Rodrigo Faria', 'Corte + Barba', 'concluido', '⭐ Assinante', 72), mk('14:30', 'Válter Nogueira', 'Corte Clássico', 'agendado', '')] },
]

function LogoN({ size = 32, ring = '#C9A227', text = '#C9A227' }: { size?: number; ring?: string; text?: string }) {
  return (
    <div
      className="flex flex-none items-center justify-center rounded-full font-display"
      style={{ width: size, height: size, border: `1.3px solid ${ring}`, color: text, fontSize: size * 0.47 }}
    >
      N
    </div>
  )
}

const CtaPrimaria = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <Link
    to={ONBOARDING}
    className={`inline-flex items-center justify-center rounded-lg bg-gold px-6 py-3.5 text-[15px] font-semibold text-[#161307] transition-colors hover:bg-gold-hover ${className}`}
  >
    {children}
  </Link>
)

const Secao = ({ children, className = '', id }: { children: React.ReactNode; className?: string; id?: string }) => (
  <section id={id} className={`border-b border-[#1e1e1e] px-5 py-16 sm:px-8 lg:px-16 lg:py-20 ${className}`}>
    <div className="mx-auto max-w-[1200px]">{children}</div>
  </section>
)

const Eyebrow = ({ children, gold = false }: { children: React.ReactNode; gold?: boolean }) => (
  <div className={`text-[11.5px] font-semibold tracking-[0.16em] uppercase ${gold ? 'text-gold' : 'text-[#8d8676]'}`}>{children}</div>
)

export function LandingPage() {
  return (
    <div className="min-h-screen bg-[#0d0d0d] text-[#ECECEA]">
      {/* NAV */}
      <header className="sticky top-0 z-50 border-b border-[#1e1e1e] bg-[#0d0d0d]/90 px-5 py-4 backdrop-blur sm:px-8 lg:px-16">
        <div className="mx-auto flex max-w-[1200px] items-center gap-6">
          <div className="flex items-center gap-2.5">
            <LogoN />
            <span className="font-display text-[19px] tracking-[0.14em] text-[#F3EEDF]">{MARCA}</span>
          </div>
          <nav className="ml-4 hidden flex-1 gap-7 text-sm text-[#9a9a96] md:flex">
            <a href="#produto" className="hover:text-[#ECECEA]">Produto</a>
            <a href="#assinaturas" className="hover:text-[#ECECEA]">Assinaturas</a>
            <a href="#precos" className="hover:text-[#ECECEA]">Preços</a>
            <a href="#provas" className="hover:text-[#ECECEA]">Resultados</a>
          </nav>
          <div className="ml-auto flex items-center gap-4">
            <Link to={ONBOARDING} className="hidden text-sm text-[#9a9a96] hover:text-[#ECECEA] sm:inline">Entrar</Link>
            <CtaPrimaria className="!px-5 !py-2.5 !text-sm">Testar 14 dias grátis</CtaPrimaria>
          </div>
        </div>
      </header>

      {/* HERO */}
      <Secao>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <span className="inline-block rounded-full border border-gold/40 bg-gold/[0.06] px-3 py-1.5 text-[11.5px] font-semibold tracking-[0.16em] text-gold uppercase">
              Gestão para barbearias
            </span>
            <h1 className="mt-6 font-display text-4xl leading-[1.1] text-[#F3EEDF] sm:text-5xl lg:text-[58px]">
              A cadeira cheia,<br />o caixa fechado,<br />o mês previsível.
            </h1>
            <p className="mt-5 max-w-[470px] text-[17px] leading-relaxed text-[#a9a9a4]">
              A {MARCA_TITULO} reúne agenda, comandas, estoque e clube de assinaturas em um só lugar. O cliente agenda e
              paga pelo celular; você acompanha ocupação, comissões e receita recorrente sem planilha.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <CtaPrimaria>Testar 14 dias grátis</CtaPrimaria>
              <a href="#produto" className="inline-flex items-center justify-center rounded-lg border border-[#2e2e2e] px-6 py-3.5 text-[15px] text-[#d8d8d3] transition-colors hover:border-gold hover:text-gold">
                Ver demonstração
              </a>
            </div>
            <div className="mt-4 text-[13px] text-[#6c6c72]">Sem cartão de crédito. Sem contrato de fidelidade.</div>
          </motion.div>

          {/* mock agenda */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="rounded-2xl border border-[#262626] bg-[#161616] p-4 shadow-[0_30px_80px_rgba(0,0,0,.55)]"
          >
            <div className="mb-3.5 flex items-center justify-between">
              <div className="text-[13px] font-semibold">Agenda — sexta, 3 de julho</div>
              <div className="rounded-xl bg-[#3FA96F]/[0.12] px-2.5 py-1 text-[11px] font-semibold text-[#7fcaa3]">82% de ocupação</div>
            </div>
            <div className="flex gap-2">
              {mockCols.map((c) => (
                <div key={c.nome} className="min-w-0 flex-1">
                  <div className="mb-2.5 flex items-center gap-1.5 border-b border-[#242424] pb-2.5">
                    <div className="flex size-[22px] flex-none items-center justify-center rounded-full bg-[#242424] text-[9px] font-bold" style={{ border: `1.3px solid ${c.cor}`, color: c.cor }}>{c.ini}</div>
                    <div className="truncate text-[11.5px] font-semibold">{c.nome}</div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {c.blocos.map((b, i) => (
                      <div key={i} className="overflow-hidden rounded-[7px] px-2 py-1.5" style={{ background: b.bg, borderLeft: `3px solid ${b.bc}`, height: b.h }}>
                        <div className="flex justify-between gap-1">
                          <span className="text-[9.5px] font-bold" style={{ color: b.tx }}>{b.hora}</span>
                          <span className="whitespace-nowrap text-[8.5px]" style={{ color: b.tx }}>{b.badge}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] font-semibold">{b.cli}</div>
                        <div className="truncate text-[9.5px]" style={{ color: b.tx }}>{b.srv}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </Secao>

      {/* PROVAS */}
      <section id="provas" className="border-b border-[#1e1e1e]">
        <div className="mx-auto grid max-w-[1200px] grid-cols-2 lg:grid-cols-4">
          {provas.map((p, i) => (
            <div key={i} className="border-[#1e1e1e] px-6 py-8 sm:px-10 [&:not(:nth-child(2n))]:border-r lg:[&:not(:last-child)]:border-r [&:nth-child(-n+2)]:border-b lg:[&:nth-child(-n+2)]:border-b-0">
              <div className="font-display text-3xl text-gold sm:text-[34px]">{p.num}</div>
              <div className="mt-2 text-[13.5px] leading-relaxed text-[#8d8d88]">{p.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* PROBLEMA */}
      <Secao>
        <div className="grid gap-12 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
          <div>
            <Eyebrow>O problema</Eyebrow>
            <h2 className="mt-4 font-display text-3xl leading-tight text-[#F3EEDF] sm:text-[38px]">
              Barbearia lotada não é o mesmo que barbearia lucrativa.
            </h2>
          </div>
          <div className="grid gap-4 self-center sm:grid-cols-2">
            {dores.map((d) => (
              <div key={d.titulo} className="rounded-[13px] border border-[#232323] bg-[#141414] p-5">
                <div className="text-[15px] font-semibold text-[#e2e2dd]">{d.titulo}</div>
                <div className="mt-1.5 text-[13.5px] leading-relaxed text-[#8d8d88]">{d.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </Secao>

      {/* ASSINATURAS */}
      <Secao id="assinaturas" className="bg-[#111110]">
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
          <div>
            <Eyebrow gold>Clube de assinaturas</Eyebrow>
            <h2 className="mt-4 font-display text-3xl leading-[1.18] text-[#F3EEDF] sm:text-[40px]">
              Transforme cortes avulsos em receita que entra todo mês.
            </h2>
            <p className="mt-5 max-w-[520px] text-base leading-relaxed text-[#a9a9a4]">
              Monte planos com os serviços da sua casa, defina quantidades por ciclo e deixe a cobrança recorrente no
              automático. O saldo do cliente é descontado sozinho na comanda — e você vê o MRR crescer no dashboard.
            </p>
            <ul className="mt-6 flex flex-col gap-3">
              {assinBullets.map((b) => (
                <li key={b} className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-[19px] flex-none items-center justify-center rounded-full border border-gold bg-gold/[0.14] text-[10px] font-bold text-gold">✓</span>
                  <span className="text-[14.5px] leading-snug text-[#d8d8d3]">{b}</span>
                </li>
              ))}
            </ul>
          </div>
          {/* mock plano + uso */}
          <div className="flex flex-col gap-3.5">
            <div className="rounded-2xl border border-gold/45 bg-gold/[0.05] p-6 shadow-[0_24px_60px_rgba(0,0,0,.45)]">
              <div className="flex items-baseline justify-between">
                <div className="text-[17px] font-bold text-[#F0E4BC]">Plano Clube</div>
                <div><span className="font-display text-3xl text-[#F3EEDF]">R$ 129</span><span className="text-[13px] text-[#8d8d88]">/mês</span></div>
              </div>
              <div className="mt-3 text-sm leading-[1.8] text-[#b9b9b4]">4 cortes · 2 barbas · 10% off em produtos · agendamento prioritário</div>
              <div className="mt-4 flex justify-between border-t border-gold/25 pt-3.5 text-[13px]"><span className="text-[#8d8d88]">Assinantes ativos</span><span className="font-bold text-gold">24</span></div>
            </div>
            <div className="rounded-2xl border border-[#262626] bg-[#161616] p-6">
              <div className="mb-4 flex justify-between text-[13px]"><span className="font-semibold">Thiago Prado — ciclo até 15/07</span><span className="rounded-xl bg-[#3FA96F]/[0.12] px-2.5 py-1 text-[11.5px] font-semibold text-[#7fcaa3]">Ativo</span></div>
              {[{ label: 'Cortes', val: '2 de 4', pct: 50 }, { label: 'Barbas', val: '1 de 2', pct: 50 }].map((u) => (
                <div key={u.label} className="mb-3.5">
                  <div className="mb-1.5 flex justify-between text-[12.5px]"><span className="text-[#8d8d88]">{u.label}</span><span className="font-bold">{u.val}</span></div>
                  <div className="h-[7px] overflow-hidden rounded bg-[#232323]"><div className="h-full rounded bg-gold" style={{ width: `${u.pct}%` }} /></div>
                </div>
              ))}
              <div className="flex justify-between border-t border-[#242424] pt-3.5 text-[13px]"><span className="text-[#8d8d88]">Corte de hoje na comanda</span><span className="font-bold text-gold">Incluído — R$ 0,00</span></div>
            </div>
          </div>
        </div>
      </Secao>

      {/* ANTI-FALTA / PIX */}
      <Secao>
        <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
          <div className="order-2 flex items-stretch gap-4 lg:order-1">
            <div className="flex-1 rounded-2xl border border-[#262626] bg-[#161616] p-5 text-center shadow-[0_24px_60px_rgba(0,0,0,.45)]">
              <div className="text-xs text-[#8d8d88]">Sinal do agendamento</div>
              <div className="mt-1.5 font-display text-3xl text-[#F3EEDF]">R$ 37,50</div>
              <div className="mx-auto my-4 size-[118px] rounded-[10px] bg-white p-2.5">
                <div className="relative size-full" style={{ background: 'repeating-linear-gradient(0deg,#111 0 5px,#fff 5px 10px),repeating-linear-gradient(90deg,#111 0 5px,#fff 5px 10px)', backgroundBlendMode: 'screen' }}>
                  <div className="absolute top-0 left-0 size-7 border-[6px] border-[#111] bg-white" />
                  <div className="absolute top-0 right-0 size-7 border-[6px] border-[#111] bg-white" />
                  <div className="absolute bottom-0 left-0 size-7 border-[6px] border-[#111] bg-white" />
                </div>
              </div>
              <div className="text-[22px] font-extrabold tabular-nums text-[#F3EEDF]">14:32</div>
              <div className="mt-1.5 text-[11.5px] leading-snug text-[#8d8d88]">Horário reservado até<br />o fim do tempo</div>
            </div>
            <div className="flex flex-1 flex-col gap-4">
              <div className="flex-1 rounded-2xl border border-[#232323] bg-[#141414] p-5">
                <div className="text-xs text-[#8d8d88]">Com sinal pago</div>
                <div className="mt-1.5 font-display text-[32px] text-[#7fcaa3]">0,7%</div>
                <div className="mt-1 text-[12.5px] text-[#8d8d88]">de faltas</div>
              </div>
              <div className="flex-1 rounded-2xl border border-[#232323] bg-[#141414] p-5">
                <div className="text-xs text-[#8d8d88]">Sem sinal</div>
                <div className="mt-1.5 font-display text-[32px] text-[#e79490]">9,5%</div>
                <div className="mt-1 text-[12.5px] text-[#8d8d88]">de faltas</div>
              </div>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <Eyebrow>Fim do no-show</Eyebrow>
            <h2 className="mt-4 font-display text-3xl leading-[1.18] text-[#F3EEDF] sm:text-[40px]">Cadeira vazia por falta virou exceção.</h2>
            <p className="mt-5 max-w-[500px] text-base leading-relaxed text-[#a9a9a4]">
              Peça sinal por PIX na hora do agendamento — sempre, nunca, ou só para quem já faltou duas vezes. Você define
              a antecedência de cancelamento e a política de crédito; o sistema aplica sozinho e avisa o cliente pelo WhatsApp.
            </p>
            <ul className="mt-6 flex flex-col gap-3">
              {pixBullets.map((b) => (
                <li key={b} className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-[19px] flex-none items-center justify-center rounded-full border border-gold bg-gold/[0.14] text-[10px] font-bold text-gold">✓</span>
                  <span className="text-[14.5px] leading-snug text-[#d8d8d3]">{b}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Secao>

      {/* RECURSOS */}
      <Secao id="produto" className="bg-[#111110]">
        <div className="max-w-[620px]">
          <Eyebrow>O sistema completo</Eyebrow>
          <h2 className="mt-4 font-display text-3xl leading-tight text-[#F3EEDF] sm:text-[38px]">Tudo que a operação do dia pede, num só lugar.</h2>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {recursos.map(({ Icon, titulo, desc }) => (
            <div key={titulo} className="rounded-2xl border border-[#262626] bg-[#161616] p-6">
              <div className="mb-4 flex size-[38px] items-center justify-center rounded-[10px] border border-[#33332c]">
                <Icon className="size-[18px] text-gold" strokeWidth={1.6} />
              </div>
              <div className="text-[16.5px] font-semibold text-[#F0E4BC]">{titulo}</div>
              <div className="mt-2 text-sm leading-relaxed text-[#8d8d88]">{desc}</div>
            </div>
          ))}
        </div>
      </Secao>

      {/* PERFIS */}
      <Secao>
        <div className="mb-9 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div className="max-w-[560px]">
            <Eyebrow>Perfis de acesso</Eyebrow>
            <h2 className="mt-4 font-display text-3xl leading-tight text-[#F3EEDF] sm:text-[38px]">Cada um vê o que precisa. Nada além.</h2>
          </div>
          <p className="max-w-[340px] text-sm leading-relaxed text-[#8d8d88]">O barbeiro acompanha a própria agenda e comissão. A recepção mexe no caixa sem ver seu faturamento.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {perfis.map((p) => (
            <div key={p.nome} className="rounded-2xl border border-[#232323] bg-[#141414] p-5">
              <div className="text-[11px] font-bold tracking-[0.1em] uppercase" style={{ color: p.cor }}>{p.nome}</div>
              <div className="mt-3.5 flex flex-col gap-2">
                {p.itens.map((i) => (
                  <div key={i} className="flex gap-2 text-[13.5px] text-[#b9b9b4]"><span className="text-[#55554f]">·</span>{i}</div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Secao>

      {/* COMO FUNCIONA */}
      <Secao className="bg-[#111110]">
        <div className="mb-9 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div className="max-w-[580px]">
            <Eyebrow>Como funciona</Eyebrow>
            <h2 className="mt-4 font-display text-3xl leading-tight text-[#F3EEDF] sm:text-[38px]">Do cadastro à primeira mensalidade recorrente.</h2>
          </div>
          <p className="max-w-[320px] text-sm leading-relaxed text-[#8d8d88]">Configuração em uma tarde. Importamos seus clientes e horários sem custo.</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {passos.map((s) => (
            <div key={s.n} className="rounded-2xl border border-[#262626] bg-[#161616] p-6">
              <div className="font-display text-3xl text-gold">{s.n}</div>
              <div className="mt-3 text-[16.5px] font-semibold text-[#F0E4BC]">{s.titulo}</div>
              <div className="mt-2 text-sm leading-relaxed text-[#8d8d88]">{s.desc}</div>
            </div>
          ))}
        </div>
      </Secao>

      {/* PREÇOS */}
      <Secao id="precos">
        <div className="mx-auto mb-10 max-w-[560px] text-center">
          <h2 className="font-display text-3xl text-[#F3EEDF] sm:text-[38px]">Preço por cadeira, sem taxa por agendamento.</h2>
          <p className="mt-3.5 text-[15px] text-[#8d8d88]">14 dias grátis em qualquer plano. Cancele quando quiser.</p>
        </div>
        <div className="mx-auto grid max-w-[1060px] gap-4 lg:grid-cols-3">
          {precos.map((p) => {
            const vendas = p.btn === 'Falar com vendas'
            const btnClasses = `mt-2 block rounded-lg py-3 text-center text-sm font-semibold transition-[filter] hover:brightness-110 ${p.destaque ? 'bg-gold text-[#161307]' : 'border border-[#33332c] text-[#d8d8d3]'}`
            return (
              <div key={p.nome} className="relative rounded-2xl border p-7" style={{ background: p.destaque ? 'rgba(201,162,39,.05)' : '#141414', borderColor: p.destaque ? 'rgba(201,162,39,.45)' : '#232323' }}>
                {p.destaque && <div className="absolute -top-2.5 left-7 rounded-[11px] bg-gold px-2.5 py-1 text-[10.5px] font-bold tracking-[0.06em] text-[#161307]">MAIS ESCOLHIDO</div>}
                <div className="text-[17px] font-bold text-[#F0E4BC]">{p.nome}</div>
                <div className="mt-1.5 text-[13.5px] text-[#8d8d88]">{p.para}</div>
                <div className="my-5"><span className="font-display text-[38px] text-[#F3EEDF]">{p.preco}</span><span className="text-[13px] text-[#8d8d88]">{p.unidade}</span></div>
                <div className="flex min-h-[150px] flex-col gap-2.5">
                  {p.itens.map((i) => (
                    <div key={i} className="flex gap-2.5 text-[13.5px] leading-snug text-[#c9c9c4]"><Check className="mt-0.5 size-4 flex-none text-gold" strokeWidth={2} />{i}</div>
                  ))}
                </div>
                {vendas
                  ? <a href={CONTATO} className={btnClasses}>{p.btn}</a>
                  : <Link to={ONBOARDING} className={btnClasses}>{p.btn}</Link>}
              </div>
            )
          })}
        </div>
      </Secao>

      {/* CTA FINAL */}
      <section className="border-b border-[#1e1e1e] px-5 py-20 text-center sm:px-8 lg:px-16 lg:py-24" style={{ background: 'repeating-linear-gradient(135deg,#151310 0 16px,#191611 16px 32px)' }}>
        <div className="mx-auto max-w-[1200px]">
          <div className="mx-auto mb-6 flex justify-center"><LogoN size={60} /></div>
          <h2 className="font-display text-4xl leading-[1.15] text-[#F3EEDF] sm:text-[44px]">Comece hoje. Sua agenda de amanhã<br className="hidden sm:block" /> já entra organizada.</h2>
          <p className="mt-4 text-base text-[#a9a9a4]">Migramos seus clientes e horários sem custo. Configuração em uma tarde.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <CtaPrimaria className="shadow-[0_10px_34px_rgba(201,162,39,.22)]">Testar 14 dias grátis</CtaPrimaria>
            <a href={CONTATO} className="inline-flex items-center justify-center rounded-lg border border-[#33332c] px-6 py-3.5 text-[15px] text-[#d8d8d3] transition-colors hover:border-gold hover:text-gold">
              Falar com um especialista
            </a>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="px-5 py-6 sm:px-8 lg:px-16">
        <div className="mx-auto flex max-w-[1200px] flex-col items-center gap-4 text-[13px] text-[#6c6c72] sm:flex-row">
          <div className="flex items-center gap-2.5">
            <LogoN size={24} ring="#55554f" text="#8d8676" />
            <span className="font-display tracking-[0.12em] text-[#8d8676]">{MARCA}</span>
          </div>
          <div className="flex-1" />
          <div className="flex items-center gap-4">
            <Link to="/termos-de-uso" className="hover:text-[#b9b9b4]">Termos</Link>
            <Link to="/politica-de-privacidade" className="hover:text-[#b9b9b4]">Privacidade</Link>
            <a href={CONTATO} className="hover:text-[#b9b9b4]">Suporte</a>
            <span>© {new Date().getFullYear()} {MARCA_TITULO}</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
