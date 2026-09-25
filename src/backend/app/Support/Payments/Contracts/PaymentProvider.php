<?php

namespace App\Support\Payments\Contracts;

use App\Support\Payments\PaymentCredentials;
use App\Support\Payments\PaymentCustomer;
use App\Support\Payments\PaymentRequest;
use App\Support\Payments\PaymentResult;

/**
 * Contrato de um provider de pagamentos. As regras de negócio (Appointment,
 * Payment, sinal, idempotência) NÃO conhecem o provider concreto — só esta
 * interface. Novos providers (Mercado Pago, Stripe) implementam isto sem alterar
 * o domínio.
 */
interface PaymentProvider
{
    /** Cria (ou reassocia) o customer no provider. `providerPaymentId` traz o id do customer. */
    public function createCustomer(PaymentCredentials $creds, PaymentCustomer $customer): PaymentResult;

    /** Atualiza dados de um customer existente (ex.: preencher CPF/CNPJ que faltava). */
    public function updateCustomer(PaymentCredentials $creds, string $providerCustomerId, PaymentCustomer $customer): PaymentResult;

    /** Cria uma cobrança PIX e retorna copia-e-cola + QR. */
    public function createPixPayment(PaymentCredentials $creds, PaymentRequest $request): PaymentResult;

    /** Cobrança avulsa À VISTA no cartão, com o token de um cartão já salvo do cliente. */
    public function createCardPayment(PaymentCredentials $creds, PaymentRequest $request, string $creditCardToken, string $remoteIp): PaymentResult;

    public function findPayment(PaymentCredentials $creds, string $providerPaymentId): PaymentResult;

    public function cancelPayment(PaymentCredentials $creds, string $providerPaymentId): PaymentResult;

    public function refundPayment(PaymentCredentials $creds, string $providerPaymentId): PaymentResult;
}
