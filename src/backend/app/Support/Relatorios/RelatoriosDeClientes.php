<?php

namespace App\Support\Relatorios;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\ClienteContato;
use App\Models\ComandaPagamento;
use App\Models\ListaEspera;
use App\Models\Servico;
use App\Models\Tenant;
use App\Models\TenantAuditLog;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Tenant\ProtecaoFaltas;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;

/**
 * Relatórios de acompanhamento de clientes (Relatórios › Clientes). Cada
 * método devolve os números de uma aba, já prontos para a tela. As regras de
 * situação (costume, atrasado, em risco…) ficam em HistoricoDeClientes.
 *
 * Período: `$de`–`$ate`. A referência das situações é o fim do período, ou
 * hoje se o período ainda não acabou.
 */
class RelatoriosDeClientes
{
    public const RELATORIOS = [
        'panorama', 'retencao', 'chame', 'valor', 'segmentos', 'preferencias',
        'faltas', 'assinantes', 'fidelidade', 'satisfacao', 'espera', 'cadastro',
    ];

    /** Lista "Chame de volta": quem foi chamado há menos que isso fica marcado. */
    private const CHAMADO_RECENTE_DIAS = 7;

    public readonly string $hoje;

    public readonly string $referencia;

    private ?HistoricoDeClientes $historico = null;

    /** @var array<string, string>|null */
    private ?array $nomesBarbeiros = null;

    public function __construct(
        private readonly Tenant $tenant,
        public readonly string $de,
        public readonly string $ate,
    ) {
        $tz = $tenant->timezone ?: config('tenant.timezone');
        $this->hoje = CarbonImmutable::now($tz)->toDateString();
        $this->referencia = min($ate, $this->hoje);
    }

    public function gerar(string $relatorio): array
    {
        return ['periodo' => ['de' => $this->de, 'ate' => $this->ate], 'referencia' => $this->referencia] + match ($relatorio) {
            'panorama' => $this->panorama(),
            'retencao' => $this->retencao(),
            'chame' => $this->chameDeVolta(),
            'valor' => $this->melhoresClientes(),
            'segmentos' => $this->segmentos(),
            'preferencias' => $this->preferencias(),
            'faltas' => $this->faltas(),
            'assinantes' => $this->assinantes(),
            'fidelidade' => $this->fidelidade(),
            'satisfacao' => $this->satisfacao(),
            'espera' => $this->listaDeEspera(),
            'cadastro' => $this->cadastro(),
        };
    }

    private function historico(): HistoricoDeClientes
    {
        return $this->historico ??= new HistoricoDeClientes($this->referencia, $this->tz());
    }

    private function tz(): string
    {
        return $this->tenant->timezone ?: config('tenant.timezone');
    }

    /** Período anterior de mesmo tamanho (para comparar). @return array{0: string, 1: string} */
    private function periodoAnterior(): array
    {
        $dias = HistoricoDeClientes::entre($this->de, $this->ate) + 1;
        $fim = HistoricoDeClientes::somar($this->de, -1);

        return [HistoricoDeClientes::somar($fim, -($dias - 1)), $fim];
    }

    private static function pct(int|float $parte, int|float $todo): ?float
    {
        return $todo > 0 ? round($parte / $todo * 100, 1) : null;
    }

    /** @return array<string, string> */
    private function barbeiros(): array
    {
        return $this->nomesBarbeiros ??= Barbeiro::query()->pluck('nome', 'id')->all();
    }

    /** @return array<string, object> clientes pelo id (só as colunas da tela) */
    private function clientes(array $ids): array
    {
        if (! $ids) {
            return [];
        }

        return Cliente::query()->whereIn('id', array_values(array_unique($ids)))
            ->get(['id', 'nome', 'telefone', 'email', 'bloqueado_em', 'faltas', 'fidelidade_selos', 'creditos'])
            ->keyBy('id')->all();
    }

    /** @return array<string, array{nome: string, assinaturaId: string}> plano ativo de cada cliente */
    private function planosAtivos(): array
    {
        return Assinatura::query()->with('plano:id,nome')->where('status', 'ativo')->get(['id', 'cliente_id', 'plano_id'])
            ->mapWithKeys(fn (Assinatura $a) => [$a->cliente_id => ['nome' => $a->plano?->nome ?? 'Plano', 'assinaturaId' => $a->id]])
            ->all();
    }

    /** Preço dos serviços (inclusive excluídos) para valorizar horários perdidos. */
    private function precos(): array
    {
        return Servico::withTrashed()->pluck('preco', 'id')->map(fn ($p) => (float) $p)->all();
    }

    private function valorDoHorario(Agendamento $a, array $precos): float
    {
        $extras = array_sum(array_map(fn ($s) => (float) ($s['preco'] ?? 0), $a->adicionais()));

        return ($a->servico_id ? ($precos[$a->servico_id] ?? 0) : 0) + $extras;
    }

    // ================================================================ panorama

    private function panorama(): array
    {
        $h = $this->historico();
        $agora = $h->situacaoEm($this->referencia);
        [$antDe, $antAte] = $this->periodoAnterior();
        $antes = $h->situacaoEm(min($antAte, $this->referencia));

        $ativos90 = fn (array $s) => count(array_filter($s, fn ($c) => $c['dias'] <= HistoricoDeClientes::DIAS_INATIVO));
        $novos = fn (string $de, string $ate) => count(array_filter($h->resumo(), fn ($r) => $r['primeira'] >= $de && $r['primeira'] <= $ate));

        $atendidos = $h->visitasEntre($this->de, $this->ate)->pluck('cliente_id')->unique();
        $gastoPeriodo = $h->gastoEntre($this->de, $this->ate);
        $gastoAtendidos = $atendidos->sum(fn ($id) => $gastoPeriodo[$id] ?? 0);

        $intervalos = [];
        $desde = HistoricoDeClientes::somar($this->referencia, -365);
        foreach ($h->todasAsVisitas() as $visitas) {
            $datas = array_values(array_unique(array_map(fn ($v) => $v->data, array_filter($visitas, fn ($v) => $v->data > $desde))));
            for ($i = 1; $i < count($datas); $i++) {
                $intervalos[] = HistoricoDeClientes::entre($datas[$i - 1], $datas[$i]);
            }
        }

        $carteira = ['ativos' => 0, 'emRisco' => 0, 'inativos' => 0, 'perdidos' => 0];
        $gastoPorGrupo = ['ativos' => [], 'emRisco' => []];
        foreach ($agora as $c) {
            $grupo = match ($c['status']) {
                'em_dia', 'atrasado' => 'ativos',
                'em_risco' => 'emRisco',
                'inativo' => 'inativos',
                default => 'perdidos',
            };
            $carteira[$grupo]++;
            if (isset($gastoPorGrupo[$grupo])) {
                $gastoPorGrupo[$grupo][] = $c['gasto12'] / 12;
            }
        }

        return [
            'kpis' => [
                'ativos90' => $ativos90($agora),
                'ativos90Anterior' => $ativos90($antes),
                'novos' => $novos($this->de, $this->ate),
                'novosAnterior' => $novos($antDe, $antAte),
                'retorno60' => $this->taxaDeRetorno(60),
                'frequenciaDias' => $intervalos ? (int) round(HistoricoDeClientes::mediana($intervalos)) : null,
                'gastoMedio' => $atendidos->count() ? round($gastoAtendidos / $atendidos->count(), 2) : null,
                'atendidos' => $atendidos->count(),
            ],
            'meses' => $this->evolucaoMensal(),
            'carteira' => [
                'total' => count($agora),
                ...$carteira,
                'gastoMensalAtivos' => $gastoPorGrupo['ativos'] ? round(array_sum($gastoPorGrupo['ativos']) / count($gastoPorGrupo['ativos']), 2) : null,
                'gastoMensalEmRisco' => $gastoPorGrupo['emRisco'] ? round(array_sum($gastoPorGrupo['emRisco']) / count($gastoPorGrupo['emRisco']), 2) : null,
            ],
        ];
    }

