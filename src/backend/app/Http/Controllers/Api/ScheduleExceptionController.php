<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Jobs\NotifyWaitlist;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\ScheduleException;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * CRUD das exceções de agenda (folga/férias/feriado/bloqueio/ausência). Tudo é
 * escopado ao tenant pelo BelongsToTenant. `barbeiro_id` null vale para a
 * barbearia inteira; preenchido, só para aquele profissional.
 */
class ScheduleExceptionController extends Controller
{
    public function index(Request $request)
    {
        $query = ScheduleException::query();

        if ($request->filled('barbeiroId')) {
            $query->where('barbeiro_id', $request->query('barbeiroId'));
        }
        if ($request->filled('de') && $request->filled('ate')) {
            $query->whereBetween('data', [$request->query('de'), $request->query('ate')]);
        }

        return response()->json(
            $query->orderBy('data')->get()->map(fn (ScheduleException $e) => $this->payload($e))
        );
    }

    /** Período máximo de uma vez (férias longas viram mais de um cadastro). */
    private const MAX_DIAS = 92;

    public function store(Request $request)
    {
        $data = $request->validate([
            'barbeiroId' => ['nullable', 'string'],
            'data' => ['required', 'date'],
            // Opcional: último dia do período (férias, folga de vários dias).
            'ate' => ['nullable', 'date', 'after_or_equal:data'],
            'diaInteiro' => ['sometimes', 'boolean'],
            'inicioMin' => ['nullable', 'integer', 'min:0', 'max:1439'],
            'fimMin' => ['nullable', 'integer', 'gt:inicioMin', 'max:1440'],
            'tipo' => ['required', Rule::in(['folga', 'ferias', 'feriado', 'bloqueio', 'ausencia'])],
            'motivo' => ['nullable', 'string', 'max:200'],
        ]);

        // Barbeiro (quando informado) precisa ser do próprio tenant. Barbeiro::find
        // já vem escopado pelo global scope; ausência = tentativa cruzada/ inválida.
        if (! empty($data['barbeiroId']) && ! Barbeiro::find($data['barbeiroId'])) {
            throw ValidationException::withMessages([
                'barbeiroId' => 'Barbeiro inválido.',
            ]);
        }

        $diaInteiro = $data['diaInteiro'] ?? true;

        // Faixa de horário só faz sentido quando não é o dia inteiro.
        if (! $diaInteiro && ($data['inicioMin'] === null || $data['fimMin'] === null)) {
            throw ValidationException::withMessages([
                'inicioMin' => 'Informe início e fim quando não for o dia inteiro.',
            ]);
        }

        $inicio = Carbon::parse($data['data'])->startOfDay();
        $fim = Carbon::parse($data['ate'] ?? $data['data'])->startOfDay();
        if ($inicio->diffInDays($fim) + 1 > self::MAX_DIAS) {
            throw ValidationException::withMessages([
                'ate' => 'Cadastre no máximo '.self::MAX_DIAS.' dias de uma vez.',
            ]);
        }

        // Um registro por dia (a disponibilidade consulta por data); tudo ou nada.
        $criadas = DB::transaction(function () use ($data, $diaInteiro, $inicio, $fim) {
            $lista = [];
            for ($dia = $inicio->copy(); $dia->lte($fim); $dia->addDay()) {
                $lista[] = ScheduleException::create([
                    'barbeiro_id' => $data['barbeiroId'] ?? null,
                    'data' => $dia->toDateString(),
                    'dia_inteiro' => $diaInteiro,
                    'inicio_min' => $diaInteiro ? null : $data['inicioMin'],
                    'fim_min' => $diaInteiro ? null : $data['fimMin'],
                    'tipo' => $data['tipo'],
                    'motivo' => $data['motivo'] ?? null,
                ]);
            }

            return $lista;
        });

        foreach ($criadas as $excecao) {
            TenantAudit::log('schedule_changed', 'schedule_exception', $excecao->id, [
                'tipo' => $excecao->tipo,
                'data' => $excecao->data->toDateString(),
                'barbeiro_id' => $excecao->barbeiro_id,
            ]);
        }

        // Horários já marcados no período NÃO são cancelados automaticamente:
        // a equipe é avisada para remarcar ou cancelar com o cliente.
        $afetados = $this->agendamentosAfetados($criadas);

        $corpo = $this->payload($criadas[0]) + [
            'criadas' => array_map(fn (ScheduleException $e) => $this->payload($e), $criadas),
            'agendamentosAfetados' => $afetados,
        ];

        return response()->json($corpo, 201);
    }

    /**
     * Agendamentos ativos que caem nas exceções recém-criadas.
     *
     * @param  list<ScheduleException>  $excecoes
     */
    private function agendamentosAfetados(array $excecoes): int
    {
        $total = 0;
        foreach ($excecoes as $e) {
            $total += Agendamento::whereDate('data', $e->data->toDateString())
                ->when($e->barbeiro_id, fn ($q) => $q->where('barbeiro_id', $e->barbeiro_id))
                ->whereNotIn('status', ['cancelado', 'noshow', 'bloqueio'])
                ->get(['inicio_min', 'duracao_min'])
                ->filter(fn (Agendamento $a) => $e->cobre((int) $a->inicio_min, (int) $a->inicio_min + (int) $a->duracao_min))
                ->count();
        }

        return $total;
    }

    public function destroy(ScheduleException $scheduleException)
    {
        $scheduleException->delete();

        TenantAudit::log('schedule_changed', 'schedule_exception', $scheduleException->id, ['deleted' => true]);

        // A folga/bloqueio removido libera horários: avisa a lista de espera do dia.
        $data = $scheduleException->data->toDateString();
        $barbeiros = $scheduleException->barbeiro_id
            ? [$scheduleException->barbeiro_id]
            : Barbeiro::where('ativo', true)->pluck('id')->all();
        foreach ($barbeiros as $barbeiroId) {
            NotifyWaitlist::dispatch($scheduleException->tenant_id, $barbeiroId, $data);
        }

        return response()->noContent();
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(ScheduleException $e): array
    {
        return [
            'id' => $e->id,
            'barbeiroId' => $e->barbeiro_id,
            'data' => $e->data->toDateString(),
            'diaInteiro' => (bool) $e->dia_inteiro,
            'inicioMin' => $e->inicio_min,
            'fimMin' => $e->fim_min,
            'tipo' => $e->tipo,
            'motivo' => $e->motivo,
        ];
    }
}
