<?php

namespace Tests\Unit;

use App\Support\Seo\TextosDaBarbearia;
use PHPUnit\Framework\TestCase;

/** Os mesmos casos de src/frontend/src/lib/seo.test.ts: o SPA repete estes títulos. */
class TextosDaBarbeariaTest extends TestCase
{
    private function dados(string $nome, ?array $partes): array
    {
        return ['nome' => $nome, 'partes' => $partes, 'servicos' => [], 'planos' => []];
    }

    public function test_titulo_da_vitrine_igual_ao_do_spa(): void
    {
        $endereco = ['bairro' => 'Centro', 'cidade' => 'Belo Horizonte'];

        $this->assertSame('Barbearia Corte Fino em Centro, Belo Horizonte | Agende online', TextosDaBarbearia::tituloDaVitrine($this->dados('Barbearia Corte Fino', $endereco)));
        $this->assertSame('Studio Norte – Barbearia em Belo Horizonte | Agende online', TextosDaBarbearia::tituloDaVitrine($this->dados('Studio Norte', ['bairro' => '', 'cidade' => 'Belo Horizonte'])));
        $this->assertSame('Studio Norte – Barbearia | Agende online', TextosDaBarbearia::tituloDaVitrine($this->dados('Studio Norte', null)));
        $this->assertSame('Barbearia do Zé | Agende online', TextosDaBarbearia::tituloDaVitrine($this->dados('Barbearia do Zé', null)));
    }

    public function test_descricoes_usam_so_o_que_a_barbearia_cadastrou(): void
    {
        $d = [
            'nome' => 'Studio Norte', 'partes' => null,
            'servicos' => [['nome' => 'Corte', 'preco' => 40.0], ['nome' => 'Barba', 'preco' => 0.0]],
            'planos' => [['nome' => 'Clube', 'preco' => 99.9, 'ciclo' => 'mensal']],
        ];

        $this->assertSame('Studio Norte: agende online. Corte e Barba, a partir de R$ 40,00. Escolha o profissional e o horário pelo celular.', TextosDaBarbearia::descricaoDaVitrine($d));
        $this->assertSame('Studio Norte: planos de assinatura — Clube por R$ 99,90/mês. Assine pelo site e pague no cartão, com renovação automática.', TextosDaBarbearia::descricaoDosPlanos($d));
        $this->assertLessThanOrEqual(160, mb_strlen(TextosDaBarbearia::descricaoDosServicos([...$d, 'nome' => str_repeat('Nome muito comprido ', 10)])));
    }
}
