<?php

namespace App\Http\Controllers\Api;

use App\Enums\WhatsAppMessageStatus;
use App\Enums\WhatsAppMode;
use App\Http\Controllers\Controller;
use App\Models\PaymentAccount;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipManager;
use App\Support\Payments\AsaasAccountConnector;
use App\Support\Payments\AsaasConnectionException;
use App\Support\Payments\PaymentCredentials;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\ProtecaoFaltas;
use App\Support\Tenant\TenantAudit;
use App\Support\WhatsApp\WhatsAppStatus;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Configurações do tenant que NÃO são o perfil/horário da barbearia (esses ficam
 * em BarbeariaController): regras de agendamento, fidelidade, pagamento online e
 * WhatsApp.
 * O backend é a autoridade — o frontend nunca liga pagamento sem conta válida
 * nem troca o modo de WhatsApp sem feature + conta ativa.
 */
class TenantSettingsController extends Controller
{
    // -- Agendamento ---------------------------------------------------------

    public function agendamento()
    {
        return response()->json($this->payloadAgendamento($this->tenant()));
    }

    public function atualizarAgendamento(Request $request)
    {
        $data = $request->validate([
            'minAdvanceMinutes' => ['sometimes', 'integer', 'min:0', 'max:20160'],
            'maxAdvanceDays' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'slotMinutes' => ['sometimes', 'integer', 'min:5', 'max:240'],
            'allowCancellation' => ['sometimes', 'boolean'],
            'cancellationLimitHours' => ['sometimes', 'integer', 'min:0', 'max:168'],
            'allowReschedule' => ['sometimes', 'boolean'],
            'allowNoPreference' => ['sometimes', 'boolean'],
            'requireVerifiedPhone' => ['sometimes', 'boolean'],
        ]);

        $tenant = $this->tenant();
        $tenant->update(array_filter([
            'min_advance_minutes' => $data['minAdvanceMinutes'] ?? null,
            'max_advance_days' => $data['maxAdvanceDays'] ?? null,
            'slot_minutes' => $data['slotMinutes'] ?? null,
            'allow_cancellation' => array_key_exists('allowCancellation', $data) ? $data['allowCancellation'] : null,
            'cancellation_limit_hours' => $data['cancellationLimitHours'] ?? null,
            'allow_reschedule' => array_key_exists('allowReschedule', $data) ? $data['allowReschedule'] : null,
            'allow_no_preference' => array_key_exists('allowNoPreference', $data) ? $data['allowNoPreference'] : null,
            'require_verified_phone' => array_key_exists('requireVerifiedPhone', $data) ? $data['requireVerifiedPhone'] : null,
        ], fn ($v) => $v !== null));

        TenantAudit::log('appointment_settings_changed', 'tenant', $tenant->id, array_keys($data));

        return response()->json($this->payloadAgendamento($tenant->fresh()));
    }

    // -- Proteção contra faltas ---------------------------------------------

    public function protecao()
    {
        return response()->json(ProtecaoFaltas::for($this->tenant())->payload());
    }

    public function atualizarProtecao(Request $request)
    {
        $data = $request->validate([
            'sinalObrigatorio' => ['sometimes', Rule::in(ProtecaoFaltas::SINAL)],
            'faltasParaSinal' => ['sometimes', 'integer', 'min:1', 'max:10'],
            'faltasParaBloqueio' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:20'],
            'cancelamentoTardio' => ['sometimes', Rule::in(ProtecaoFaltas::CANCELAMENTO_TARDIO)],
        ], [
            'faltasParaSinal.*' => 'Use de 1 a 10 faltas.',
            'faltasParaBloqueio.*' => 'Use de 1 a 20 faltas, ou desligue o bloqueio automático.',
        ]);

        $tenant = $this->tenant();
        // Sinal só existe com pagamento online: sem ele o cliente não teria como pagar.
        if (($data['sinalObrigatorio'] ?? 'nao') !== 'nao' && ! $tenant->pagamentoOnlineAtivo()) {
            throw ValidationException::withMessages([
                'sinalObrigatorio' => 'Ligue o pagamento online (Configurações › Integrações) para exigir sinal.',
            ]);
        }

        $tenant->update(array_filter([
            'sinal_obrigatorio' => $data['sinalObrigatorio'] ?? null,
            'faltas_para_sinal' => $data['faltasParaSinal'] ?? null,
            'cancelamento_tardio' => $data['cancelamentoTardio'] ?? null,
        ], fn ($v) => $v !== null));
        if (array_key_exists('faltasParaBloqueio', $data)) {
            $tenant->update(['faltas_para_bloqueio' => $data['faltasParaBloqueio']]);
        }

        TenantAudit::log('noshow_settings_changed', 'tenant', $tenant->id, array_keys($data));

        return response()->json(ProtecaoFaltas::for($tenant->fresh())->payload());
    }

