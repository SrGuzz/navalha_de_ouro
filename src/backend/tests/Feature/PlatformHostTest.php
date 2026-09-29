<?php

namespace Tests\Feature;

use Tests\TestCase;

class PlatformHostTest extends TestCase
{
    public function test_platform_api_is_exclusive_to_app_subdomain_in_production(): void
    {
        $originalEnvironment = $this->app->environment();
        $this->app['env'] = 'production';
        config()->set('tenant.platform_host', 'app.awcode.com.br');

        try {
            $this->postJson('https://navalha.awcode.com.br/api/platform/auth/login')
                ->assertNotFound();

            // O host correto chega ao controller e recebe apenas a validação do
            // formulário vazio, provando que não foi bloqueado pelo host gate.
            $this->postJson('https://app.awcode.com.br/api/platform/auth/login')
                ->assertUnprocessable();
        } finally {
            $this->app['env'] = $originalEnvironment;
        }
    }
}
