<?php

namespace App\Support\DomainProvisioning;

use App\Mail\TenantProvisioningStartedMail;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\User;
use App\Support\TenantUrlGenerator;
use Illuminate\Support\Facades\Mail;

/**
 * Link público de acompanhamento da ativação. O token só existe em claro no
 * momento da criação (o banco guarda o hash), então o e-mail sai nesse instante.
 */
class ProvisioningTracking
{
    public function __construct(private readonly TenantUrlGenerator $urls) {}

    public function url(string $token): string
    {
        return $this->urls->corporate('/cadastro/processando', ['token' => $token]);
    }

    /** Enfileira o e-mail com o link para o dono (se houver dono com e-mail). */
    public function enviarParaDono(Tenant $tenant, string $token): void
    {
        $owner = User::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $tenant->id)
            ->whereHas('roles', fn ($query) => $query->where('name', 'dono'))
            ->oldest('id')
            ->first();

        if ($owner === null || blank($owner->email)) {
            return;
        }

        Mail::to($owner->email)->queue(new TenantProvisioningStartedMail([
            'nome' => $owner->name,
            'barbearia' => $tenant->nome,
            'dominio' => $tenant->subdomain.'.'.config('tenant.domain'),
            'acompanhamentoUrl' => $this->url($token),
        ]));
    }
}
