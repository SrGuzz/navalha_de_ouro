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
 * Cobrança extra avulsa da AW Code para uma barbearia (consultoria,
 * implantação…). É uma fatura sem assinatura: paga, não renova período; vencida,
 * não suspende nem trava a troca de plano. O dono paga em Faturas (PIX, boleto
 * ou cartão), pelo mesmo fluxo das mensalidades.
 *
 * A linha local nasce ANTES da chamada ao Asaas e o id dela vai como
 * externalReference: um resultado incerto (timeout) é resolvido procurando a
 * cobrança por essa referência antes de criar outra — nunca duas cobranças.
 */
class SaasExtraChargeService
{
    public function __construct(private readonly SaasBillingManager $manager) {}

    public function emitir(Tenant $tenant, float $valor, string $descricao, Carbon $vencimento, string $actorType = 'platform_admin', ?string $actorId = null): SaasInvoice
    {
        $perfil = $this->manager->perfil($tenant);
        if (! filled($perfil->billing_cpf_cnpj) && ! filled($tenant->cnpj)) {
            throw new SaasBillingActionException('A barbearia ainda não tem CPF/CNPJ nos dados de cobrança. Peça ao dono para completar em Faturas.', 422, 'missing_billing_data');
        }

        $invoice = SaasInvoice::create([
            'tenant_id' => $tenant->id,
            'saas_subscription_id' => null,
            'purpose' => SaasInvoice::PURPOSE_EXTRA,
            'description' => mb_substr($descricao, 0, 255),
            'provider' => config('saas_billing.provider'),
            'amount' => number_format($valor, 2, '.', ''),
            'status' => SaasInvoiceStatus::Pending,
            'due_at' => $vencimento->copy()->startOfDay(),
        ]);
        SaasAudit::log('extra_invoice_requested', $tenant->id, null, [
            'invoice_id' => $invoice->id, 'amount' => $invoice->amount, 'description' => $invoice->description,
        ], $actorType, $actorId);

        // Fatura recém-criada: ainda não pode existir cobrança com esta referência.
        $this->enviar($tenant, $invoice, $actorType, $actorId, novaFatura: true);

        return $invoice->fresh();
    }

    /**
     * Garante a cobrança no Asaas para a fatura extra local (idempotente).
     * Também usado pela reconciliação para resolver um envio incerto.
     */
    public function enviar(Tenant $tenant, SaasInvoice $invoice, string $actorType = 'system', ?string $actorId = null, bool $novaFatura = false): void
    {
        $lock = Cache::lock('saas-extra:'.$invoice->id, 90);
        if (! $lock->get()) {
            return;
        }

        try {
            $invoice->refresh();
            if (! $invoice->ehExtra() || $invoice->provider_payment_id || $invoice->status !== SaasInvoiceStatus::Pending) {
                return;
            }

            $provider = $this->manager->providerAtivo();
            $referencia = 'extra:'.$invoice->id;

            if (! $novaFatura) {
                $achada = $provider->findPaymentByExternalReference($referencia);
                if (! $achada->success) {
                    // Sem resposta da busca não dá para saber se a cobrança já
                    // existe: não cria outra. A próxima reconciliação tenta de novo.
                    SaasAudit::log('extra_invoice_lookup_failed', $tenant->id, null, ['invoice_id' => $invoice->id, 'code' => $achada->errorCode]);

                    return;
                }
                if ($achada->id) {
                    $this->vincular($invoice, $achada->id, (array) ($achada->data['payment'] ?? []));

                    return;
                }
                $this->vencimentoParaHoje($invoice);
            }

            try {
                $customerId = $this->manager->resolveCustomer($tenant, $provider);
            } catch (\RuntimeException $e) {
                if (! $novaFatura) {
                    // Reenvio: a fatura continua aguardando a próxima tentativa.
                    SaasAudit::log('extra_invoice_uncertain', $tenant->id, null, ['invoice_id' => $invoice->id, 'code' => 'customer_failed']);

                    return;
                }
                $this->desistir($invoice, 'customer_failed', $actorType, $actorId);
                throw new SaasBillingActionException('Não foi possível preparar a cobrança no Asaas agora. Tente de novo em instantes.', 503, 'provider_unavailable');
            }

            $resultado = $provider->createPayment(
                $customerId,
                (int) round(((float) $invoice->amount) * 100),
                $invoice->due_at->toDateString(),
                (string) $invoice->description,
                $referencia,
            );

            if ($resultado->success && $resultado->id) {
                $this->vincular($invoice, $resultado->id, (array) ($resultado->data['payment'] ?? []));

                return;
            }

            if ($this->recusaDefinitiva($resultado)) {
                $this->desistir($invoice, $resultado->errorCode ?? 'erro', $actorType, $actorId);
                throw new SaasBillingActionException('O Asaas recusou a cobrança extra ('.($resultado->errorCode ?? 'erro').').', 422, 'provider_refused');
            }

            // Incerto (timeout/indisponível): a fatura fica aguardando; a
            // reconciliação procura pela referência antes de tentar de novo.
            SaasInvoiceEvent::registrar($invoice, 'extra_creation_uncertain', ['message' => 'Envio ao Asaas sem resposta. Conferindo automaticamente.']);
            SaasAudit::log('extra_invoice_uncertain', $tenant->id, null, ['invoice_id' => $invoice->id, 'code' => $resultado->errorCode]);
        } finally {
            $lock->release();
        }
    }

