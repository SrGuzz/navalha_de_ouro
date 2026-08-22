<?php

namespace App\Enums;

/** Ciclo de vida de uma mensagem WhatsApp (espelha os status da Meta). */
enum WhatsAppMessageStatus: string
{
    case Pending = 'pending';
    case Sent = 'sent';
    case Delivered = 'delivered';
    case Read = 'read';
    case Failed = 'failed';
    case Received = 'received'; // inbound
}
