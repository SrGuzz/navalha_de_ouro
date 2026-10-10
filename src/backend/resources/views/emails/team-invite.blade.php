<x-mail::message>
@if ($dono)
# Sua barbearia está pronta!

Olá, {{ $nome }}!

O painel da **{{ $barbearia }}** foi criado para você. Clique no botão abaixo para
definir sua senha e entrar como dono.
@else
# Bem-vindo à equipe!

Olá, {{ $nome }}!

Você foi adicionado à equipe da **{{ $barbearia }}** e já tem acesso ao painel de
gestão. Clique no botão abaixo para definir sua senha e entrar.
@endif

<x-mail::button :url="$conviteUrl">
Definir minha senha
</x-mail::button>

Este link vale por **{{ $validadeDias }} dias** e pode ser usado uma única vez.

Se você não esperava este convite, pode ignorar este e-mail com segurança.

Obrigado,<br>
{{ $barbearia }}

<x-mail::subcopy>
Se o botão não funcionar, copie e cole este endereço no navegador:
[{{ $conviteUrl }}]({{ $conviteUrl }})
</x-mail::subcopy>
</x-mail::message>