    /**
     * Seis meses até o do fim do período: quem foi atendido em cada mês, entre
     * novos, recorrentes e reativados (voltaram depois de 90+ dias).
     */
    private function evolucaoMensal(): array
    {
        $h = $this->historico();
        $resumo = $h->resumo();
        $meses = [];
        $fimDoMes = CarbonImmutable::parse($this->ate)->startOfMonth();
        for ($i = 5; $i >= 0; $i--) {
            $inicio = $fimDoMes->subMonthsNoOverflow($i);
            $de = $inicio->toDateString();
            $ate = min($inicio->endOfMonth()->toDateString(), $this->referencia);
            $linha = ['mes' => $inicio->format('Y-m'), 'novos' => 0, 'recorrentes' => 0, 'reativados' => 0];
            if ($de <= $this->referencia) {
                foreach ($h->todasAsVisitas() as $id => $visitas) {
                    $noMes = array_values(array_filter($visitas, fn ($v) => $v->data >= $de && $v->data <= $ate));
                    if (! $noMes) {
                        continue;
                    }
                    if (($resumo[$id]['primeira'] ?? '') >= $de) {
                        $linha['novos']++;

                        continue;
                    }
                    $anteriores = array_filter($visitas, fn ($v) => $v->data < $de);
                    $anterior = $anteriores ? end($anteriores)->data : null; // sem nenhuma na janela: muito antes
                    $anterior === null || HistoricoDeClientes::entre($anterior, $noMes[0]->data) > HistoricoDeClientes::DIAS_INATIVO
                        ? $linha['reativados']++
                        : $linha['recorrentes']++;
                }
            }
            $meses[] = $linha;
        }

        return $meses;
    }

    // ================================================================ retenção

    /** % dos novos (primeira visita entre 180+N e N dias atrás) que voltaram em até N dias. */
    private function taxaDeRetorno(int $n): ?float
    {
        [$voltaram, $total] = $this->retornoDosNovos($n, HistoricoDeClientes::somar($this->referencia, -(180 + $n)), HistoricoDeClientes::somar($this->referencia, -$n));

        return self::pct($voltaram, $total);
    }

    /** @return array{0: int, 1: int, 2: array<string, array{0: int, 1: int}>} voltaram, total e por profissional da 1ª visita */
    /**
     * Novos com a primeira visita entre `$de` (exclusive) e `$ate` que voltaram em até `$n` dias.
     * Também usado no Desempenho da equipe (Relatórios › Comissões).
     *
     * @return array{0: int, 1: int, 2: array<string, array{0: int, 1: int}>} voltaram, novos e [voltaram, novos] pelo profissional da 1ª visita
     */
    public function retornoDosNovos(int $n, string $de, string $ate): array
    {
        $h = $this->historico();
        $voltaram = 0;
        $total = 0;
        $porBarbeiro = [];
        foreach ($h->resumo() as $id => $r) {
            if ($r['primeira'] <= $de || $r['primeira'] > $ate) {
                continue;
            }
            $visitas = $h->visitasDe($id);
            if (! $visitas || $visitas[0]->data !== $r['primeira']) {
                continue;
            }
            $total++;
            $limite = HistoricoDeClientes::somar($r['primeira'], $n);
            $voltou = (bool) array_filter($visitas, fn ($v) => $v->data > $r['primeira'] && $v->data <= $limite);
            $voltaram += $voltou ? 1 : 0;
            $b = $visitas[0]->barbeiro_id ?? '';
            $porBarbeiro[$b] = [($porBarbeiro[$b][0] ?? 0) + ($voltou ? 1 : 0), ($porBarbeiro[$b][1] ?? 0) + 1];
        }

        return [$voltaram, $total, $porBarbeiro];
    }

    private function retencao(): array
    {
        $h = $this->historico();
        $resumo = $h->resumo();

        // Coortes: mês da primeira visita × voltou em cada mês seguinte.
        $coortes = [];
        $mesFinal = CarbonImmutable::parse($this->ate)->startOfMonth();
        for ($i = 5; $i >= 0; $i--) {
            $mes = $mesFinal->subMonthsNoOverflow($i);
            $de = $mes->toDateString();
            $ate = $mes->endOfMonth()->toDateString();
            $ids = array_keys(array_filter($resumo, fn ($r) => $r['primeira'] >= $de && $r['primeira'] <= $ate));
            $retorno = [];
            for ($k = 1; $k <= 5; $k++) {
                $alvo = $mes->addMonthsNoOverflow($k);
                // Só meses inteiros já passados (mês pela metade daria um número baixo enganoso).
                if ($alvo->endOfMonth()->toDateString() > $this->referencia) {
                    break;
                }
                $aDe = $alvo->toDateString();
                $aAte = $alvo->endOfMonth()->toDateString();
                $voltaram = count(array_filter($ids, fn ($id) => (bool) array_filter($h->visitasDe($id), fn ($v) => $v->data >= $aDe && $v->data <= $aAte)));
                $retorno[] = self::pct($voltaram, count($ids));
            }
            $coortes[] = ['mes' => $mes->format('Y-m'), 'novos' => count($ids), 'retorno' => $ids ? $retorno : []];
        }

        // Tempo até a segunda visita (novos dos últimos 12 meses que voltaram).
        $ate2 = [];
        $desde = HistoricoDeClientes::somar($this->referencia, -365);
        foreach ($resumo as $id => $r) {
            $visitas = $h->visitasDe($id);
            if ($r['primeira'] > $desde && count($visitas) >= 2 && $visitas[0]->data === $r['primeira']) {
                $segunda = array_values(array_filter($visitas, fn ($v) => $v->data > $r['primeira']))[0] ?? null;
                if ($segunda) {
                    $ate2[] = HistoricoDeClientes::entre($r['primeira'], $segunda->data);
                }
            }
        }

        // Quantas vezes cada cliente ativo nos últimos 12 meses veio.
        $faixas = ['1 visita' => 0, '2 a 3' => 0, '4 a 6' => 0, '7 a 12' => 0, '13 ou mais' => 0];
        foreach ($h->situacaoEm($this->referencia) as $c) {
            $v = $c['visitas12'];
            if ($v === 0) {
                continue;
            }
            $faixas[match (true) {
                $v === 1 => '1 visita',
                $v <= 3 => '2 a 3',
                $v <= 6 => '4 a 6',
                $v <= 12 => '7 a 12',
                default => '13 ou mais',
            }]++;
        }

        // Retorno em 60 dias pelo profissional da primeira visita (novos dos últimos ~6 meses).
        [, , $porBarbeiro] = $this->retornoDosNovos(60, HistoricoDeClientes::somar($this->referencia, -240), HistoricoDeClientes::somar($this->referencia, -60));
        $nomes = $this->barbeiros();
        $profissionais = [];
        foreach ($porBarbeiro as $bid => [$voltaram, $total]) {
            $profissionais[] = ['nome' => $nomes[$bid] ?? 'Sem profissional', 'novos' => $total, 'voltaram' => $voltaram, 'pct' => self::pct($voltaram, $total)];
        }
        usort($profissionais, fn ($a, $b) => [$b['pct'] ?? -1, $b['novos']] <=> [$a['pct'] ?? -1, $a['novos']]);

        return [
            'kpis' => [
                'retorno30' => $this->taxaDeRetorno(30),
                'retorno60' => $this->taxaDeRetorno(60),
                'retorno90' => $this->taxaDeRetorno(90),
                'diasAteSegunda' => $ate2 ? (int) round(HistoricoDeClientes::mediana($ate2)) : null,
            ],
            'coortes' => $coortes,
            'frequencia' => array_map(fn ($faixa, $qtd) => ['faixa' => $faixa, 'clientes' => $qtd], array_keys($faixas), $faixas),
            'porProfissional' => $profissionais,
        ];
    }

