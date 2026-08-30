<?php

namespace App\Support\SaasBilling\Contracts;

use App\Support\SaasBilling\SaasBillingCustomer;
use App\Support\SaasBilling\SaasBillingResult;
use App\Support\SaasBilling\SaasSubscriptionRequest;

/**
 * Contrato do provider de billing SaaS. SEPARADO do PaymentProvider (cliente →
 * barbearia): responsabilidades e credenciais distintas. Novos providers (Stripe)
 * implementam isto sem tocar o domínio da assinatura.
 */
interface SaasBillingProvider
{
    public function createCustomer(SaasBillingCustomer $customer): SaasBillingResult;

    public function createSubscription(SaasSubscriptionRequest $request): SaasBillingResult;

    /**
     * Localiza uma assinatura pelo externalReference (o id da SaasSubscription).
     * Usado para IDEMPOTÊNCIA: antes de criar, confere se já existe uma remota
     * para o mesmo contrato (evita duplicar em retry/timeout/crash) — e considera
     * o ESTADO remoto para não ressuscitar assinatura cancelada.
     * `id` = assinatura encontrada; `data['found']` = existe alguma;
     * `data['reusable']` = está viva (ACTIVE, não deletada) e pode ser reaproveitada;
     * `data['deleted']` = a encontrada está deletada. Quando `found && !reusable`,
     * o chamador deve RECRIAR (auditando), nunca reaproveitar.
     */
    public function findSubscriptionByExternalReference(string $externalReference): SaasBillingResult;

    /**
     * Lista as cobranças de uma assinatura no provider (para a reconciliação
     * recuperar cobranças cujo webhook de criação se perdeu). `data['payments']`
     * = lista crua de pagamentos ({id, value, dueDate, status}).
     */
    public function listSubscriptionPayments(string $subscriptionId): SaasBillingResult;

    /** Atualiza uma assinatura existente (ex.: valor/ciclo na troca de plano). */
    public function updateSubscription(string $subscriptionId, int $amountCents, string $cycle): SaasBillingResult;

    public function cancelSubscription(string $subscriptionId): SaasBillingResult;

    public function getSubscription(string $subscriptionId): SaasBillingResult;

    /** Consulta uma cobrança/fatura (usado pela reconciliação). */
    public function getPayment(string $paymentId): SaasBillingResult;
}
