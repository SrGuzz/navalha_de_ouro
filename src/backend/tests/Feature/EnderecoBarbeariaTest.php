<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Endereço da barbearia em partes (CEP, rua, número...) e a busca de CEP no
 * ViaCEP pelo servidor. A linha completa (`endereco`) é a que o site mostra e
 * o mapa localiza.
 */
class EnderecoBarbeariaTest extends TestCase
{
    use RefreshDatabase;

    private const ENDERECO = [
        'cep' => '01001-000', 'logradouro' => 'Praça da Sé', 'numero' => '100', 'complemento' => 'Sala 4',
        'bairro' => 'Sé', 'cidade' => 'São Paulo', 'uf' => 'SP',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('services.viacep.url', 'https://viacep.test/ws');
        Cache::flush();
    }

    #[DataProvider('valoresWhatsappNaoStrings')]
    public function test_patch_barbearia_rejeita_whatsapp_que_nao_pode_ser_normalizado(mixed $whatsapp): void
    {
        $this->atuarComoDono();
        $this->tenant->update(['whatsapp' => '(11) 98712-4432']);
        $whatsappAntes = $this->tenant->fresh()->whatsapp;

        $response = $this->patchJson('/api/barbearia', ['whatsapp' => $whatsapp]);

        $this->assertSame($whatsappAntes, $this->tenant->fresh()->whatsapp);
        $response->assertStatus(422)->assertJsonValidationErrorFor('whatsapp');
    }

    public static function valoresWhatsappNaoStrings(): array
    {
        return [
            'array' => [['valor' => '(11) 90000-0000']],
            'objeto' => [(object) ['valor' => '(11) 90000-0000']],
            'string invalida' => ['(10) 1234-5678'],
        ];
    }

    public function test_patch_barbearia_preserva_nullable_e_telefone_string_valida(): void
    {
        $this->atuarComoDono();
        $this->tenant->update(['whatsapp' => '(11) 98712-4432']);

        $this->patchJson('/api/barbearia', ['whatsapp' => null])
            ->assertOk()->assertJsonPath('whatsapp', '(11) 98712-4432');
        $this->assertSame('(11) 98712-4432', $this->tenant->fresh()->whatsapp);

        $this->patchJson('/api/barbearia', ['whatsapp' => '11912345678'])
            ->assertOk()->assertJsonPath('whatsapp', '(11) 91234-5678');
        $this->assertSame('(11) 91234-5678', $this->tenant->fresh()->whatsapp);
    }