    // ========================================================== chame de volta

    private function chameDeVolta(): array
    {
        $h = $this->historico();
        $situacao = $h->situacaoEm($this->referencia);
        $planos = $this->planosAtivos();

        // Quem já tem horário marcado está voltando; bloqueado não agenda.
        $comHorario = Agendamento::query()->whereIn('status', ['agendado', 'confirmado', 'aguardando_pagamento'])
            ->whereNotNull('cliente_id')->where('data', '>=', $this->hoje)->distinct()->pluck('cliente_id')->flip()->all();
        $contatos = ClienteContato::query()->where('created_at', '>=', CarbonImmutable::now()->subDays(60))
            ->orderBy('created_at')->get(['cliente_id', 'created_at']);
        $ultimoContato = $contatos->groupBy('cliente_id')->map(fn ($c) => $c->last()->created_at)->all();

        $candidatos = [];
        foreach ($situacao as $id => $c) {
            $grupo = match ($c['status']) {
                'atrasado' => 'atrasados',
                'em_risco' => 'em_risco',
                'inativo', 'perdido' => 'sumiram',
                default => null,
            };
            $assinanteSemUsar = isset($planos[$id]) && $c['dias'] > 30;
            if (($grupo === null && ! $assinanteSemUsar) || isset($comHorario[$id])) {
                continue;
            }
            $candidatos[$id] = $c + ['grupo' => $grupo ?? 'assinantes'];
        }

        $clientes = $this->clientes(array_keys($candidatos));
        $nomes = $this->barbeiros();
        $lista = [];
        foreach ($candidatos as $id => $c) {
            $cli = $clientes[$id] ?? null;
            if (! $cli || $cli->bloqueado_em) {
                continue;
            }
            $ano = array_filter($h->visitasDe($id), fn ($v) => $v->data > HistoricoDeClientes::somar($this->referencia, -365));
            $chamado = $ultimoContato[$id] ?? null;
            $lista[] = [
                'id' => $id,
                'nome' => $cli->nome,
                'telefone' => $cli->telefone,
                'grupo' => $c['grupo'],
                'assinante' => isset($planos[$id]),
                'plano' => $planos[$id]['nome'] ?? null,
                'costumeDias' => $c['costume'],
                'costumeProprio' => $c['costumeProprio'],
                'semVirDias' => $c['dias'],
                'ultimaVisita' => $c['ultima'],
                'servico' => HistoricoDeClientes::maisFrequente(array_map(fn ($v) => $v->servico_nome, $ano)),
                'profissional' => ($b = HistoricoDeClientes::maisFrequente(array_map(fn ($v) => $v->barbeiro_id, $ano))) ? ($nomes[$b] ?? null) : null,
                'gastoMensal' => round($c['gasto12'] / 12, 2),
                'chamadoEm' => $chamado?->toIso8601String(),
            ];
        }
        usort($lista, fn ($a, $b) => [$b['gastoMensal'], $b['semVirDias']] <=> [$a['gastoMensal'], $a['semVirDias']]);

        $recente = CarbonImmutable::now()->subDays(self::CHAMADO_RECENTE_DIAS);
        $paraChamar = array_filter($lista, fn ($c) => in_array($c['grupo'], ['atrasados', 'em_risco'], true)
            && (! $c['chamadoEm'] || CarbonImmutable::parse($c['chamadoEm'])->lt($recente)));

        return [
            'kpis' => [
                'paraChamar' => count($paraChamar),
                'gastoParado' => round(array_sum(array_column(array_filter($lista, fn ($c) => in_array($c['grupo'], ['atrasados', 'em_risco'], true)), 'gastoMensal')), 2),
                'voltaramAposContato' => $this->voltaramAposContato($contatos),
                'chamados30' => $contatos->where('created_at', '>=', CarbonImmutable::now()->subDays(30))->pluck('cliente_id')->unique()->count(),
            ],
            'contagem' => [
                'atrasados' => count(array_filter($lista, fn ($c) => $c['grupo'] === 'atrasados')),
                'em_risco' => count(array_filter($lista, fn ($c) => $c['grupo'] === 'em_risco')),
                'sumiram' => count(array_filter($lista, fn ($c) => $c['grupo'] === 'sumiram')),
                'assinantes' => count(array_filter($lista, fn ($c) => $c['assinante'] && $c['semVirDias'] > 30)),
                'chamados' => count(array_filter($lista, fn ($c) => $c['chamadoEm'] !== null)),
            ],
            'chamadoRecenteDias' => self::CHAMADO_RECENTE_DIAS,
            'clientes' => array_slice($lista, 0, 500),
        ];
    }

    /**
     * % dos chamados entre 60 e 7 dias atrás que marcaram depois do contato:
     * um horário criado depois dele, para o dia do contato em diante.
     */
    private function voltaramAposContato($contatos): ?float
    {
        $primeiro = $contatos->where('created_at', '<=', CarbonImmutable::now()->subDays(self::CHAMADO_RECENTE_DIAS))
            ->groupBy('cliente_id')->map(fn ($c) => $c->first()->created_at);
        if ($primeiro->isEmpty()) {
            return null;
        }
        $voltaram = 0;
        $agendamentos = Agendamento::query()->whereIn('cliente_id', $primeiro->keys())->where('status', '!=', 'cancelado')
            ->get(['cliente_id', 'data', 'created_at'])->groupBy('cliente_id');
        foreach ($primeiro as $id => $quando) {
            $dia = CarbonImmutable::parse($quando)->setTimezone($this->tz())->toDateString();
            $voltaram += ($agendamentos[$id] ?? collect())
                ->contains(fn ($a) => $a->created_at && $a->created_at->gt($quando) && $a->data->toDateString() >= $dia) ? 1 : 0;
        }

        return self::pct($voltaram, $primeiro->count());
    }

    // ======================================================= melhores clientes

