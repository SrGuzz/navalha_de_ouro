<?php

namespace App\Support\Payments;

use RuntimeException;

/**
 * Cobrança no cartão recusada (ou falha ao cobrar). A mensagem é segura para o
 * cliente — nunca dados do cartão. O horário já foi liberado quando é lançada.
 */
class PaymentDeclinedException extends RuntimeException {}
