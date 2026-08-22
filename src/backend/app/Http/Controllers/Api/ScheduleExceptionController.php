<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Barbeiro;
use App\Models\ScheduleException;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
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

    public function store(Request $request)
    {
        $data = $request->validate([
            'barbeiroId' => ['nullable', 'string'],
            'data' => ['required', 'date'],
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

        $excecao = ScheduleException::create([
            'barbeiro_id' => $data['barbeiroId'] ?? null,
            'data' => $data['data'],
            'dia_inteiro' => $diaInteiro,
            'inicio_min' => $diaInteiro ? null : $data['inicioMin'],
            'fim_min' => $diaInteiro ? null : $data['fimMin'],
            'tipo' => $data['tipo'],
            'motivo' => $data['motivo'] ?? null,
        ]);

        TenantAudit::log('schedule_changed', 'schedule_exception', $excecao->id, [
            'tipo' => $excecao->tipo,
            'data' => $excecao->data->toDateString(),
            'barbeiro_id' => $excecao->barbeiro_id,
        ]);

        return response()->json($this->payload($excecao), 201);
    }

    public function destroy(ScheduleException $scheduleException)
    {
        $scheduleException->delete();

        TenantAudit::log('schedule_changed', 'schedule_exception', $scheduleException->id, ['deleted' => true]);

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
