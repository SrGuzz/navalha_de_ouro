<?php

namespace App\Jobs;

use App\Mail\TenantReadyMail;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use App\Support\TenantUrlGenerator;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Mail;

class SendTenantReadyEmail implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [30, 120];

    public function __construct(public string $tenantId) {}

    /** @return list<WithoutOverlapping> */
    public function middleware(): array
    {
        return [(new WithoutOverlapping('tenant-ready-email:'.$this->tenantId))->expireAfter(300)];
    }

    public function handle(): void
    {
        $tenant = Tenant::find($this->tenantId);
        $provisioning = TenantDomainProvisioning::where('tenant_id', $this->tenantId)->first();
        if ($tenant === null || $provisioning === null || $provisioning->notification_sent_at !== null) {
            return;
        }

        $owner = User::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $tenant->id)
            ->whereHas('roles', fn ($query) => $query->where('name', 'dono'))
            ->oldest('id')
            ->first();

        if ($owner === null || blank($owner->email)) {
            return;
        }

        if ($tenant->onboarding_completed_at === null) {
            // Dono criado pela plataforma: ainda não tem senha. O convite leva à
            // tela de definir a senha, já no endereço pronto da barbearia.
            app(PasswordResetService::class)->enviarConvite($tenant, $owner, dono: true);
        } else {
            $loginUrl = app(TenantUrlGenerator::class)->frontend($tenant, '/admin/login');
            Mail::to($owner->email)->send(new TenantReadyMail([
                'nome' => $owner->name,
                'barbearia' => $tenant->nome,
                'email' => $owner->email,
                'loginUrl' => $loginUrl,
            ]));
        }

        $provisioning->forceFill(['notification_sent_at' => now()])->save();
    }
}
