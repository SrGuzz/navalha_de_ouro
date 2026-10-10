<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Rules\BrazilianPhone;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipManager;
use App\Support\Tenant\ProtecaoFaltas;
use App\Support\Tenant\TenantAudit;
use App\Support\Tenant\TenantReadinessService;
use App\Support\WhatsApp\PhoneNumber;
use App\Support\WhatsApp\WhatsAppStatus;
use Illuminate\Http\Request;

class BarbeariaController extends Controller
{
    public function show()
    {
        return response()->json($this->payload($this->barbearia()));
    }

    public function update(Request $request)
    {
        if ($request->filled('whatsapp') && PhoneNumber::isValid($request->input('whatsapp'))) {
            $request->merge(['whatsapp' => PhoneNumber::format($request->input('whatsapp'))]);
        }

        $data = $request->validate([
            'nome' => ['sometimes', 'string', 'min:3', 'max:120'],
            'cnpj' => ['sometimes', 'nullable', 'string', 'max:20'],
            'whatsapp' => ['sometimes', 'nullable', 'string', 'max:20', new BrazilianPhone],
            'endereco' => ['sometimes', 'nullable', 'string', 'max:200'],
            // Sempre os 7 dias, na ordem — o índice é o dia da semana.
            'horarios' => ['sometimes', 'array', 'size:7'],
            'horarios.*.aberto' => ['required', 'boolean'],
            'horarios.*.inicioMin' => ['required', 'integer', 'min:0', 'max:1439'],
            'horarios.*.fimMin' => ['required', 'integer', 'gt:horarios.*.inicioMin', 'max:1440'],
        ], [
            'horarios.size' => 'Os horários devem cobrir os 7 dias da semana.',
            'horarios.*.fimMin.gt' => 'O fechamento deve ser depois da abertura.',
        ]);

        $barbearia = $this->barbearia();

        $barbearia->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'cnpj' => $data['cnpj'] ?? null,
            'whatsapp' => $data['whatsapp'] ?? null,
            'endereco' => $data['endereco'] ?? null,
            'horarios' => isset($data['horarios']) ? $this->normalizarHorarios($data['horarios']) : null,
        ], fn ($v) => $v !== null));

        // Mudança de horário de funcionamento é sensível (afeta disponibilidade).
        if (isset($data['horarios'])) {
            TenantAudit::log('schedule_changed', 'tenant', $barbearia->id, ['scope' => 'barbershop_hours']);
        }

        return response()->json($this->payload($barbearia->fresh()));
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