    /**
     * Cancela uma extra ainda não paga: no Asaas primeiro (se já foi emitida lá
     * ou se um envio incerto chegou a criá-la) e só então aqui.
     */
    public function cancelar(SaasInvoice $invoice, string $actorType = 'platform_admin', ?string $actorId = null): SaasInvoice
    {
        if (! $invoice->ehExtra()) {
            throw new SaasBillingActionException('Só cobranças extras podem ser canceladas por aqui.', 422, 'not_extra');
        }
        if (! in_array($invoice->status, [SaasInvoiceStatus::Pending, SaasInvoiceStatus::Expired], true)) {
            throw new SaasBillingActionException('Esta cobrança não está em aberto.', 422, 'not_open');
        }

        $lock = Cache::lock('saas-invoice-pay:'.$invoice->id, 120);
        if (! $lock->get()) {
            throw new SaasBillingActionException('Há uma operação em andamento nesta fatura. Aguarde um instante.', 409, 'in_progress');
        }
        // Mesmo lock do envio: o cancelamento nunca cruza com uma emissão em curso.
        $envio = Cache::lock('saas-extra:'.$invoice->id, 90);
        if (! $envio->get()) {
            $lock->release();
            throw new SaasBillingActionException('A cobrança está sendo confirmada com o Asaas. Tente de novo em instantes.', 409, 'in_progress');
        }

        try {
            $invoice->refresh();
            if (! in_array($invoice->status, [SaasInvoiceStatus::Pending, SaasInvoiceStatus::Expired], true)) {
                throw new SaasBillingActionException('Esta cobrança não está em aberto.', 422, 'not_open');
            }
            if ($this->cartaoEmVerificacao($invoice)) {
                throw new SaasBillingActionException('Há um pagamento no cartão em verificação nesta fatura. Aguarde a confirmação.', 409, 'card_verifying');
            }

            $provider = $this->manager->providerAtivo();
            $paymentId = $invoice->provider_payment_id;
            if (! $paymentId) {
                // Envio incerto: a cobrança pode existir no Asaas sem o id aqui.
                $achada = $provider->findPaymentByExternalReference('extra:'.$invoice->id);
                if (! $achada->success) {
                    throw new SaasBillingActionException('Não foi possível conferir a cobrança no Asaas agora. Tente de novo em instantes.', 503, 'provider_unavailable');
                }
                $paymentId = $achada->id;
            }
            if ($paymentId) {
                $r = $provider->deletePayment($paymentId);
                if (! $r->success) {
                    throw new SaasBillingActionException('O Asaas não cancelou a cobrança ('.($r->errorCode ?? 'erro').'). Confira se ela já foi paga.', 422, 'provider_refused');
                }
                if (! $invoice->provider_payment_id) {
                    $invoice->update(['provider_payment_id' => $paymentId]);
                }
            }
            app(SaasSubscriptionSynchronizer::class)->syncInvoice($invoice->id, SaasInvoiceStatus::Cancelled);
            SaasAudit::log('extra_invoice_cancelled', $invoice->tenant_id, null, ['invoice_id' => $invoice->id, 'provider_payment_id' => $paymentId], $actorType, $actorId);

            return $invoice->fresh();
        } finally {
            $envio->release();
            $lock->release();
        }
    }

    /**
     * Webhook de uma cobrança extra que chegou antes de gravarmos o id remoto:
     * acha a fatura pela referência e completa o vínculo.
     */
    public static function faturaDaReferencia(?string $externalReference, string $providerPaymentId, ?string $evento = null): ?SaasInvoice
    {
        if (! is_string($externalReference) || ! str_starts_with($externalReference, 'extra:')) {
            return null;
        }
        $invoice = SaasInvoice::where('purpose', SaasInvoice::PURPOSE_EXTRA)->whereKey(substr($externalReference, 6))->first();
        if (! $invoice) {
            return null;
        }
        if ($invoice->provider_payment_id && $invoice->provider_payment_id !== $providerPaymentId) {
            // Outra cobrança no Asaas com a referência desta extra: não marca
            // nada sozinho (nem esta nem outra fatura), mas fica na auditoria da
            // plataforma para a AW Code conferir — pode ser um pagamento de verdade.
            SaasAudit::log('extra_invoice_unmatched_payment', $invoice->tenant_id, null, [
                'invoice_id' => $invoice->id, 'provider_payment_id' => $providerPaymentId,
                'linked_payment_id' => $invoice->provider_payment_id, 'event' => $evento,
            ]);

            return null;
        }
        if (! $invoice->provider_payment_id) {
            $invoice->update(['provider_payment_id' => $providerPaymentId]);
        }

        return $invoice;
    }