    public function test_salva_o_endereco_em_partes_e_monta_a_linha_do_site(): void
    {
        $this->atuarComoDono();

        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => self::ENDERECO])->assertOk()
            ->assertJsonPath('endereco', 'Praça da Sé, 100 - Sala 4 - Sé, São Paulo - SP, 01001-000')
            ->assertJsonPath('enderecoDetalhado.cep', '01001-000')
            ->assertJsonPath('enderecoDetalhado.complemento', 'Sala 4');

        $this->assertDatabaseHas('tenants', ['id' => $this->tenant->id, 'cep' => '01001000', 'uf' => 'SP', 'numero' => '100']);
        // O site público lê o mesmo endereço.
        $this->getJson('/api/barbearia')->assertJsonPath('endereco', 'Praça da Sé, 100 - Sala 4 - Sé, São Paulo - SP, 01001-000');
    }

    public function test_valida_as_partes_com_mensagens_claras(): void
    {
        $this->atuarComoDono();

        $resp = $this->patchJson('/api/barbearia', ['enderecoDetalhado' => ['cep' => '123', 'uf' => 'XX', 'logradouro' => '', 'numero' => '']])
            ->assertStatus(422);
        $this->assertSame('CEP inválido: use os 8 números.', $resp->json('errors')['enderecoDetalhado.cep'][0]);
        $this->assertSame('Escolha o estado (UF).', $resp->json('errors')['enderecoDetalhado.uf'][0]);
        $this->assertSame('Informe o número (ou S/N).', $resp->json('errors')['enderecoDetalhado.numero'][0]);
        $this->assertSame('Informe a cidade.', $resp->json('errors')['enderecoDetalhado.cidade'][0]);
    }

    public function test_sem_complemento_e_limpar_o_endereco(): void
    {
        $this->atuarComoDono();

        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => ['complemento' => null, 'numero' => 'S/N'] + self::ENDERECO])->assertOk()
            ->assertJsonPath('endereco', 'Praça da Sé, S/N - Sé, São Paulo - SP, 01001-000');

        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => null])->assertOk()
            ->assertJsonPath('endereco', null)->assertJsonPath('enderecoDetalhado', null);
    }

    public function test_endereco_em_texto_livre_continua_valendo_e_descarta_as_partes(): void
    {
        $this->atuarComoDono();
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => self::ENDERECO])->assertOk();

        $this->patchJson('/api/barbearia', ['endereco' => 'Rua Antiga, 10'])->assertOk()
            ->assertJsonPath('endereco', 'Rua Antiga, 10')->assertJsonPath('enderecoDetalhado', null);
    }

    public function test_cada_barbearia_tem_o_proprio_endereco(): void
    {
        $outra = $this->criarTenant('outra', 'outra', ['endereco' => 'Av. Outra, 5']);
        $this->atuarComoDono();

        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => self::ENDERECO])->assertOk();

        $this->assertSame('Av. Outra, 5', Tenant::find('outra')->endereco);
        $this->assertNull(Tenant::find('outra')->cep);
        app(CurrentTenant::class)->set($outra);
        $this->app['auth']->forgetGuards(); // visitante da outra barbearia (a sessão do dono não vale lá)
        $this->getJson('/api/barbearia')->assertJsonPath('endereco', 'Av. Outra, 5');
    }

    public function test_so_o_dono_altera_e_busca_cep(): void
    {
        $this->atuarComo('gerente');
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => self::ENDERECO])->assertForbidden();
        $this->getJson('/api/cep/01001000')->assertForbidden();
    }

    /* ------------------------------- CEP ------------------------------- */

    public function test_cep_encontrado_preenche_rua_bairro_cidade_e_uf_e_fica_em_cache(): void
    {
        Http::fake(['viacep.test/*' => Http::response([
            'cep' => '01001-000', 'logradouro' => 'Praça da Sé', 'complemento' => 'lado ímpar', 'bairro' => 'Sé',
            'localidade' => 'São Paulo', 'uf' => 'SP',
        ])]);
        $this->atuarComoDono();

        $this->getJson('/api/cep/01001-000')->assertOk()->assertExactJson([
            'cep' => '01001-000', 'logradouro' => 'Praça da Sé', 'bairro' => 'Sé', 'cidade' => 'São Paulo', 'uf' => 'SP',
        ]);
        $this->getJson('/api/cep/01001000')->assertOk();

        Http::assertSentCount(1); // a 2ª vem do cache
        Http::assertSent(fn ($req) => $req->url() === 'https://viacep.test/ws/01001000/json/');
    }

    public function test_cep_inexistente_invalido_ou_servico_fora_do_ar(): void
    {
        $this->atuarComoDono();

        Http::fake(['viacep.test/ws/99999999/*' => Http::response(['erro' => 'true'])]);
        $this->getJson('/api/cep/99999999')->assertNotFound()->assertJsonPath('code', 'not_found')
            ->assertJsonPath('message', 'CEP não encontrado. Confira o número ou preencha o endereço manualmente.');

        $this->getJson('/api/cep/1234')->assertStatus(422)->assertJsonPath('code', 'invalid');

        Http::fake(['viacep.test/ws/22222222/*' => Http::response('erro', 500)]);
        $this->getJson('/api/cep/22222222')->assertStatus(503)->assertJsonPath('code', 'unavailable');

        Http::fake(['viacep.test/ws/33333333/*' => fn () => throw new ConnectionException('timeout')]);
        $this->getJson('/api/cep/33333333')->assertStatus(503)
            ->assertJsonPath('message', 'Não foi possível consultar o CEP agora. Preencha o endereço manualmente.');

        // Falha e CEP inexistente não ficam em cache: a próxima tentativa consulta de novo.
        $this->assertFalse(Cache::has('viacep:22222222'));
        $this->assertFalse(Cache::has('viacep:99999999'));
    }

    public function test_ponto_marcado_no_mapa_vai_para_o_site(): void
    {
        $this->atuarComoDono();

        $this->patchJson('/api/barbearia', [
            'enderecoDetalhado' => self::ENDERECO,
            'localizacao' => ['lat' => -23.5503898, 'lng' => -46.6339111],
        ])->assertOk()
            ->assertJsonPath('localizacao.lat', -23.55039)
            ->assertJsonPath('localizacao.lng', -46.633911);

        // O site público recebe o mesmo ponto.
        $this->getJson('/api/barbearia')->assertJsonPath('localizacao.lat', -23.55039);

        $this->patchJson('/api/barbearia', ['localizacao' => null])->assertOk()->assertJsonPath('localizacao', null);
    }

    public function test_ponto_fora_do_brasil_ou_sem_endereco_e_recusado(): void
    {
        $this->atuarComoDono();

        $resp = $this->patchJson('/api/barbearia', [
            'enderecoDetalhado' => self::ENDERECO,
            'localizacao' => ['lat' => 40.7, 'lng' => -74.0],
        ])->assertStatus(422);
        $this->assertSame('O ponto precisa ficar no Brasil.', $resp->json('errors')['localizacao.lat'][0]);

        $this->patchJson('/api/barbearia', ['localizacao' => ['lat' => -23.55, 'lng' => -46.63]])
            ->assertStatus(422)
            ->assertJsonPath('errors.localizacao.0', 'Informe o endereço antes de marcar o ponto no mapa.');
        $this->assertNull($this->tenant->fresh()->latitude);
    }

    public function test_trocar_o_endereco_sem_marcar_de_novo_apaga_o_ponto(): void
    {
        $this->atuarComoDono();
        $ponto = ['lat' => -23.55, 'lng' => -46.63];
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => self::ENDERECO, 'localizacao' => $ponto])->assertOk();

        // Outros dados e o complemento não mudam o lugar: o ponto fica.
        $this->patchJson('/api/barbearia', ['nome' => 'Barbearia Sé'])->assertOk()->assertJsonPath('localizacao.lat', -23.55);
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => ['complemento' => 'Loja 2'] + self::ENDERECO])->assertOk()
            ->assertJsonPath('localizacao.lat', -23.55);

        // Número novo sem ponto novo: o mapa volta a localizar pelo endereço.
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => ['numero' => '200'] + self::ENDERECO])->assertOk()
            ->assertJsonPath('localizacao', null);

        // Endereço novo com ponto novo: vale o novo.
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => ['numero' => '300'] + self::ENDERECO, 'localizacao' => ['lat' => -23.56, 'lng' => -46.64]])
            ->assertOk()->assertJsonPath('localizacao.lat', -23.56);

        // Limpar o endereço leva o ponto junto.
        $this->patchJson('/api/barbearia', ['enderecoDetalhado' => null])->assertOk()->assertJsonPath('localizacao', null);
    }
}
