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

    /** Atualiza uma assinatura existente (ex.: valor/ciclo na troca de plano). */
    public function updateSubscription(string $subscriptionId, int $amountCents, string $cycle): SaasBillingResult;

    public function cancelSubscription(string $subscriptionId): SaasBillingResult;

    public function getSubscription(string $subscriptionId): SaasBillingResult;

    /** Consulta uma cobrança/fatura (usado pela reconciliação). */
    public function getPayment(string $paymentId): SaasBillingResult;
}
