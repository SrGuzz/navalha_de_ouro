<?php

namespace App\Support\SaasBilling;

/**
 * Falha de uma ação de autoatendimento do billing com mensagem SEGURA para o
 * dono (nunca o erro cru do provider) e o status HTTP correspondente.
 */
class SaasBillingActionException extends \RuntimeException
{
    public function __construct(string $message, public readonly int $status = 422, public readonly ?string $reason = null)
    {
        parent::__construct($message);
    }
}