    /** @param array<string, mixed> $dados */
    private function vincular(SaasInvoice $invoice, string $paymentId, array $dados): void
    {
        // Cancelada (ou fechada) enquanto o Asaas respondia: não liga a cobrança
        // remota a uma fatura que não está mais em aberto — apaga lá.
        $invoice->refresh();
        if ($invoice->status !== SaasInvoiceStatus::Pending) {
            $r = $this->manager->providerAtivo()->deletePayment($paymentId);
            SaasAudit::log('extra_invoice_remote_discarded', $invoice->tenant_id, null, [
                'invoice_id' => $invoice->id, 'provider_payment_id' => $paymentId,
                'status' => $invoice->status->value, 'deleted' => $r->success,
            ]);

            return;
        }

        $forma = SaasBillingType::disponivel(data_get($dados, 'billingType'));
        $invoice->update(array_filter([
            'provider_payment_id' => $paymentId,
            'invoice_url' => data_get($dados, 'invoiceUrl'),
            'bank_slip_url' => data_get($dados, 'bankSlipUrl'),
            'issued_billing_type' => $forma,
            'billing_type' => $forma,
        ], fn ($v) => $v !== null));
        SaasInvoiceEvent::registrar($invoice, 'invoice_issued', ['message' => 'Cobrança extra emitida no Asaas.']);
        SaasAudit::log('extra_invoice_created', $invoice->tenant_id, null, ['invoice_id' => $invoice->id, 'provider_payment_id' => $paymentId]);
    }

    private function desistir(SaasInvoice $invoice, string $motivo, string $actorType, ?string $actorId): void
    {
        $invoice->update(['status' => SaasInvoiceStatus::Cancelled, 'cancelled_at' => now()]);
        SaasInvoiceEvent::registrar($invoice, 'extra_creation_failed', ['message' => "Cobrança não emitida ({$motivo})."]);
        SaasAudit::log('extra_invoice_failed', $invoice->tenant_id, null, ['invoice_id' => $invoice->id, 'code' => $motivo], $actorType, $actorId);
    }

    /**
     * Reenvio depois do vencimento: o Asaas recusa data no passado. Emite com
     * vencimento hoje (registrado no histórico) em vez de cancelar a cobrança.
     */
    private function vencimentoParaHoje(SaasInvoice $invoice): void
    {
        $hoje = self::hoje();
        if ($invoice->due_at === null || $invoice->due_at->toDateString() >= $hoje) {
            return;
        }
        $antes = $invoice->due_at->toDateString();
        $invoice->update(['due_at' => Carbon::parse($hoje)]);
        SaasInvoiceEvent::registrar($invoice, 'due_date_adjusted', ['message' => "O vencimento ({$antes}) passou antes da emissão: a cobrança sai com vencimento hoje."]);
        SaasAudit::log('invoice_due_date_adjusted', $invoice->tenant_id, null, ['invoice_id' => $invoice->id, 'from' => $antes, 'to' => $hoje, 'reason' => 'resend_after_due']);
    }

    /** Data de hoje no fuso das barbearias (o Asaas vence pela data local). */
    public static function hoje(): string
    {
        return now(config('tenant.timezone', 'America/Sao_Paulo'))->toDateString();
    }

    /** Tentativa no cartão ainda sem resposta (mesma janela do pagamento): 'failed' não trava. */
    private function cartaoEmVerificacao(SaasInvoice $invoice): bool
    {
        if (! in_array($invoice->card_charge_state, ['processing', 'verifying'], true)) {
            return false;
        }
        $tentativa = $invoice->card_charge_attempted_at;

        return $tentativa === null || $tentativa->greaterThan(now()->subMinutes(SaasInvoicePaymentService::VERIFICACAO_MINUTOS));
    }

    /** 4xx do Asaas = recusa; exceção HTTP, 429 ou 5xx = resultado incerto. */
    private function recusaDefinitiva(SaasBillingResult $r): bool
    {
        $codigo = (string) $r->errorCode;

        return $codigo !== 'http_exception' && $codigo !== '429' && ! preg_match('/^5\d\d$/', $codigo);
    }
}
