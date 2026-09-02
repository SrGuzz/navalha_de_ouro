<?php

namespace App\Support\Payments;

use RuntimeException;

/**
 * O cliente não tem CPF cadastrado — o provider (Asaas) exige CPF/CNPJ do
 * pagador para gerar cobrança PIX. É um erro do USUÁRIO (falta dado), não
 * operacional: o controller devolve 422 pedindo para completar o cadastro.
 */
class PaymentNeedsDocumentException extends RuntimeException {}
