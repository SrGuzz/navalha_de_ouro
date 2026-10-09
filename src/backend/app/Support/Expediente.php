<?php

namespace App\Support;

/**
 * Vocabulário compartilhado de expediente: o formato dos horários da barbearia,
 * os defaults e a geração do rótulo legível da escala do barbeiro.
 *
 * O índice do dia da semana segue Carbon::dayOfWeek / Date#getDay() do JS:
 * 0 = domingo … 6 = sábado.
 */
final class Expediente
{
    public const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

    /**
     * Funcionamento padrão da unidade, usado no seed e como fallback quando a
     * barbearia ainda não tem horários gravados.
     *
     * @return list<array{aberto: bool, inicioMin: int, fimMin: int}>
     */
    public static function horariosPadrao(): array
    {
        return [
            ['aberto' => false, 'inicioMin' => 480, 'fimMin' => 1200], // domingo
            ['aberto' => false, 'inicioMin' => 480, 'fimMin' => 1200], // segunda
            ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200],  // terça
            ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200],  // quarta
            ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200],  // quinta
            ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200],  // sexta
            ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1080],  // sábado
        ];
    }

    /**
     * Barbearia recém-criada: todos os dias fechados, com 8h–20h já sugerido
     * para o dono só marcar os dias em que abre. Nada aparece como "aberto" no
     * site antes de ele configurar.
     *
     * @return list<array{aberto: bool, inicioMin: int, fimMin: int}>
     */
    public static function horariosFechados(): array
    {
        return array_map(fn (array $dia) => ['aberto' => false] + $dia, self::horariosPadrao());
    }

    /** Ex.: 540 → "9h"; 1170 → "19h30". */
    public static function formatarMinutos(int $minutos): string
    {
        $h = intdiv($minutos, 60);
        $m = $minutos % 60;

        return $m === 0 ? "{$h}h" : "{$h}h{$m}";
    }

    /**
     * Rótulo legível da escala — ex.: "Ter–Sáb, 9h–19h" ou "Seg · Qua · Sex, 8h–18h".
     *
     * Gerado a partir dos dias estruturados para que o texto exibido nunca
     * divirja da regra que o backend aplica.
     *
     * @param  list<int>  $dias
     */
    public static function rotuloEscala(array $dias, int $inicioMin, int $fimMin): string
    {
        $faixa = self::formatarMinutos($inicioMin).'–'.self::formatarMinutos($fimMin);

        $dias = array_values(array_unique(array_filter($dias, fn ($d) => $d >= 0 && $d <= 6)));
        sort($dias);

        if ($dias === []) {
            return "Sem escala definida, {$faixa}";
        }

        $sequencia = self::sequenciaCircular($dias);

        if ($sequencia !== null && count($dias) >= 3) {
            [$primeiro, $ultimo] = $sequencia;

            return self::DIAS_CURTOS[$primeiro].'–'.self::DIAS_CURTOS[$ultimo].", {$faixa}";
        }

        $nomes = array_map(fn ($d) => self::DIAS_CURTOS[$d], $dias);

        return implode(' · ', $nomes).", {$faixa}";
    }

    /**
     * Se os dias formam um bloco contínuo na semana circular, devolve
     * [primeiro, último]; caso contrário, null. "Qua–Dom" ([3,4,5,6,0]) conta
     * como contínuo — a semana dá a volta.
     *
     * @param  list<int>  $dias
     * @return array{0: int, 1: int}|null
     */
    private static function sequenciaCircular(array $dias): ?array
    {
        $total = count($dias);
        $conjunto = array_flip($dias);

        foreach ($dias as $inicio) {
            // Só é o começo do bloco se o dia anterior está de fora.
            if (isset($conjunto[($inicio + 6) % 7])) {
                continue;
            }

            $passos = 0;
            while ($passos < $total && isset($conjunto[($inicio + $passos) % 7])) {
                $passos++;
            }

            if ($passos === $total) {
                return [$inicio, ($inicio + $total - 1) % 7];
            }
        }

        // Semana inteira: nenhum dia tem o anterior de fora.
        return $total === 7 ? [0, 6] : null;
    }
}
