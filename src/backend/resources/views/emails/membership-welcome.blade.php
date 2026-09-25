<x-mail::message>
# Bem-vindo ao {{ $plano }}!

Olá, {{ $nome }}!

Sua assinatura do **{{ $plano }}** na **{{ $barbearia }}** está ativa. A partir de
agora, os benefícios do plano já valem nos seus agendamentos.

**Valor:** {{ $valor }} {{ $periodicidade }}
@if ($proximaCobranca)
<br>**Próxima cobrança:** {{ $proximaCobranca }}
@endif

@if (count($itens) > 0)
**O que está incluído:**

@foreach ($itens as $item)
- {{ $item }}
@endforeach
@endif

@if ($extras)
**Benefícios extras:** {{ $extras }}
@endif

<x-mail::button :url="$url">
Ver minha assinatura
</x-mail::button>

A cobrança é feita automaticamente no cartão cadastrado. Você pode trocar o cartão,
mudar de plano ou cancelar quando quiser, na área **Minha conta**.

Obrigado pela confiança,<br>
{{ $barbearia }}

<x-mail::subcopy>
Se o botão não funcionar, copie e cole este endereço no navegador:
[{{ $url }}]({{ $url }})
</x-mail::subcopy>
</x-mail::message>
