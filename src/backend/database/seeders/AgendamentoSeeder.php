<?php

namespace Database\Seeders;

use App\Models\Agendamento;
use Illuminate\Database\Seeder;

class AgendamentoSeeder extends Seeder
{
    public function run(): void
    {
        $hoje = now()->toDateString();

        $raw = [
            ['b' => 'b1', 's' => 540, 'd' => 45, 'cli' => 'Lucas Ferreira', 'cliId' => 'c3', 'srv' => 'Corte Degradê', 'st' => 'concluido', 'pago' => true],
            ['b' => 'b1', 's' => 615, 'd' => 75, 'cli' => 'Thiago Prado', 'cliId' => 'c1', 'srv' => 'Corte + Barba', 'st' => 'andamento', 'assinante' => true, 'obs' => 'Assinante Clube. Barba com toalha quente.'],
            ['b' => 'b1', 's' => 705, 'd' => 45, 'cli' => 'Marcos Vidal', 'cliId' => 'c9', 'srv' => 'Corte Clássico', 'st' => 'confirmado', 'pago' => true],
            ['b' => 'b1', 's' => 780, 'd' => 60, 'srv' => 'Almoço', 'st' => 'bloqueio'],
            ['b' => 'b1', 's' => 870, 'd' => 30, 'cli' => 'João Pedro Ramos', 'cliId' => 'c10', 'srv' => 'Barba Completa', 'st' => 'agendado', 'obs' => 'Cliente com 2 faltas — sinal obrigatório.'],
            ['b' => 'b1', 's' => 960, 'd' => 45, 'cli' => 'Felipe Costa', 'cliId' => 'c2', 'srv' => 'Corte Degradê', 'st' => 'confirmado', 'assinante' => true],
            ['b' => 'b1', 's' => 1110, 'd' => 75, 'cli' => 'Renan Duarte', 'cliId' => 'c11', 'srv' => 'Corte + Barba', 'st' => 'agendado'],
            ['b' => 'b2', 's' => 510, 'd' => 30, 'cli' => 'Otávio Lima', 'cliId' => 'c12', 'srv' => 'Barba Completa', 'st' => 'concluido', 'pago' => true],
            ['b' => 'b2', 's' => 570, 'd' => 45, 'cli' => 'Bruno Sales', 'cliId' => 'c5', 'srv' => 'Corte Clássico', 'st' => 'noshow'],
            ['b' => 'b2', 's' => 660, 'd' => 75, 'cli' => 'Henrique Alves', 'cliId' => 'c4', 'srv' => 'Corte + Barba', 'st' => 'concluido', 'pago' => true],
            ['b' => 'b2', 's' => 750, 'd' => 60, 'srv' => 'Almoço', 'st' => 'bloqueio'],
            ['b' => 'b2', 's' => 840, 'd' => 30, 'cli' => 'Pedro Zanetti', 'cliId' => 'c13', 'srv' => 'Sobrancelha + Barba', 'st' => 'andamento', 'pago' => true],
            ['b' => 'b2', 's' => 930, 'd' => 45, 'cli' => 'Gustavo Reis', 'cliId' => 'c14', 'srv' => 'Corte Degradê', 'st' => 'confirmado', 'pago' => true],
            ['b' => 'b2', 's' => 1020, 'd' => 30, 'cli' => 'Caetano Brito', 'cliId' => 'c15', 'srv' => 'Barba Completa', 'st' => 'agendado'],
            ['b' => 'b3', 's' => 600, 'd' => 45, 'cli' => 'Vitor Hugo', 'cliId' => 'c16', 'srv' => 'Corte Infantil', 'st' => 'concluido', 'pago' => true],
            ['b' => 'b3', 's' => 690, 'd' => 45, 'cli' => 'Samuel Braga', 'cliId' => 'c6', 'srv' => 'Corte Clássico', 'st' => 'andamento', 'assinante' => true],
            ['b' => 'b3', 's' => 780, 'd' => 45, 'cli' => 'Igor Mendes', 'cliId' => 'c17', 'srv' => 'Corte Clássico', 'st' => 'agendado'],
            ['b' => 'b3', 's' => 840, 'd' => 60, 'srv' => 'Almoço', 'st' => 'bloqueio'],
            ['b' => 'b3', 's' => 930, 'd' => 90, 'cli' => 'Davi & Miguel Rocha', 'cliId' => 'c18', 'srv' => 'Combo Pai & Filho', 'st' => 'confirmado', 'pago' => true, 'obs' => 'Pai e filho, 2 cadeiras seguidas.'],
            ['b' => 'b3', 's' => 1080, 'd' => 45, 'cli' => 'Léo Sampaio', 'cliId' => 'c19', 'srv' => 'Corte Degradê', 'st' => 'agendado'],
            ['b' => 'b4', 's' => 540, 'd' => 40, 'cli' => 'Sérgio Tavares', 'cliId' => 'c8', 'srv' => 'Camuflagem de grisalhos', 'st' => 'concluido', 'pago' => true],
            ['b' => 'b4', 's' => 630, 'd' => 75, 'cli' => 'Rodrigo Faria', 'cliId' => 'c20', 'srv' => 'Corte + Barba', 'st' => 'concluido', 'assinante' => true],
            ['b' => 'b4', 's' => 720, 'd' => 120, 'srv' => 'Folga — consulta médica', 'st' => 'bloqueio'],
            ['b' => 'b4', 's' => 870, 'd' => 45, 'cli' => 'Válter Nogueira', 'cliId' => 'c21', 'srv' => 'Corte Clássico', 'st' => 'confirmado', 'pago' => true],
            ['b' => 'b4', 's' => 990, 'd' => 40, 'cli' => 'Emerson Paz', 'cliId' => 'c22', 'srv' => 'Camuflagem de grisalhos', 'st' => 'agendado'],
        ];

        foreach ($raw as $i => $r) {
            Agendamento::updateOrCreate(['id' => 'ag'.($i + 1)], [
                'tenant_id' => config('tenant.default_id'),
                'cliente_id' => $r['cliId'] ?? null,
                'cliente_nome' => $r['cli'] ?? null,
                'servico_id' => null,
                'servico_nome' => $r['srv'],
                'barbeiro_id' => $r['b'],
                'data' => $hoje,
                'inicio_min' => $r['s'],
                'duracao_min' => $r['d'],
                'status' => $r['st'],
                'pago' => $r['pago'] ?? false,
                'assinante' => $r['assinante'] ?? false,
                'observacoes' => $r['obs'] ?? null,
            ]);
        }
    }
}
