<?php

namespace App\Support\WhatsApp;

use App\Enums\WhatsAppMessageStatus;
use App\Enums\WhatsAppMode;
use App\Enums\WhatsAppTemplate;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\WhatsApp\Contracts\WhatsAppProvider;
use App\Support\WhatsApp\Providers\MetaWhatsAppProvider;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;

/**
 * Ponto ÚNICO de decisão de conta/provider. O resto do sistema faz:
 *
 *   WhatsAppManager::for($tenant)->sendAppointmentTemplate($template, $agendamento);
 *
 * e nunca sabe se usa conta da plataforma ou do próprio tenant, nem qual provider.
 * Toda operação roda sob o contexto do tenant (isolamento) e é registrada.
 */
class WhatsAppManager
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    /** Notificação ligada a um agendamento (confirmação/lembrete/cancelamento). */
    public function sendAppointmentTemplate(WhatsAppTemplate $template, Agendamento $agendamento): ?WhatsAppMessage
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($template, $agendamento) {
            $cliente = $agendamento->cliente_id ? Cliente::find($agendamento->cliente_id) : null;
            $to = PhoneNumber::normalize($cliente?->telefone);
            if ($to === null) {
                return null; // sem destinatário: nada a enviar
            }

            // Idempotência de CONFIRMAÇÃO e CANCELAMENTO: cada um sai no máximo
            // uma vez por agendamento. A confirmação pode ser disparada duas vezes
            // (criação + pagamento PIX); o cancelamento, por PATCHs concorrentes
            // (duplo-clique/retry) que não são serializados. Sem esta guarda o
            // cliente recebe a mesma mensagem repetida. (Lembretes têm ciclo
            // próprio em appointment_reminders — podem repetir ao remarcar — e não
            // entram aqui.)
            if (in_array($template, [WhatsAppTemplate::AppointmentConfirmation, WhatsAppTemplate::AppointmentCancelled], true)
                && $this->jaEnviado($agendamento->id, $template)) {
                return null;
            }

            return $this->enviar($template, $to, $this->parametros($template, $agendamento, $cliente), $agendamento->id);
        });
    }

    /**
     * Já existe uma mensagem (não-falha) deste template para este agendamento?
     * Escopado ao tenant (WhatsAppMessage tem TenantScope).
     */
    private function jaEnviado(string $agendamentoId, WhatsAppTemplate $template): bool
    {
        return WhatsAppMessage::where('agendamento_id', $agendamentoId)
            ->where('template_name', $template->value)
            ->where('status', '!=', WhatsAppMessageStatus::Failed->value)
            ->exists();
    }

    /** OTP via conta central (verificação de telefone). */
    public function sendPhoneVerification(string $telefone, string $codigo): ?WhatsAppMessage
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($telefone, $codigo) {
            $to = PhoneNumber::normalize($telefone);
            if ($to === null) {
                return null;
            }

            return $this->enviar(WhatsAppTemplate::PhoneVerification, $to, [$codigo], null);
        });
    }

    /**
     * Instruções de pagamento (PIX) de um agendamento. Params determinísticos:
     * [barbearia, 1º nome, valor, serviço].
     */
    public function sendPaymentInstructions(Agendamento $agendamento, string $paymentId, string $valor, ?string $copiaecola = null): ?WhatsAppMessage
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($agendamento, $paymentId, $valor, $copiaecola) {
            $cliente = $agendamento->cliente_id ? Cliente::find($agendamento->cliente_id) : null;
            $to = PhoneNumber::normalize($cliente?->telefone);
            if ($to === null) {
                return null;
            }

            $primeiroNome = explode(' ', trim((string) ($cliente?->nome ?? '')))[0] ?: 'cliente';
            $params = [
                $this->tenant->nome,
                $primeiroNome,
                'R$ '.str_replace('.', ',', $valor),
                (string) $agendamento->servico_nome,
                // {{5}} = copia-e-cola do PIX — é o que torna a mensagem PAGÁVEL de
                // qualquer app de banco (o template aprovado na Meta precisa ter {{5}}).
                (string) ($copiaecola ?? ''),
            ];

            return $this->enviar(
                WhatsAppTemplate::PaymentInstructions,
                $to,
                $params,
                $agendamento->id,
                "payment_instructions:{$paymentId}",
            );
        });
    }

    /**
     * @param  array<int, string>  $params
     */
    private function enviar(
        WhatsAppTemplate $template,
        string $to,
        array $params,
        ?string $agendamentoId,
        ?string $deduplicationKey = null,
    ): WhatsAppMessage {
        $creds = $this->credenciais();
        $bloqueado = $creds !== null && $this->estourouLimiteDoPlano($creds, $template);

        $attributes = [
            'agendamento_id' => $agendamentoId,
            'provider' => $creds?->provider ?? config('whatsapp.default_provider'),
            'account_type' => $creds?->accountType ?? ($this->tenant->whatsapp_mode?->value ?? WhatsAppMode::Platform->value),
            'direction' => 'outbound',
            'template_name' => $template->value,
            'message_type' => 'template',
            'recipient' => $to,
            'status' => WhatsAppMessageStatus::Pending,
        ];
        if ($bloqueado) {
            // Registrada como falha definitiva (não consome cota, não é retentada).
            $attributes = array_merge($attributes, [
                'status' => WhatsAppMessageStatus::Failed,
                'error_code' => self::ERRO_LIMITE,
                'failed_at' => now(),
            ]);
        }

        if ($deduplicationKey !== null) {
            // A fila trabalha com entrega "pelo menos uma vez": o mesmo Job pode
            // reaparecer após retry/restart. A chave persistida faz só o processo
            // que criou a linha chamar a Meta; os demais reutilizam o resultado.
            $mensagem = WhatsAppMessage::firstOrCreate(
                [
                    'tenant_id' => $this->tenant->id,
                    'deduplication_key' => $deduplicationKey,
                ],
                $attributes,
            );

            if (! $mensagem->wasRecentlyCreated) {
                return $mensagem;
            }
        } else {
            $mensagem = WhatsAppMessage::create($attributes);
        }

        if ($bloqueado) {
            Log::warning('WhatsApp não enviado: limite mensal do plano atingido.', [
                'tenant_id' => $this->tenant->id,
                'template' => $template->value,
            ]);

            return $mensagem;
        }

        if ($creds === null) {
            $mensagem->update([
                'status' => WhatsAppMessageStatus::Failed,
                'error_code' => 'not_configured',
                'failed_at' => now(),
            ]);

            return $mensagem;
        }

        $resultado = $this->provider($creds->provider)->sendTemplate($creds, $to, $template->value, $params);

        $mensagem->update($resultado->success
            ? [
                'status' => WhatsAppMessageStatus::Sent,
                'provider_message_id' => $resultado->providerMessageId,
                'sent_at' => now(),
            ]
            : [
                'status' => WhatsAppMessageStatus::Failed,
                'error_code' => $resultado->errorCode,
                'failed_at' => now(),
            ]);

        return $mensagem;
    }

    public const ERRO_LIMITE = 'plan_limit_reached';

    /**
     * O limite mensal do plano vale para a CONTA CENTRAL (a plataforma paga a
     * Meta); número próprio da barbearia não é limitado. O código de
     * verificação de telefone nunca é bloqueado — travaria cadastro e login.
     */
    private function estourouLimiteDoPlano(WhatsAppCredentials $creds, WhatsAppTemplate $template): bool
    {
        if ($creds->accountType !== 'platform' || $template === WhatsAppTemplate::PhoneVerification) {
            return false;
        }

        return ! UsageLimitManager::for($this->tenant)->canCreate('whatsapp_messages');
    }

    /** Resolve a conta a usar: central (platform) ou própria (tenant). */
    private function credenciais(): ?WhatsAppCredentials
    {
        if ($this->tenant->whatsapp_mode === WhatsAppMode::Tenant) {
            /** @var WhatsAppAccount|null $conta */
            $conta = WhatsAppAccount::where('status', 'active')->first(); // escopado ao tenant
            if (! $conta || ! $conta->access_token || ! $conta->phone_number_id) {
                return $this->semConfiguracao('conta própria do tenant (whatsapp_accounts) ausente ou incompleta');
            }

            return new WhatsAppCredentials($conta->provider, 'tenant', $conta->phone_number_id, $conta->access_token, $conta->waba_id);
        }

        $cfg = config('whatsapp.platform');
        if (empty($cfg['phone_number_id']) || empty($cfg['access_token'])) {
            return $this->semConfiguracao('conta central da plataforma (META_WHATSAPP_PHONE_NUMBER_ID / META_WHATSAPP_ACCESS_TOKEN) ausente');
        }

        return new WhatsAppCredentials($cfg['provider'] ?? 'meta', 'platform', $cfg['phone_number_id'], $cfg['access_token'], $cfg['waba_id'] ?? null);
    }

    /**
     * Sem credenciais: em PRODUÇÃO falha explicitamente (erro operacional, sem
     * fallback silencioso); fora dela vira no-op e o envio fica registrado como
     * `not_configured`. A mensagem cita a variável faltante, nunca o segredo.
     */
    private function semConfiguracao(string $detalhe): ?WhatsAppCredentials
    {
        if (app()->environment('production')) {
            throw new WhatsAppNotConfiguredException("WhatsApp não configurado: {$detalhe}.");
        }

        return null;
    }

    /** Registro central de providers — único lugar que "conhece" cada provider. */
    private function provider(string $nome): WhatsAppProvider
    {
        return match ($nome) {
            'meta' => app(MetaWhatsAppProvider::class),
            default => throw new \InvalidArgumentException("Provider WhatsApp não suportado: {$nome}"),
        };
    }

    /**
     * @return array<int, string>
     */
    private function parametros(WhatsAppTemplate $template, Agendamento $agendamento, ?Cliente $cliente): array
    {
        $data = Carbon::parse($agendamento->data)->format('d/m');
        $hora = Expediente::formatarMinutos((int) $agendamento->inicio_min);
        $primeiroNome = explode(' ', trim((string) ($cliente?->nome ?? '')))[0] ?: 'cliente';

        // A barbearia é sempre identificada (importante na conta compartilhada).
        return [$this->tenant->nome, $primeiroNome, (string) $agendamento->servico_nome, $data, $hora];
    }
}
