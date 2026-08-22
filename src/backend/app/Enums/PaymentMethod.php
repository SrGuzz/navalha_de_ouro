<?php

namespace App\Enums;

/**
 * Método de cobrança. Nesta fase só PIX é implementado; os demais existem para
 * a abstração suportá-los depois sem mudança estrutural.
 */
enum PaymentMethod: string
{
    case Pix = 'pix';
    case CreditCard = 'credit_card';
    case Boleto = 'boleto';
}
