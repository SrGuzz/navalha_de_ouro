<?php

namespace App\Jobs;

use App\Enums\WhatsAppTemplate;
use App\Models\Agendamento;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Envia uma notificação de agendamento via WhatsApp. Carrega o tenant_id
 * EXPLICITAMENTE — o worker não tem Request/subdomínio, então o contexto é
 * restabelecido aqui antes de qualquer operação tenant-scoped.
 */
class SendAppointmentWhatsApp implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public function __construct(
        public string $tenantId,
        public string $agendamentoId,
        public WhatsAppTemplate $template,
    ) {}

    public function handle(): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($tenant) {
            $agendamento = Agendamento::find($this->agendamentoId); // escopado ao tenant
            if ($agendamento === null) {
                return;
            }

            WhatsAppManager::for($tenant)->sendAppointmentTemplate($this->template, $agendamento);
        });
    }
}
