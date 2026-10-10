<?php

namespace App\Support\Payments;

/**
 * Falha ao conectar a conta Asaas do dono. A mensagem é para o dono (sem dados
 * técnicos nem a chave); o código é para teste/diagnóstico.
 */
class AsaasConnectionException extends \RuntimeException
{
    public function __construct(public readonly string $codigo, string $mensagem)
    {
        parent::__construct($mensagem);
    }
}
