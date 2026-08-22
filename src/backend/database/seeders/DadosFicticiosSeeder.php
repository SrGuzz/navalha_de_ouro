<?php

namespace Database\Seeders;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Avaliacao;
use App\Models\Tenant;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\Plano;
use App\Models\Produto;
use App\Models\Servico;
use App\Support\Expediente;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Volume de dados fictícios (mas verossímeis) para demonstração/testes.
 *
 * Roda uma única vez, na primeira subida — é *idempotente por presença*:
 * detecta os próprios registros (IDs com prefixo `f-`) e não repete em
 * reinícios do container. Some com `docker compose down -v` (volume do banco)
 * e é regerado do zero no próximo `up`. Nunca roda em produção.
 *
 * NÃO substitui os seeders canônicos (b1, c1, s1, ag1…, que dão paridade 1:1
 * com o mock do frontend). Ele *complementa* aquele núcleo com:
 *   - ~46 clientes extras (parte assinantes) com histórico coerente;
 *   - ~1 mês de agenda passada (concluídos/no-show + bloqueios de almoço) e
 *     2 semanas futuras (agendados/confirmados), com uma fatia de cancelados
 *     em ambas, sem sobreposição por barbeiro/dia;
 *   - avaliações ligadas a atendimentos concluídos;
 *   - comandas fechadas (histórico de caixa).
 *
 * Assim o Dashboard e os Relatórios (KPIs calculados do banco) ganham massa e
 * tendência realistas, sem tocar no frontend.
 */
class DadosFicticiosSeeder extends Seeder
{
    private const CLIENTES_NOVOS = 46;

    private const DIAS_PASSADOS = 30;

    private const DIAS_FUTUROS = 14;

    public function run(): void
    {
        // Volume de demonstração não tem lugar em produção nem nas suítes de
        // teste (que montam os próprios fixtures).
        if (app()->environment(['production', 'testing'])) {
            $this->command?->warn('DadosFicticiosSeeder ignorado neste ambiente ('.app()->environment().').');

            return;
        }

        if (Cliente::where('id', 'like', 'f-cli-%')->exists()) {
            $this->command?->info('Dados fictícios já populados — nada a fazer.');

            return;
        }

        $barbeiros = Barbeiro::pluck('nome', 'id');           // [b1 => 'Rafael Torres', …]
        $servicos = Servico::where('ativo', true)->get();
        if ($barbeiros->isEmpty() || $servicos->isEmpty()) {
            $this->command?->warn('Catálogo base ausente — rode os seeders canônicos antes.');

            return;
        }
        $produtos = Produto::whereNotNull('venda')->get();

        DB::transaction(function () use ($barbeiros, $servicos, $produtos) {
            $this->criarClientesEAssinaturas();

            // A agenda e o caixa sorteiam de toda a base (canônicos + novos),
            // dando histórico também aos clientes que já vinham do mock.
            $clientes = Cliente::get(['id', 'nome', 'plano_id']);

            $concluidos = $this->criarAgenda($clientes, $barbeiros->keys()->all(), $servicos);
            $this->criarAvaliacoes($concluidos);
            $this->criarComandasFechadas($clientes, $barbeiros, $servicos, $produtos);
        });

        $this->command?->info(sprintf(
            'Dados fictícios gerados: %d clientes, %d agendamentos, %d avaliações, %d comandas.',
            Cliente::count(),
            Agendamento::count(),
            Avaliacao::count(),
            Comanda::count(),
        ));
    }

    /** 46 clientes novos; ~35% viram assinantes com uma assinatura coerente. */
    private function criarClientesEAssinaturas(): void
    {
        $cliFactory = Cliente::factory();
        $planos = Plano::get(['id', 'nome'])->keyBy('id');
        $planoPonderado = ['p2', 'p2', 'p2', 'p1', 'p1', 'p3']; // Clube é o mais popular
        $asN = 0;

        for ($i = 1; $i <= self::CLIENTES_NOVOS; $i++) {
            $viraAssinante = fake()->boolean(35);
            $planoId = $viraAssinante ? fake()->randomElement($planoPonderado) : null;
            $status = $viraAssinante
                ? fake()->randomElement(['ativo', 'ativo', 'ativo', 'ativo', 'inadimplente', 'cancelado'])
                : null;

            // O vínculo no cliente (plano_id) só vale para assinatura vigente;
            // cancelados viram histórico, sem plano ativo.
            $planoNoCliente = $status === 'cancelado' ? null : $planoId;

            $cliente = $cliFactory->create([
                'id' => "f-cli-{$i}",
                'plano_id' => $planoNoCliente,
            ]);

            if ($viraAssinante) {
                $asN++;
                $plano = $planos->get($planoId);
                Assinatura::create([
                    'id' => "f-as-{$asN}",
                    'tenant_id' => config('tenant.default_id'),
                    'cliente_id' => $cliente->id,
                    'cliente_nome' => $cliente->nome,
                    'plano_id' => $planoId,
                    'plano_nome' => $plano?->nome ?? 'Plano',
                    'status' => $status,
                    'uso_ciclo_label' => $this->usoCiclo($status),
                    'proxima_cobranca' => $this->proximaCobranca($status),
                ]);
            }
        }
    }

