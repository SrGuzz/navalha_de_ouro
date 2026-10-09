<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ListaEsperaResource;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\ListaEspera;
use App\Models\Servico;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Lista de espera. O cliente entra/sai da própria lista; a equipe vê todos os
 * pedidos, inclui alguém pelo balcão e marca como atendido ou cancelado.
 */
class ListaEsperaController extends Controller
{
    /** Até quantos dias à frente se entra na lista. */
    private const DIAS_A_FRENTE = 60;

    /** Pedidos em aberto por cliente (evita usar a lista como reserva em massa). */
    private const MAX_ATIVOS_POR_CLIENTE = 5;

    public function index(Request $request)
    {
        $hoje = $this->hoje();
        $query = ListaEspera::with(['cliente', 'servico', 'barbeiro'])
            ->whereDate('data', '>=', $request->query('de', $hoje))
            ->orderBy('data')
            ->orderBy('created_at');

        if ($request->user() instanceof Cliente) {
            $query->where('cliente_id', $request->user()->id)->whereIn('status', ListaEspera::ATIVOS);
        } else {
            if ($request->filled('data')) {
                $query->whereDate('data', $request->query('data'));
            }
            $query->whereIn('status', $request->boolean('todos') ? ['aguardando', 'avisado', 'atendido', 'cancelado'] : ListaEspera::ATIVOS);
        }

        return ListaEsperaResource::collection($query->limit(300)->get());
    }

    public function store(Request $request)
    {
        $actor = $request->user();
        $hoje = $this->hoje();
        $tenantId = app(CurrentTenant::class)->id();

        $data = $request->validate([
            'clienteId' => [$actor instanceof User ? 'required' : 'prohibited', 'string'],
            'data' => ['required', 'date', 'after_or_equal:'.$hoje, 'before_or_equal:'.Carbon::parse($hoje)->addDays(self::DIAS_A_FRENTE)->toDateString()],
            'servicoId' => ['nullable', 'string'],
            'barbeiroId' => ['nullable', 'string'],
            'periodo' => ['nullable', Rule::in(array_keys(ListaEspera::PERIODOS))],
            'observacao' => ['nullable', 'string', 'max:300'],
        ], [
            'clienteId.required' => 'Escolha o cliente.',
            'data.after_or_equal' => 'Escolha hoje ou um dia futuro.',
            'data.before_or_equal' => 'A lista de espera aceita até '.self::DIAS_A_FRENTE.' dias à frente.',
            'observacao.max' => 'Use até 300 caracteres na observação.',
        ]);

        $cliente = $actor instanceof Cliente ? $actor : Cliente::find($data['clienteId']);
        if (! $cliente) {
            throw ValidationException::withMessages(['clienteId' => 'Cliente não encontrado.']);
        }
        if ($actor instanceof Cliente && $cliente->estaBloqueado()) {
            throw ValidationException::withMessages(['data' => 'Seu cadastro não permite agendar online. Fale com a barbearia.']);
        }
        // Serviço/profissional do próprio tenant (o scope filtra) e ainda ativos.
        if (! empty($data['servicoId']) && ! Servico::whereKey($data['servicoId'])->where('ativo', true)->exists()) {
            throw ValidationException::withMessages(['servicoId' => 'Este serviço não está disponível.']);
        }
        if (! empty($data['barbeiroId']) && ! Barbeiro::whereKey($data['barbeiroId'])->where('ativo', true)->exists()) {
            throw ValidationException::withMessages(['barbeiroId' => 'Este profissional não está disponível.']);
        }

        $ativos = ListaEspera::where('cliente_id', $cliente->id)->whereIn('status', ListaEspera::ATIVOS)
            ->whereDate('data', '>=', $hoje);
        if ((clone $ativos)->whereDate('data', $data['data'])->exists()) {
            throw ValidationException::withMessages(['data' => $actor instanceof Cliente
                ? 'Você já está na lista de espera deste dia.'
                : 'Este cliente já está na lista de espera deste dia.']);
        }
        if ($ativos->count() >= self::MAX_ATIVOS_POR_CLIENTE) {
            throw ValidationException::withMessages(['data' => 'Limite de '.self::MAX_ATIVOS_POR_CLIENTE.' dias na lista de espera ao mesmo tempo.']);
        }

        $item = ListaEspera::create([
            'tenant_id' => $tenantId,
            'cliente_id' => $cliente->id,
            'servico_id' => $data['servicoId'] ?? null,
            'barbeiro_id' => $data['barbeiroId'] ?? null,
            'data' => $data['data'],
            'periodo' => $data['periodo'] ?? 'qualquer',
            'observacao' => $data['observacao'] ?? null,
            'status' => 'aguardando',
        ]);

        return (new ListaEsperaResource($item->load(['cliente', 'servico', 'barbeiro'])))->response()->setStatusCode(201);
    }

    /** Equipe: marcar como atendido/cancelado (ou voltar para aguardando). */
    public function update(Request $request, ListaEspera $listaEspera)
    {
        $data = $request->validate([
            'status' => ['required', Rule::in(['aguardando', 'atendido', 'cancelado'])],
        ]);

        $listaEspera->update(['status' => $data['status']]);

        return new ListaEsperaResource($listaEspera->load(['cliente', 'servico', 'barbeiro']));
    }

    /** Sair da lista (cliente: só o próprio pedido). Mantém o registro como cancelado. */
    public function destroy(Request $request, ListaEspera $listaEspera)
    {
        $actor = $request->user();
        if ($actor instanceof Cliente && $listaEspera->cliente_id !== $actor->id) {
            abort(403, 'Você só pode alterar a sua própria lista de espera.');
        }

        $listaEspera->update(['status' => 'cancelado']);

        return response()->noContent();
    }

    private function hoje(): string
    {
        $tenant = app(CurrentTenant::class)->getOrFail();

        return Carbon::now($tenant->timezone ?: config('tenant.timezone'))->toDateString();
    }
}