    // -- Aparência do site ---------------------------------------------------

    public function aparencia()
    {
        return response()->json($this->payloadAparencia($this->tenant()));
    }

    /**
     * Tema e cor de destaque do site. Recurso do plano Pro (`custom_branding`).
     * A cor é livre: o site ajusta os tons sozinho para nada ficar ilegível.
     */
    public function atualizarAparencia(Request $request)
    {
        $data = $request->validate([
            'tema' => ['sometimes', Rule::in(Tenant::TEMAS_SITE)],
            'corDestaque' => ['sometimes', 'nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
        ], [
            'tema.in' => 'Escolha entre escuro, claro ou automático.',
            'corDestaque.regex' => 'Informe a cor no formato #RRGGBB.',
        ]);

        $tenant = $this->tenant();
        if (! $tenant->hasFeature('custom_branding')) {
            throw ValidationException::withMessages([
                'tema' => 'Personalizar as cores e o tema do site é um recurso do plano Pro. Altere o plano em Faturas para liberar.',
            ]);
        }

        if (array_key_exists('tema', $data)) {
            $tenant->tema_site = $data['tema'];
        }
        if (array_key_exists('corDestaque', $data)) {
            $tenant->cor_destaque = $data['corDestaque'] !== null ? strtolower($data['corDestaque']) : null;
        }
        $tenant->save();

        TenantAudit::log('site_appearance_changed', 'tenant', $tenant->id, [
            'tema' => $tenant->tema_site,
            'corDestaque' => $tenant->cor_destaque,
        ]);

        return response()->json($this->payloadAparencia($tenant->fresh()));
    }

    // -- Fidelidade ----------------------------------------------------------

    public function fidelidade()
    {
        return response()->json($this->payloadFidelidade($this->tenant()));
    }

    /**
     * Liga/desliga o cartão de selos e define quantos selos completam o cartão.
     * Desligar não apaga os selos acumulados: se o programa voltar, cada
     * cliente continua de onde parou.
     */
    public function atualizarFidelidade(Request $request)
    {
        $data = $request->validate([
            'ativa' => ['sometimes', 'boolean'],
            'meta' => ['sometimes', 'integer', 'min:3', 'max:30'],
        ], [
            'meta.min' => 'O cartão precisa de pelo menos 3 selos.',
            'meta.max' => 'O cartão pode ter no máximo 30 selos.',
        ]);

        $tenant = $this->tenant();
        $tenant->update(array_filter([
            'fidelidade_ativa' => array_key_exists('ativa', $data) ? $data['ativa'] : null,
            'fidelidade_meta' => $data['meta'] ?? null,
        ], fn ($v) => $v !== null));

        TenantAudit::log('loyalty_settings_changed', 'tenant', $tenant->id, $data);

        return response()->json($this->payloadFidelidade($tenant->fresh()));
    }

    // -- Pagamento -----------------------------------------------------------

    public function pagamento()
    {
        return response()->json($this->payloadPagamento($this->tenant()));
    }

    public function atualizarPagamento(Request $request)
    {
        $data = $request->validate([
            'onlinePaymentEnabled' => ['sometimes', 'boolean'],
            'requireDeposit' => ['sometimes', 'boolean'],
            'depositType' => ['sometimes', 'in:fixed,percent'],
            'depositValue' => ['sometimes', 'numeric', 'min:0'],
            'autoConfirmAfterPayment' => ['sometimes', 'boolean'],
            'paymentExpirationMinutes' => ['sometimes', 'integer', 'min:5', 'max:1440'],
            'membershipPlanChangePolicy' => ['sometimes', 'in:preserve_existing,update_existing'],
        ]);

        $tenant = $this->tenant();

        // Ligar pagamento online exige um plano SaaS que inclua o recurso.
        if (($data['onlinePaymentEnabled'] ?? false) === true && ! $tenant->hasFeature('online_payments')) {
            throw ValidationException::withMessages([
                'onlinePaymentEnabled' => 'Pagamentos online não estão incluídos no plano da sua barbearia. Altere o plano para habilitar.',
            ]);
        }

        // Só é possível LIGAR pagamento online com uma conta de recebimento ativa.
        // Sem isso, o cliente veria "pague agora" sem destino do dinheiro.
        if (($data['onlinePaymentEnabled'] ?? false) === true && ! $this->temContaPagamentoAtiva()) {
            throw ValidationException::withMessages([
                'onlinePaymentEnabled' => 'Conecte uma conta de recebimento ativa antes de habilitar pagamento online.',
            ]);
        }

        $tenant->update(array_filter([
            'online_payment_enabled' => array_key_exists('onlinePaymentEnabled', $data) ? $data['onlinePaymentEnabled'] : null,
            'require_deposit' => array_key_exists('requireDeposit', $data) ? $data['requireDeposit'] : null,
            'deposit_type' => $data['depositType'] ?? null,
            'deposit_value' => $data['depositValue'] ?? null,
            'auto_confirm_after_payment' => array_key_exists('autoConfirmAfterPayment', $data) ? $data['autoConfirmAfterPayment'] : null,
            'payment_expiration_minutes' => $data['paymentExpirationMinutes'] ?? null,
            'membership_plan_change_policy' => $data['membershipPlanChangePolicy'] ?? null,
        ], fn ($v) => $v !== null));

        TenantAudit::log('payment_settings_changed', 'tenant', $tenant->id, array_keys($data));

        return response()->json($this->payloadPagamento($tenant->fresh()));
    }

    /**
     * O dono conecta (ou troca) a própria conta Asaas colando a chave de API.
     * A chave é validada no Asaas e o webhook da barbearia é cadastrado antes
     * de qualquer gravação; a chave nunca volta na resposta.
     */
    public function conectarConta(Request $request, AsaasAccountConnector $connector)
    {
        $data = $request->validate([
            'apiKey' => ['required', 'string', 'min:20', 'max:300'],
        ], [
            'apiKey.required' => 'Cole a chave de API da sua conta Asaas.',
            'apiKey.min' => 'Esta chave está incompleta. Copie a chave inteira no Asaas.',
            'apiKey.max' => 'Esta não parece uma chave de API do Asaas.',
        ]);

        $tenant = $this->tenant();
        if (! $tenant->hasFeature('online_payments')) {
            throw ValidationException::withMessages([
                'apiKey' => 'Pagamentos online não estão incluídos no plano da sua barbearia. Altere o plano para habilitar.',
            ]);
        }

        try {
            $connector->conectar($tenant, $data['apiKey'], $request->user());
        } catch (AsaasConnectionException $e) {
            throw ValidationException::withMessages(['apiKey' => $e->getMessage()]);
        }

        return response()->json($this->payloadPagamento($tenant->fresh()));
    }

    /** Formas aceitas na conta conectada (PIX / cartão). */
    public function atualizarConta(Request $request, AsaasAccountConnector $connector)
    {
        $data = $request->validate([
            'pix' => ['sometimes', 'boolean'],
            'cartao' => ['sometimes', 'boolean'],
        ]);

        $tenant = $this->tenant();
        $conta = PaymentAccount::where('status', 'active')->first();
        if (! $conta) {
            throw ValidationException::withMessages(['conta' => 'Conecte sua conta Asaas primeiro.']);
        }

        try {
            $connector->atualizarMetodos($tenant, $conta, $data);
        } catch (AsaasConnectionException $e) {
            throw ValidationException::withMessages([array_key_exists('pix', $data) ? 'pix' : 'cartao' => $e->getMessage()]);
        }

        return response()->json($this->payloadPagamento($tenant->fresh()));
    }

    // -- WhatsApp ------------------------------------------------------------

    public function whatsapp()
    {
        return response()->json($this->payloadWhatsapp($this->tenant()));
    }

    public function atualizarWhatsapp(Request $request)
    {
        $data = $request->validate([
            'mode' => ['required', 'in:platform,tenant'],
        ]);

        $tenant = $this->tenant();
        $novoModo = WhatsAppMode::from($data['mode']);

        // platform → tenant exige o recurso no plano (custom_whatsapp) E uma conta
        // WhatsApp própria ativa. Voltar para platform é sempre permitido.
        if ($novoModo === WhatsAppMode::Tenant) {
            if (! $tenant->hasFeature('custom_whatsapp')) {
                throw ValidationException::withMessages([
                    'mode' => 'Seu plano não inclui WhatsApp próprio.',
                ]);
            }
            if (! $this->temContaWhatsappAtiva()) {
                throw ValidationException::withMessages([
                    'mode' => 'Conecte uma conta WhatsApp ativa antes de usar número próprio.',
                ]);
            }
        }

        if ($tenant->whatsapp_mode !== $novoModo) {
            $anterior = $tenant->whatsapp_mode?->value;
            $tenant->update(['whatsapp_mode' => $novoModo]);
            TenantAudit::log('whatsapp_mode_changed', 'tenant', $tenant->id, [
                'from' => $anterior,
                'to' => $novoModo->value,
            ]);
        }

        return response()->json($this->payloadWhatsapp($tenant->fresh()));
    }

    // -- Helpers -------------------------------------------------------------

    private function tenant(): Tenant
    {
        return app(CurrentTenant::class)->getOrFail();
    }

    private function temContaPagamentoAtiva(): bool
    {
        return PaymentAccount::where('status', 'active')->exists();
    }

    private function temContaWhatsappAtiva(): bool
    {
        return WhatsAppAccount::where('status', 'active')->exists();
    }

    /**
     * @return array<string, mixed>
     */
    private function payloadAgendamento(Tenant $tenant): array
    {
        return [
            'minAdvanceMinutes' => (int) $tenant->min_advance_minutes,
            'maxAdvanceDays' => (int) $tenant->max_advance_days,
            'slotMinutes' => (int) ($tenant->slot_minutes ?: 30),
            'allowCancellation' => (bool) $tenant->allow_cancellation,
            'cancellationLimitHours' => (int) $tenant->cancellation_limit_hours,
            'allowReschedule' => (bool) $tenant->allow_reschedule,
            'allowNoPreference' => (bool) $tenant->allow_no_preference,
            'requireVerifiedPhone' => (bool) $tenant->require_verified_phone,
        ];
    }

    /**
     * Escolha salva (mesmo sem o recurso no plano, para não perder a escolha) e
     * se o plano permite usá-la; o site usa Tenant::aparenciaDoSite().
     *
     * @return array<string, mixed>
     */
    private function payloadAparencia(Tenant $tenant): array
    {
        return [
            'tema' => in_array($tenant->tema_site, Tenant::TEMAS_SITE, true) ? $tenant->tema_site : 'escuro',
            'corDestaque' => $tenant->cor_destaque ?: null,
            'permitido' => $tenant->hasFeature('custom_branding'),
        ];
    }

    /**
     * @return array{ativa: bool, meta: int}
     */
    private function payloadFidelidade(Tenant $tenant): array
    {
        return $tenant->fidelidade();
    }

    /**
     * @return array<string, mixed>
     */
    private function payloadPagamento(Tenant $tenant): array
    {
        $conta = PaymentAccount::where('status', 'active')->first();

        return [
            'onlinePaymentEnabled' => (bool) $tenant->online_payment_enabled,
            // O plano SaaS inclui pagamento online? (sem ele, a cobrança não vale)
            'onlinePaymentAllowedByPlan' => $tenant->hasFeature('online_payments'),
            'requireDeposit' => (bool) $tenant->require_deposit,
            'depositType' => $tenant->deposit_type?->value,
            'depositValue' => (string) ($tenant->deposit_value ?? '0'),
            'autoConfirmAfterPayment' => (bool) $tenant->auto_confirm_after_payment,
            'paymentExpirationMinutes' => (int) ($tenant->payment_expiration_minutes ?: 30),
            // Estado da conta de recebimento — sem NENHUM segredo.
            'hasActiveAccount' => $conta !== null,
            // Ambiente do Asaas desta instalação (sandbox em homologação): diz ao
            // dono de qual conta tirar a chave.
            'asaasEnvironment' => PaymentCredentials::ambienteAsaas(),
            'account' => $conta ? [
                'provider' => $conta->provider,
                'name' => $conta->account_name,
                'email' => $conta->account_email,
                'environment' => $conta->environment,
                'pix' => (bool) $conta->pix_enabled,
                'cartao' => (bool) $conta->credit_card_enabled,
                // Aviso automático de pagamento cadastrado na conta da barbearia.
                'webhook' => filled($conta->webhook_id),
                'connectedAt' => $conta->connected_at?->toIso8601String(),
            ] : null,
            'membershipPlanChangePolicy' => $tenant->membership_plan_change_policy ?: 'preserve_existing',
            // Venda de planos de assinatura pelo app (a mesma regra que esconde os
            // planos do cliente) e o motivo, para o aviso na tela de Assinaturas.
            'planSales' => [
                'open' => ($motivo = MembershipManager::motivoVendaFechada($tenant)) === null,
                'reason' => $motivo,
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function payloadWhatsapp(Tenant $tenant): array
    {
        $conta = WhatsAppAccount::first();
        $usoMensagens = UsageLimitManager::for($tenant)->usage('whatsapp_messages');
        $modo = $tenant->whatsapp_mode ?? WhatsAppMode::Platform;

        $configurado = WhatsAppStatus::configurado($tenant);

        return [
            'mode' => $modo->value,
            // Envio ativo de fato (sem expor credenciais) — o selo da tela usa isto.
            'configured' => $configurado,
            'canUseCustom' => $tenant->hasFeature('custom_whatsapp'),
            // Conta própria: só metadados públicos (jamais o access_token).
            'account' => $conta ? [
                'status' => $conta->status,
                'phoneNumber' => $conta->phone_number,
                'displayName' => $conta->display_name,
            ] : null,
            'usage' => $usoMensagens,
            'recentErrors' => WhatsAppMessage::where('status', WhatsAppMessageStatus::Failed->value)
                ->where('created_at', '>=', now()->subDays(7))
                ->count(),
        ];
    }
}
