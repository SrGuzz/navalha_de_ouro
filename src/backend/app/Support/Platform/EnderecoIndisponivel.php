<?php

namespace App\Support\Platform;

use RuntimeException;

/** O subdomínio/endereço já é de uma barbearia ou rede (conferido sob a trava do nome). */
class EnderecoIndisponivel extends RuntimeException
{
    public function __construct(string $message = 'Este endereço já está em uso por uma barbearia ou rede.')
    {
        parent::__construct($message);
    }
}
