<x-mail::message>
# Abriu um horário, {{ $nome }}!

Você está na lista de espera da **{{ $barbearia }}** para **{{ $data }}**@if ($servico) ({{ $servico }})@endif, e um horário acabou de ser liberado.

Horários livres agora: **{{ implode(', ', $horarios) }}**

<x-mail::button :url="$url">
Agendar agora
</x-mail::button>

O horário não fica reservado: quem agendar primeiro garante a vaga.

{{ $barbearia }}
</x-mail::message>
