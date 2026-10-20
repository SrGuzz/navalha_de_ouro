<?php

namespace App\Support\Tenant;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\ScheduleException;
use App\Support\CurrentTenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Cálculo de horários disponíveis no BACKEND (fonte da verdade). Respeita, em
 * conjunto: horário da barbearia, escala do barbeiro, exceções de agenda,
 * agendamentos existentes e antecedência mínima. Roda sob o contexto do tenant.
 */
class AvailabilityService
{
    /**
     * @return list<array{inicioMin: int, hora: string}>
     */
    public function slots(string $barbeiroId, string $data, int $duracaoMin, ?string $ignoreAppointmentId = null): array
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $tz = $tenant->timezone ?: config('tenant.timezone');
        $dia = Carbon::parse($data, $tz);
        $diaSemana = $dia->dayOfWeek;

        $func = $tenant->horarioDoDia($diaSemana);
        if (! $func['aberto']) {
            return [];
        }

        $barbeiro = Barbeiro::find($barbeiroId);
        if (! $barbeiro || ! $barbeiro->trabalhaEm($diaSemana)) {
            return [];
        }

        // Janela efetiva = interseção barbearia ∩ escala do barbeiro.
        $inicio = max((int) $func['inicioMin'], (int) $barbeiro->inicio_min);
        $fim = min((int) $func['fimMin'], (int) $barbeiro->fim_min);
        $slot = max(5, (int) ($tenant->slot_minutes ?: 30));

        $ocupados = Agendamento::where('barbeiro_id', $barbeiroId)
            ->whereDate('data', $data)
            ->when($ignoreAppointmentId, fn ($q) => $q->where('id', '!=', $ignoreAppointmentId))
            ->whereNotIn('status', ['noshow', 'cancelado'])
            ->get(['inicio_min', 'duracao_min']);

        $excecoes = ScheduleException::whereDate('data', $data)
            ->where(fn ($q) => $q->whereNull('barbeiro_id')->orWhere('barbeiro_id', $barbeiroId))
            ->get();

        // Corte por antecedência mínima quando a data é hoje.
        $agora = Carbon::now($tz);
        $ehHoje = $dia->isSameDay($agora);
        $minAgora = $ehHoje ? ($agora->hour * 60 + $agora->minute) + (int) $tenant->min_advance_minutes : -1;

        $slots = [];
        for ($t = $inicio; $t + $duracaoMin <= $fim; $t += $slot) {
            $fimSlot = $t + $duracaoMin;

            if ($ehHoje && $t < $minAgora) {
                continue;
            }
            if ($barbeiro->colideComIntervalo($t, $fimSlot)
                || $this->colideComAgendamento($ocupados, $t, $fimSlot)
                || $this->colideComExcecao($excecoes, $t, $fimSlot)) {
                continue;
            }

            $slots[] = ['inicioMin' => $t, 'hora' => sprintf('%02d:%02d', intdiv($t, 60), $t % 60)];
        }

        return $slots;
    }

    /**
     * União dos horários livres de TODOS os barbeiros ativos ("sem preferência"):
     * um início entra se ao menos um barbeiro atende E está livre nele.
     *
     * @return list<array{inicioMin: int, hora: string}>
     */
    public function slotsQualquer(string $data, int $duracaoMin, ?string $ignoreAppointmentId = null): array
    {
        $porInicio = [];
        foreach (Barbeiro::where('ativo', true)->get(['id']) as $b) {
            foreach ($this->slots($b->id, $data, $duracaoMin, $ignoreAppointmentId) as $slot) {
                $porInicio[$slot['inicioMin']] = $slot;
            }
        }
        ksort($porInicio);

        return array_values($porInicio);
    }

    /**
     * Primeiro barbeiro ativo (ordem estável por id) que atende E está livre no
     * início pedido — usado quando o cliente escolhe "sem preferência". Retorna
     * null se nenhum estiver disponível.
     */
    public function barbeiroDisponivelPara(string $data, int $inicioMin, int $duracaoMin, ?array $eligibleIds = null): ?string
    {
        foreach (Barbeiro::where('ativo', true)->when($eligibleIds !== null, fn ($q) => $q->whereIn('id', $eligibleIds))->orderBy('id')->get(['id']) as $b) {
            foreach ($this->slots($b->id, $data, $duracaoMin) as $slot) {
                if ($slot['inicioMin'] === $inicioMin) {
                    return $b->id;
                }
            }
        }

        return null;
    }

    /**
     * @param  Collection<int, Agendamento>  $ocupados
     */
    private function colideComAgendamento($ocupados, int $inicio, int $fim): bool
    {
        return $ocupados->contains(function (Agendamento $a) use ($inicio, $fim) {
            $aFim = $a->inicio_min + $a->duracao_min;

            return $inicio < $aFim && $a->inicio_min < $fim;
        });
    }

    /**
     * @param  Collection<int, ScheduleException>  $excecoes
     */
    private function colideComExcecao($excecoes, int $inicio, int $fim): bool
    {
        return $excecoes->contains(fn (ScheduleException $e) => $e->cobre($inicio, $fim));
    }
}