    private function melhoresClientes(): array
    {
        $h = $this->historico();
        $situacao = $h->situacaoEm($this->referencia);
        $planos = $this->planosAtivos();

        // Ticket médio: o que entrou nas comandas do período ÷ comandas pagas.
        $de = CarbonImmutable::parse($this->de, $this->tz())->startOfDay()->utc();
        $ate = CarbonImmutable::parse($this->ate, $this->tz())->endOfDay()->utc();
        $porComanda = ComandaPagamento::query()->whereBetween('created_at', [$de, $ate])
            ->groupBy('comanda_id')->selectRaw('comanda_id, sum(valor) as total')->pluck('total');

        $ativos12 = array_filter($situacao, fn ($c) => $c['visitas12'] > 0);
        $gastos = array_values(array_filter(array_map(fn ($c) => $c['gasto12'], $situacao), fn ($g) => $g > 0));
        rsort($gastos);
        $totalGasto = array_sum($gastos);
        $topo = (int) ceil(count($gastos) * 0.2);
        $curva = [];
        for ($d = 0; $d <= 10; $d++) {
            $curva[] = $totalGasto > 0 ? round(array_sum(array_slice($gastos, 0, (int) ceil(count($gastos) * $d / 10))) / $totalGasto * 100, 1) : 0.0;
        }
        $vip = array_slice($gastos, 0, max(1, (int) ceil(count($gastos) * 0.1)));

        $faixas = ['Até R$ 200' => [0, 200], 'R$ 200 a 600' => [200, 600], 'R$ 600 a 1.000' => [600, 1000], 'R$ 1.000 a 1.500' => [1000, 1500], 'Acima de R$ 1.500' => [1500, INF]];
        $porFaixa = [];
        foreach ($faixas as $nome => [$min, $max]) {
            $porFaixa[] = ['faixa' => $nome, 'clientes' => count(array_filter($gastos, fn ($g) => $g > $min && $g <= $max))];
        }

        // Ranking do período.
        $gastoPeriodo = $h->gastoEntre($this->de, $this->ate);
        arsort($gastoPeriodo);
        $topIds = array_slice(array_keys($gastoPeriodo), 0, 10);
        $clientes = $this->clientes($topIds);
        $visitasPeriodo = $h->visitasEntre($this->de, $this->ate)->countBy('cliente_id')->all();
        $ranking = [];
        foreach ($topIds as $id) {
            if (! isset($clientes[$id])) {
                continue;
            }
            $visitas = (int) ($visitasPeriodo[$id] ?? 0);
            $ranking[] = [
                'id' => $id,
                'nome' => $clientes[$id]->nome,
                'visitas' => $visitas,
                'gasto' => round($gastoPeriodo[$id], 2),
                'ticket' => round($gastoPeriodo[$id] / max(1, $visitas), 2),
                'ultimaVisita' => $situacao[$id]['ultima'] ?? null,
                'plano' => $planos[$id]['nome'] ?? null,
            ];
        }

        return [
            'kpis' => [
                'ticketMedio' => $porComanda->count() ? round($porComanda->sum() / $porComanda->count(), 2) : null,
                'gastoMedio12m' => $ativos12 ? round(array_sum(array_column($ativos12, 'gasto12')) / count($ativos12), 2) : null,
                'concentracaoTop20' => $totalGasto > 0 ? round(array_sum(array_slice($gastos, 0, $topo)) / $totalGasto * 100, 1) : null,
                'vipQtd' => $gastos ? count($vip) : 0,
                'vipCorte' => $gastos ? round(end($vip), 2) : null,
                'clientesComGasto' => count($gastos),
            ],
            'curva' => $curva,
            'faixas' => $porFaixa,
            'ranking' => $ranking,
        ];
    }

    // ================================================================ segmentos

    public const SEGMENTOS = [
        'campeoes' => 'Campeões',
        'fieis' => 'Fiéis',
        'novos' => 'Novos promissores',
        'ocasionais' => 'Ocasionais',
        'atencao' => 'Precisam de atenção',
        'em_risco' => 'Em risco',
        'hibernando' => 'Hibernando',
    ];

    /** @return array<string, string> segmento de cada cliente na data */
    private function classificar(array $situacao, string $em): array
    {
        $ativos = array_filter($situacao, fn ($c) => $c['dias'] <= 120);
        $freq = array_column($ativos, 'visitas12');
        $gasto = array_column($ativos, 'gasto12');
        sort($freq);
        sort($gasto);
        $p75 = fn (array $v) => $v ? $v[(int) floor((count($v) - 1) * 0.75)] : 0;
        [$f75, $g75] = [$p75($freq), $p75($gasto)];
        $novosDesde = HistoricoDeClientes::somar($em, -60);

        $seg = [];
        foreach ($situacao as $id => $c) {
            $seg[$id] = match (true) {
                $c['dias'] > 120 => 'hibernando',
                $c['status'] === 'em_risco' => 'em_risco',
                $c['primeira'] > $novosDesde => 'novos',
                $c['status'] === 'atrasado' => 'atencao',
                $c['visitas12'] >= max(4, $f75) && $c['gasto12'] >= $g75 => 'campeoes',
                $c['visitas12'] >= 3 => 'fieis',
                default => 'ocasionais',
            };
        }

        return $seg;
    }

    private function segmentos(): array
    {
        $h = $this->historico();
        $agora = $h->situacaoEm($this->referencia);
        $seg = $this->classificar($agora, $this->referencia);
        $inicioEm = min(HistoricoDeClientes::somar($this->de, -1), $this->referencia);
        $antes = $this->classificar($h->situacaoEm($inicioEm), $inicioEm);

        $total = count($seg);
        $receita = array_sum(array_column($agora, 'gasto12'));
        $porSeg = [];
        foreach ($seg as $id => $s) {
            $porSeg[$s][] = $id;
        }
        $mostrar = [];
        foreach ($porSeg as $s => $ids) {
            usort($ids, fn ($a, $b) => $agora[$b]['gasto12'] <=> $agora[$a]['gasto12']);
            array_push($mostrar, ...array_slice($ids, 0, 100));
        }
        $clientes = $this->clientes($mostrar);
        $contagemAntes = array_count_values($antes);

        $segmentos = [];
        foreach (self::SEGMENTOS as $id => $nome) {
            $ids = $porSeg[$id] ?? [];
            usort($ids, fn ($a, $b) => $agora[$b]['gasto12'] <=> $agora[$a]['gasto12']);
            $segmentos[] = [
                'id' => $id,
                'nome' => $nome,
                'clientes' => count($ids),
                'inicio' => $contagemAntes[$id] ?? 0,
                'pctBase' => self::pct(count($ids), $total),
                'pctReceita' => self::pct(array_sum(array_map(fn ($c) => $agora[$c]['gasto12'], $ids)), $receita),
                'lista' => array_values(array_filter(array_map(fn ($c) => isset($clientes[$c]) ? [
                    'id' => $c,
                    'nome' => $clientes[$c]->nome,
                    'telefone' => $clientes[$c]->telefone,
                    'semVirDias' => $agora[$c]['dias'],
                    'visitas12' => $agora[$c]['visitas12'],
                    'gasto12' => $agora[$c]['gasto12'],
                ] : null, array_slice($ids, 0, 100)))),
            ];
        }

        return ['total' => $total, 'inicioEm' => $inicioEm, 'segmentos' => $segmentos];
    }

    // ============================================================ preferências

