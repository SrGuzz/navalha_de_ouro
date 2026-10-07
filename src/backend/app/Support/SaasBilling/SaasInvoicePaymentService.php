<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Models\SaasInvoice;
use App\Models\SaasInvoiceEvent;
use App\Models\Tenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * Pagamento de UMA fatura SaaS em aberto por PIX, boleto ou cartão, qualquer que
 * tenha sido a forma da emissão — sempre na MESMA cobrança do Asaas (sem segunda
 * dívida): quando a forma disponível não aceita o meio escolhido, troca o
 * billingType da cobrança (PUT /payments/{id}), preservando valor, vencimento e
 * período. Não mexe na preferência da assinatura nem nas próximas mensalidades.
 *
 * Garantias:
 *  - lock por fatura (clique duplo/concorrência → 409);
 *  - toda operação começa consultando a cobrança no provider (resultado incerto
 *    anterior é resolvido antes de decidir);
 *  - tentativa de cartão em processamento/incerta bloqueia novas operações até
 *    o provider responder (ou a janela de verificação acabar sem pagamento);
 *  - cartão recusado restaura a forma anterior (a opção antiga não se perde);
 *  - só o provider confirma pagamento e a forma efetivamente usada.
 */
class SaasInvoicePaymentService
{
    /** Tempo em que uma tentativa incerta no cartão segura novas operações. */
    public const VERIFICACAO_MINUTOS = 10;

    public function __construct(private readonly SaasBillingManager $manager) {}

    /**
     * @param  array{card?: array<string, string>|null, useSavedCard?: bool, consent?: bool}  $opcoes
     * @param  array{type: string, id: ?string}  $ator
     * @return array{state: string, message: string, instructions?: array<string, mixed>}
     */
    public function escolher(Tenant $tenant, SaasInvoice $invoice, SaasBillingType $meio, array $opcoes, array $ator): array
    {
        if ($meio === SaasBillingType::CreditCard && $ator['type'] !== 'tenant_owner') {
            throw new SaasBillingActionException('Pagamento no cartão só pode ser feito pelo dono da barbearia.', 403);
        }

        $lock = Cache::lock('saas-invoice-pay:'.$invoice->id, 120);
        if (! $lock->get()) {
            throw new SaasBillingActionException('Já existe uma operação em andamento nesta fatura. Aguarde um instante.', 409);
        }

        try {
            $invoice->refresh();
            $this->exigirAberta($invoice);
            $provider = $this->manager->providerAtivo();

            // Tentativa anterior no cartão ainda sem resposta definitiva: nada novo.
            if ($this->cartaoEmVerificacao($invoice)) {
                $consulta = $provider->getPayment((string) $invoice->provider_payment_id);
                if ($consulta->success) {
                    $this->aplicarConsulta($invoice, $consulta);
                    $invoice->refresh();
                }
                if ($invoice->status === SaasInvoiceStatus::Paid) {
                    return $this->resultado('paid');
                }
                if ($this->cartaoEmVerificacao($invoice, $consulta->success ? $consulta->status : null)) {
                    return $this->resultado('verifying');
                }
                $invoice->update(['card_charge_state' => null, 'card_charge_error' => null]);
            }

            // Estado real da cobrança agora (resolve trocas anteriores incertas).
            $consulta = $provider->getPayment((string) $invoice->provider_payment_id);
            if (! $consulta->success) {
                throw new SaasBillingActionException('Não foi possível consultar a fatura no provedor agora. Tente novamente em instantes.', 503);
            }
            $this->aplicarConsulta($invoice, $consulta);
            $invoice->refresh();
            $this->exigirAberta($invoice);

            // Cartão: valida autorização e dados ANTES de mexer na cobrança.
            [$meioCartao, $cartao] = $meio === SaasBillingType::CreditCard ? $this->meioDoCartao($tenant, $opcoes) : [null, null];

            $disponivel = SaasBillingType::disponivel(data_get($consulta->data, 'payment.billingType')) ?? $invoice->billing_type;
            $anterior = $disponivel;
            $trocou = false;
            if (! SaasBillingType::aceita($disponivel, $meio)) {
                $this->trocarForma($invoice, (string) $disponivel, $meio->value, $ator);
                $trocou = true;
            }

            if ($meio !== SaasBillingType::CreditCard) {
                $instrucoes = $this->instrucoes($invoice->fresh(), consultar: false);

                return ['state' => 'ready', 'message' => $meio === SaasBillingType::Pix
                    ? 'Use o QR Code ou o PIX copia e cola abaixo. A confirmação chega em instantes.'
                    : 'Boleto pronto. A compensação leva até 3 dias úteis.', 'instructions' => $instrucoes];
            }

            return $this->pagarNoCartao($tenant, $invoice, $meioCartao, $cartao, $ator, $trocou ? $anterior : null);
        } finally {
            $lock->release();
        }
    }

