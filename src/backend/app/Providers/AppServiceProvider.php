<?php

namespace App\Providers;

use App\Enums\PaymentMethod;
use App\Events\AppointmentCancelled;
use App\Events\AppointmentConfirmed;
use App\Events\AppointmentRescheduled;
use App\Events\MembershipPlanChanged;
use App\Events\MembershipStarted;
use App\Events\PaymentCreated;
use App\Events\PaymentPaid;
use App\Events\TenantProvisioned;
use App\Jobs\SendMembershipEmail;
use App\Listeners\ConfirmAppointment;
use App\Listeners\RebuildAppointmentReminders;
use App\Listeners\RecordTenantProvisioned;
use App\Listeners\SendAppointmentCancellationWhatsApp;
use App\Listeners\SendAppointmentConfirmationWhatsApp;
use App\Listeners\SendPaymentInstructions;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\ComandaPagaPeloSite;
use App\Support\PhoneVerification\PhoneVerificationManager;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use App\Support\Push\AvisosDeAgendamento;
use App\Support\Push\PushSender;
use App\Support\Push\WebPushSender;
use App\Support\RequestIp;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Queue\Events\JobExceptionOccurred;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Queue\Events\Looping;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Fonte única do tenant no contexto — precisa ser singleton para manter
        // o estado durante toda a requisição/job.
        $this->app->singleton(CurrentTenant::class);

        // Provider de verificação de telefone: resolvido em UM lugar, por
        // config('phone_verification.provider'). Quem injeta a interface recebe a
        // estratégia certa (Firebase/WhatsApp) sem condicional espalhado.
        $this->app->bind(
            PhoneVerificationProvider::class,
            fn ($app) => $app->make(PhoneVerificationManager::class)->provider(),
        );

        // Notificações do app (Web Push); os testes trocam por um envio falso.
        $this->app->bind(PushSender::class, fn () => new WebPushSender);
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
        // Pago com a comanda já aberta: os serviços do horário ficam quitados.
        // Closure (e não classe em app/Listeners) pelo mesmo motivo dos e-mails abaixo.
        Event::listen(PaymentPaid::class, function (PaymentPaid $e) {
            $tenant = Tenant::find($e->tenantId);
            if ($tenant) {
                app(CurrentTenant::class)->run($tenant, function () use ($e) {
                    if ($payment = Payment::find($e->paymentId)) {
                        ComandaPagaPeloSite::aoConfirmar($payment);
                    }
                });
            }
        });
        // PIX do horário pago: notificação do app ao profissional e ao cliente.
        // Cartão é cobrado na hora da reserva, que já avisou o profissional.
        Event::listen(PaymentPaid::class, function (PaymentPaid $e) {
            $tenant = Tenant::find($e->tenantId);
            if ($tenant) {
                app(CurrentTenant::class)->run($tenant, function () use ($e) {
                    $payment = Payment::find($e->paymentId);
                    $agendamento = $payment?->agendamento_id ? Agendamento::find($payment->agendamento_id) : null;
                    if ($agendamento && $payment->method === PaymentMethod::Pix
                        && ! in_array($agendamento->status, ['cancelado', 'concluido', 'noshow'], true)) {
                        AvisosDeAgendamento::pago($agendamento);
                    }
                });
            }
        });

        // Onboarding: observabilidade/efeitos após o tenant ser provisionado.
        Event::listen(TenantProvisioned::class, RecordTenantProvisioned::class);

        // Assinatura do cliente: e-mails de boas-vindas e de troca de plano
        // (evento → Job → fila; falha de e-mail nunca afeta a contratação).
        // Closures (e não classes em app/Listeners) de propósito: a descoberta
        // automática de eventos registraria uma classe de novo e o e-mail sairia
        // em dobro.
        Event::listen(MembershipStarted::class, fn (MembershipStarted $e) => SendMembershipEmail::dispatch(
            $e->tenantId, $e->assinaturaId, SendMembershipEmail::BOAS_VINDAS,
        ));
        Event::listen(MembershipPlanChanged::class, fn (MembershipPlanChanged $e) => SendMembershipEmail::dispatch(
            $e->tenantId, $e->assinaturaId, SendMembershipEmail::TROCA_PLANO, $e->planoAnteriorNome,
        ));

        // Workers permanecem conectados ao Redis, mas não devem manter uma
        // sessão PostgreSQL ociosa. Isso permite que o compute gratuito do Neon
        // volte a suspender logo depois de cada job processado.
        Queue::looping(fn (Looping $event) => $this->disconnectWorkerDatabase($event->connectionName));
        Queue::after(fn (JobProcessed $event) => $this->disconnectWorkerDatabase($event->connectionName));
        Queue::exceptionOccurred(fn (JobExceptionOccurred $event) => $this->disconnectWorkerDatabase($event->connectionName));

        $this->configurarRateLimiters();
    }

    private function disconnectWorkerDatabase(string $queueConnection): void
    {
        // A fila sync executa dentro da própria requisição/teste e ainda pode
        // precisar da mesma transação logo depois do listener.
        if ($queueConnection !== 'sync') {
            DB::disconnect();
        }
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
        // Login: duas dimensões impedem tanto brute force distribuído contra uma
        // conta quanto abuso concentrado vindo de um único IP. Identificadores e
        // tokens entram nas chaves somente depois de SHA-256 (sem PII no cache).
        RateLimiter::for('login', fn (Request $r) => [
            Limit::perMinute((int) config('security.rate_limits.login', 10))
                ->by('ip|'.RequestIp::trusted($r).'|'.$r->getHost()),
            Limit::perMinute((int) config('security.rate_limits.login_account', 5))
                ->by('account|'.$this->loginIdentifierHash($r).'|'.$r->getHost()),
        ]);

        RateLimiter::for('platform-login', fn (Request $r) => [
            Limit::perMinute((int) config('security.rate_limits.platform_login', 10))
                ->by('ip|'.RequestIp::trusted($r).'|'.$r->getHost()),
            Limit::perMinute((int) config('security.rate_limits.platform_login_account', 5))
                ->by('account|'.$this->loginIdentifierHash($r).'|'.$r->getHost()),
        ]);

        // Defesa geral contra abuso de endpoints que não possuem uma cota mais
        // restrita. Bearer tokens são hasheados; visitantes usam IP + host.
        RateLimiter::for('api-global', function (Request $r) {
            $token = $r->bearerToken();
            $actor = $token
                ? 'token|'.hash('sha256', $token)
                : 'ip|'.RequestIp::trusted($r);

            return Limit::perMinute((int) config('security.rate_limits.api', 300))
                ->by($actor.'|'.$r->getHost());
        });

        // OTP (WhatsApp): caro e sensível — janela curta.
        RateLimiter::for('otp', fn (Request $r) => Limit::perMinute((int) config('security.rate_limits.otp', 8))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // Consulta de disponibilidade: leitura, pode ser mais generosa.
        RateLimiter::for('availability', fn (Request $r) => Limit::perMinute((int) config('security.rate_limits.availability', 60))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // Criação de agendamento público.
        RateLimiter::for('booking', fn (Request $r) => Limit::perMinute((int) config('security.rate_limits.booking', 30))
            ->by(RequestIp::trusted($r).'|'.$r->getHost()));

        // Webhooks (Meta/Asaas): burst legítimo; limite alto por IP de origem.
        RateLimiter::for('webhook', fn (Request $r) => Limit::perMinute((int) config('security.rate_limits.webhook', 300))
            ->by(RequestIp::trusted($r)));
    }

    private function loginIdentifierHash(Request $request): string
    {
        $identifier = mb_strtolower(trim((string) $request->input(
            'email',
            $request->input('identificador', 'unknown')
        )));

        return hash('sha256', $identifier);
    }
}
