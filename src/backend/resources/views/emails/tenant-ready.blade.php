<x-mail::message>
# Sua barbearia está pronta!

Olá, {{ $nome }}!

Terminamos a configuração da **{{ $barbearia }}**. O domínio seguro já está ativo
e você já pode acessar o painel administrativo.

**Usuário:** {{ $email }}

Use a senha que você definiu durante o cadastro.

<x-mail::button :url="$loginUrl">
Acessar minha barbearia
</x-mail::button>

Por segurança, sua senha não é enviada por e-mail.

Equipe AW Code

<x-mail::subcopy>
Se o botão não funcionar, copie e cole este endereço no navegador:
[{{ $loginUrl }}]({{ $loginUrl }})
</x-mail::subcopy>
</x-mail::message>