    /**
     * Instruções da forma disponível agora (PIX copia e cola/QR, linha digitável).
     * Consulta o provider no máximo a cada 30s por fatura (sem polling contínuo).
     *
     * @return array<string, mixed>
     */
    public function instrucoes(SaasInvoice $invoice, bool $consultar = true): array
    {
        if (! $this->aberta($invoice) || ! $invoice->provider_payment_id) {
            return ['available' => false];
        }

        $provider = $this->manager->providerAtivo();
        if ($consultar && Cache::add('saas-invoice-refresh:'.$invoice->id, 1, 30)) {
            $consulta = $provider->getPayment($invoice->provider_payment_id);
            if ($consulta->success) {
                $this->aplicarConsulta($invoice, $consulta);
                $invoice->refresh();
                if (! $this->aberta($invoice)) {
                    return ['available' => false];
                }
            }
        }

        // Forma desconhecida (registro antigo): tenta as duas; o provider decide.
        $tipo = $invoice->billing_type;
        $conhecida = $tipo !== null;
        $instrucoes = ['available' => true, 'pix' => null, 'boleto' => null];

        if (! $conhecida || SaasBillingType::aceita($tipo, SaasBillingType::Pix)) {
            $instrucoes['pix'] = $this->emCache('pix', $invoice, function () use ($provider, $invoice) {
                $r = $provider->getPixQrCode((string) $invoice->provider_payment_id);

                return $r->success && filled($r->data['payload'] ?? null) ? [
                    'qrCode' => $r->data['encodedImage'] ?? null,
                    'copyPaste' => $r->data['payload'],
                    'expiresAt' => $r->data['expirationDate'] ?? null,
                ] : null;
            });
        }

        if (! $conhecida || SaasBillingType::aceita($tipo, SaasBillingType::Boleto)) {
            $instrucoes['boleto'] = $this->emCache('boleto', $invoice, function () use ($provider, $invoice) {
                $r = $provider->getBoletoLine((string) $invoice->provider_payment_id);

                return $r->success && filled($r->data['identificationField'] ?? null) ? [
                    'digitableLine' => $r->data['identificationField'],
                    'url' => $invoice->bank_slip_url,
                ] : null;
            });
        }

        return $instrucoes;
    }

    /**
     * Histórico da fatura para os painéis (sem dados sensíveis).
     *
     * @return array<int, array<string, mixed>>
     */
    public static function historico(SaasInvoice $invoice): array
    {
        return $invoice->eventos()->get()->map(fn (SaasInvoiceEvent $e) => [
            'type' => $e->type,
            'fromMethod' => $e->from_method,
            'toMethod' => $e->to_method,
            'card' => $e->card_last4 ? ['brand' => $e->card_brand, 'last4' => $e->card_last4] : null,
            'actor' => $e->actor_type,
            'message' => $e->message,
            'at' => $e->created_at?->toIso8601String(),
        ])->values()->all();
    }

    /* ------------------------------------------------------------------ */

    /**
     * @param  array{type: string, id: ?string}  $ator
     */
    private function trocarForma(SaasInvoice $invoice, string $de, string $para, array $ator): void
    {
        $r = $this->manager->providerAtivo()->updatePaymentBillingType((string) $invoice->provider_payment_id, $para);
        $base = ['from_method' => $de ?: null, 'to_method' => $para, 'actor_type' => $ator['type'], 'actor_id' => $ator['id']];

        if (! $r->success) {
            $incerto = $r->errorCode === 'http_exception';
            SaasInvoiceEvent::registrar($invoice, $incerto ? 'method_change_uncertain' : 'method_change_failed', $base);
            $this->esquecerInstrucoes($invoice);

            throw new SaasBillingActionException($incerto
                ? 'O provedor não respondeu a tempo. A forma anterior continua valendo — tente novamente em instantes.'
                : 'Não foi possível mudar a forma de pagamento desta fatura agora. A forma anterior continua disponível.',
                $incerto ? 503 : 422);
        }

        $invoice->update(['billing_type' => $para]);
        $this->aplicarConsulta($invoice, $r);
        $this->esquecerInstrucoes($invoice);
        SaasInvoiceEvent::registrar($invoice, 'method_changed', $base);
        SaasAudit::log('invoice_method_changed', $invoice->tenant_id, $invoice->saas_subscription_id, [
            'invoice_id' => $invoice->id, 'from' => $de ?: null, 'to' => $para,
        ], $ator['type'], $ator['id']);
    }

