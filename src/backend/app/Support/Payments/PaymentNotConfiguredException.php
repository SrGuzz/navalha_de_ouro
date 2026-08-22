<?php

namespace App\Support\Payments;

use RuntimeException;

/**
 * Erro OPERACIONAL: tentou-se cobrar sem uma conta de recebimento configurada
 * para o tenant. A mensagem cita o que falta, nunca segredos.
 */
class PaymentNotConfiguredException extends RuntimeException {}