    private function preferencias(): array
    {
        $h = $this->historico();
        $noPeriodo = $h->visitasEntre($this->de, $this->ate);
        $resumo = $h->resumo();
        $nomes = $this->barbeiros();

        // Dia da semana × faixa de horário.
        $faixas = ['Até 11h' => [0, 660], '11h às 14h' => [660, 840], '14h às 17h' => [840, 1020], 'Depois das 17h' => [1020, 1440]];
        $calor = array_fill(0, 7, array_fill(0, count($faixas), 0));
        foreach ($noPeriodo as $v) {
            $dia = (int) CarbonImmutable::parse($v->data)->dayOfWeek;
            $i = 0;
            foreach ($faixas as [$ini, $fim]) {
                if ($v->inicio_min >= $ini && $v->inicio_min < $fim) {
                    $calor[$dia][$i]++;
                }
                $i++;
            }
        }

        // Serviços pedidos (principal e adicionais), com quantos foram de clientes novos.
        $servicos = [];
        foreach ($noPeriodo as $v) {
            $novo = ($resumo[$v->cliente_id]['primeira'] ?? '') >= $this->de;
            $nomesDoHorario = [$v->servico_nome, ...array_map(fn ($s) => $s['nome'] ?? null, json_decode((string) $v->servicos_adicionais, true) ?: [])];
            foreach (array_filter($nomesDoHorario) as $nome) {
                $servicos[$nome] = [($servicos[$nome][0] ?? 0) + 1, ($servicos[$nome][1] ?? 0) + ($novo ? 1 : 0)];
            }
        }
        uasort($servicos, fn ($a, $b) => $b[0] <=> $a[0]);

        // Antecedência: do momento em que marcou até o horário.
        $antecedencias = [];
        foreach ($noPeriodo as $v) {
            if ($v->created_at) {
                $horario = CarbonImmutable::parse($v->data, $this->tz())->addMinutes((int) $v->inicio_min);
                $antecedencias[] = max(0, CarbonImmutable::parse((string) $v->created_at, 'UTC')->diffInMinutes($horario, false) / 1440);
            }
        }
        $comAdicional = $noPeriodo->filter(fn ($v) => (json_decode((string) $v->servicos_adicionais, true) ?: []) !== [])->count();

        // Fidelidade ao profissional e carteira de cada um (últimos 12 meses).
        $desde = HistoricoDeClientes::somar($this->referencia, -365);
        $situacao = $h->situacaoEm($this->referencia);
        $mesmo = 0;
        $totalVisitas = 0;
        $carteira = [];
        foreach ($situacao as $id => $c) {
            $ano = array_values(array_filter($h->visitasDe($id), fn ($v) => $v->data > $desde && $v->barbeiro_id));
            if (! $ano) {
                continue;
            }
            $habitual = HistoricoDeClientes::maisFrequente(array_map(fn ($v) => $v->barbeiro_id, $ano));
            $comEle = count(array_filter($ano, fn ($v) => $v->barbeiro_id === $habitual));
            if (count($ano) >= 2) {
                $mesmo += $comEle;
                $totalVisitas += count($ano);
            }
            if ($c['dias'] <= HistoricoDeClientes::DIAS_INATIVO) {
                $carteira[$habitual]['clientes'] = ($carteira[$habitual]['clientes'] ?? 0) + 1;
                $carteira[$habitual]['comEle'] = ($carteira[$habitual]['comEle'] ?? 0) + $comEle;
                $carteira[$habitual]['visitas'] = ($carteira[$habitual]['visitas'] ?? 0) + count($ano);
            }
        }
        [, , $retornoPorBarbeiro] = $this->retornoDosNovos(60, HistoricoDeClientes::somar($this->referencia, -240), HistoricoDeClientes::somar($this->referencia, -60));
        $novosPorBarbeiro = [];
        foreach ($resumo as $id => $r) {
            if ($r['primeira'] >= $this->de && $r['primeira'] <= $this->ate && ($primeira = $h->visitasDe($id)[0] ?? null) && $primeira->data === $r['primeira']) {
                $novosPorBarbeiro[$primeira->barbeiro_id ?? ''] = ($novosPorBarbeiro[$primeira->barbeiro_id ?? ''] ?? 0) + 1;
            }
        }
        $profissionais = [];
        foreach (array_unique([...array_keys($carteira), ...array_keys($novosPorBarbeiro)]) as $bid) {
            if ($bid === '' || ! isset($nomes[$bid])) {
                continue;
            }
            $profissionais[] = [
                'nome' => $nomes[$bid],
                'clientesAtivos' => $carteira[$bid]['clientes'] ?? 0,
                'fieis' => isset($carteira[$bid]) ? self::pct($carteira[$bid]['comEle'], $carteira[$bid]['visitas']) : null,
                'novos' => $novosPorBarbeiro[$bid] ?? 0,
                'retorno60' => isset($retornoPorBarbeiro[$bid]) ? self::pct($retornoPorBarbeiro[$bid][0], $retornoPorBarbeiro[$bid][1]) : null,
            ];
        }
        usort($profissionais, fn ($a, $b) => $b['clientesAtivos'] <=> $a['clientesAtivos']);

        return [
            'kpis' => [
                'atendimentos' => $noPeriodo->count(),
                'fidelidadeProfissional' => self::pct($mesmo, $totalVisitas),
                'antecedenciaDias' => $antecedencias ? round(HistoricoDeClientes::mediana($antecedencias), 1) : null,
                'mesmoDia' => self::pct(count(array_filter($antecedencias, fn ($d) => $d < 1)), count($antecedencias)),
                'comAdicional' => self::pct($comAdicional, $noPeriodo->count()),
            ],
            'calor' => ['faixas' => array_keys($faixas), 'dias' => $calor],
            'servicos' => array_map(fn ($nome, $v) => ['nome' => $nome, 'atendimentos' => $v[0], 'novos' => $v[1]], array_keys(array_slice($servicos, 0, 8, true)), array_slice($servicos, 0, 8, true)),
            'profissionais' => $profissionais,
        ];
    }

    // ================================================== faltas e cancelamentos

