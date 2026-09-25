<x-mail::message>
# Seu plano foi alterado

Olá, {{ $nome }}!

Seu plano na **{{ $barbearia }}** foi alterado de **{{ $planoAnterior }}** para
**{{ $plano }}**. Os benefícios do novo plano já estão valendo nos seus agendamentos.

**Novo valor:** {{ $valor }} {{ $periodicidade }}
@if ($proximaCobranca)
<br>O novo valor passa a ser cobrado a partir da próxima cobrança, em **{{ $proximaCobranca }}**.
A cobrança que já tinha sido emitida não muda.
@else
<br>O novo valor passa a ser cobrado a partir da próxima cobrança. A cobrança que já
tinha sido emitida não muda.
@endif

@if (count($itens) > 0)
**O que está incluído no {{ $plano }}:**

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

Se você não reconhece esta alteração, entre em contato com a {{ $barbearia }}.

Obrigado,<br>
{{ $barbearia }}

<x-mail::subcopy>
Se o botão não funcionar, copie e cole este endereço no navegador:
[{{ $url }}]({{ $url }})
</x-mail::subcopy>
</x-mail::message>
