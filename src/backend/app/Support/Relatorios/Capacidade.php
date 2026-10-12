<?php

namespace App\Support\Relatorios;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\ScheduleException;
use App\Models\Tenant;
use Carbon\CarbonImmutable;

/**
 * Quanto da agenda existia e quanto foi ocupado, em minutos, por profissional e
 * por dia. Mesma conta da ocupação do Dashboard:
 *
 *   disponível = expediente da barbearia ∩ escala do profissional − intervalo
 *                − folgas e bloqueios (da agenda ou de exceções).
 *
 * Usa a escala atual de cada profissional ativo: mudanças antigas de escala
 * não ficam registradas. Os horários são janelas [início, fim) em minutos do dia.
 */
final class Capacidade
{
    /** @var list<Barbeiro>|null */
    private ?array $ativos = null;

    public function __construct(private readonly Tenant $tenant) {}

    /** @return list<Barbeiro> */
    public function profissionais(): array
    {
        return $this->ativos ??= Barbeiro::query()->where('ativo', true)->orderBy('nome')->get()->all();
    }

    /**
     * Janelas de trabalho de cada profissional ativo, por dia.
     *
     * @param  bool  $descontarFolgas  false = só expediente e escala (para medir o que as folgas tiraram)
     * @return array<string, array<string, list<array{0: int, 1: int}>>> [dia][barbeiroId] => janelas
     */
    public function janelas(string $de, string $ate, bool $descontarFolgas = true): array
    {
        $excecoes = $descontarFolgas
            ? ScheduleException::query()->whereBetween('data', [$de, HistoricoDeClientes::fimDoDia($ate)])->get(['data', 'barbeiro_id', 'dia_inteiro', 'inicio_min', 'fim_min'])
                ->groupBy(fn ($e) => HistoricoDeClientes::dia($e->data))
            : collect();
        $bloqueios = $descontarFolgas
            ? Agendamento::query()->toBase()->where('status', 'bloqueio')->whereBetween('data', [$de, HistoricoDeClientes::fimDoDia($ate)])
                ->get(['data', 'barbeiro_id', 'inicio_min', 'duracao_min'])->groupBy(fn ($a) => HistoricoDeClientes::dia($a->data))
            : collect();

        $janelas = [];
        for ($d = CarbonImmutable::parse($de); $d->toDateString() <= $ate; $d = $d->addDay()) {
            $dia = $d->toDateString();
            $func = $this->tenant->horarioDoDia($d->dayOfWeek);
            if (! $func['aberto']) {
                continue;
            }
            $doDia = $excecoes->get($dia, collect());
            foreach ($this->profissionais() as $b) {
                if (! $b->trabalhaEm($d->dayOfWeek)) {
                    continue;
                }
                $livres = [[max((int) $func['inicioMin'], (int) $b->inicio_min), min((int) $func['fimMin'], (int) $b->fim_min)]];
                if ($b->temIntervalo()) {
                    $livres = self::subtrair($livres, [[(int) $b->intervalo_inicio_min, (int) $b->intervalo_fim_min]]);
                }
                foreach ($doDia as $e) {
                    if ($e->barbeiro_id !== null && $e->barbeiro_id !== $b->id) {
                        continue;
                    }
                    $livres = $e->dia_inteiro || $e->inicio_min === null || $e->fim_min === null
                        ? []
                        : self::subtrair($livres, [[(int) $e->inicio_min, (int) $e->fim_min]]);
                }
                foreach ($bloqueios->get($dia, collect()) as $bl) {
                    if ($bl->barbeiro_id === $b->id) {
                        $livres = self::subtrair($livres, [[(int) $bl->inicio_min, (int) $bl->inicio_min + (int) $bl->duracao_min]]);
                    }
                }
                $livres = array_values(array_filter($livres, fn ($j) => $j[1] > $j[0]));
                if ($livres) {
                    $janelas[$dia][$b->id] = $livres;
                }
            }
        }

        return $janelas;
    }

