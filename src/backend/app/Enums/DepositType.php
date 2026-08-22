<?php

namespace App\Enums;

/** Como o sinal de reserva é calculado quando o tenant exige depósito. */
enum DepositType: string
{
    case Fixed = 'fixed';
    case Percentage = 'percentage';
}
