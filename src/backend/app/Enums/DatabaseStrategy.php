<?php

namespace App\Enums;

/**
 * Estratégia de banco do tenant. Hoje só `Shared` (banco compartilhado com
 * isolamento por tenant_id); `Dedicated` fica preparado para o futuro sem
 * acoplar o restante do código.
 */
enum DatabaseStrategy: string
{
    case Shared = 'shared';
    case Dedicated = 'dedicated';
}
