<?php

namespace Database\Seeders;

use App\Models\Cliente;
use Illuminate\Database\Seeder;

class ClienteSeeder extends Seeder
{
    public function run(): void
    {
        $clientes = [
            ['id' => 'c1', 'nome' => 'Thiago Prado', 'telefone' => '(11) 98712-4432', 'email' => 'thiago.prado@gmail.com', 'cliente_desde' => '2023-03-12', 'visitas' => 38, 'faltas' => 0, 'plano_id' => 'p2', 'fidelidade_selos' => 7, 'creditos' => 55, 'observacoes' => 'Assinante Clube. Barba com toalha quente.', 'preferencias' => ['maquina' => 'Nº 1 na lateral, tesoura em cima', 'estilo' => 'Degradê médio, risco à esquerda', 'barba' => 'Alinhada na navalha + toalha quente', 'barbeiroPreferidoId' => 'b1']],
            ['id' => 'c2', 'nome' => 'Felipe Costa', 'telefone' => '(11) 99204-1187', 'cliente_desde' => '2022-11-02', 'visitas' => 29, 'faltas' => 0, 'plano_id' => 'p3', 'fidelidade_selos' => 4, 'creditos' => 0],
            ['id' => 'c3', 'nome' => 'Lucas Ferreira', 'telefone' => '(11) 98330-5641', 'cliente_desde' => '2024-01-20', 'visitas' => 12, 'faltas' => 0, 'fidelidade_selos' => 2, 'creditos' => 0],
            ['id' => 'c4', 'nome' => 'Henrique Alves', 'telefone' => '(11) 97815-2209', 'cliente_desde' => '2023-06-08', 'visitas' => 20, 'faltas' => 0, 'fidelidade_selos' => 6, 'creditos' => 0],
            ['id' => 'c5', 'nome' => 'Bruno Sales', 'telefone' => '(11) 96122-7734', 'cliente_desde' => '2023-09-14', 'visitas' => 9, 'faltas' => 3, 'fidelidade_selos' => 1, 'creditos' => 0, 'observacoes' => '3ª falta — bloquear agendamento sem sinal.'],
            ['id' => 'c6', 'nome' => 'Samuel Braga', 'telefone' => '(11) 98901-3356', 'cliente_desde' => '2024-02-02', 'visitas' => 14, 'faltas' => 0, 'plano_id' => 'p2', 'fidelidade_selos' => 3, 'creditos' => 0],
            ['id' => 'c7', 'nome' => 'Carlos Menezes', 'telefone' => '(11) 97644-8810', 'cliente_desde' => '2022-05-19', 'visitas' => 33, 'faltas' => 1, 'plano_id' => 'p2', 'fidelidade_selos' => 8, 'creditos' => 0],
            ['id' => 'c8', 'nome' => 'Sérgio Tavares', 'telefone' => '(11) 99518-6472', 'cliente_desde' => '2021-08-30', 'visitas' => 41, 'faltas' => 0, 'fidelidade_selos' => 5, 'creditos' => 0],
            ['id' => 'c9', 'nome' => 'Marcos Vidal', 'telefone' => '(11) 98221-7743', 'cliente_desde' => '2024-04-11', 'visitas' => 6, 'faltas' => 1, 'fidelidade_selos' => 1, 'creditos' => 0],
            ['id' => 'c10', 'nome' => 'João Pedro Ramos', 'telefone' => '(11) 97300-9982', 'cliente_desde' => '2023-12-01', 'visitas' => 8, 'faltas' => 2, 'fidelidade_selos' => 2, 'creditos' => 0, 'observacoes' => 'Cliente com 2 faltas — sinal obrigatório.'],
            ['id' => 'c11', 'nome' => 'Renan Duarte', 'telefone' => '(11) 98456-2210', 'cliente_desde' => '2024-05-22', 'visitas' => 3, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0],
            ['id' => 'c12', 'nome' => 'Otávio Lima', 'telefone' => '(11) 97711-4498', 'cliente_desde' => '2022-02-14', 'visitas' => 27, 'faltas' => 0, 'fidelidade_selos' => 6, 'creditos' => 0],
            ['id' => 'c13', 'nome' => 'Pedro Zanetti', 'telefone' => '(11) 98833-1120', 'cliente_desde' => '2023-10-05', 'visitas' => 16, 'faltas' => 0, 'fidelidade_selos' => 4, 'creditos' => 0],
            ['id' => 'c14', 'nome' => 'Gustavo Reis', 'telefone' => '(11) 99012-3345', 'cliente_desde' => '2023-07-19', 'visitas' => 18, 'faltas' => 0, 'fidelidade_selos' => 5, 'creditos' => 0],
            ['id' => 'c15', 'nome' => 'Caetano Brito', 'telefone' => '(11) 98567-2291', 'cliente_desde' => '2024-03-08', 'visitas' => 7, 'faltas' => 0, 'fidelidade_selos' => 2, 'creditos' => 0],
            ['id' => 'c16', 'nome' => 'Vitor Hugo', 'telefone' => '(11) 97456-8834', 'cliente_desde' => '2023-01-27', 'visitas' => 22, 'faltas' => 0, 'fidelidade_selos' => 4, 'creditos' => 0],
            ['id' => 'c17', 'nome' => 'Igor Mendes', 'telefone' => '(11) 98123-7765', 'cliente_desde' => '2024-06-02', 'visitas' => 4, 'faltas' => 0, 'fidelidade_selos' => 1, 'creditos' => 0],
            ['id' => 'c18', 'nome' => 'Davi & Miguel Rocha', 'telefone' => '(11) 99345-1180', 'cliente_desde' => '2023-04-30', 'visitas' => 11, 'faltas' => 0, 'fidelidade_selos' => 3, 'creditos' => 0, 'observacoes' => 'Pai e filho, 2 cadeiras seguidas.'],
            ['id' => 'c19', 'nome' => 'Léo Sampaio', 'telefone' => '(11) 97890-4423', 'cliente_desde' => '2023-11-11', 'visitas' => 10, 'faltas' => 1, 'fidelidade_selos' => 3, 'creditos' => 0],
            ['id' => 'c20', 'nome' => 'Rodrigo Faria', 'telefone' => '(11) 98678-2201', 'cliente_desde' => '2022-09-23', 'visitas' => 24, 'faltas' => 0, 'plano_id' => 'p3', 'fidelidade_selos' => 6, 'creditos' => 0],
            ['id' => 'c21', 'nome' => 'Válter Nogueira', 'telefone' => '(11) 99234-5567', 'cliente_desde' => '2023-02-17', 'visitas' => 19, 'faltas' => 0, 'fidelidade_selos' => 4, 'creditos' => 0],
            ['id' => 'c22', 'nome' => 'Emerson Paz', 'telefone' => '(11) 97123-8890', 'cliente_desde' => '2024-01-05', 'visitas' => 5, 'faltas' => 0, 'fidelidade_selos' => 1, 'creditos' => 0],
            ['id' => 'c23', 'nome' => 'Fábio Lopes', 'telefone' => '(11) 98123-0091', 'cliente_desde' => '2023-08-11', 'visitas' => 17, 'faltas' => 0, 'plano_id' => 'p1', 'fidelidade_selos' => 3, 'creditos' => 0],
            ['id' => 'c24', 'nome' => 'Nelson Prates', 'telefone' => '(11) 99456-7723', 'cliente_desde' => '2022-12-04', 'visitas' => 21, 'faltas' => 0, 'fidelidade_selos' => 5, 'creditos' => 0],
        ];

        foreach ($clientes as $c) {
            Cliente::updateOrCreate(['id' => $c['id']], array_merge($c, [
                'tenant_id' => config('tenant.default_id'),
            ]));
        }
    }
}
