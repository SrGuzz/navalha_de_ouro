<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Cobre o comportamento do login Google SEM credenciais configuradas (estado
 * padrão do repo). O fluxo completo com o Google real depende de credenciais e
 * de rede externa, então não é exercitado aqui.
 */
class GoogleAuthTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('services.google.client_id', null);
        config()->set('services.google.client_secret', null);
        config()->set('app.frontend_url', 'http://localhost:5173');
    }

    public function test_status_desativado_sem_credenciais(): void
    {
        $this->getJson('/api/auth/google/status')
            ->assertOk()
            ->assertJson(['ativo' => false]);
    }

    public function test_redirect_sem_credenciais_volta_ao_front_com_erro(): void
    {
        $this->get('/api/auth/google/redirect')
            ->assertRedirect('http://localhost:5173/login?erro=google_indisponivel');
    }

    public function test_callback_sem_code_volta_ao_front_com_erro(): void
    {
        $this->get('/api/auth/google/callback')
            ->assertRedirect('http://localhost:5173/login?erro=google');
    }

    public function test_status_ativo_quando_ha_credenciais(): void
    {
        config()->set('services.google.client_id', 'fake-client-id');

        $this->getJson('/api/auth/google/status')
            ->assertOk()
            ->assertJson(['ativo' => true]);
    }
}