    private function faltas(): array
    {
        $tz = $this->tz();
        $precos = $this->precos();
        $limiteHoras = max(0, (int) $this->tenant->cancellation_limit_hours);
        $doPeriodo = fn (string $de, string $ate) => Agendamento::query()->whereBetween('data', [$de, HistoricoDeClientes::fimDoDia($ate)])->where('status', '!=', 'bloqueio')
            ->get(['id', 'cliente_id', 'cliente_nome', 'servico_id', 'servicos_adicionais', 'data', 'inicio_min', 'status', 'pago', 'assinante', 'cancelado_em', 'cancelado_de']);
        $tardio = function (Agendamento $a) use ($tz, $limiteHoras): bool {
            if ($a->status !== 'cancelado' || ! $a->cancelado_em || $a->cancelado_de === 'aguardando_pagamento') {
                return false;
            }
            $horario = CarbonImmutable::parse($a->data->toDateString(), $tz)->addMinutes((int) $a->inicio_min);

            return CarbonImmutable::parse($a->cancelado_em)->gt($horario->subHours($limiteHoras));
        };

        $agend = $doPeriodo($this->de, $this->ate);
        [$antDe, $antAte] = $this->periodoAnterior();
        $anteriores = $doPeriodo($antDe, $antAte);
        $validos = $agend->whereNotIn('status', ['cancelado']);
        $faltas = $agend->where('status', 'noshow');
        $tardios = $agend->filter($tardio);
        $deUtc = CarbonImmutable::parse($this->de, $tz)->startOfDay()->utc();
        $ateUtc = CarbonImmutable::parse($this->ate, $tz)->endOfDay()->utc();
        $remarcacoes = TenantAuditLog::query()->where('action', 'appointment_rescheduled')->whereBetween('created_at', [$deUtc, $ateUtc])->count();

        // Faltas por dia da semana e taxa nos últimos 6 meses.
        $porDia = array_fill(0, 7, 0);
        foreach ($faltas as $f) {
            $porDia[(int) $f->data->dayOfWeek]++;
        }
        $meses = [];
        $mesFinal = CarbonImmutable::parse($this->ate)->startOfMonth();
        for ($i = 5; $i >= 0; $i--) {
            $m = $mesFinal->subMonthsNoOverflow($i);
            $base = Agendamento::query()->whereBetween('data', [$m->toDateString(), HistoricoDeClientes::fimDoDia($m->endOfMonth()->toDateString())])->whereNotIn('status', ['bloqueio', 'cancelado']);
            $tot = (clone $base)->count();
            $meses[] = ['mes' => $m->format('Y-m'), 'taxa' => self::pct((clone $base)->where('status', 'noshow')->count(), $tot), 'agendamentos' => $tot];
        }

        // Efeito do sinal (o que o antigo relatório de no-show mostrava).
        $grupo = fn ($col) => ['agendamentos' => $col->count(), 'taxa' => self::pct($col->where('status', 'noshow')->count(), $col->count())];

        // Clientes com mais ocorrências nos últimos 90 dias.
        $desde = HistoricoDeClientes::somar($this->referencia, -90);
        $recentes = $doPeriodo($desde, $this->referencia)->whereNotNull('cliente_id');
        $remarcados = TenantAuditLog::query()->where('action', 'appointment_rescheduled')
            ->where('created_at', '>=', CarbonImmutable::parse($desde, $tz)->utc())->pluck('target_id');
        $clienteDoRemarcado = Agendamento::query()->whereIn('id', $remarcados)->pluck('cliente_id', 'id');
        $ocorrencias = [];
        $marcar = function (string $cliente, string $tipo, string $data) use (&$ocorrencias) {
            $o = $ocorrencias[$cliente] ?? ['faltas' => 0, 'cancelTardios' => 0, 'remarcacoes' => 0, 'ultima' => null];
            $o[$tipo]++;
            if (! $o['ultima'] || $data >= $o['ultima']['data']) {
                $o['ultima'] = ['tipo' => $tipo, 'data' => $data];
            }
            $ocorrencias[$cliente] = $o;
        };
        foreach ($recentes as $a) {
            if ($a->status === 'noshow') {
                $marcar($a->cliente_id, 'faltas', $a->data->toDateString());
            } elseif ($tardio($a)) {
                $marcar($a->cliente_id, 'cancelTardios', $a->data->toDateString());
            }
        }
        foreach ($remarcados as $agendamentoId) {
            if ($cliente = $clienteDoRemarcado[$agendamentoId] ?? null) {
                $marcar($cliente, 'remarcacoes', $recentes->firstWhere('id', $agendamentoId)?->data?->toDateString() ?? $this->referencia);
            }
        }
        uasort($ocorrencias, fn ($a, $b) => [$b['faltas'], $b['cancelTardios'], $b['remarcacoes']] <=> [$a['faltas'], $a['cancelTardios'], $a['remarcacoes']]);
        $top = array_slice($ocorrencias, 0, 20, true);
        $clientes = $this->clientes(array_keys($top));
        $protecao = ProtecaoFaltas::for($this->tenant);
        $lista = [];
        foreach ($top as $id => $o) {
            $cli = $clientes[$id] ?? null;
            if (! $cli) {
                continue;
            }
            $lista[] = ['id' => $id, 'nome' => $cli->nome, 'telefone' => $cli->telefone, ...$o, 'situacao' => $cli->bloqueado_em
                ? 'bloqueado'
                : ($this->tenant->sinal_obrigatorio === 'faltosos' && $protecao->exigeSinal(Cliente::find($id)) ? 'sinal' : 'normal')];
        }

        return [
            'kpis' => [
                'faltas' => $faltas->count(),
                'faltasAnterior' => $anteriores->where('status', 'noshow')->count(),
                'taxa' => self::pct($faltas->count(), $validos->count()),
                'cancelamentos' => $agend->where('status', 'cancelado')->filter(fn ($a) => $a->cancelado_de !== 'aguardando_pagamento')->count(),
                'cancelTardios' => $tardios->count(),
                'sinaisRetidos' => TenantAuditLog::query()->where('action', 'late_cancellation_fee_retained')->whereBetween('created_at', [$deUtc, $ateUtc])->count(),
                'valorPerdido' => round($faltas->concat($tardios)->sum(fn ($a) => $this->valorDoHorario($a, $precos)), 2),
                'remarcacoes' => $remarcacoes,
                'remarcacoesPct' => self::pct($remarcacoes, $agend->count()),
                'bloqueados' => Cliente::query()->whereNotNull('bloqueado_em')->count(),
                'prazoHoras' => $limiteHoras,
            ],
            'porDia' => $porDia,
            'meses' => $meses,
            'sinal' => [
                ['grupo' => 'Com sinal pago', ...$grupo($validos->where('pago', true))],
                ['grupo' => 'Assinantes', ...$grupo($validos->where('assinante', true))],
                ['grupo' => 'Sem sinal', ...$grupo($validos->where('pago', false)->where('assinante', false))],
            ],
            'clientes' => $lista,
        ];
    }

    // ============================================================== assinantes

