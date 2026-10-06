<x-mail::message>
# Recebemos o seu cadastro!

Olá, {{ $nome }}!

Estamos preparando a **{{ $barbearia }}** no endereço **{{ $dominio }}**: reservamos o
endereço, configuramos o DNS e ativamos a conexão segura (HTTPS). Isso costuma levar
poucos minutos.

Acompanhe cada etapa em tempo real pelo link abaixo — você pode abrir quando quiser,
inclusive pelo celular.

<x-mail::button :url="$acompanhamentoUrl">
Acompanhar a ativação
</x-mail::button>

Assim que tudo estiver pronto, enviaremos outro e-mail com o acesso ao painel.

Equipe AW Code

<x-mail::subcopy>
Se o botão não funcionar, copie e cole este endereço no navegador:
[{{ $acompanhamentoUrl }}]({{ $acompanhamentoUrl }})
</x-mail::subcopy>
</x-mail::message>
