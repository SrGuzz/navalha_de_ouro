<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class HealthCheckTest extends TestCase
{
    use RefreshDatabase;

    public function test_liveness_responde_ok(): void
    {
        $this->getJson('/api/health')
            ->assertOk()
            ->assertJson(['status' => 'ok']);
    }

    public function test_readiness_verifica_banco_e_cache(): void
    {
        $this->getJson('/api/health/ready')
            ->assertOk()
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('checks.database', true)
            ->assertJsonPath('checks.cache', true);
    }

    public function test_respostas_de_api_trazem_cabecalhos_de_seguranca(): void
    {
        $this->getJson('/api/health')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
            ->assertHeader('Cross-Origin-Resource-Policy', 'same-site');
    }

    public function test_api_com_bearer_token_nao_pode_ser_cacheada(): void
    {
        $this->withToken('token-invalido')
            ->getJson('/api/health')
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertHeader('Pragma', 'no-cache');
    }

    public function test_corpo_acima_do_limite_e_rejeitado_antes_do_controller(): void
    {
        config()->set('app.debug', false);

        $this->call(
            'POST',
            '/api/platform/auth/login',
            server: ['CONTENT_TYPE' => 'application/json'],
            content: str_repeat('x', 1024 * 1024 + 1),
        )
            ->assertStatus(413)
            ->assertJsonPath('message', 'O corpo da requisição excede o limite permitido.');
    }

    public function test_api_sem_accept_json_ainda_responde_401_e_nunca_500(): void
    {
        $this->get('/api/platform/tenants')
            ->assertUnauthorized()
            ->assertJsonPath('message', 'Sua sessão expirou. Entre novamente.');
    }

    public function test_csp_do_spa_libera_so_o_google_maps_do_painel(): void
    {
        $csp = (string) $this->get('/up')->headers->get('Content-Security-Policy');

        $this->assertStringContainsString("script-src 'self' https://www.google.com https://www.gstatic.com https://maps.googleapis.com;", $csp);
        $this->assertStringContainsString("worker-src 'self' blob:", $csp);
        // O mapa busca as imagens por fetch em worker: connect-src cobre os domínios do Google.
        $this->assertStringContainsString("connect-src 'self' https://*.googleapis.com https://*.gstatic.com", $csp);
        // Nada de eval nem curinga de googleapis.com nos scripts (storage.googleapis.com serve arquivo de qualquer um).
        $this->assertStringNotContainsString('unsafe-eval', $csp);
        $this->assertMatchesRegularExpression('/script-src [^;]*maps\.googleapis\.com/', $csp);
        $this->assertDoesNotMatchRegularExpression('/script-src [^;]*\*\.googleapis\.com/', $csp);
    }
}
