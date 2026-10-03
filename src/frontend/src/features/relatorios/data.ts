export interface RelatorioTab {
  id: string
  label: string
  chartTitle: string
  bars: { label: string; val: string; pct: number }[]
  tableTitle: string
  headers: [string, string, string]
  rows: [string, string, string][]
}

export const relatorios: RelatorioTab[] = [
  {
    id: 'faturamento',
    label: 'Faturamento',
    chartTitle: 'Faturamento por semana',
    bars: [
      { label: 'Semana 1', val: 'R$ 10.240', pct: 82 },
      { label: 'Semana 2', val: 'R$ 11.830', pct: 95 },
      { label: 'Semana 3', val: 'R$ 9.610', pct: 77 },
      { label: 'Semana 4', val: 'R$ 12.470', pct: 100 },
    ],
    tableTitle: 'Por forma de pagamento',
    headers: ['Forma', 'Transações', 'Total'],
    rows: [
      ['PIX', '312', 'R$ 19.480'],
      ['Cartão', '204', 'R$ 15.320'],
      ['Assinaturas', '41', 'R$ 12.470'],
      ['Dinheiro', '58', 'R$ 4.140'],
    ],
  },
  {
    id: 'ocupacao',
    label: 'Ocupação',
    chartTitle: 'Ocupação por barbeiro',
    bars: [
      { label: 'Rafael Torres', val: '91%', pct: 91 },
      { label: 'Diego Nunes', val: '84%', pct: 84 },
      { label: 'André Luz', val: '79%', pct: 79 },
      { label: 'Caio Martins', val: '74%', pct: 74 },
    ],
    tableTitle: 'Horários de pico',
    headers: ['Faixa', 'Ocupação', 'Tendência'],
    rows: [
      ['18h — 20h', '97%', '↑'],
      ['11h — 13h', '89%', '→'],
      ['9h — 11h', '76%', '↑'],
      ['14h — 16h', '61%', '↓'],
    ],
  },
  {
    id: 'comissoes',
    label: 'Comissões',
    chartTitle: 'Comissões por barbeiro',
    bars: [
      { label: 'Rafael Torres', val: 'R$ 3.794', pct: 100 },
      { label: 'Diego Nunes', val: 'R$ 3.210', pct: 85 },
      { label: 'André Luz', val: 'R$ 2.687', pct: 71 },
      { label: 'Caio Martins', val: 'R$ 2.527', pct: 67 },
    ],
    tableTitle: 'Origem do valor',
    headers: ['Origem', 'Atend.', 'Comissão'],
    rows: [
      ['Avulso', '208', 'R$ 7.410'],
      ['Assinatura', '121', 'R$ 4.808'],
      ['Produtos', '64', 'R$ 692'],
    ],
  },
  {
    id: 'clientes',
    label: 'Clientes',
    chartTitle: 'Clientes no período',
    bars: [
      { label: 'Novos', val: '38 clientes', pct: 42 },
      { label: 'Voltaram', val: '91 clientes', pct: 100 },
      { label: 'Em risco (45+ dias sem vir)', val: '17 clientes', pct: 19 },
    ],
    tableTitle: 'Chame de volta (sem vir há 45+ dias)',
    headers: ['Cliente', 'Última visita', 'Visitas'],
    rows: [
      ['Marcos Vieira', '02/07/2026', '14'],
      ['Felipe Costa', '10/07/2026', '9'],
      ['Rodrigo Faria', '18/07/2026', '6'],
    ],
  },
  {
    id: 'assinaturas',
    label: 'Assinaturas',
    chartTitle: 'Receita recorrente por plano',
    bars: [
      { label: 'Plano Clube', val: 'R$ 4.386,00/mês', pct: 100 },
      { label: 'Plano Premium', val: 'R$ 1.990,00/mês', pct: 45 },
      { label: 'Plano Barba', val: 'R$ 711,00/mês', pct: 16 },
    ],
    tableTitle: 'Movimento das assinaturas',
    headers: ['Indicador', 'Qtd', 'Valor/mês'],
    rows: [
      ['Ativas hoje', '53', 'R$ 7.087,00'],
      ['Novas no período', '6', 'R$ 844,00'],
      ['Canceladas no período', '2', 'R$ 258,00'],
      ['Inadimplentes hoje', '3', 'R$ 387,00'],
    ],
  },
  {
    id: 'noshow',
    label: 'No-show',
    chartTitle: 'No-show por mês',
    bars: [
      { label: 'Abril', val: '7,8%', pct: 78 },
      { label: 'Maio', val: '6,1%', pct: 61 },
      { label: 'Junho', val: '4,2%', pct: 42 },
    ],
    tableTitle: 'Efeito do sinal PIX',
    headers: ['Grupo', 'Agend.', 'No-show'],
    rows: [
      ['Com sinal pago', '286', '0,7%'],
      ['Assinantes', '164', '1,2%'],
      ['Sem sinal', '190', '9,5%'],
    ],
  },
  {
    id: 'produtos',
    label: 'Produtos',
    chartTitle: 'Produtos mais vendidos',
    bars: [
      { label: 'Pomada Modeladora', val: '46 un', pct: 100 },
      { label: 'Cerveja artesanal', val: '38 un', pct: 83 },
      { label: 'Óleo de Barba', val: '22 un', pct: 48 },
      { label: 'Cera Matte', val: '15 un', pct: 33 },
    ],
    tableTitle: 'Margem por produto',
    headers: ['Produto', 'Margem', 'Lucro/mês'],
    rows: [
      ['Pomada Modeladora', '104%', 'R$ 1.058'],
      ['Cerveja artesanal', '125%', 'R$ 380'],
      ['Óleo de Barba', '105%', 'R$ 440'],
    ],
  },
]