    /**
     * Monta a agenda dia a dia, sem sobreposição por barbeiro.
     *
     * @param  Collection<int, Cliente>  $clientes
     * @param  list<string>  $barbeiroIds
     * @param  Collection<int, Servico>  $servicos
     * @return list<array{ag: string, cli: string, barb: string}> concluídos (para avaliações)
     */
    private function criarAgenda(Collection $clientes, array $barbeiroIds, Collection $servicos): array
    {
        $agFactory = Agendamento::factory();
        $hoje = Carbon::today();
        $n = 0;
        $concluidos = [];

        /** @var list<array{0: Carbon, 1: bool}> $dias */
        $dias = [];
        for ($d = self::DIAS_PASSADOS; $d >= 1; $d--) {
            $dias[] = [$hoje->copy()->subDays($d), true];
        }
        for ($d = 1; $d <= self::DIAS_FUTUROS; $d++) {
            $dias[] = [$hoje->copy()->addDays($d), false];
        }

        $barbearia = Tenant::find(config('tenant.default_id'));
        $barbeiros = Barbeiro::whereIn('id', $barbeiroIds)->get()->keyBy('id');

        foreach ($dias as [$data, $passado]) {
            $diaSemana = $data->dayOfWeek;

            // Respeita o mesmo expediente que a API valida — senão o seed
            // produziria agenda em dia fechado ou de folga do profissional.
            $funcionamento = $barbearia
                ? $barbearia->horarioDoDia($diaSemana)
                : Expediente::horariosPadrao()[$diaSemana];

            if (! $funcionamento['aberto']) {
                continue;
            }

            foreach ($barbeiroIds as $bid) {
                $barbeiro = $barbeiros->get($bid);
                if (! $barbeiro || ! $barbeiro->trabalhaEm($diaSemana)) {
                    continue;
                }

                $abre = max($funcionamento['inicioMin'], $barbeiro->inicio_min);
                $fecha = min($funcionamento['fimMin'], $barbeiro->fim_min);
                if ($fecha - $abre < 60) {
                    continue;
                }

                // Folga pontual — agora por cima de uma escala que já é válida.
                if (fake()->boolean(12)) {
                    continue;
                }

                $this->gerarDia($agFactory, $data, $bid, $passado, $clientes, $servicos, $n, $concluidos, $abre, $fecha);
            }
        }

        return $concluidos;
    }

    /**
     * @param  Collection<int, Cliente>  $clientes
     * @param  Collection<int, Servico>  $servicos
     * @param  list<array{ag: string, cli: string, barb: string}>  $concluidos
     */
    private function gerarDia(
        $agFactory,
        Carbon $data,
        string $bid,
        bool $passado,
        Collection $clientes,
        Collection $servicos,
        int &$n,
        array &$concluidos,
        int $abreMin,
        int $fechaMin,
    ): void {
        // Começa até 1h depois da abertura, sem estourar o fim do expediente.
        $cursor = min($abreMin + fake()->randomElement([0, 15, 30, 45, 60]), $fechaMin - 30);
        $almocoFeito = false;
        $qtd = $passado ? fake()->numberBetween(4, 7) : fake()->numberBetween(2, 5);

        for ($k = 0; $k < $qtd; $k++) {
            // Bloqueio de almoço por volta do meio-dia, na maioria dos dias passados.
            if (! $almocoFeito && $cursor >= 720 && $passado && fake()->boolean(70)) {
                if ($cursor + 60 <= $fechaMin) {
                    $agFactory->create([
                        'id' => 'f-ag-'.(++$n),
                        'cliente_id' => null, 'cliente_nome' => null,
                        'servico_id' => null, 'servico_nome' => 'Almoço',
                        'barbeiro_id' => $bid, 'data' => $data->toDateString(),
                        'inicio_min' => $cursor, 'duracao_min' => 60,
                        'status' => 'bloqueio', 'pago' => false, 'assinante' => false,
                    ]);
                    $cursor += 60;
                }
                $almocoFeito = true;

                continue;
            }

            $servico = $servicos->random();
            $dur = (int) $servico->duracao_min;
            if ($cursor + $dur > $fechaMin) {
                break;
            }

            $cliente = $clientes->random();
            $assinante = ! empty($cliente->plano_id) && (bool) $servico->cobre_por_assinatura;

            // Cancelar preserva o registro, então uma fatia da agenda fica
            // marcada como cancelada — em passado e futuro.
            if (fake()->boolean(8)) {
                $status = 'cancelado';
            } elseif ($passado) {
                $status = fake()->boolean(88) ? 'concluido' : 'noshow';
            } else {
                $status = fake()->boolean(55) ? 'agendado' : 'confirmado';
            }

            [$pago, $forma] = $this->pagamento($status, $assinante, $servico);

            $id = 'f-ag-'.(++$n);
            $agFactory->create([
                'id' => $id,
                'cliente_id' => $cliente->id,
                'cliente_nome' => $cliente->nome,
                'servico_id' => $servico->id,
                'servico_nome' => $servico->nome,
                'barbeiro_id' => $bid,
                'data' => $data->toDateString(),
                'inicio_min' => $cursor,
                'duracao_min' => $dur,
                'status' => $status,
                'pago' => $pago,
                'assinante' => $assinante,
                'forma_pagamento' => $forma,
            ]);

            if ($status === 'concluido') {
                $concluidos[] = ['ag' => $id, 'cli' => $cliente->id, 'barb' => $bid];
            }

            $cursor += $dur + fake()->randomElement([0, 5, 10, 15]);
            if ($cursor >= $fechaMin) {
                break;
            }
        }
    }