    /**
     * Meio de pagamento no cartão: o salvo (token) ou um cartão informado só para
     * esta fatura (enviado direto ao provider, nada é guardado). Exige
     * autorização explícita da cobrança desta fatura.
     *
     * @param  array{card?: array<string, string>|null, useSavedCard?: bool, consent?: bool}  $opcoes
     * @return array{0: array<string, mixed>, 1: array{card_brand: ?string, card_last4: ?string}}
     */
    private function meioDoCartao(Tenant $tenant, array $opcoes): array
    {
        if (empty($opcoes['consent'])) {
            throw new SaasBillingActionException('Confirme a autorização da cobrança desta fatura no cartão.');
        }

        $perfil = $this->manager->perfil($tenant);
        $novo = $opcoes['card'] ?? null;
        if (! $novo) {
            if (! $perfil->temCartao()) {
                throw new SaasBillingActionException('Não há cartão salvo. Informe os dados de um cartão.');
            }

            return [['creditCardToken' => (string) $perfil->card_token], ['card_brand' => $perfil->card_brand, 'card_last4' => $perfil->card_last4]];
        }

        if (! $perfil->dadosDeCobrancaCompletos()) {
            throw new SaasBillingActionException('Complete os dados de cobrança antes de pagar com um cartão novo.', 422, 'missing_billing_data');
        }
        $numero = preg_replace('/\D/', '', (string) $novo['number']);

        return [[
            'creditCard' => [
                'holderName' => $novo['holderName'],
                'number' => $numero,
                'expiryMonth' => str_pad((string) $novo['expiryMonth'], 2, '0', STR_PAD_LEFT),
                'expiryYear' => strlen((string) $novo['expiryYear']) === 2 ? '20'.$novo['expiryYear'] : (string) $novo['expiryYear'],
                'ccv' => (string) $novo['ccv'],
            ],
            'creditCardHolderInfo' => [
                'name' => (string) $perfil->billing_name,
                'email' => (string) $perfil->billing_email,
                'cpfCnpj' => (string) $perfil->billing_cpf_cnpj,
                'postalCode' => (string) $perfil->billing_postal_code,
                'addressNumber' => (string) $perfil->billing_address_number,
                'phone' => (string) $perfil->billing_phone,
            ],
        ], ['card_brand' => null, 'card_last4' => substr($numero, -4)]];
    }

    /**
     * @param  array<string, mixed>  $meio
     * @param  array{card_brand: ?string, card_last4: ?string}  $cartao
     * @param  array{type: string, id: ?string}  $ator
     * @return array{state: string, message: string}
     */
    private function pagarNoCartao(Tenant $tenant, SaasInvoice $invoice, array $meio, array $cartao, array $ator, ?string $formaAnterior): array
    {
        $invoice->update(['card_charge_state' => 'processing', 'card_charge_attempted_at' => now(), 'card_charge_error' => null]);
        SaasInvoiceEvent::registrar($invoice, 'card_attempt', $cartao + ['actor_type' => $ator['type'], 'actor_id' => $ator['id']]);
        SaasAudit::log('invoice_card_charge_attempted', $tenant->id, $invoice->saas_subscription_id, ['invoice_id' => $invoice->id], $ator['type'], $ator['id']);

        $r = $this->manager->providerAtivo()->payWithCard((string) $invoice->provider_payment_id, $meio);
        unset($meio);

        if (! $r->success) {
            if ($r->errorCode === 'http_exception') {
                // Resultado incerto: nunca repete sozinho; consulta antes de nova tentativa.
                $invoice->update(['card_charge_state' => 'verifying']);
                SaasInvoiceEvent::registrar($invoice, 'card_verifying', $cartao);

                return $this->resultado('verifying');
            }

            $invoice->update(['card_charge_state' => 'failed', 'card_charge_error' => 'Pagamento não autorizado pelo cartão.']);
            SaasInvoiceEvent::registrar($invoice, 'card_refused', $cartao);
            SaasAudit::log('invoice_card_refused', $tenant->id, $invoice->saas_subscription_id, ['invoice_id' => $invoice->id, 'code' => $r->errorCode]);
            $this->restaurarForma($invoice, $formaAnterior, $ator);

            return $this->resultado('failed');
        }

        $this->aplicarConsulta($invoice, $r);
        $invoice->refresh();
        if ($invoice->status === SaasInvoiceStatus::Paid) {
            return $this->resultado('paid');
        }

        // Aceito, mas sem confirmação financeira (ex.: análise de risco): aguarda o provider.
        $invoice->update(['card_charge_state' => 'verifying']);
        SaasInvoiceEvent::registrar($invoice, 'card_verifying', [
            'card_brand' => data_get($r->data, 'payment.cardBrand') ?: $cartao['card_brand'],
            'card_last4' => $cartao['card_last4'],
        ]);

        return $this->resultado('verifying');
    }

