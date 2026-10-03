<?php

namespace App\Console\Commands;

use App\Support\Platform\PlatformMetrics;
use Illuminate\Console\Command;

/**
 * Grava a foto do dia dos indicadores da plataforma (MRR, assinaturas e
 * tenants por status). Roda de hora em hora: a linha do dia é atualizada e o
 * último valor do dia fica registrado. Idempotente.
 */
class SnapshotPlatformMetrics extends Command
{
    protected $signature = 'platform:metrics-snapshot';

    protected $description = 'Registra a foto diária dos indicadores da plataforma (painel com gráficos).';

    public function handle(PlatformMetrics $metrics): int
    {
        $foto = $metrics->registrarFotoDoDia();
        $this->info('Indicadores registrados para '.$foto->date->toDateString().'.');

        return self::SUCCESS;
    }
}
