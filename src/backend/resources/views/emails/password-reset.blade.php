<x-mail::message>
# Redefinição de senha

Olá, {{ $nome }}!

Recebemos um pedido para redefinir a senha da sua conta em **{{ $barbearia }}**.
Clique no botão abaixo para escolher uma nova senha.

<x-mail::button :url="$resetUrl">
Redefinir minha senha
</x-mail::button>

Este link vale por **{{ $minutos }} minutos** e pode ser usado uma única vez.

Se você não pediu para redefinir a senha, ignore este e-mail — nada muda na sua
conta.

Obrigado,<br>
{{ $barbearia }}

<x-mail::subcopy>
Se o botão não funcionar, copie e cole este endereço no navegador:
[{{ $resetUrl }}]({{ $resetUrl }})
</x-mail::subcopy>
</x-mail::message>
