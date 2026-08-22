<?php

namespace App\Support\SaasBilling;

use RuntimeException;

/**
 * Erro OPERACIONAL: billing SaaS usado sem as credenciais da conta da plataforma.
 * A mensagem cita a variável faltante, nunca o segredo.
 */
class SaasBillingNotConfiguredException extends RuntimeException {}
