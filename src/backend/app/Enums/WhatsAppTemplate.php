<?php

namespace App\Enums;

/**
 * Templates aprovados na Meta. O valor é o nome do template lá; os parâmetros
 * (componentes) são montados centralmente pelo WhatsAppManager.
 */
enum WhatsAppTemplate: string
{
    case AppointmentConfirmation = 'appointment_confirmation';
    case AppointmentReminder = 'appointment_reminder';
    case AppointmentCancelled = 'appointment_cancelled';
    case PhoneVerification = 'phone_verification';
    case PaymentInstructions = 'payment_instructions';
}
