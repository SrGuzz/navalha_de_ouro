<?php

namespace Tests\Feature;

use App\Support\RequestIp;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * Evidência do comportamento de proxy sob TRUSTED_PROXIES=* (Northflank).
 *
 * O edge sobrescreve X-Forwarded-For e X-Forwarded-Proto. X-Forwarded-Host não
 * é confiável no Northflank e, por isso, não faz parte da máscara de headers:
 * o tenant sempre é resolvido pelo Host real da conexão.
 */
class TrustedProxyTest extends TestCase
{
    private function probeRoute(): void
    {
        Route::get('/_probe/proxy', fn () => response()->json([
            'ip' => request()->ip(),
            'trusted' => RequestIp::trusted(request()),
            'host' => request()->getHost(),
            'secure' => request()->isSecure(),
        ]));
    }

    public function test_ip_do_cliente_e_o_ultimo_segmento_e_nao_e_falsificavel(): void
    {
        $this->probeRoute();

        $resp = $this->get('/_probe/proxy', [
            'X-Forwarded-For' => '9.9.9.9, 203.0.113.7',
            'X-Forwarded-Proto' => 'https',
            'X-Forwarded-Host' => 'imperial.hml.example.com',
        ])->assertOk();

        // Com TRUSTED_PROXIES=*, o Laravel confia só em quem conectou (o edge):
        // request()->ip() é o segmento que o edge anexou (o último), e o
        // primeiro — que o cliente pode forjar — é ignorado.
        $this->assertSame('203.0.113.7', $resp->json('ip'));

        // RequestIp::trusted() também usa o ÚLTIMO segmento; continua seguro
        // mesmo se uma cadeia chegar ao backend em outra topologia de proxy.
        $this->assertSame('203.0.113.7', $resp->json('trusted'));

        // X-Forwarded-Host forjado é ignorado; o Host real determina o tenant.
        $this->assertSame('localhost', $resp->json('host'));
        // X-Forwarded-Proto é reescrito pelo edge e mantém HTTPS correto.
        $this->assertTrue($resp->json('secure'));
    }

    public function test_rate_limit_nao_e_driblavel_rotacionando_o_xff_forjado(): void
    {
        Route::get('/_probe/throttled', fn () => response()->json(['ok' => true]))
            ->middleware('throttle:otp'); // 8/min por chave (RATE_LIMIT_OTP default)

        // Rotaciona o PRIMEIRO segmento (forjado) mantendo o ÚLTIMO (real):
        // como a chave usa o último, é sempre o MESMO balde → estoura.
        for ($i = 1; $i <= 8; $i++) {
            $this->get('/_probe/throttled', ['X-Forwarded-For' => "{$i}.{$i}.{$i}.{$i}, 203.0.113.7"])
                ->assertOk();
        }

        $this->get('/_probe/throttled', ['X-Forwarded-For' => '250.250.250.250, 203.0.113.7'])
            ->assertStatus(429);
    }

    public function test_trusted_cai_para_request_ip_sem_xff(): void
    {
        $this->probeRoute();

        $resp = $this->get('/_probe/proxy')->assertOk();
        // Sem X-Forwarded-For (dev/local), trusted == request()->ip().
        $this->assertSame($resp->json('ip'), $resp->json('trusted'));
    }

    public function test_diagnostico_desabilitado_por_padrao(): void
    {
        // Sem DIAGNOSTICS_TOKEN no ambiente → endpoint responde 404 (oculto).
        $this->getJson('/api/diagnostics/request')->assertStatus(404);
    }

    public function test_diagnostico_habilitado_exige_token_correto(): void
    {
        putenv('DIAGNOSTICS_TOKEN=segredo-hml');
        $_ENV['DIAGNOSTICS_TOKEN'] = $_SERVER['DIAGNOSTICS_TOKEN'] = 'segredo-hml';

        try {
            // Token errado → 404.
            $this->getJson('/api/diagnostics/request', ['X-Diagnostics-Token' => 'errado'])
                ->assertStatus(404);

            // Token certo → metadados da requisição (sem segredos).
            $this->getJson('/api/diagnostics/request', [
                'X-Diagnostics-Token' => 'segredo-hml',
                'X-Forwarded-For' => '9.9.9.9, 203.0.113.7',
            ])
                ->assertOk()
                ->assertJsonPath('ip_trusted', '203.0.113.7')
                ->assertJsonStructure(['ip_request', 'ip_trusted', 'host', 'secure', 'xff_present']);
        } finally {
            putenv('DIAGNOSTICS_TOKEN');
            unset($_ENV['DIAGNOSTICS_TOKEN'], $_SERVER['DIAGNOSTICS_TOKEN']);
        }
    }
}
