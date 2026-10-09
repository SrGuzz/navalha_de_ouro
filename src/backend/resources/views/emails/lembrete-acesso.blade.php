<x-mail::message>
# Seu acesso ao painel

Recebemos um pedido para lembrar onde você entra no painel da sua barbearia.

@foreach ($barbearias as $b)
**{{ $b['nome'] }}**

<x-mail::button :url="$b['loginUrl']">
Entrar no painel
</x-mail::button>

@endforeach
Esqueceu a senha? Na tela de login do painel, use **Esqueci minha senha**.

Se não foi você que pediu, pode ignorar este e-mail.

Equipe AW Code
</x-mail::message>