    /**
     * Horários ocupados por profissional e dia (já unidos: dois horários no
     * mesmo minuto contam uma vez).
     *
     * @param  list<string>  $foraDe  status que não ocupam a agenda
     * @return array<string, array<string, list<array{0: int, 1: int}>>>
     */
    public function ocupados(string $de, string $ate, array $foraDe = ['cancelado', 'bloqueio', 'noshow']): array
    {
        $porDia = [];
        Agendamento::query()->toBase()->whereNotIn('status', $foraDe)->whereBetween('data', [$de, HistoricoDeClientes::fimDoDia($ate)])
            ->get(['data', 'barbeiro_id', 'inicio_min', 'duracao_min'])
            ->each(function (object $a) use (&$porDia) {
                $ini = (int) $a->inicio_min;
                $porDia[HistoricoDeClientes::dia($a->data)][(string) $a->barbeiro_id][] = [$ini, $ini + max(0, (int) $a->duracao_min)];
            });
        foreach ($porDia as $dia => $porBarbeiro) {
            foreach ($porBarbeiro as $b => $lista) {
                $porDia[$dia][$b] = self::unir($lista);
            }
        }

        return $porDia;
    }

    // ------------------------------------------------------------ minutos

    /** @param  list<array{0: int, 1: int}>  $janelas */
    public static function minutos(array $janelas): int
    {
        return array_sum(array_map(fn ($j) => max(0, $j[1] - $j[0]), $janelas));
    }

    /**
     * Minutos em comum entre duas listas de janelas.
     *
     * @param  list<array{0: int, 1: int}>  $a
     * @param  list<array{0: int, 1: int}>  $b
     */
    public static function emComum(array $a, array $b): int
    {
        $total = 0;
        foreach ($a as [$i1, $f1]) {
            foreach ($b as [$i2, $f2]) {
                $total += max(0, min($f1, $f2) - max($i1, $i2));
            }
        }

        return $total;
    }

    /**
     * As janelas em comum entre duas listas.
     *
     * @param  list<array{0: int, 1: int}>  $a
     * @param  list<array{0: int, 1: int}>  $b
     * @return list<array{0: int, 1: int}>
     */
    public static function emComumLista(array $a, array $b): array
    {
        $comum = [];
        foreach ($a as [$i1, $f1]) {
            foreach ($b as [$i2, $f2]) {
                if (min($f1, $f2) > max($i1, $i2)) {
                    $comum[] = [max($i1, $i2), min($f1, $f2)];
                }
            }
        }

        return self::unir($comum);
    }

    /**
     * @param  list<array{0: int, 1: int}>  $janelas
     * @param  list<array{0: int, 1: int}>  $tirar
     * @return list<array{0: int, 1: int}>
     */
    public static function subtrair(array $janelas, array $tirar): array
    {
        foreach ($tirar as [$ti, $tf]) {
            $novas = [];
            foreach ($janelas as [$i, $f]) {
                if ($tf <= $i || $ti >= $f) {
                    $novas[] = [$i, $f];

                    continue;
                }
                if ($ti > $i) {
                    $novas[] = [$i, $ti];
                }
                if ($tf < $f) {
                    $novas[] = [$tf, $f];
                }
            }
            $janelas = $novas;
        }

        return $janelas;
    }

    /**
     * @param  list<array{0: int, 1: int}>  $janelas
     * @return list<array{0: int, 1: int}>
     */
    public static function unir(array $janelas): array
    {
        usort($janelas, fn ($x, $y) => $x[0] <=> $y[0]);
        $unidas = [];
        foreach ($janelas as [$i, $f]) {
            $ult = count($unidas) - 1;
            if ($ult >= 0 && $i <= $unidas[$ult][1]) {
                $unidas[$ult][1] = max($unidas[$ult][1], $f);
            } else {
                $unidas[] = [$i, $f];
            }
        }

        return $unidas;
    }
}
