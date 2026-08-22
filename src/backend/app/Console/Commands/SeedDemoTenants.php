<?php

namespace App\Console\Commands;

use App\Enums\TenantStatus;
use App\Models\Barbeiro;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

/**
 * Gera uma MASSA moderada de tenants fictícios (padrão 50) para validar o painel
 * da plataforma: paginação, isolamento, UsageLimitManager e queries sob volume.
 * NÃO é load test de escala. BLOQUEADO em produção — é dado fictício.
 *
 *   php artisan dev:seed-tenants 80
 */
class SeedDemoTenants extends Command
{
    protected $signature = 'dev:seed-tenants {count=50 : Quantos tenants criar}';

    protected $description = 'Cria tenants fictícios (dev/homologação) para testar o painel da plataforma sob volume.';

    public function handle(CurrentTenant $current): int
    {
        if (app()->environment('production')) {
            $this->error('Bloqueado em produção: este comando cria dados fictícios.');

            return self::FAILURE;
        }

        $total = max(1, (int) $this->argument('count'));
        $planos = SaasPlan::all();

        if ($planos->isEmpty()) {
            $this->error('Nenhum SaasPlan encontrado. Rode ProductionSeeder antes.');

            return self::FAILURE;
        }

        $criados = 0;
        $barra = $this->output->createProgressBar($total);

        for ($i = 0; $i < $total; $i++) {
            $sufixo = Str::lower(Str::random(6));
            $subdomain = "hml-{$sufixo}";
            $plano = $planos->random();

            $tenant = Tenant::create([
                'id' => (string) Str::ulid(),
                'nome' => 'Barbearia '.Str::title(Str::random(5)),
                'subdomain' => $subdomain,
                'status' => TenantStatus::Active,
                'saas_plan_id' => $plano->id,
                'whatsapp' => '(11) 9'.random_int(1000, 9999).'-'.random_int(1000, 9999),
                'horarios' => Expediente::horariosPadrao(),
            ]);

            SaasSubscription::create([
                'id' => (string) Str::ulid(),
                'tenant_id' => $tenant->id,
                'saas_plan_id' => $plano->id,
                'status' => 'active',
                'starts_at' => now(),
                'current_period_start' => now(),
                'current_period_end' => now()->addMonth(),
            ]);

            // Dados mínimos por tenant (isolados pelo contexto).
            $current->run($tenant, function () {
                foreach (range(1, random_int(1, 3)) as $n) {
                    Barbeiro::create([
                        'id' => (string) Str::ulid(),
                        'nome' => 'Barbeiro '.$n,
                        'iniciais' => 'B'.$n,
                        'cor' => '#C9A227',
                        'especialidades' => 'Corte',
                        'nota_media' => 0,
                        'avaliacoes' => 0,
                        'horario' => 'Ter–Sáb',
                        'ativo' => true,
                        'dias_trabalho' => [2, 3, 4, 5, 6],
                        'inicio_min' => 480,
                        'fim_min' => 1200,
                    ]);
                }

                Servico::create([
                    'id' => (string) Str::ulid(),
                    'nome' => 'Corte',
                    'duracao_min' => 30,
                    'preco' => 50,
                    'comissao_pct' => 40,
                    'tipo' => 'servico',
                    'ativo' => true,
                    'cobre_por_assinatura' => false,
                ]);
            });

            $criados++;
            $barra->advance();
        }

        $barra->finish();
        $this->newLine();
        $this->info("{$criados} tenants fictícios criados.");

        return self::SUCCESS;
    }
}
