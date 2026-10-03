<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * Observabilidade operacional em uma linha de comando: responde rápido "a app,
 * o banco, a fila e o scheduler estão de pé? algo está falhando?". Feito para
 * rodar via SSH ou como probe de monitoração (--json). Nunca imprime segredos.
 */
class OpsStatus extends Command
{
    protected $signature = 'ops:status {--json : Saída em JSON para monitoração}';

    protected $description = 'Estado operacional: banco, cache, fila, scheduler e falhas recentes.';

    public function handle(): int
    {
        $status = [
            'app' => true,
            'database' => $this->safe(fn () => (bool) DB::connection()->select('select 1')),
            'cache' => $this->safe(function () {
                Cache::put('ops:probe', '1', 5);

                return Cache::get('ops:probe') === '1';
            }),
            'queue_pending' => $this->count('jobs'),
            'failed_jobs' => $this->count('failed_jobs'),
            'scheduler_last_run' => Cache::get('scheduler:heartbeat'),
            'scheduler_ok' => ! $this->schedulerStale(),
            'whatsapp_failures_24h' => $this->recentFailures('whatsapp_messages', 'status', 'failed'),
            'payment_failures_24h' => $this->recentFailures('payments', 'status', 'failed'),
        ];

        if ($this->option('json')) {
            $this->line((string) json_encode($status));

            return $this->exitCode($status);
        }

        foreach ($status as $chave => $valor) {
            $this->line(sprintf('%-24s %s', $chave, $this->render($valor)));
        }

        return $this->exitCode($status);
    }

    private function exitCode(array $status): int
    {
        // Falha dura só quando banco ou cache caem, ou o scheduler está parado.
        return ($status['database'] && $status['cache'] && $status['scheduler_ok'])
            ? self::SUCCESS
            : self::FAILURE;
    }

    private function schedulerStale(): bool
    {
        $last = Cache::get('scheduler:heartbeat');
        if (! $last) {
            return true;
        }

        return Carbon::parse($last)->lt(now()->subMinutes(
            config('operations.scheduler_heartbeat_max_age_minutes'),
        ));
    }

    private function count(string $table): ?int
    {
        return $this->safe(fn () => Schema::hasTable($table) ? (int) DB::table($table)->count() : null);
    }

    private function recentFailures(string $table, string $column, string $value): ?int
    {
        return $this->safe(fn () => Schema::hasTable($table)
            ? (int) DB::table($table)->where($column, $value)->where('created_at', '>=', now()->subDay())->count()
            : null);
    }

    /** Executa a probe engolindo exceções — a ausência de resposta já é o sinal. */
    private function safe(callable $probe)
    {
        try {
            return $probe();
        } catch (Throwable) {
            return null;
        }
    }

    private function render($valor): string
    {
        if (is_bool($valor)) {
            return $valor ? '<info>ok</info>' : '<error>FALHA</error>';
        }

        return $valor === null ? 'n/d' : (string) $valor;
    }
}