    /**
     * Volta a cobrança para a forma que tinha antes da troca para cartão. Falha
     * aqui é registrada; o dono pode escolher a forma de novo (consulta primeiro).
     *
     * @param  array{type: string, id: ?string}  $ator
     */
    private function restaurarForma(SaasInvoice $invoice, ?string $formaAnterior, array $ator): void
    {
        if ($formaAnterior === null || $formaAnterior === 'CREDIT_CARD') {
            return;
        }

        $r = $this->manager->providerAtivo()->updatePaymentBillingType((string) $invoice->provider_payment_id, $formaAnterior);
        $base = ['from_method' => 'CREDIT_CARD', 'to_method' => $formaAnterior, 'actor_type' => 'system'];
        if ($r->success) {
            $invoice->update(['billing_type' => $formaAnterior]);
            SaasInvoiceEvent::registrar($invoice, 'method_restored', $base);
        } else {
            SaasInvoiceEvent::registrar($invoice, 'method_restore_failed', $base);
        }
        $this->esquecerInstrucoes($invoice);
    }

    private function exigirAberta(SaasInvoice $invoice): void
    {
        if (! $this->aberta($invoice) || ! $invoice->provider_payment_id) {
            throw new SaasBillingActionException(match ($invoice->status) {
                SaasInvoiceStatus::Paid => 'Esta fatura já foi paga.',
                SaasInvoiceStatus::Refunded => 'Esta fatura foi estornada.',
                SaasInvoiceStatus::Cancelled => 'Esta fatura foi cancelada.',
                default => 'Esta fatura não está disponível para pagamento.',
            });
        }
    }

    private function aberta(SaasInvoice $invoice): bool
    {
        return in_array($invoice->status, [SaasInvoiceStatus::Pending, SaasInvoiceStatus::Expired], true);
    }

    /** Tentativa no cartão ainda sem resposta definitiva do provider? */
    private function cartaoEmVerificacao(SaasInvoice $invoice, ?string $statusRemoto = null): bool
    {
        if (! in_array($invoice->card_charge_state, ['processing', 'verifying'], true)) {
            return false;
        }
        if (in_array(strtoupper((string) $statusRemoto), ['AWAITING_RISK_ANALYSIS', 'APPROVED_BY_RISK_ANALYSIS', 'AUTHORIZED'], true)) {
            return true;
        }
        $tentativa = $invoice->card_charge_attempted_at;

        return $tentativa === null || Carbon::parse($tentativa)->greaterThan(now()->subMinutes(self::VERIFICACAO_MINUTOS));
    }

    private function aplicarConsulta(SaasInvoice $invoice, SaasBillingResult $consulta): void
    {
        $sync = app(SaasSubscriptionSynchronizer::class);
        $dados = (array) ($consulta->data['payment'] ?? []);
        $novo = AsaasSaasStatusMapper::fromStatus($consulta->status);
        $novo ? $sync->syncInvoice($invoice->id, $novo, $dados) : $sync->atualizarDetalhes($invoice->id, $dados);
    }

    private function emCache(string $tipo, SaasInvoice $invoice, \Closure $buscar): ?array
    {
        $chave = "saas-invoice-{$tipo}:{$invoice->id}:".($invoice->billing_type ?? 'x');
        $valor = Cache::remember($chave, 600, $buscar);
        if ($valor === null) {
            Cache::forget($chave); // não guarda a falha
        }

        return $valor;
    }

    private function esquecerInstrucoes(SaasInvoice $invoice): void
    {
        foreach (['pix', 'boleto'] as $tipo) {
            foreach (['PIX', 'BOLETO', 'CREDIT_CARD', 'UNDEFINED', 'x'] as $forma) {
                Cache::forget("saas-invoice-{$tipo}:{$invoice->id}:{$forma}");
            }
        }
    }

    /** @return array{state: string, message: string} */
    private function resultado(string $estado): array
    {
        return ['state' => $estado, 'message' => match ($estado) {
            'paid' => 'Pagamento confirmado. Obrigado!',
            'verifying' => 'Pagamento no cartão em verificação. Assim que o provedor confirmar, a fatura é atualizada — não pague de novo.',
            default => 'Pagamento não autorizado pelo cartão. A forma anterior da fatura continua disponível.',
        }];
    }
}
