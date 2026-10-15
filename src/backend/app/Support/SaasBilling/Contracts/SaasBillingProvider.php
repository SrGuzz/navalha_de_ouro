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

    /**
     * Atualiza uma assinatura existente (ex.: valor/ciclo na troca de plano).
     * `$atualizarPendentes` leva o novo valor também às cobranças já emitidas e
     * ainda não pagas (usado quando o valor diminui).
     */
    public function updateSubscription(string $subscriptionId, int $amountCents, string $cycle, bool $atualizarPendentes = false): SaasBillingResult;

    public function cancelSubscription(string $subscriptionId): SaasBillingResult;

    public function getSubscription(string $subscriptionId): SaasBillingResult;

    /**
     * Consulta uma cobrança/fatura (reconciliação e detalhes). status = status
     * cru; data['payment'] = cobrança normalizada (billingType, invoiceUrl,
     * bankSlipUrl, dueDate, paymentDate, value, cardBrand).
     */
    public function getPayment(string $paymentId): SaasBillingResult;

    /** Atualiza os dados do customer da plataforma (titular da cobrança). */
    public function updateCustomer(string $customerId, SaasBillingCustomer $customer): SaasBillingResult;

    /** Desliga os avisos do provider por WhatsApp, SMS e ligação para o customer (o e-mail continua). */
    public function disableMessageNotifications(string $customerId): SaasBillingResult;

    /**
     * Tokeniza um cartão NA CONTA DA PLATAFORMA, vinculado ao customer do tenant.
     * id = token; data['brand'], data['last4']. Não cobra nada.
     *
     * @param  array<string, string>  $card
     * @param  array<string, string>  $holder
     */
    public function tokenizeCard(string $customerId, array $card, array $holder, string $remoteIp): SaasBillingResult;

    /** Troca o cartão da assinatura SEM cobrança imediata (pendentes passam a usá-lo). */
    public function updateSubscriptionCard(string $subscriptionId, string $creditCardToken, string $remoteIp): SaasBillingResult;

    /** Troca a forma de pagamento das PRÓXIMAS cobranças (não mexe nas já emitidas). */
    public function updateSubscriptionBillingType(string $subscriptionId, string $billingType): SaasBillingResult;

    /**
     * Paga uma cobrança existente (billingType CREDIT_CARD) com o cartão salvo
     * (`['creditCardToken' => ...]`) ou um cartão informado só para esta fatura
     * (`['creditCard' => [...], 'creditCardHolderInfo' => [...]]`). NÃO é
     * idempotente no provider: em timeout, consulte a cobrança antes de repetir.
     * data['payment'] traz bandeira/últimos 4 quando o provider informa.
     *
     * @param  array<string, mixed>  $meio
     */
    public function payWithCard(string $paymentId, array $meio): SaasBillingResult;

    /**
     * Troca a forma de pagamento de UMA cobrança pendente/vencida, mantendo id,
     * valor e vencimento (PUT /payments/{id}). Não cria cobrança nova.
     */
    public function updatePaymentBillingType(string $paymentId, string $billingType): SaasBillingResult;

    /**
     * Cobrança avulsa, fora da recorrência (ex.: consultoria). Forma UNDEFINED:
     * o dono escolhe PIX, boleto ou cartão. NÃO é idempotente no provider: em
     * resultado incerto, procure pelo externalReference antes de criar outra.
     */
    public function createPayment(string $customerId, int $amountCents, string $dueDate, string $description, string $externalReference): SaasBillingResult;

    /** Cobrança pelo externalReference: id = a encontrada (null = nenhuma); data['payment'] normalizada. */
    public function findPaymentByExternalReference(string $externalReference): SaasBillingResult;

    /** Remove uma cobrança avulsa ainda não paga. */
    public function deletePayment(string $paymentId): SaasBillingResult;

    /** QR Code PIX da cobrança: data = {encodedImage, payload, expirationDate}. */
    public function getPixQrCode(string $paymentId): SaasBillingResult;

    /** Linha digitável do boleto: data = {identificationField, barCode}. */
    public function getBoletoLine(string $paymentId): SaasBillingResult;
}