    private function assinantes(): array
    {
        $tz = $this->tz();
        $todas = Assinatura::query()->with(['plano.itens', 'cliente:id,nome,telefone'])->get();
        $ativas = $todas->where('status', 'ativo');
        $entitlement = app(MembershipEntitlementService::class);
        $hoje = CarbonImmutable::now($tz)->startOfDay();
        $ultima = $this->historico()->resumo();
        $de = CarbonImmutable::parse($this->de, $tz)->startOfDay();
        $ate = CarbonImmutable::parse($this->ate, $tz)->endOfDay();

        $atrasadas = AssinaturaCobranca::query()->whereIn('status', ['pending', 'expired', 'failed'])
            ->whereNotNull('due_date')->where('due_date', '<', $this->hoje)->get(['assinatura_id', 'amount']);
        $atrasoPorAssinatura = $atrasadas->groupBy('assinatura_id')->map(fn ($c) => (float) $c->sum('amount'));

        $usos = [];
        $atencao = [];
        $porPlano = [];
        foreach ($ativas as $a) {
            $resumo = $entitlement->resumoDoCiclo($a);
            $limitados = array_filter($resumo['itens'] ?? [], fn ($i) => $i['limite'] !== null);
            $usados = array_sum(array_column($limitados, 'usados'));
            $limite = array_sum(array_column($limitados, 'limite'));
            $pct = $limite > 0 ? round(min(100, $usados / $limite * 100), 1) : null;
            $decorrido = $resumo ? max(0, min(1, $hoje->diffInDays(CarbonImmutable::parse($resumo['inicio'], $tz), true) / max(1, CarbonImmutable::parse($resumo['inicio'], $tz)->diffInDays(CarbonImmutable::parse($resumo['fim'], $tz)->addDay(), true)))) : 0;
            $dias = isset($ultima[$a->cliente_id]) ? HistoricoDeClientes::entre($ultima[$a->cliente_id]['ultima'], $this->hoje) : null;
            if ($pct !== null) {
                $usos[] = $pct;
            }
            $plano = $a->plano?->nome ?? 'Plano';
            $porPlano[$plano]['ativos'] = ($porPlano[$plano]['ativos'] ?? 0) + 1;
            if ($pct !== null) {
                $porPlano[$plano]['usos'][] = $pct;
            }

            $situacao = match (true) {
                $a->status === 'inadimplente' || isset($atrasoPorAssinatura[$a->id]) => 'cobranca_atrasada',
                $usados === 0 && ($dias === null || $dias > 30) => 'nao_usa',
                $pct !== null && $pct < 50 && $decorrido >= 0.5 => 'pouco_uso',
                default => null,
            };
            if ($situacao) {
                $atencao[] = [
                    'assinaturaId' => $a->id,
                    'clienteId' => $a->cliente_id,
                    'nome' => $a->cliente?->nome ?? '—',
                    'telefone' => $a->cliente?->telefone,
                    'plano' => $plano,
                    'usados' => $usados,
                    'limite' => $limite ?: null,
                    'semVirDias' => $dias,
                    'situacao' => $situacao,
                ];
            }
        }
        foreach ($todas->where('status', 'inadimplente') as $a) {
            $atencao[] = ['assinaturaId' => $a->id, 'clienteId' => $a->cliente_id, 'nome' => $a->cliente?->nome ?? '—', 'telefone' => $a->cliente?->telefone,
                'plano' => $a->plano?->nome ?? 'Plano', 'usados' => null, 'limite' => null,
                'semVirDias' => isset($ultima[$a->cliente_id]) ? HistoricoDeClientes::entre($ultima[$a->cliente_id]['ultima'], $this->hoje) : null, 'situacao' => 'cobranca_atrasada'];
        }
        $ordem = ['cobranca_atrasada' => 0, 'nao_usa' => 1, 'pouco_uso' => 2];
        usort($atencao, fn ($x, $y) => [$ordem[$x['situacao']], -($x['semVirDias'] ?? 9999)] <=> [$ordem[$y['situacao']], -($y['semVirDias'] ?? 9999)]);

        $canceladas = $todas->filter(fn ($a) => $a->canceled_at && $a->canceled_at->between($de, $ate));
        foreach ($canceladas as $a) {
            $plano = $a->plano?->nome ?? 'Plano';
            $porPlano[$plano]['cancelados'] = ($porPlano[$plano]['cancelados'] ?? 0) + 1;
        }
        $permanencias = $todas->filter(fn ($a) => $a->created_at)->map(fn ($a) => $a->created_at->diffInDays($a->canceled_at ?? now(), true) / 30.44)->all();
        $faixas = ['Não usou' => 0, 'Até 25%' => 0, '26% a 50%' => 0, '51% a 75%' => 0, '76% a 100%' => 0];
        foreach ($usos as $u) {
            $faixas[match (true) {
                $u <= 0 => 'Não usou',
                $u <= 25 => 'Até 25%',
                $u <= 50 => '26% a 50%',
                $u <= 75 => '51% a 75%',
                default => '76% a 100%',
            }]++;
        }

        return [
            'kpis' => [
                'ativos' => $ativas->count(),
                'novos' => $todas->filter(fn ($a) => $a->created_at && $a->created_at->between($de, $ate))->count(),
                'cancelados' => $canceladas->count(),
                'usoMedio' => $usos ? round(array_sum($usos) / count($usos), 1) : null,
                'semUsar' => count(array_filter($atencao, fn ($a) => $a['situacao'] === 'nao_usa')),
                'atrasadas' => count(array_filter($atencao, fn ($a) => $a['situacao'] === 'cobranca_atrasada')),
                'valorAtrasado' => round($atrasadas->sum('amount'), 2),
                'permanenciaMeses' => $permanencias ? round(array_sum($permanencias) / count($permanencias), 1) : null,
            ],
            'faixasUso' => array_map(fn ($f, $q) => ['faixa' => $f, 'assinantes' => $q], array_keys($faixas), $faixas),
            'planos' => array_values(array_map(fn ($nome, $p) => [
                'nome' => $nome,
                'ativos' => $p['ativos'] ?? 0,
                'usoMedio' => ! empty($p['usos']) ? round(array_sum($p['usos']) / count($p['usos']), 1) : null,
                'cancelados' => $p['cancelados'] ?? 0,
            ], array_keys($porPlano), $porPlano)),
            'atencao' => array_slice($atencao, 0, 100),
        ];
    }

    // ============================================================== fidelidade

    private function fidelidade(): array
    {
        $config = $this->tenant->fidelidade();
        $meta = max(1, (int) $config['meta']);
        $contaSelo = Servico::withTrashed()->pluck('conta_fidelidade', 'id')->map(fn ($v) => (bool) $v)->all();
        $selos = $config['ativa']
            ? $this->historico()->visitasEntre($this->de, $this->ate)->filter(fn ($v) => ! $v->servico_id || ($contaSelo[$v->servico_id] ?? true))->count()
            : 0;
        $resumo = $this->historico()->resumo();
        $dias = fn (string $id) => isset($resumo[$id]) ? HistoricoDeClientes::entre($resumo[$id]['ultima'], $this->hoje) : null;
        $linha = fn (Cliente $c) => ['id' => $c->id, 'nome' => $c->nome, 'telefone' => $c->telefone, 'selos' => (int) $c->fidelidade_selos,
            'faltam' => max(0, $meta - (int) $c->fidelidade_selos), 'semVirDias' => $dias($c->id)];

        $comSelos = Cliente::query()->where('fidelidade_selos', '>', 0)->whereNull('bloqueado_em')->get(['id', 'nome', 'telefone', 'fidelidade_selos']);
        $completos = $comSelos->filter(fn ($c) => $c->fidelidade_selos >= $meta);
        $perto = $comSelos->filter(fn ($c) => $c->fidelidade_selos < $meta && $meta - $c->fidelidade_selos <= 2)->sortByDesc('fidelidade_selos');
        $creditos = Cliente::query()->where('creditos', '>', 0)->orderByDesc('creditos')->get(['id', 'nome', 'telefone', 'creditos']);

        return [
            'ativa' => (bool) $config['ativa'],
            'meta' => $meta,
            'kpis' => [
                'selosNoPeriodo' => $selos,
                'cartoesCompletos' => $completos->count(),
                'perto' => $perto->count(),
                'comCartao' => $comSelos->count(),
                'creditosTotal' => round((float) $creditos->sum('creditos'), 2),
                'creditosClientes' => $creditos->count(),
            ],
            'completos' => $completos->sortByDesc('fidelidade_selos')->take(50)->map($linha)->values()->all(),
            'perto' => $perto->take(50)->map($linha)->values()->all(),
            'creditos' => $creditos->take(50)->map(fn (Cliente $c) => ['id' => $c->id, 'nome' => $c->nome, 'telefone' => $c->telefone,
                'creditos' => round((float) $c->creditos, 2), 'semVirDias' => $dias($c->id)])->values()->all(),
        ];
    }

    // ============================================================== satisfação

