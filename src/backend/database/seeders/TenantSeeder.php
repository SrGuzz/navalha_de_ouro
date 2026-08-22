<?php

namespace Database\Seeders;

use App\Enums\DatabaseStrategy;
use App\Enums\SaasSubscriptionStatus;
use App\Enums\TenantStatus;
use App\Enums\WhatsAppMode;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\Expediente;
use Illuminate\Database\Seeder;

class TenantSeeder extends Seeder
{
    public function run(): void
    {
        $tenant = Tenant::updateOrCreate(['id' => config('tenant.default_id')], [
            'nome' => config('tenant.name'),
            'slug' => 'navalha-de-ouro',
            'subdomain' => 'navalhadeouro',
            'status' => TenantStatus::Active,
            'database_strategy' => DatabaseStrategy::Shared,
            'whatsapp_mode' => WhatsAppMode::Platform,
            'saas_plan_id' => 'saas-pro',
        ]);

        if (empty($tenant->horarios)) {
            $tenant->update(['horarios' => Expediente::horariosPadrao()]);
        }

        // Assinatura do tenant no SaaS (receita da plataforma) — separada dos
        // planos de fidelidade que a barbearia oferece aos seus clientes.
        SaasSubscription::updateOrCreate(['tenant_id' => $tenant->id], [
            'id' => 'sub-'.$tenant->id,
            'saas_plan_id' => 'saas-pro',
            'status' => SaasSubscriptionStatus::Active,
            'starts_at' => now(),
            'current_period_start' => now()->startOfMonth(),
            'current_period_end' => now()->endOfMonth(),
        ]);
    }
}
