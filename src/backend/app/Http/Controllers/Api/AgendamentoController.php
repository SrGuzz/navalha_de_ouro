<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\AgendamentoResource;
use App\Models\Agendamento;
use App\Models\Barbearia;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Support\Expediente;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class AgendamentoController extends Controller
{
    public function index(Request $request)
    {
        $query = Agendamento::query();

        if ($request->filled('data')) {
            $query->whereDate('data', $request->query('data'));
        }
        // Intervalo (usado pelas visões de semana/mês da agenda).
        if ($request->filled('de') && $request->filled('ate')) {
            $query->whereBetween('data', [$request->query('de'), $request->query('ate')]);
        }
        if ($request->filled('clienteId')) {
            $query->where('cliente_id', $request->query('clienteId'));
        }
        if ($request->filled('barbeiroId')) {
            $query->where('barbeiro_id', $request->query('barbeiroId'));
        }

        return AgendamentoResource::collection($query->orderBy('inicio_min')->get());
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'clienteId' => ['nullable', 'string'],
            'clienteNome' => ['nullable', 'string'],
            'servicoId' => ['nullable', 'string'],
            'servicoNome' => ['required', 'string'],
            'barbeiroId' => ['required', 'string'],
            'data' => ['required', 'date'],
            'inicioMin' => ['required', 'integer'],
            'duracaoMin' => ['required', 'integer', 'min:1'],
            'status' => ['nullable', 'in:agendado,confirmado,andamento,concluido,cancelado,noshow,bloqueio'],
            'pago' => ['boolean'],
            'assinante' => ['boolean'],
            'observacoes' => ['nullable', 'string'],
            'formaPagamento' => ['nullable', 'string'],
        ]);

        $this->assertClientePodeAgendar($request);

        $this->assertNaoNoPassado($data['data']);
        $this->assertHorarioNaoPassou($data['data'], $data['inicioMin']);

        $this->assertDentroDoExpediente(
            $data['barbeiroId'],
            $data['data'],
            $data['inicioMin'],
            $data['duracaoMin'],
        );

        $this->assertSemConflito(
            $data['barbeiroId'],
            $data['data'],
            $data['inicioMin'],
            $data['duracaoMin'],
        );

        $agendamento = Agendamento::create([
            'barbearia_id' => config('barbearia.id'),
            'cliente_id' => $data['clienteId'] ?? null,
            'cliente_nome' => $data['clienteNome'] ?? null,
            'servico_id' => $data['servicoId'] ?? null,
            'servico_nome' => $data['servicoNome'],
            'barbeiro_id' => $data['barbeiroId'],
            'data' => $data['data'],
            'inicio_min' => $data['inicioMin'],
            'duracao_min' => $data['duracaoMin'],
            'status' => $data['status'] ?? 'agendado',
            'pago' => $data['pago'] ?? false,
            'assinante' => $data['assinante'] ?? false,
            'observacoes' => $data['observacoes'] ?? null,
            'forma_pagamento' => $data['formaPagamento'] ?? null,
        ]);

        return (new AgendamentoResource($agendamento))->response()->setStatusCode(201);
    }

    public function update(Request $request, Agendamento $agendamento)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'in:agendado,confirmado,andamento,concluido,cancelado,noshow,bloqueio'],
            'pago' => ['sometimes', 'boolean'],
            'formaPagamento' => ['sometimes', 'nullable', 'string'],
            'inicioMin' => ['sometimes', 'integer'],
            'duracaoMin' => ['sometimes', 'integer'],
            'data' => ['sometimes', 'date'],
            'observacoes' => ['sometimes', 'nullable', 'string'],
        ]);

        // Remarcar por PATCH passa pelas mesmas regras da criação: o horário
        // novo precisa caber no expediente e não colidir com outro.
        if (isset($data['data']) || isset($data['inicioMin']) || isset($data['duracaoMin'])) {
            $novaData = $data['data'] ?? $agendamento->data->toDateString();
            $novoInicio = (int) ($data['inicioMin'] ?? $agendamento->inicio_min);
            $novaDuracao = (int) ($data['duracaoMin'] ?? $agendamento->duracao_min);

            // Só barra o passado quando a remarcação muda a data — editar horário
            // ou status de um atendimento antigo (concluir, marcar falta) continua
            // liberado.
            if (isset($data['data'])) {
                $this->assertNaoNoPassado($novaData);
            }
            $this->assertHorarioNaoPassou($novaData, $novoInicio);

            $this->assertDentroDoExpediente($agendamento->barbeiro_id, $novaData, $novoInicio, $novaDuracao);
            $this->assertSemConflito($agendamento->barbeiro_id, $novaData, $novoInicio, $novaDuracao, $agendamento->id);
        }

        // Guardado antes do update: os efeitos colaterais abaixo (visita,
        // selo, crédito) só valem na transição, não a cada PATCH repetido.
        $statusAnterior = $agendamento->status;
        $novoStatus = $data['status'] ?? null;
        $mudouStatus = $novoStatus !== null && $novoStatus !== $statusAnterior;

        $agendamento->update(array_filter([
            'status' => $data['status'] ?? null,
            'pago' => array_key_exists('pago', $data) ? $data['pago'] : null,
            'forma_pagamento' => $data['formaPagamento'] ?? null,
            'inicio_min' => $data['inicioMin'] ?? null,
            'duracao_min' => $data['duracaoMin'] ?? null,
            'data' => $data['data'] ?? null,
            'observacoes' => $data['observacoes'] ?? null,
        ], fn ($v) => $v !== null));

        // Ao concluir, credita selo de fidelidade e conta a visita. O teto do
        // selo é aplicado em PHP porque LEAST() não existe no SQLite — driver
        // padrão do .env.example e da suíte de testes.
        if ($mudouStatus && $novoStatus === 'concluido' && $agendamento->cliente_id) {
            $cliente = Cliente::find($agendamento->cliente_id);
            if ($cliente) {
                $cliente->update([
                    'visitas' => $cliente->visitas + 1,
                    'fidelidade_selos' => min($cliente->fidelidade_selos + 1, 10),
                ]);
            }
        }

        // Cancelar mantém o agendamento no histórico (some da agenda só o
        // horário, que volta a ficar livre) e devolve o valor pago em crédito.
        if ($mudouStatus && $novoStatus === 'cancelado') {
            $this->devolverCreditoSePago($agendamento);
        }

        return new AgendamentoResource($agendamento->fresh());
    }

    public function destroy(Agendamento $agendamento)
    {
        $this->devolverCreditoSePago($agendamento);

        $agendamento->delete();

        return response()->noContent();
    }

    /**
     * Política de reembolso: horário pago que não será prestado gera crédito
     * integral na conta do cliente (o valor é aproximado pelo serviço
     * vinculado, quando houver).
     */
    private function devolverCreditoSePago(Agendamento $agendamento): void
    {
        if (! $agendamento->pago || ! $agendamento->cliente_id || ! $agendamento->servico_id) {
            return;
        }

        $preco = optional($agendamento->servico)->preco ?? 0;
        if ($preco > 0) {
            Cliente::where('id', $agendamento->cliente_id)
                ->update(['creditos' => DB::raw("creditos + {$preco}")]);
        }
    }

    /**
     * Quando o agendamento é feito pelo próprio cliente (requisição com token de
     * cliente), exige telefone cadastrado — espelha o bloqueio da área do
     * cliente. Não afeta o admin/recepção (token de User) nem o fluxo interno,
     * que podem agendar para clientes sem telefone (ex.: encaixe/walk-in).
     */
    private function assertClientePodeAgendar(Request $request): void
    {
        $autenticado = $request->user('sanctum');

        if ($autenticado instanceof Cliente && blank($autenticado->telefone)) {
            throw ValidationException::withMessages([
                'telefone' => 'Cadastre seu telefone antes de agendar.',
            ]);
        }
    }

    /**
     * Não deixa marcar (ou remarcar) para um dia que já passou. "Hoje" é o dia
     * no fuso da barbearia, não em UTC — senão à noite o próprio dia já contaria
     * como passado. Compara só a data: um horário mais cedo de hoje ainda é hoje.
     */
    private function assertNaoNoPassado(string $data): void
    {
        $tz = config('barbearia.timezone');
        $dia = Carbon::parse($data, $tz)->startOfDay();
        $hoje = Carbon::now($tz)->startOfDay();

        if ($dia->lt($hoje)) {
            throw ValidationException::withMessages([
                'data' => 'Não é possível agendar em uma data que já passou.',
            ]);
        }
    }

    /**
     * Quando o agendamento é para hoje, o horário de início não pode já ter
     * passado no relógio da barbearia. Em outros dias não há corte por horário
     * (o passado inteiro já é barrado por assertNaoNoPassado).
     */
    private function assertHorarioNaoPassou(string $data, int $inicio): void
    {
        $tz = config('barbearia.timezone');
        $agora = Carbon::now($tz);

        if (! Carbon::parse($data, $tz)->isSameDay($agora)) {
            return;
        }

        $agoraMin = $agora->hour * 60 + $agora->minute;
        if ($inicio < $agoraMin) {
            throw ValidationException::withMessages([
                'inicioMin' => 'Esse horário de hoje já passou. Escolha um horário mais tarde.',
            ]);
        }
    }

    /**
     * O agendamento precisa caber ao mesmo tempo no funcionamento da barbearia
     * e na escala do barbeiro. Sem isto, a API aceitava marcar em dia fechado
     * ou em dia de folga do profissional.
     */
    private function assertDentroDoExpediente(string $barbeiroId, string $data, int $inicio, int $duracao): void
    {
        $fim = $inicio + $duracao;
        $diaSemana = Carbon::parse($data)->dayOfWeek;
        $nomeDia = Expediente::DIAS_CURTOS[$diaSemana];

        $barbearia = Barbearia::find(config('barbearia.id'));
        $funcionamento = $barbearia
            ? $barbearia->horarioDoDia($diaSemana)
            : Expediente::horariosPadrao()[$diaSemana];

        if (! $funcionamento['aberto']) {
            throw ValidationException::withMessages([
                'data' => "A barbearia não abre neste dia da semana ({$nomeDia}).",
            ]);
        }

        if ($inicio < $funcionamento['inicioMin'] || $fim > $funcionamento['fimMin']) {
            $abre = Expediente::formatarMinutos($funcionamento['inicioMin']);
            $fecha = Expediente::formatarMinutos($funcionamento['fimMin']);
            throw ValidationException::withMessages([
                'inicioMin' => "Fora do horário de funcionamento ({$nomeDia}: {$abre}–{$fecha}).",
            ]);
        }

        $barbeiro = Barbeiro::find($barbeiroId);
        if (! $barbeiro) {
            return;
        }

        if (! $barbeiro->trabalhaEm($diaSemana)) {
            throw ValidationException::withMessages([
                'data' => "{$barbeiro->nome} não trabalha em {$nomeDia}. Escala: {$barbeiro->horario}.",
            ]);
        }

        if ($inicio < $barbeiro->inicio_min || $fim > $barbeiro->fim_min) {
            throw ValidationException::withMessages([
                'inicioMin' => "Fora da escala de {$barbeiro->nome} ({$barbeiro->horario}).",
            ]);
        }
    }

    private function assertSemConflito(
        string $barbeiroId,
        string $data,
        int $inicio,
        int $duracao,
        ?string $ignorarId = null,
    ): void {
        $fim = $inicio + $duracao;

        // No-show e cancelado não seguram o horário: a vaga volta a ficar livre.
        $conflito = Agendamento::where('barbeiro_id', $barbeiroId)
            ->whereDate('data', $data)
            ->whereNotIn('status', ['noshow', 'cancelado'])
            ->when($ignorarId, fn ($q) => $q->where('id', '!=', $ignorarId))
            ->get()
            ->first(function (Agendamento $a) use ($inicio, $fim) {
                $aFim = $a->inicio_min + $a->duracao_min;
                return $inicio < $aFim && $a->inicio_min < $fim;
            });

        if ($conflito) {
            throw ValidationException::withMessages([
                'inicioMin' => 'Este horário conflita com outro agendamento do barbeiro.',
            ]);
        }
    }
}