    private function satisfacao(): array
    {
        $tz = $this->tz();
        $deUtc = CarbonImmutable::parse($this->de, $tz)->startOfDay()->utc();
        $ateUtc = CarbonImmutable::parse($this->ate, $tz)->endOfDay()->utc();
        $doPeriodo = Avaliacao::query()->with('cliente:id,nome,telefone')->whereBetween('created_at', [$deUtc, $ateUtc])->orderByDesc('created_at')->get();
        $geral = Avaliacao::query()->selectRaw('count(*) as total, avg(estrelas) as media')->toBase()->first();
        $nomes = $this->barbeiros();
        $atendidos = $this->historico()->visitasEntre($this->de, $this->ate)->count();
        $linha = fn (Avaliacao $a) => [
            'id' => $a->id,
            'clienteId' => $a->cliente_id,
            'cliente' => $a->cliente?->nome ?? 'Cliente',
            'telefone' => $a->cliente?->telefone,
            'profissional' => $nomes[$a->barbeiro_id] ?? null,
            'estrelas' => (int) $a->estrelas,
            'comentario' => $a->comentario,
            'data' => $a->created_at?->setTimezone($tz)->toDateString(),
        ];
        $profissionais = $doPeriodo->groupBy('barbeiro_id')->map(fn ($g, $bid) => [
            'nome' => $nomes[$bid] ?? 'Sem profissional',
            'media' => round((float) $g->avg('estrelas'), 2),
            'avaliacoes' => $g->count(),
        ])->sortByDesc('media')->values()->all();

        return [
            'kpis' => [
                'media' => $doPeriodo->count() ? round((float) $doPeriodo->avg('estrelas'), 2) : null,
                'mediaGeral' => $geral && $geral->total ? round((float) $geral->media, 2) : null,
                'totalGeral' => (int) ($geral->total ?? 0),
                'avaliacoes' => $doPeriodo->count(),
                'pctAvaliados' => self::pct($doPeriodo->count(), $atendidos),
                'baixas' => $doPeriodo->where('estrelas', '<=', 3)->count(),
            ],
            'distribuicao' => array_map(fn ($e) => ['estrelas' => $e, 'avaliacoes' => $doPeriodo->where('estrelas', $e)->count()], [5, 4, 3, 2, 1]),
            'profissionais' => $profissionais,
            'comentarios' => $doPeriodo->filter(fn ($a) => trim((string) $a->comentario) !== '')->take(12)->map($linha)->values()->all(),
            'baixas' => $doPeriodo->where('estrelas', '<=', 3)->take(30)->map($linha)->values()->all(),
        ];
    }

    // ========================================================= lista de espera

    private function listaDeEspera(): array
    {
        $pedidos = ListaEspera::query()->with(['cliente:id,nome,telefone', 'servico:id,nome'])
            ->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])->get();
        $nomes = $this->barbeiros();
        $porDia = array_fill(0, 7, 0);
        foreach ($pedidos as $p) {
            $porDia[(int) CarbonImmutable::parse(HistoricoDeClientes::dia($p->data))->dayOfWeek]++;
        }
        $porPeriodo = ['manha' => 'Manhã', 'tarde' => 'Tarde', 'noite' => 'Noite', 'qualquer' => 'Qualquer horário'];
        $pendentes = ListaEspera::query()->with(['cliente:id,nome,telefone', 'servico:id,nome'])
            ->whereIn('status', ListaEspera::ATIVOS)->where('data', '>=', $this->hoje)->orderBy('data')->limit(50)->get();

        return [
            'kpis' => [
                'pedidos' => $pedidos->count(),
                'atendidos' => $pedidos->where('status', 'atendido')->count(),
                'pctAtendidos' => self::pct($pedidos->where('status', 'atendido')->count(), $pedidos->count()),
                'avisados' => $pedidos->whereNotNull('avisado_em')->count(),
                'semHorario' => $pedidos->filter(fn ($p) => in_array($p->status, ListaEspera::ATIVOS, true) && HistoricoDeClientes::dia($p->data) < $this->hoje)->count(),
            ],
            'porDia' => $porDia,
            'porPeriodo' => array_map(fn ($id, $nome) => ['nome' => $nome, 'pedidos' => $pedidos->where('periodo', $id)->count()], array_keys($porPeriodo), $porPeriodo),
            'porProfissional' => $pedidos->groupBy(fn ($p) => $p->barbeiro_id ?? '')->map(fn ($g, $bid) => [
                'nome' => $bid === '' ? 'Qualquer profissional' : ($nomes[$bid] ?? 'Profissional'),
                'pedidos' => $g->count(),
            ])->sortByDesc('pedidos')->values()->all(),
            'pendentes' => $pendentes->map(fn (ListaEspera $p) => [
                'id' => $p->id,
                'clienteId' => $p->cliente_id,
                'cliente' => $p->cliente?->nome ?? 'Cliente',
                'telefone' => $p->cliente?->telefone,
                'data' => HistoricoDeClientes::dia($p->data),
                'periodo' => $porPeriodo[$p->periodo] ?? 'Qualquer horário',
                'servico' => $p->servico?->nome,
                'profissional' => $p->barbeiro_id ? ($nomes[$p->barbeiro_id] ?? null) : null,
                'status' => $p->status,
            ])->all(),
        ];
    }

    // =================================================================== cadastro

    private function cadastro(): array
    {
        $todos = Cliente::query()->get(['id', 'nome', 'telefone', 'email', 'cpf', 'telefone_verificado_em', 'cliente_desde', 'created_at', 'visitas']);
        $total = $todos->count();

        $incompletos = $todos->filter(fn ($c) => ! $c->telefone || ! $c->email)
            ->sortByDesc(fn ($c) => (string) $c->created_at)
            ->take(50)
            ->map(fn (Cliente $c) => [
                'id' => $c->id,
                'nome' => $c->nome,
                'falta' => array_values(array_filter([! $c->telefone ? 'telefone' : null, ! $c->email ? 'e-mail' : null])),
                'desde' => $c->cliente_desde?->toDateString(),
                'visitas' => (int) $c->visitas,
            ])->values()->all();

        // Possíveis duplicados: mesmo nome (sem acento e espaços extras) ou mesmo telefone (só os dígitos).
        $grupos = [];
        foreach (['nome' => fn ($c) => Str::of(Str::ascii((string) $c->nome))->lower()->squish()->toString(),
            'telefone' => fn ($c) => ($d = substr(preg_replace('/\D/', '', (string) $c->telefone), -11)) && strlen($d) >= 10 ? $d : null] as $motivo => $chave) {
            foreach ($todos->groupBy($chave) as $valor => $g) {
                if ($valor === '' || $g->count() < 2) {
                    continue;
                }
                $grupos[] = ['motivo' => $motivo, 'clientes' => $g->map(fn ($c) => ['id' => $c->id, 'nome' => $c->nome, 'telefone' => $c->telefone, 'visitas' => (int) $c->visitas])->values()->all()];
            }
        }

        return [
            'kpis' => [
                'total' => $total,
                'telefoneVerificado' => self::pct($todos->whereNotNull('telefone_verificado_em')->count(), $total),
                'comTelefone' => self::pct($todos->filter(fn ($c) => (bool) $c->telefone)->count(), $total),
                'comEmail' => self::pct($todos->filter(fn ($c) => (bool) $c->email)->count(), $total),
                'comCpf' => self::pct($todos->filter(fn ($c) => (bool) $c->cpf)->count(), $total),
                'incompletos' => $todos->filter(fn ($c) => ! $c->telefone || ! $c->email)->count(),
                'duplicados' => count($grupos),
            ],
            'incompletos' => $incompletos,
            'duplicados' => array_slice($grupos, 0, 30),
        ];
    }
}
