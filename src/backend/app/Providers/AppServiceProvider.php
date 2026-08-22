<?php

namespace App\Providers;

use App\Events\AppointmentCancelled;
use App\Events\AppointmentConfirmed;
use App\Events\AppointmentRescheduled;
use App\Events\PaymentCreated;
use App\Events\PaymentPaid;
use App\Events\TenantProvisioned;
use App\Listeners\ConfirmAppointment;
use App\Listeners\RebuildAppointmentReminders;
use App\Listeners\RecordTenantProvisioned;
use App\Listeners\SendAppointmentCancellationWhatsApp;
use App\Listeners\SendAppointmentConfirmationWhatsApp;
use App\Listeners\SendPaymentInstructions;
use App\Support\CurrentTenant;
use App\Support\RequestIp;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Fonte única do tenant no contexto — precisa ser singleton para manter
        // o estado durante toda a requisição/job.
        $this->app->singleton(CurrentTenant::class);
    }

    public function boot(): void
    {
        // O SPA consome arrays crus (ex.: apiGet<Barbeiro[]>('/api/barbeiros')),
        // então removemos o envelope { "data": ... } padrão das API Resources.
        JsonResource::withoutWrapping();

        // Notificações de WhatsApp são desacopladas via eventos → Job → fila.
        Event::listen(AppointmentConfirmed::class, SendAppointmentConfirmationWhatsApp::class);
        Event::listen(AppointmentCancelled::class, SendAppointmentCancellationWhatsApp::class);

        // Reagendamento: reconstrói os lembretes (síncrono — roda na transação
        // do Controller para manter agendamento e lembretes consistentes).
        Event::listen(AppointmentRescheduled::class, RebuildAppointmentReminders::class);

        // Pagamentos: cobrança criada → instruções; pago → confirma agendamento.
        // Payment e WhatsApp seguem desacoplados (nada de chamar a Meta direto).
        Event::listen(PaymentCreated::class, SendPaymentInstructions::class);
        Event::listen(PaymentPaid::class, ConfirmAppointment::class);

        // Onboarding: observabilidade/efeitos após o tenant ser provisionado.
        Event::listen(TenantProvisioned::class, RecordTenantProvisioned::class);

        $this->configurarRateLimiters();
    }

    /**
     * Limites por FAMÍLIA de endpoint — cada um com sua janela, nunca um número
     * arbitrário único. A chave inclui o tenant (Host) para que um tenant
     * barulhento não consuma a cota de outro. Ajustáveis por env.
     *
     * IP da chave = RequestIp::trusted() (último X-Forwarded-For, certificado
     * pelo Koyeb) e NÃO request()->ip() — que, com TRUSTED_PROXIES=*, é o
     * primeiro segmento e o cliente consegue forjar, o que permitiria driblar o
     * limite rotacionando o header. Ver docs/koyeb-hml.md.
     */
    private function configurarRateLimiters(): void
    {
        // Login: protege contra brute force. Por IP confiável + host do tenant.
        RateLimiter::for('login', fn (Request $r) => Limit::perMinute((int) env('RATE_LIMIT_LOGIN', 10))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // OTP (WhatsApp): caro e sensível — janela curta.
        RateLimiter::for('otp', fn (Request $r) => Limit::perMinute((int) env('RATE_LIMIT_OTP', 8))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // Consulta de disponibilidade: leitura, pode ser mais generosa.
        RateLimiter::for('availability', fn (Request $r) => Limit::perMinute((int) env('RATE_LIMIT_AVAILABILITY', 60))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // Criação de agendamento público.
        RateLimiter::for('booking', fn (Request $r) => Limit::perMinute((int) env('RATE_LIMIT_BOOKING', 30))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // Webhooks (Meta/Asaas): burst legítimo; limite alto por IP de origem.
        RateLimiter::for('webhook', fn (Request $r) => Limit::perMinute((int) env('RATE_LIMIT_WEBHOOK', 300))
            ->by(RequestIp::trusted($r)));
    }
}
