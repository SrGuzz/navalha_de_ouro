<?php

namespace Database\Seeders;

use App\Models\Servico;
use Illuminate\Database\Seeder;

class ServicoSeeder extends Seeder
{
    public function run(): void
    {
        $servicos = [
            ['id' => 's1', 'nome' => 'Corte Clássico', 'duracao_min' => 45, 'preco' => 55, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true],
            ['id' => 's2', 'nome' => 'Corte Degradê', 'duracao_min' => 45, 'preco' => 65, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true],
            ['id' => 's3', 'nome' => 'Barba Completa', 'duracao_min' => 30, 'preco' => 45, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true],
            ['id' => 's4', 'nome' => 'Corte + Barba', 'duracao_min' => 75, 'preco' => 75, 'comissao_pct' => 45, 'tipo' => 'combo', 'ativo' => true, 'cobre_por_assinatura' => true],
            ['id' => 's5', 'nome' => 'Sobrancelha', 'duracao_min' => 15, 'preco' => 20, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => false],
            ['id' => 's6', 'nome' => 'Camuflagem de grisalhos', 'duracao_min' => 40, 'preco' => 60, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => false],
            ['id' => 's7', 'nome' => 'Hidratação capilar', 'duracao_min' => 25, 'preco' => 40, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => false, 'cobre_por_assinatura' => false],
            ['id' => 's8', 'nome' => 'Combo Pai & Filho', 'duracao_min' => 90, 'preco' => 99, 'comissao_pct' => 42, 'tipo' => 'combo', 'ativo' => true, 'cobre_por_assinatura' => false],
        ];

        foreach ($servicos as $s) {
            Servico::updateOrCreate(['id' => $s['id']], array_merge($s, [
                'tenant_id' => config('tenant.default_id'),
            ]));
        }
    }
}
