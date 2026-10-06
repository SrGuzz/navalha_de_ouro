<x-mail::message>
# Confirme seu e-mail

Use o código abaixo para {{ $motivo }}:

<x-mail::panel>
<div style="font-size: 28px; font-weight: 700; letter-spacing: 8px; text-align: center;">{{ $codigo }}</div>
</x-mail::panel>

O código vale por {{ $validade }} minutos. Não compartilhe com ninguém — nossa equipe nunca pede este código.

Se não foi você, ignore este e-mail.

{{ $assinatura }}
</x-mail::message>
