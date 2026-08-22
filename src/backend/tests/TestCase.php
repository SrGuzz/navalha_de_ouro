<?php

namespace Tests;

use App\Enums\TenantStatus;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /** Tenant "atual" dos testes (criado quando o teste usa banco). */
    protected ?Tenant $tenant = null;

    protected function setUp(): void
    {
        parent::setUp();

        // Só quando o teste toca o banco (RefreshDatabase). Cria um tenant e o
        // define como contexto — o ResolveTenant respeita um contexto já setado,
        // então as requisições HTTP dos testes rodam sob este tenant.
        if (in_array(RefreshDatabase::class, class_uses_recursive($this), true)) {
            $this->tenant = $this->criarTenant(config('tenant.default_id'), 'navalhadeouro');
            app(CurrentTenant::class)->set($this->tenant);
        }
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    protected function criarTenant(string $id, string $subdomain, array $overrides = []): Tenant
    {
        return Tenant::create(array_merge([
            'id' => $id,
            'nome' => 'Tenant '.$subdomain,
            'subdomain' => $subdomain,
            'status' => TenantStatus::Active,
            'horarios' => Expediente::horariosPadrao(),
        ], $overrides));
    }

    /** Torna $tenant o contexto atual (para preparar dados de outro tenant). */
    protected function comoTenant(Tenant $tenant): void
    {
        app(CurrentTenant::class)->set($tenant);
    }
}
