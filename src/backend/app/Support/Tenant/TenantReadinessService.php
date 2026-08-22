<?php

namespace App\Support\Tenant;

use App\Enums\WhatsAppMode;
use App\Models\Barbeiro;
use App\Models\PaymentAccount;
use App\Models\Servico;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Support\CurrentTenant;
use App\Support\Expediente;

/**
 * Fonte ÚNICA do "quão pronto está o tenant". Deriva tudo dos DADOS (não de flags
 * salvas pelo frontend) e alimenta o checklist de primeiros passos. Distingue o
 * obrigatório para receber agendamento (serviço + barbeiro + horário) do
 * opcional (WhatsApp próprio, pagamento online).
 */
class TenantReadinessService
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    /**
     * @return array<string, bool>
     */
    public function checks(): array
    {
        return app(CurrentTenant::class)->run($this->tenant, function () {
            $hasService = Servico::where('ativo', true)->exists();
            $hasBarber = Barbeiro::where('ativo', true)->exists();
            $schedule = $this->temHorario();

            // Obrigatórios para receber agendamento.
            $bookingReady = $hasService && $hasBarber && $schedule;

            return [
                'profile_configured' => filled($this->tenant->nome) && filled($this->tenant->whatsapp),
                'has_active_service' => $hasService,
                'has_active_barber' => $hasBarber,
                'schedule_configured' => $schedule,
                // Opcionais — não bloqueiam o booking.
                'whatsapp_ready' => $this->whatsappPronto(),
                'payment_ready' => $this->pagamentoPronto(),
                'booking_ready' => $bookingReady,
            ];
        });
    }

    public function isBookingReady(): bool
    {
        return $this->checks()['booking_ready'];
    }

    private function temHorario(): bool
    {
        $horarios = $this->tenant->horarios ?: Expediente::horariosPadrao();

        foreach ($horarios as $dia) {
            if (is_array($dia) && ($dia['aberto'] ?? false)) {
                return true;
            }
        }

        return false;
    }

    /** WhatsApp central (platform) está sempre pronto; próprio exige conta ativa. */
    private function whatsappPronto(): bool
    {
        if ($this->tenant->whatsapp_mode !== WhatsAppMode::Tenant) {
            return true;
        }

        return WhatsAppAccount::where('status', 'active')->exists();
    }

    /** Sem pagamento online exigido → pronto; com, exige conta de recebimento ativa. */
    private function pagamentoPronto(): bool
    {
        if (! $this->tenant->online_payment_enabled) {
            return true;
        }

        return PaymentAccount::where('status', 'active')->exists();
    }
}
