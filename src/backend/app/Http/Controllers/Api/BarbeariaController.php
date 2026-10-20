<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Rules\BrazilianPhone;
use App\Support\CurrentTenant;
use App\Support\Endereco\Endereco;
use App\Support\Memberships\MembershipManager;
use App\Support\Tenant\ProtecaoFaltas;
use App\Support\Tenant\TenantAudit;
use App\Support\Tenant\TenantReadinessService;
use App\Support\WhatsApp\PhoneNumber;
use App\Support\WhatsApp\WhatsAppStatus;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class BarbeariaController extends Controller
{
    public function show()
    {
        return response()->json($this->payload($this->barbearia()));
    }

    public function update(Request $request)
    {
        $whatsapp = $request->input('whatsapp');
        if ($request->filled('whatsapp') && is_string($whatsapp) && PhoneNumber::isValid($whatsapp)) {
            $request->merge(['whatsapp' => PhoneNumber::format($whatsapp)]);
        }

        $data = $request->validate([
            'nome' => ['sometimes', 'string', 'min:3', 'max:120'],
            'cnpj' => ['sometimes', 'nullable', 'string', 'max:20'],
            'whatsapp' => ['sometimes', 'nullable', 'string', 'max:20', new BrazilianPhone],
            'endereco' => ['sometimes', 'nullable', 'string', 'max:200'],
            // Endereço em partes (formulário com CEP); null limpa o endereço.
            'enderecoDetalhado' => ['sometimes', 'nullable', 'array'],
            'enderecoDetalhado.cep' => ['required_with:enderecoDetalhado', 'string', 'regex:/^\d{5}-?\d{3}$/'],
            'enderecoDetalhado.logradouro' => ['required_with:enderecoDetalhado', 'string', 'max:160'],
            'enderecoDetalhado.numero' => ['required_with:enderecoDetalhado', 'string', 'max:20'],
            'enderecoDetalhado.complemento' => ['nullable', 'string', 'max:80'],
            'enderecoDetalhado.bairro' => ['required_with:enderecoDetalhado', 'string', 'max:80'],
            'enderecoDetalhado.cidade' => ['required_with:enderecoDetalhado', 'string', 'max:80'],
            'enderecoDetalhado.uf' => ['required_with:enderecoDetalhado', Rule::in(Endereco::UFS)],
            // Ponto exato marcado no mapa do painel; null volta a localizar pelo endereço.
            'localizacao' => ['sometimes', 'nullable', 'array'],
            'localizacao.lat' => ['required_with:localizacao', 'numeric', 'between:-34,6'],
            'localizacao.lng' => ['required_with:localizacao', 'numeric', 'between:-74,-28'],
            // Sempre os 7 dias, na ordem — o índice é o dia da semana.
            'horarios' => ['sometimes', 'array', 'size:7'],
            'horarios.*.aberto' => ['required', 'boolean'],
            'horarios.*.inicioMin' => ['required', 'integer', 'min:0', 'max:1439'],
            'horarios.*.fimMin' => ['required', 'integer', 'gt:horarios.*.inicioMin', 'max:1440'],
        ], [
            'horarios.size' => 'Os horários devem cobrir os 7 dias da semana.',
            'horarios.*.fimMin.gt' => 'O fechamento deve ser depois da abertura.',
            'enderecoDetalhado.cep.required_with' => 'Informe o CEP.',
            'enderecoDetalhado.cep.regex' => 'CEP inválido: use os 8 números.',
            'enderecoDetalhado.logradouro.required_with' => 'Informe a rua.',
            'enderecoDetalhado.numero.required_with' => 'Informe o número (ou S/N).',
            'enderecoDetalhado.bairro.required_with' => 'Informe o bairro.',
            'enderecoDetalhado.cidade.required_with' => 'Informe a cidade.',
            'enderecoDetalhado.uf.required_with' => 'Escolha o estado (UF).',
            'enderecoDetalhado.uf.in' => 'Escolha o estado (UF).',
            'localizacao.*.required_with' => 'Marque o ponto no mapa.',
            'localizacao.*.numeric' => 'Ponto do mapa inválido. Marque de novo.',
            'localizacao.*.between' => 'O ponto precisa ficar no Brasil.',
        ]);

        $barbearia = $this->barbearia();

        $ponto = $data['localizacao'] ?? null;
        if ($ponto !== null && ! $this->teraEndereco($barbearia, $data)) {
            throw ValidationException::withMessages(['localizacao' => 'Informe o endereço antes de marcar o ponto no mapa.']);
        }
        $lugarAntes = $this->lugar($barbearia);

        $barbearia->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'cnpj' => $data['cnpj'] ?? null,
            'whatsapp' => $data['whatsapp'] ?? null,
            'horarios' => isset($data['horarios']) ? $this->normalizarHorarios($data['horarios']) : null,
        ], fn ($v) => $v !== null));

        if (array_key_exists('enderecoDetalhado', $data)) {
            $barbearia->update($this->enderecoParaSalvar($data['enderecoDetalhado']));
        } elseif (array_key_exists('endereco', $data)) {
            // Endereço em texto livre (fluxo antigo): as partes deixam de valer.
            $barbearia->update(['endereco' => $data['endereco'], ...array_fill_keys(self::PARTES, null)]);
        }

        // Endereço trocado sem marcar de novo: o ponto antigo deixa de valer (o
        // mapa do site apontaria para o lugar errado). Complemento não muda o lugar.
        if (array_key_exists('localizacao', $data)) {
            $barbearia->update([
                'latitude' => $ponto === null ? null : round((float) $ponto['lat'], 6),
                'longitude' => $ponto === null ? null : round((float) $ponto['lng'], 6),
            ]);
        } elseif ($this->lugar($barbearia) !== $lugarAntes) {
            $barbearia->update(['latitude' => null, 'longitude' => null]);
        }

        // Mudança de horário de funcionamento é sensível (afeta disponibilidade).
        if (isset($data['horarios'])) {
            TenantAudit::log('schedule_changed', 'tenant', $barbearia->id, ['scope' => 'barbershop_hours']);
        }

        return response()->json($this->payload($barbearia->fresh()));
    }

    private const PARTES = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];

    /**
     * Partes do endereço + a linha completa que o site mostra e o mapa localiza.
     *
     * @param  array<string, mixed>|null  $partes
     * @return array<string, ?string>
     */
    private function enderecoParaSalvar(?array $partes): array
    {
        if ($partes === null) {
            return ['endereco' => null, ...array_fill_keys(self::PARTES, null)];
        }

        $limpo = [
            'cep' => preg_replace('/\D/', '', (string) $partes['cep']),
            'logradouro' => trim((string) $partes['logradouro']),
            'numero' => trim((string) $partes['numero']),
            'complemento' => filled($partes['complemento'] ?? null) ? trim((string) $partes['complemento']) : null,
            'bairro' => trim((string) $partes['bairro']),
            'cidade' => trim((string) $partes['cidade']),
            'uf' => strtoupper((string) $partes['uf']),
        ];

        return [...$limpo, 'endereco' => Endereco::linha($limpo)];
    }

    /** O endereço continua preenchido depois deste pedido (o ponto precisa de um). */
    private function teraEndereco(Tenant $barbearia, array $data): bool
    {
        if (array_key_exists('enderecoDetalhado', $data)) {
            return $data['enderecoDetalhado'] !== null;
        }
        if (array_key_exists('endereco', $data)) {
            return filled($data['endereco']);
        }

        return filled($barbearia->endereco);
    }

    /** Onde a barbearia fica, sem o complemento ("sala 4" não muda o ponto no mapa). */
    private function lugar(Tenant $barbearia): string
    {
        $partes = $barbearia->enderecoEstruturado();
        if ($partes === null) {
            return mb_strtolower(trim((string) $barbearia->endereco));
        }
        unset($partes['complemento']);

        return mb_strtolower(implode('|', array_map('trim', $partes)));
    }

    /** Perfil = o tenant do contexto atual (resolvido pelo subdomínio). */
    private function barbearia(): Tenant
    {
        return app(CurrentTenant::class)->getOrFail();
    }

    /**
     * @param  array<int, array<string, mixed>>  $horarios
     * @return list<array{aberto: bool, inicioMin: int, fimMin: int}>
     */
    private function normalizarHorarios(array $horarios): array
    {
        return array_map(fn ($dia) => [
            'aberto' => (bool) $dia['aberto'],
            'inicioMin' => (int) $dia['inicioMin'],
            'fimMin' => (int) $dia['fimMin'],
        ], array_values($horarios));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Tenant $barbearia): array
    {
        return [
            'id' => $barbearia->id,
            'nome' => $barbearia->nome,
            'cnpj' => $barbearia->cnpj,
            'whatsapp' => $barbearia->whatsapp,
            'endereco' => $barbearia->endereco,
            // Partes do endereço (null = só texto livre antigo ou nenhum).
            'enderecoDetalhado' => $barbearia->enderecoEstruturado(),
            // Ponto marcado no mapa do painel: o iframe e o "Como chegar" usam as coordenadas.
            'localizacao' => $barbearia->localizacao(),
            // Público: a área do cliente mostra (ou esconde) o cartão de selos.
            'fidelidade' => $barbearia->fidelidade(),
            'horarios' => array_map(
                fn (int $dia) => $barbearia->horarioDoDia($dia),
                range(0, 6),
            ),
            // O site público só abre quando há serviço, profissional e horário;
            // antes disso mostra "em preparação" (nada de barbearia vazia no ar).
            'pronto' => TenantReadinessService::for($barbearia)->isBookingReady(),
            // Regras que o cliente precisa ver (agendamento e cancelamento). As
            // configurações completas continuam só para o dono.
            // Tema e cor de destaque do site (o visual padrão sem o recurso no plano).
            'aparencia' => $barbearia->aparenciaDoSite(),
            'regras' => [
                'allowNoPreference' => (bool) $barbearia->allow_no_preference,
                'allowReschedule' => (bool) $barbearia->allow_reschedule,
                'allowCancellation' => (bool) $barbearia->allow_cancellation,
                'cancellationLimitHours' => (int) $barbearia->cancellation_limit_hours,
                // Janela de agendamento: o site oferece só o que a API aceita.
                'maxAdvanceDays' => (int) $barbearia->max_advance_days,
                'minAdvanceMinutes' => (int) $barbearia->min_advance_minutes,
                'slotMinutes' => max(5, (int) ($barbearia->slot_minutes ?: 30)),
                'cancelamentoTardio' => ProtecaoFaltas::for($barbearia)->retemSinalNoCancelamentoTardio() ? 'reter_sinal' : 'bloquear',
                'whatsappAtivo' => WhatsAppStatus::configurado($barbearia),
                // Venda de planos de assinatura pelo app (plano da plataforma + cartão na conta).
                'vendePlanos' => MembershipManager::vendaAberta($barbearia),
            ],
        ];
    }
}
