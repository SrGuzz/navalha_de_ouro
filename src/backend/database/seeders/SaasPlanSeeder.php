<?php

namespace Database\Seeders;

use App\Models\SaasPlan;
use Illuminate\Database\Seeder;

/** Planos comerciais da plataforma (cobrança do SaaS). */
class SaasPlanSeeder extends Seeder
{
    public function run(): void
    {
        $planos = [
            [
                'id' => 'saas-start', 'nome' => 'Start', 'slug' => 'start', 'preco' => 0,
                'billing_interval' => 'monthly', 'trial_days' => 0,
                'max_barbers' => 2, 'max_users' => 3, 'max_whatsapp_messages' => 0,
                'allow_custom_whatsapp' => false, 'allow_online_payments' => false,
                'features' => ['agenda', 'clientes'],
            ],
            [
                'id' => 'saas-pro', 'nome' => 'Pro', 'slug' => 'pro', 'preco' => 129.90,
                'billing_interval' => 'monthly', 'trial_days' => 14,
                'max_barbers' => 8, 'max_users' => 15, 'max_whatsapp_messages' => 2000,
                'allow_custom_whatsapp' => false, 'allow_online_payments' => true,
                'features' => ['agenda', 'clientes', 'online_payments', 'advanced_reports'],
            ],
            [
                'id' => 'saas-premium', 'nome' => 'Premium', 'slug' => 'premium', 'preco' => 299.90,
                'billing_interval' => 'monthly', 'trial_days' => 14,
                'max_barbers' => null, 'max_users' => null, 'max_whatsapp_messages' => null,
                'allow_custom_whatsapp' => true, 'allow_online_payments' => true,
                'features' => ['agenda', 'clientes', 'online_payments', 'custom_whatsapp', 'advanced_reports', 'multiple_locations', 'api_access'],
            ],
        ];

        foreach ($planos as $p) {
            SaasPlan::updateOrCreate(['id' => $p['id']], $p);
        }
    }
}