    /**
     * @return array{0: bool, 1: string|null} [pago, forma_pagamento]
     */
    private function pagamento(string $status, bool $assinante, Servico $servico): array
    {
        if ($status === 'concluido') {
            return $assinante
                ? [true, 'assinatura']
                : [true, fake()->randomElement(['pix', 'cartao', 'dinheiro'])];
        }
        // Sinal ocasional em horários confirmados.
        if ($status === 'confirmado' && fake()->boolean(30)) {
            return [true, 'pix'];
        }

        return [false, null];
    }

    /**
     * ~30% dos atendimentos concluídos recebem avaliação.
     *
     * @param  list<array{ag: string, cli: string, barb: string}>  $concluidos
     */
    private function criarAvaliacoes(array $concluidos): void
    {
        $avFactory = Avaliacao::factory();
        $m = 0;
        foreach ($concluidos as $c) {
            if (! fake()->boolean(30)) {
                continue;
            }
            $avFactory->create([
                'id' => 'f-av-'.(++$m),
                'cliente_id' => $c['cli'],
                'agendamento_id' => $c['ag'],
                'barbeiro_id' => $c['barb'],
            ]);
        }
    }

    /**
     * 30 comandas fechadas com 1–2 itens (serviço + produto opcional).
     *
     * @param  Collection<int, Cliente>  $clientes
     * @param  \Illuminate\Support\Collection<string, string>  $barbeiros
     * @param  Collection<int, Servico>  $servicos
     * @param  Collection<int, Produto>  $produtos
     */
    private function criarComandasFechadas(Collection $clientes, $barbeiros, Collection $servicos, Collection $produtos): void
    {
        $cmFactory = Comanda::factory();

        for ($i = 1; $i <= 30; $i++) {
            $cliente = $clientes->random();
            $bid = $barbeiros->keys()->random();
            $assinante = ! empty($cliente->plano_id);

            $comanda = $cmFactory->create([
                'id' => "f-cd-{$i}",
                'cliente_id' => $cliente->id,
                'cliente_nome' => $cliente->nome,
                'barbeiro_id' => $bid,
                'barbeiro_nome' => $barbeiros->get($bid),
                'assinante' => $assinante,
            ]);

            $servico = $servicos->random();
            $coberto = $assinante && (bool) $servico->cobre_por_assinatura;
            $comanda->itens()->create([
                'nome' => $servico->nome,
                'tipo' => 'servico',
                'valor' => $coberto ? 0 : (float) $servico->preco,
                'coberto' => $coberto,
                'observacao' => $coberto ? 'Incluído no plano' : null,
            ]);

            if ($produtos->isNotEmpty() && fake()->boolean(40)) {
                $produto = $produtos->random();
                $valor = (float) $produto->venda;
                if ($assinante) {
                    $valor = round($valor * 0.9, 2);
                }
                $comanda->itens()->create([
                    'nome' => $produto->nome,
                    'tipo' => 'produto',
                    'valor' => $valor,
                    'coberto' => false,
                    'observacao' => $assinante ? '10% off assinante' : null,
                ]);
            }
        }
    }

    private function usoCiclo(string $status): string
    {
        if ($status === 'cancelado') {
            return '—';
        }

        return fake()->randomElement([
            '1/4 cortes',
            '2/4 cortes · 0/2 barbas',
            '3/4 cortes · 1/2 barbas',
            '4 cortes · 2/4 barbas',
            '2/4 barbas',
            '0/4 cortes',
        ]);
    }

    private function proximaCobranca(string $status): string
    {
        if ($status === 'cancelado') {
            return '—';
        }
        if ($status === 'inadimplente') {
            return 'falhou '.Carbon::today()->subDays(fake()->numberBetween(2, 15))->format('d/m');
        }

        return Carbon::today()->addDays(fake()->numberBetween(1, 28))->format('d/m');
    }
}
