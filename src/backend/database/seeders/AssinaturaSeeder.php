<?php

namespace Database\Seeders;

use App\Models\Assinatura;
use Illuminate\Database\Seeder;

class AssinaturaSeeder extends Seeder
{
    public function run(): void
    {
        $assinaturas = [
            ['id' => 'as1', 'cliente_id' => 'c1', 'cliente_nome' => 'Thiago Prado', 'plano_id' => 'p2', 'plano_nome' => 'Plano Clube', 'status' => 'ativo', 'uso_ciclo_label' => '2/4 cortes · 1/2 barbas', 'proxima_cobranca' => '15/07'],
            ['id' => 'as2', 'cliente_id' => 'c2', 'cliente_nome' => 'Felipe Costa', 'plano_id' => 'p3', 'plano_nome' => 'Plano Premium', 'status' => 'ativo', 'uso_ciclo_label' => '6 cortes · 2/4 barbas', 'proxima_cobranca' => '08/07'],
            ['id' => 'as3', 'cliente_id' => 'c6', 'cliente_nome' => 'Samuel Braga', 'plano_id' => 'p2', 'plano_nome' => 'Plano Clube', 'status' => 'ativo', 'uso_ciclo_label' => '3/4 cortes · 0/2 barbas', 'proxima_cobranca' => '22/07'],
            ['id' => 'as4', 'cliente_id' => 'c7', 'cliente_nome' => 'Carlos Menezes', 'plano_id' => 'p2', 'plano_nome' => 'Plano Clube', 'status' => 'inadimplente', 'uso_ciclo_label' => '1/4 cortes', 'proxima_cobranca' => 'falhou 28/06'],
            ['id' => 'as5', 'cliente_id' => 'c23', 'cliente_nome' => 'Fábio Lopes', 'plano_id' => 'p1', 'plano_nome' => 'Plano Barba', 'status' => 'inadimplente', 'uso_ciclo_label' => '2/4 barbas', 'proxima_cobranca' => 'falhou 30/06'],
            ['id' => 'as6', 'cliente_id' => 'c20', 'cliente_nome' => 'Rodrigo Faria', 'plano_id' => 'p3', 'plano_nome' => 'Plano Premium', 'status' => 'ativo', 'uso_ciclo_label' => '4 cortes · 1/4 barbas', 'proxima_cobranca' => '11/07'],
            ['id' => 'as7', 'cliente_id' => 'c24', 'cliente_nome' => 'Nelson Prates', 'plano_id' => 'p2', 'plano_nome' => 'Plano Clube', 'status' => 'cancelado', 'uso_ciclo_label' => '—', 'proxima_cobranca' => '—'],
        ];

        foreach ($assinaturas as $a) {
            Assinatura::updateOrCreate(['id' => $a['id']], $a + ['tenant_id' => config('tenant.default_id')]);
        }
    }
}
