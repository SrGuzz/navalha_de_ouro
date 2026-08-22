<?php

namespace App\Support;

use App\Models\Tenant;

/**
 * Fonte ÚNICA do tenant no contexto atual. Funciona em qualquer execução —
 * HTTP (via ResolveTenant), Jobs, Commands, Scheduler e testes — porque não
 * depende do Request: basta chamar `set()`.
 *
 * Registrada como singleton (ver AppServiceProvider); resolva sempre via
 * container: `app(CurrentTenant::class)`.
 */
class CurrentTenant
{
    private ?Tenant $tenant = null;

    public function set(Tenant $tenant): void
    {
        $this->tenant = $tenant;
    }

    public function get(): ?Tenant
    {
        return $this->tenant;
    }

    /** Id do tenant atual, ou null se não houver contexto. */
    public function id(): ?string
    {
        return $this->tenant?->id;
    }

    /** Há um tenant no contexto? */
    public function check(): bool
    {
        return $this->tenant !== null;
    }

    /** Tenant atual ou falha explícita (nunca assume um default). */
    public function getOrFail(): Tenant
    {
        if ($this->tenant === null) {
            throw new TenantContextMissingException;
        }

        return $this->tenant;
    }

    /** Fuso do tenant atual; cai no default global se não houver contexto. */
    public function timezone(): string
    {
        return $this->tenant?->timezone ?: config('tenant.timezone');
    }

    public function forget(): void
    {
        $this->tenant = null;
    }

    /**
     * Executa um callback sob um tenant específico e restaura o anterior ao fim.
     * Útil para Jobs/Commands/Super Admin operando em nome de um tenant.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public function run(Tenant $tenant, callable $callback)
    {
        $anterior = $this->tenant;
        $this->tenant = $tenant;

        try {
            return $callback();
        } finally {
            $this->tenant = $anterior;
        }
    }
}
