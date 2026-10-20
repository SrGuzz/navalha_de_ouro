<?php

namespace Tests\Feature;

use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Foto;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fotos de cliente e de profissional: envio (já reduzida pelo navegador),
 * quem pode trocar, a foto do Google como padrão e o acesso (a do profissional
 * é pública; a do cliente só com link assinado).
 */
class FotosTest extends TestCase
{
    use RefreshDatabase;

    /** PNG 1×1 válido. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    protected function setUp(): void
    {
        parent::setUp();
        Barbeiro::create([
            'id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#C9A227', 'especialidades' => 'Corte',
            'horario' => 'Seg–Sáb', 'ativo' => true, 'dias_trabalho' => [1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);
        Cliente::create([
            'id' => 'c1', 'nome' => 'Thiago Prado', 'cliente_desde' => '2023-01-01', 'visitas' => 0, 'faltas' => 0,
            'fidelidade_selos' => 0, 'creditos' => 0, 'foto_google_url' => 'https://lh3.googleusercontent.com/a/thiago',
        ]);
    }

    private function dataUrl(string $base64 = self::PNG, string $tipo = 'image/png'): string
    {
        return "data:{$tipo};base64,{$base64}";
    }

    private function imagemValida(string $formato, int $largura = 16, int $altura = 16): string
    {
        $imagem = imagecreatetruecolor($largura, $altura);
        $cor = imagecolorallocate($imagem, 40, 120, 200);
        imagefilledrectangle($imagem, 0, 0, $largura - 1, $altura - 1, $cor);

        ob_start();
        try {
            $gravada = match ($formato) {
                'png' => imagepng($imagem),
                'jpeg' => imagejpeg($imagem, null, 90),
                'webp' => imagewebp($imagem, null, 90),
                default => throw new \InvalidArgumentException("Formato de fixture inesperado: {$formato}"),
            };
            $bytes = ob_get_contents();
        } finally {
            ob_end_clean();
            $imagem = null;
        }

        $this->assertTrue($gravada);

        return $bytes;
    }

    private function pngSoComIhdr(int $largura, int $altura): string
    {
        $dados = pack('NNCCCCC', $largura, $altura, 8, 2, 0, 0, 0);
        $conteudo = 'IHDR'.$dados;

        return "\x89PNG\r\n\x1A\n".pack('N', strlen($dados)).$conteudo.pack('N', crc32($conteudo));
    }

    public function test_sem_foto_propria_usa_a_do_google(): void
    {
        $this->atuarComoDono();
        $this->getJson('/api/clientes/c1')->assertOk()
            ->assertJsonPath('fotoUrl', 'https://lh3.googleusercontent.com/a/thiago')
            ->assertJsonPath('fotoPropria', false);
    }

    public function test_equipe_envia_e_remove_a_foto_do_cliente_com_link_assinado(): void
    {
        $this->atuarComo('recepcao');

        $url = $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl()])
            ->assertOk()->assertJsonPath('fotoPropria', true)->json('fotoUrl');
        $this->assertStringStartsWith('/api/fotos/', $url);
        $this->assertStringContainsString('signature=', $url);
        $this->getJson('/api/clientes/c1')->assertJsonPath('fotoUrl', $url);

        // Com a assinatura abre; sem ela, não (a foto do cliente não é pública).
        $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->get(strtok($url, '?'))->assertForbidden();

        // Trocar não acumula: uma foto por pessoa.
        $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl()])->assertOk();
        $this->assertSame(1, Foto::count());

        $this->deleteJson('/api/clientes/c1/foto')->assertOk()
            ->assertJson(['fotoUrl' => 'https://lh3.googleusercontent.com/a/thiago', 'fotoPropria' => false]);
        $this->assertSame(0, Foto::count());
    }

    public function test_cliente_troca_so_a_propria_foto_e_so_ele_e_a_equipe_veem(): void
    {
        $outro = Cliente::create(['id' => 'c2', 'nome' => 'Outro', 'cliente_desde' => '2024-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0]);

        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl()])->assertOk();
        $this->postJson('/api/clientes/c2/foto', ['imagem' => $this->dataUrl()])->assertForbidden();
        $this->getJson('/api/clientes/c1')->assertJsonPath('fotoPropria', true);

        Sanctum::actingAs($outro);
        $this->getJson('/api/clientes/c2')->assertJsonMissingPath('fotoUrl');
    }

    public function test_recusa_o_que_nao_e_imagem_e_foto_grande_demais(): void
    {
        $this->atuarComoDono();

        $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl(base64_encode('<?php echo 1;'), 'image/png')])
            ->assertUnprocessable()->assertJsonValidationErrors(['imagem' => 'Use uma foto em JPG, PNG ou WebP.']);
        $grande = base64_encode("\xFF\xD8\xFF".str_repeat('a', Foto::MAX_BYTES));
        $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl($grande, 'image/jpeg')])->assertUnprocessable();
        $this->assertSame(0, Foto::count());
    }

    public function test_aceita_png_jpeg_e_webp_validos_e_normaliza_pelo_mime_real(): void
    {
        $this->atuarComoDono();

        foreach ([
            ['png', 'image/png', 'image/png'],
            ['jpeg', 'image/png', 'image/jpeg'],
            ['webp', 'image/jpeg', 'image/webp'],
        ] as [$formato, $mimeDeclarado, $mimeReal]) {
            $bytes = $this->imagemValida($formato);
            $this->postJson('/api/clientes/c1/foto', [
                'imagem' => $this->dataUrl(base64_encode($bytes), $mimeDeclarado),
            ])->assertOk()->assertJsonPath('fotoPropria', true);

            $foto = Foto::where('dono_tipo', Foto::CLIENTE)->where('dono_id', 'c1')->firstOrFail();
            $this->assertSame($mimeReal, $foto->mime);
            $this->assertSame(strlen($bytes), $foto->bytes);
            $this->assertSame($bytes, base64_decode($foto->dados, true));
        }
    }

    public function test_recusa_assinatura_truncamento_e_resolucao_excessiva_sem_trocar_foto_anterior(): void
    {
        $this->atuarComoDono();
        $imagemValida = $this->imagemValida('png');
        $urlAnterior = $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl(base64_encode($imagemValida))])
            ->assertOk()->json('fotoUrl');
        $fotoAnterior = Foto::where('dono_tipo', Foto::CLIENTE)->where('dono_id', 'c1')->firstOrFail();
        $idAnterior = $fotoAnterior->id;
        $dadosAnteriores = $fotoAnterior->dados;
        $bytesAnteriores = $fotoAnterior->bytes;

        $invalidas = [
            'assinatura sem imagem' => base64_encode("\x89PNG\r\n\x1A\n"),
            'PNG truncado depois do IHDR' => base64_encode(substr($imagemValida, 0, 33)),
            'dimensoes fora do limite' => base64_encode($this->pngSoComIhdr(100000, 100000)),
        ];

        foreach ($invalidas as $descricao => $conteudo) {
            $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl($conteudo)])
                ->assertUnprocessable()->assertJsonValidationErrors(['imagem']);

            $fotoAtual = Foto::where('dono_tipo', Foto::CLIENTE)->where('dono_id', 'c1')->firstOrFail();
            $this->assertSame($idAnterior, $fotoAtual->id, "A foto anterior foi substituida após {$descricao}.");
            $this->assertSame($dadosAnteriores, $fotoAtual->dados, "Os bytes da foto anterior mudaram após {$descricao}.");
            $this->assertSame($bytesAnteriores, $fotoAtual->bytes, "O tamanho da foto anterior mudou após {$descricao}.");
            $this->assertSame($urlAnterior, $this->getJson('/api/clientes/c1')->json('fotoUrl'));
        }
    }

    public function test_rejeita_foto_acima_do_limite_de_bytes_sem_trocar_foto_anterior(): void
    {
        $this->atuarComoDono();
        $imagemValida = $this->imagemValida('png');
        $urlAnterior = $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl(base64_encode($imagemValida))])
            ->assertOk()->json('fotoUrl');
        $fotoAnterior = Foto::where('dono_tipo', Foto::CLIENTE)->where('dono_id', 'c1')->firstOrFail();
        $idAnterior = $fotoAnterior->id;
        $dadosAnteriores = $fotoAnterior->dados;
        $bytesAnteriores = $fotoAnterior->bytes;

        $excedente = "\x89PNG\r\n\x1A\n".str_repeat('x', Foto::MAX_BYTES);
        $this->postJson('/api/clientes/c1/foto', ['imagem' => $this->dataUrl(base64_encode($excedente))])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['imagem' => 'A foto é grande demais. Use uma imagem menor.']);

        $fotoAtual = Foto::where('dono_tipo', Foto::CLIENTE)->where('dono_id', 'c1')->firstOrFail();
        $this->assertSame($idAnterior, $fotoAtual->id);
        $this->assertSame($dadosAnteriores, $fotoAtual->dados);
        $this->assertSame($bytesAnteriores, $fotoAtual->bytes);
        $this->assertSame($urlAnterior, $this->getJson('/api/clientes/c1')->json('fotoUrl'));
    }

    public function test_rejeita_assinatura_png_na_rota_do_barbeiro_sem_trocar_a_foto_anterior(): void
    {
        $this->atuarComoDono();
        $imagemAnterior = $this->imagemValida('png');
        $urlAnterior = $this->postJson('/api/barbeiros/b1/foto', [
            'imagem' => $this->dataUrl(base64_encode($imagemAnterior)),
        ])->assertOk()->json('fotoUrl');
        $fotoAnterior = Foto::where('dono_tipo', Foto::BARBEIRO)->where('dono_id', 'b1')->firstOrFail();
        $idAnterior = $fotoAnterior->id;
        $dadosAnteriores = $fotoAnterior->dados;
        $bytesAnteriores = $fotoAnterior->bytes;

        $this->postJson('/api/barbeiros/b1/foto', [
            'imagem' => $this->dataUrl(base64_encode("\x89PNG\r\n\x1A\n")),
        ])->assertUnprocessable()->assertJsonValidationErrors(['imagem']);

        $fotoAtual = Foto::where('dono_tipo', Foto::BARBEIRO)->where('dono_id', 'b1')->firstOrFail();
        $this->assertSame($idAnterior, $fotoAtual->id);
        $this->assertSame($dadosAnteriores, $fotoAtual->dados);
        $this->assertSame($bytesAnteriores, $fotoAtual->bytes);
        $this->assertSame($urlAnterior, $fotoAtual->url());
        $this->assertSame($urlAnterior, $this->getJson('/api/barbeiros')->assertOk()->json('0.fotoUrl'));
    }

    public function test_foto_do_profissional_e_publica_e_so_dono_gerente_ou_ele_mesmo_trocam(): void
    {
        $barbeiro = $this->atuarComo('barbeiro');
        $this->postJson('/api/barbeiros/b1/foto', ['imagem' => $this->dataUrl()])->assertForbidden();

        $barbeiro->update(['barbeiro_id' => 'b1']);
        $url = $this->postJson('/api/barbeiros/b1/foto', ['imagem' => $this->dataUrl()])->assertOk()->json('fotoUrl');
        $this->assertStringNotContainsString('signature=', $url);

        // Site público: a lista de profissionais traz a foto, e ela abre sem login.
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/barbeiros')->assertOk()->assertJsonPath('0.fotoUrl', $url)->assertJsonPath('0.fotoPropria', true);
        $this->get($url)->assertOk()->assertHeader('Cache-Control', 'immutable, max-age=31536000, public');

        $this->atuarComo('gerente');
        $this->deleteJson('/api/barbeiros/b1/foto')->assertOk()->assertJsonPath('fotoPropria', false);
    }

    public function test_profissional_sem_foto_usa_a_do_google_de_quem_entrou_com_o_google(): void
    {
        app(CurrentTenant::class)->run($this->tenant, fn () => User::factory()->create(['barbeiro_id' => 'b1', 'foto_google_url' => 'https://lh3.googleusercontent.com/a/rafael']));

        $this->getJson('/api/barbeiros')->assertOk()
            ->assertJsonPath('0.fotoUrl', 'https://lh3.googleusercontent.com/a/rafael')
            ->assertJsonPath('0.fotoPropria', false);
    }
}
