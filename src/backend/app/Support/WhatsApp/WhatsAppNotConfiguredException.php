<?php

namespace App\Support\WhatsApp;

use RuntimeException;

/**
 * Erro OPERACIONAL: uma funcionalidade de WhatsApp foi usada sem as credenciais
 * obrigatórias. Lançado apenas em produção (fora dela o envio vira no-op
 * registrado como `not_configured`). A mensagem cita nomes de variáveis, nunca
 * valores de segredo.
 */
class WhatsAppNotConfiguredException extends RuntimeException {}
