<?php

namespace App\Support\Relatorios;

use App\Models\Barbeiro;
use App\Models\Servico;
use App\Models\Tenant;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Base dos relatórios de Faturamento, Ocupação, Comissões, Assinaturas e
 * Produtos. Cada aba é um método que devolve os números prontos para a tela.
 *
 * Período: `$de`–`$ate`, no fuso da barbearia. Com o período em andamento, os
 * números vão até hoje (`$referencia`), e a comparação usa o mesmo trecho do
 * período anterior.
 */
abstract class RelatorioDoPainel
{
    public readonly string $tz;

    public readonly string $hoje;

    public readonly string $referencia;

    /** @var array<string, string>|null */
    private ?array $nomesBarbeiros = null;

    /** @var Collection<string, Servico>|null */
    private ?Collection $servicosPorId = null;

    /** @param  array<string, mixed>  $opcoes */
    public function __construct(
        protected readonly Tenant $tenant,
        public readonly string $de,
        public readonly string $ate,
        protected readonly array $opcoes = [],
    ) {
        $this->tz = $tenant->timezone ?: config('tenant.timezone');
        $this->hoje = CarbonImmutable::now($this->tz)->toDateString();
        $this->referencia = max($de, min($ate, $this->hoje));
    }

    /** @return list<string> ids das abas, na ordem da tela */
    abstract public static function relatorios(): array;

    /** @return array<string, mixed> */
    abstract protected function calcular(string $relatorio): array;

    /** @return array<string, mixed> */
    public function gerar(string $relatorio): array
    {
        return ['periodo' => ['de' => $this->de, 'ate' => $this->ate], 'referencia' => $this->referencia] + $this->calcular($relatorio);
    }

    /** O período ainda não acabou (hoje está dentro dele). */
    protected function emAndamento(): bool
    {
        return $this->de <= $this->hoje && $this->ate > $this->hoje;
    }

    /**
     * Período de comparação. Um mês inteiro compara com o mês anterior (até o
     * mesmo dia, com o mês em andamento); outro período, com os mesmos dias
     * imediatamente antes.
     *
     * @return array{0: string, 1: string}
     */
    protected function anterior(): array
    {
        $de = CarbonImmutable::parse($this->de);
        $ate = CarbonImmutable::parse($this->ate);
        if ($de->day === 1 && $ate->toDateString() === $de->endOfMonth()->toDateString()) {
            $ini = $de->subMonthNoOverflow()->startOfMonth();
            $fim = $ini->endOfMonth();
            if ($this->referencia < $this->ate) {
                $fim = $fim->min($ini->addDays(HistoricoDeClientes::entre($this->de, $this->referencia)));
            }

            return [$ini->toDateString(), $fim->toDateString()];
        }
        $dias = HistoricoDeClientes::entre($this->de, $this->referencia) + 1;
        $fim = HistoricoDeClientes::somar($this->de, -1);

        return [HistoricoDeClientes::somar($fim, -($dias - 1)), $fim];
    }

    /**
     * Os últimos `$n` meses até o mês do período, cada um até o fim (ou até hoje).
     *
     * @return list<array{mes: string, de: string, ate: string}>
     */
    protected function meses(int $n = 6): array
    {
        $fim = CarbonImmutable::parse($this->ate)->startOfMonth();
        $meses = [];
        for ($i = $n - 1; $i >= 0; $i--) {
            $m = $fim->subMonthsNoOverflow($i);
            $meses[] = ['mes' => $m->format('Y-m'), 'de' => $m->toDateString(), 'ate' => min($m->endOfMonth()->toDateString(), $this->hoje)];
        }

        return $meses;
    }

    /** Início ou fim do dia local, em UTC (para comparar com timestamps do banco). */
    protected function utc(string $dia, bool $fim = false): CarbonImmutable
    {
        $d = CarbonImmutable::parse($dia, $this->tz);

        return ($fim ? $d->endOfDay() : $d->startOfDay())->utc();
    }

    /** Dia local de um timestamp do banco (gravado em UTC). */
    protected function diaLocal(mixed $instante): string
    {
        return CarbonImmutable::parse((string) $instante, 'UTC')->setTimezone($this->tz)->toDateString();
    }

    /** Percentual de brutos (o consolidado da rede usa a mesma conta). */
    public static function pct(int|float $parte, int|float $todo): ?float
    {
        return $todo > 0 ? round($parte / $todo * 100, 1) : null;
    }

    protected static function r2(float $v): float
    {
        return round($v, 2);
    }

    /** @return array<string, string> todos os profissionais (também os desativados), pelo id */
    protected function barbeiros(): array
    {
        return $this->nomesBarbeiros ??= Barbeiro::query()->orderBy('nome')->pluck('nome', 'id')->all();
    }

    /** @return Collection<string, Servico> serviços (inclusive excluídos), pelo id */
    protected function servicos(): Collection
    {
        return $this->servicosPorId ??= Servico::withTrashed()->get(['id', 'nome', 'preco', 'comissao_pct', 'duracao_min'])->keyBy('id');
    }
}
