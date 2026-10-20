<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Events\AppointmentCancelled;
use App\Events\AppointmentConfirmed;
use App\Events\AppointmentRescheduled;
use App\Http\Controllers\Controller;
use App\Http\Resources\AgendamentoOcupacaoResource;
use App\Http\Resources\AgendamentoResource;
use App\Jobs\NotifyWaitlist;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\ListaEspera;
use App\Models\Payment;
use App\Models\PaymentRefundOperation;
use App\Models\ScheduleException;
use App\Models\Servico;
use App\Models\Tenant;
use App\Models\TenantAuditLog;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Payments\MetodosOnline;
use App\Support\Payments\PaymentManager;
use App\Support\Payments\PaymentRefundService;
use App\Support\Push\AvisosDeAgendamento;
use App\Support\Tenant\AcessoDoBarbeiro;
use App\Support\Tenant\AvailabilityService;
use App\Support\Tenant\ProtecaoFaltas;
use App\Support\Tenant\TenantAudit;
use App\Support\Tenant\TenantReadinessService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AgendamentoController extends Controller
{
    /** Serviços adicionais por horário (além do principal). */
    private const MAX_ADICIONAIS = 3;

    /** Horário que o cliente ainda pode cancelar ou remarcar pelo site. */
    private const STATUS_EM_ABERTO = ['agendado', 'aguardando_pagamento', 'confirmado'];

    /**
     * Valida os serviços adicionais e devolve o snapshot de cada um. Ajusta
     * `servicoNome` ("Corte + Barba") e `duracaoMin` (soma) no payload.
     * No autoagendamento, também aplica o catálogo ao serviço único.
     *
     * @param  array<string, mixed>  $data
     * @return list<array{servicoId: string, nome: string, duracaoMin: int, preco: float}>
     */
    private function servicosAdicionais(array &$data, bool $principalDoCatalogo = false): array
    {
        $ids = array_values(array_filter($data['servicosAdicionais'] ?? []));
        if ($ids === [] && (! $principalDoCatalogo || empty($data['servicoId']))) {
            return [];
        }
        if (empty($data['servicoId'])) {
            throw ValidationException::withMessages(['servicoId' => 'Escolha o serviço principal.']);
        }
        if (in_array($data['servicoId'], $ids, true)) {
            throw ValidationException::withMessages(['servicosAdicionais' => 'O mesmo serviço foi escolhido duas vezes.']);
        }
        $principal = Servico::whereKey($data['servicoId'])->where('ativo', true)->first();
        if (! $principal) {
            throw ValidationException::withMessages(['servicoId' => 'Este serviço não está mais disponível.']);
        }
        $servicos = Servico::whereIn('id', $ids)->where('ativo', true)->get()->keyBy('id');
        if ($servicos->count() !== count($ids)) {
            throw ValidationException::withMessages(['servicosAdicionais' => 'Um dos serviços escolhidos não está mais disponível.']);
        }

        return $this->snapshotServicos($data, $principal, $servicos);
    }

    /** @return list<array{servicoId: string, nome: string, duracaoMin: int, preco: float}> */
    private function snapshotServicos(array &$data, Servico $principal, Collection $servicos): array
    {
        $ids = array_values(array_filter($data['servicosAdicionais'] ?? []));
        $adicionais = array_map(fn (string $id) => [
            'servicoId' => $id,
            'nome' => (string) $servicos[$id]->nome,
            'duracaoMin' => (int) $servicos[$id]->duracao_min,
            'preco' => (float) $servicos[$id]->preco,
        ], $ids);

        $data['servicoNome'] = implode(' + ', [$principal->nome, ...array_column($adicionais, 'nome')]);
        $data['duracaoMin'] = (int) $principal->duracao_min + array_sum(array_column($adicionais, 'duracaoMin'));

        return $adicionais;
    }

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
        if ($request->filled('barbeiroId')) {
            $query->where('barbeiro_id', $request->query('barbeiroId'));
        }

        $actor = $request->user();

        // Cliente: só enxerga OS PRÓPRIOS agendamentos em detalhe. Para montar a
        // grade de horários (wizard) pode ver a OCUPAÇÃO do dia — redigida, sem
        // dado pessoal de terceiros. Nunca lê a agenda cheia da barbearia.
        if ($actor instanceof Cliente) {
            if ($request->query('clienteId') === $actor->id) {
                return AgendamentoResource::collection(
                    $query->where('cliente_id', $actor->id)->orderBy('inicio_min')->get(),
                );
            }

            return AgendamentoOcupacaoResource::collection($query->orderBy('inicio_min')->get());
        }

        // The persisted professional link limits a barber before applying the
        // requested filters. A client shared with others does not broaden it.
        $query = app(AcessoDoBarbeiro::class)->agendamentos($query, $actor);
        if ($request->filled('clienteId')) {
            $query->where('cliente_id', $request->query('clienteId'));
        }

        return AgendamentoResource::collection($query->orderBy('inicio_min')->get());
    }

    /**
     * Horários disponíveis calculados no BACKEND (fonte da verdade). O frontend
     * apenas exibe — a criação revalida tudo de novo em store().
     */
    public function disponibilidade(Request $request, AvailabilityService $availability)
    {
        $data = $request->validate([
            'barbeiroId' => ['nullable', 'string'],
            'data' => ['required', 'date'],
            'duracaoMin' => ['required', 'integer', 'min:1'],
            'agendamentoId' => ['nullable', 'string', 'max:191'],
            'servicoId' => ['sometimes', 'required', 'string'],
        ]);

        if (isset($data['servicoId']) && ! Servico::whereKey($data['servicoId'])->where('ativo', true)->exists()) {
            throw ValidationException::withMessages([
                'servicoId' => 'Este serviço não está mais disponível.',
            ]);
        }

        $ignoreAppointmentId = $data['agendamentoId'] ?? null;
        if ($ignoreAppointmentId !== null) {
            $actor = $request->user('sanctum');
            abort_unless($actor instanceof Cliente || $actor instanceof User, 401);
            $agendamento = Agendamento::findOrFail($ignoreAppointmentId);
            if ($actor instanceof Cliente) {
                abort_unless($agendamento->cliente_id === $actor->id, 403);
            } else {
                app(AcessoDoBarbeiro::class)->exigirAgendamento($actor, $agendamento);
            }
        }

        // Sem barbeiro (ou "any") = sem preferência → união dos barbeiros ativos.
        $barbeiroId = $data['barbeiroId'] ?? null;
        $slots = ($barbeiroId === null || $barbeiroId === 'any')
            ? $availability->slotsQualquer($data['data'], $data['duracaoMin'], $ignoreAppointmentId)
            : $availability->slots($barbeiroId, $data['data'], $data['duracaoMin'], $ignoreAppointmentId);

        return response()->json(['slots' => $slots]);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'clienteId' => ['nullable', 'string'],
            'clienteNome' => ['nullable', 'string'],
            'servicoId' => [Rule::requiredIf($request->user() instanceof Cliente), 'nullable', 'string'],
            'servicoNome' => ['required', 'string'],
            'barbeiroId' => ['required', 'string'],
            'data' => ['required', 'date'],
            'inicioMin' => ['required', 'integer'],
            'duracaoMin' => ['required', 'integer', 'min:1'],
            'status' => ['nullable', 'in:agendado,aguardando_pagamento,confirmado,andamento,concluido,cancelado,noshow,bloqueio'],
            'pago' => ['boolean'],
            'assinante' => ['boolean'],
            'observacoes' => ['nullable', 'string'],
            'formaPagamento' => ['nullable', Rule::in(['pix', 'cartao', 'dinheiro', 'local', 'plano', 'antecipado'])],
            'servicosAdicionais' => ['nullable', 'array', 'max:'.self::MAX_ADICIONAIS],
            'servicosAdicionais.*' => ['string', 'distinct'],
        ], [
            'servicoId.required' => 'Escolha um serviço do catálogo.',
            'servicosAdicionais.max' => 'Escolha até '.self::MAX_ADICIONAIS.' serviços adicionais.',
            'servicosAdicionais.*.distinct' => 'O mesmo serviço foi escolhido duas vezes.',
        ]);

        $actor = $request->user();
        $principalDoCatalogo = $actor instanceof Cliente;
        if ($actor instanceof User) {
            app(AcessoDoBarbeiro::class)->exigirProfissional($actor, $data['barbeiroId']);
        }

        // Serviço inativo, excluído ou de outra barbearia não pode ser agendado.
        // A consulta respeita o tenant e ignora os excluídos.
        if (! empty($data['servicoId']) && ! Servico::whereKey($data['servicoId'])->where('ativo', true)->exists()) {
            throw ValidationException::withMessages([
                'servicoId' => 'Este serviço não está mais disponível.',
            ]);
        }

        // Vários serviços no mesmo horário: duração, nome e valor saem do
        // catálogo (nunca do navegador) e o horário precisa caber inteiro.
        // No autoagendamento, até o serviço único usa o snapshot do catálogo.
        // A equipe conserva o ajuste manual de nome/duração do serviço único.
        $data['adicionais'] = $this->servicosAdicionais($data, $principalDoCatalogo);

        // O cliente só agenda PARA SI: ignora qualquer clienteId do payload e usa
        // o próprio. A equipe (User) pode agendar para qualquer cliente.
        if ($actor instanceof Cliente) {
            // Barbearia ainda em configuração não recebe agendamento online.
            if (! TenantReadinessService::for(app(CurrentTenant::class)->getOrFail())->isBookingReady()) {
                throw ValidationException::withMessages([
                    'barbeiroId' => 'Esta barbearia ainda não está recebendo agendamentos online.',
                ]);
            }
            $data['clienteId'] = $actor->id;
            $data['clienteNome'] = $actor->nome;
            // O status inicial é do servidor (agendado; plano → confirmado).
            unset($data['status']);

            // Proteção contra faltas: bloqueado não agenda online; quem precisa
            // de sinal só agenda pagando online (PIX/cartão) ou pelo plano.
            if ($actor->estaBloqueado()) {
                throw ValidationException::withMessages([
                    'cliente' => 'Seu cadastro não permite agendar online. Fale com a barbearia.',
                ]);
            }
            if (ProtecaoFaltas::for(app(CurrentTenant::class)->getOrFail())->exigeSinal($actor)
                && ! in_array($data['formaPagamento'] ?? null, ['pix', 'cartao', 'antecipado', 'plano'], true)) {
                throw ValidationException::withMessages([
                    'formaPagamento' => 'Esta barbearia pede um sinal online para confirmar o horário. Pague com PIX ou cartão.',
                ]);
            }
        }

        // Estado financeiro e benefício nunca vêm do navegador. Nem cliente nem
        // painel podem declarar uma reserva como paga/assinante sem validação.
        $data['assinante'] = false;
        $data['pago'] = false;

        $clienteDoBeneficio = null;
        if (($data['formaPagamento'] ?? null) === 'plano') {
            if (empty($data['servicoId'])) {
                throw ValidationException::withMessages([
                    'servicoId' => 'Selecione um serviço para usar o benefício do plano.',
                ]);
            }

            $clienteDoBeneficio = $actor instanceof Cliente
                ? $actor
                : (! empty($data['clienteId']) ? Cliente::find($data['clienteId']) : null);

            if (! $clienteDoBeneficio) {
                throw ValidationException::withMessages([
                    'clienteId' => 'Selecione um cliente para usar o benefício do plano.',
                ]);
            }
        }

        $this->assertClientePodeAgendar($request);
        $this->assertFormaOnlineDisponivel($data['formaPagamento'] ?? null);
        $this->assertTelefoneVerificado($request);

        // Evita criar uma reserva órfã: clientes antigos podem não ter CPF e o
        // Asaas recusaria o PIX somente na etapa seguinte, deixando o horário
        // ocupado sem QR Code. Para PIX, valida antes de gravar o agendamento.
        if (($data['formaPagamento'] ?? null) === 'pix' && ! empty($data['clienteId'])) {
            $clientePix = Cliente::find($data['clienteId']);
            if (! $clientePix || ! filled($clientePix->cpf)) {
                throw ValidationException::withMessages([
                    'cpf' => 'Informe seu CPF no seu perfil para pagar com PIX.',
                ]);
            }
        }

        $this->assertNaoNoPassado($data['data']);
        $this->assertHorarioNaoPassou($data['data'], $data['inicioMin']);
        $this->assertDentroDaAntecedencia($data['data'], $data['inicioMin']);

        // "Sem preferência": o BACKEND escolhe um barbeiro que de fato atende e está
        // livre nesse horário — nunca um fixo (era isso que fazia cair num barbeiro
        // que não trabalha então). Respeita a política do tenant.
        if (($data['barbeiroId'] ?? null) === 'any') {
            if (! app(CurrentTenant::class)->getOrFail()->allow_no_preference) {
                throw ValidationException::withMessages([
                    'barbeiroId' => 'Escolha um profissional.',
                ]);
            }

            $eligibleIds = null;
            if ($clienteDoBeneficio && ($data['formaPagamento'] ?? null) === 'plano') {
                $preview = app(MembershipEntitlementService::class)->forService($clienteDoBeneficio, $data['servicoId'], $data['data'], false, null, (int) $data['inicioMin'], null, (int) $data['duracaoMin']);
                $eligibleIds = collect($preview['professionals'] ?? [])->where('canUse', true)->pluck('barberId')->all();
            }
            $escolhido = app(AvailabilityService::class)
                ->barbeiroDisponivelPara($data['data'], $data['inicioMin'], $data['duracaoMin'], $eligibleIds);

            if (! $escolhido) {
                throw ValidationException::withMessages([
                    'inicioMin' => 'Nenhum profissional disponível nesse horário.',
                ]);
            }

            $data['barbeiroId'] = $escolhido;
        }

        $this->assertDentroDoExpediente(
            $data['barbeiroId'],
            $data['data'],
            $data['inicioMin'],
            $data['duracaoMin'],
        );

        $this->assertSemExcecao(
            $data['barbeiroId'],
            $data['data'],
            $data['inicioMin'],
            $data['duracaoMin'],
        );

        // A checagem de conflito e a criação vivem na MESMA transação, com a linha
        // do barbeiro travada (lockForUpdate): duas reservas concorrentes do mesmo
        // horário serializam aqui, então a segunda revalida já vendo a primeira e
        // é rejeitada — sem dupla marcação. Pelo plano, a ordem segue barbeiro →
        // assinatura (local ou, na rede, a da origem): o último uso disputado por
        // duas unidades serializa na linha da assinatura da origem.
        $agendamento = DB::transaction(function () use ($data, $clienteDoBeneficio, $principalDoCatalogo) {
            $barber = Barbeiro::where('id', $data['barbeiroId'])->lockForUpdate()->first();
            if (! $barber || ! $barber->ativo) {
                throw ValidationException::withMessages(['barbeiroId' => 'Escolha um profissional ativo desta barbearia.']);
            }

            // Ordem global: barbeiro, serviços por id, assinatura. Desativação
            // só atualiza/soft-delete a linha do serviço. Revalidar sob lock
            // impede reservar serviço desativado durante a criação.
            $serviceIds = array_values(array_unique(array_filter([
                $data['servicoId'] ?? null,
                ...($data['servicosAdicionais'] ?? []),
            ], fn ($id) => $id !== null && $id !== '')));
            if ($serviceIds !== []) {
                $lockedServices = Servico::whereIn('id', $serviceIds)
                    ->orderBy('id')
                    ->lockForUpdate()
                    ->get()
                    ->keyBy('id');

                $mainServiceId = $data['servicoId'] ?? null;
                if ($mainServiceId !== null && (! $lockedServices->has($mainServiceId) || ! $lockedServices[$mainServiceId]->ativo)) {
                    throw ValidationException::withMessages(['servicoId' => 'Este serviço não está mais disponível.']);
                }

                foreach ($data['servicosAdicionais'] ?? [] as $additionalId) {
                    if (! $lockedServices->has($additionalId) || ! $lockedServices[$additionalId]->ativo) {
                        throw ValidationException::withMessages([
                            'servicosAdicionais' => 'Um dos serviços escolhidos não está mais disponível.',
                        ]);
                    }
                }

                if ($principalDoCatalogo || $data['adicionais'] !== []) {
                    // O catálogo pode ter mudado após a prévia/seleção de "any".
                    // Refaça o snapshot com as linhas travadas antes de validar
                    // a ocupação final e de consumir o benefício.
                    $data['adicionais'] = $this->snapshotServicos($data, $lockedServices[$mainServiceId], $lockedServices);
                    $this->assertDentroDoExpediente($data['barbeiroId'], $data['data'], $data['inicioMin'], $data['duracaoMin']);
                    $this->assertSemExcecao($data['barbeiroId'], $data['data'], $data['inicioMin'], $data['duracaoMin']);
                }
            }

            $this->assertSemConflito(
                $data['barbeiroId'],
                $data['data'],
                $data['inicioMin'],
                $data['duracaoMin'],
            );

            if ($clienteDoBeneficio && ($data['formaPagamento'] ?? null) === 'plano') {
                $beneficio = app(MembershipEntitlementService::class)->forService(
                    $clienteDoBeneficio,
                    $data['servicoId'],
                    $data['data'],
                    true,
                    null,
                    (int) $data['inicioMin'],
                    $data['barbeiroId'],
                    (int) $data['duracaoMin'],
                );

                if (! ($beneficio['canUse'] ?? false)) {
                    throw ValidationException::withMessages([
                        'formaPagamento' => $beneficio['message'] ?? 'Este serviço não pode ser usado pelo plano.',
                    ]);
                }

                $data['assinante'] = true;
                // Benefício consumido não é pagamento em dinheiro. Mantém pago=false
                // para cancelamento não gerar crédito financeiro indevido.
                $data['pago'] = false;
                $data['status'] = 'confirmado';
                // Uso novo registra a assinatura que deu o benefício e, na rede,
                // o serviço da origem (a contagem global não depende do mapeamento).
                $data['assinaturaId'] = $beneficio['_assinaturaId'] ?? null;
                $data['servicoOrigemId'] = $beneficio['_servicoOrigemId'] ?? null;
                $data['benefitVersionId'] = $beneficio['_benefitVersionId'] ?? null;
                $data['benefitGroupId'] = $beneficio['_benefitGroupId'] ?? null;
                // Extras do mesmo horário: cada um que o plano cobre (com saldo)
                // gasta o próprio uso; os demais são pagos na barbearia.
                $data['adicionais'] = app(MembershipEntitlementService::class)->cobrirAdicionais(
                    $clienteDoBeneficio, $data['servicoId'], $data['adicionais'], $data['data'], $data['barbeiroId'],
                );
            }

            return Agendamento::create([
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
                'servicos_adicionais' => $data['adicionais'] ?: null,
                'assinatura_id' => $data['assinaturaId'] ?? null,
                'servico_origem_id' => $data['servicoOrigemId'] ?? null,
                'benefit_version_id' => $data['benefitVersionId'] ?? null,
                'benefit_group_id' => $data['benefitGroupId'] ?? null,
            ]);
        });

        // Horário confirmado (AppointmentConfirmed) quando tem cliente — MAS não
        // quando ainda aguarda pagamento ONLINE (PIX / link antecipado): aí ele só
        // está confirmado depois que o pagamento entra (PaymentPaid →
        // ConfirmAppointment). O WhatsApp não manda confirmação: o cliente recebe
        // só o lembrete, na antecedência da barbearia.
        $aguardaPagamentoOnline = ! ($agendamento->pago ?? false)
            && in_array($agendamento->forma_pagamento, ['pix', 'antecipado'], true);

        if ($agendamento->cliente_id && ! $aguardaPagamentoOnline) {
            AppointmentConfirmed::dispatch($agendamento->tenant_id, $agendamento->id);
        }

        // Notificação do app para o profissional (e para o cliente, quando foi a
        // equipe que marcou). PIX ainda não pago avisa só quando o pagamento entrar.
        if (! $aguardaPagamentoOnline) {
            AvisosDeAgendamento::novo($agendamento, $actor);
        }

        // Quem estava na lista de espera desse dia e conseguiu horário sai dela.
        if ($agendamento->cliente_id && $agendamento->status !== 'cancelado') {
            ListaEspera::where('cliente_id', $agendamento->cliente_id)
                ->whereDate('data', $agendamento->data->toDateString())
                ->whereIn('status', ListaEspera::ATIVOS)
                ->update(['status' => 'atendido']);
        }

        return (new AgendamentoResource($agendamento))->response()->setStatusCode(201);
    }

    public function update(Request $request, Agendamento $agendamento)
    {
        // O cliente só altera (cancela/remarca) OS PRÓPRIOS agendamentos.
        $actor = $request->user();
        if ($actor instanceof User) {
            app(AcessoDoBarbeiro::class)->exigirAgendamento($actor, $agendamento);
        }
        if ($actor instanceof Cliente && $agendamento->cliente_id !== $actor->id) {
            abort(403, 'Você só pode alterar os seus próprios agendamentos.');
        }

        $data = $request->validate([
            'status' => ['sometimes', 'in:agendado,aguardando_pagamento,confirmado,andamento,concluido,cancelado,noshow,bloqueio'],
            'pago' => ['sometimes', 'boolean'],
            'formaPagamento' => ['sometimes', 'nullable', 'string'],
            'inicioMin' => ['sometimes', 'integer'],
            'duracaoMin' => ['sometimes', 'integer'],
            'data' => ['sometimes', 'date'],
            'observacoes' => ['sometimes', 'nullable', 'string'],
            'barbeiroId' => ['sometimes', 'string'],
        ]);

        // O cliente só cancela ou remarca. Pagamento, forma e observações são da
        // equipe; a duração vem dos serviços do horário (remarca, não encurta).
        if ($actor instanceof Cliente) {
            unset($data['duracaoMin'], $data['pago'], $data['formaPagamento'], $data['observacoes']);
            if (isset($data['status']) && $data['status'] !== 'cancelado') {
                throw ValidationException::withMessages([
                    'status' => 'Pelo site você pode cancelar ou remarcar o horário. As outras mudanças são feitas pela barbearia.',
                ]);
            }
            $repetindoCancelamento = $data === ['status' => 'cancelado'] && $agendamento->status === 'cancelado';
            if ($data !== [] && ! $repetindoCancelamento && ! in_array($agendamento->status, self::STATUS_EM_ABERTO, true)) {
                throw ValidationException::withMessages([
                    'status' => 'Este horário não pode mais ser alterado pelo site. Fale com a barbearia.',
                ]);
            }
        }

        if (isset($data['barbeiroId']) && $actor instanceof User) {
            app(AcessoDoBarbeiro::class)->exigirProfissional($actor, $data['barbeiroId']);
        }
        if (($data['formaPagamento'] ?? null) === 'plano' && (! $agendamento->assinante || $agendamento->forma_pagamento !== 'plano')) {
            throw ValidationException::withMessages(['formaPagamento' => 'Para utilizar o beneficio, crie um agendamento pelo plano.']);
        }
        // O binding pode ficar antigo antes do lock. Um cliente que informa o
        // profissional sempre passa pelas políticas de remarcação.
        $remarcando = (isset($data['barbeiroId']) && ($actor instanceof Cliente || $data['barbeiroId'] !== $agendamento->barbeiro_id))
            || isset($data['data']) || isset($data['inicioMin']) || isset($data['duracaoMin']);
        $cancelando = ($data['status'] ?? null) === 'cancelado' && $agendamento->status !== 'cancelado';

        // Políticas do tenant (allow_reschedule / allow_cancellation /
        // cancellation_limit_hours) só valem quando é o PRÓPRIO cliente agindo.
        // Admin/recepção (token de User) remarca e cancela sem restrição.
        // Cancelamento em cima da hora com a política "reter sinal": permitido,
        // mas o valor pago fica com a barbearia (taxa de cancelamento).
        $retemSinal = false;
        if ($request->user('sanctum') instanceof Cliente) {
            if ($remarcando) {
                $this->assertHorarioAindaNaoComecou($agendamento, 'remarcado');
                $this->assertClientePodeReagendar($agendamento);
                if (isset($data['data']) || isset($data['inicioMin'])) {
                    $this->assertDentroDaAntecedencia($data['data'] ?? $agendamento->data->toDateString(), (int) ($data['inicioMin'] ?? $agendamento->inicio_min));
                }
            }
            if ($cancelando) {
                $this->assertHorarioAindaNaoComecou($agendamento, 'cancelado');
                $retemSinal = $this->assertClientePodeCancelar($agendamento);
            }
        }

        // Remarcar por PATCH passa pelas mesmas regras da criação: o horário
        // novo precisa caber no expediente e não colidir com outro.
        if ($remarcando) {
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

            $this->assertDentroDoExpediente($data['barbeiroId'] ?? $agendamento->barbeiro_id, $novaData, $novoInicio, $novaDuracao);
            $this->assertSemExcecao($data['barbeiroId'] ?? $agendamento->barbeiro_id, $novaData, $novoInicio, $novaDuracao);
        }

        // O novo status vem do payload; a TRANSIÇÃO (anterior → novo) e os efeitos
        // colaterais (crédito, visita, selo, evento) são decididos DENTRO da
        // transação, sobre a linha travada.
        $novoStatus = $data['status'] ?? null;

        // Agendamento e lembretes mudam de forma consistente (mesma transação): o
        // Listener de reagendamento roda síncrono aqui dentro, então nunca fica
        // "agendamento novo + lembretes antigos ativos + novos ausentes".
        $refunds = app(PaymentRefundService::class);
        if (($data['status'] ?? null) === 'cancelado' && ! $retemSinal && $refunds->online($agendamento)) {
            if (array_diff(array_keys($data), ['status']) !== []) {
                throw ValidationException::withMessages(['status' => 'Envie o cancelamento do pagamento online separadamente das outras alterações.']);
            }
            $operation = $refunds->request($agendamento, [
                'purpose' => 'cancel', 'data' => $data, 'retemSinal' => false,
                'actorType' => $actor instanceof Cliente ? 'cliente' : 'equipe',
                'actorId' => (string) $actor->id, 'actorName' => $actor->nome,
                'snapshot' => PaymentRefundService::fingerprint($agendamento),
            ]);
            $refunds->finalize($operation);

            return new AgendamentoResource($agendamento->fresh());
        }
        $this->applyUpdate($agendamento, $data, $actor, $retemSinal, $remarcando);

        return new AgendamentoResource($agendamento->fresh());
    }

    private function applyUpdate(Agendamento $agendamento, array $data, $actor, bool $retemSinal, bool $remarcando, ?string $authorizedOperation = null): void
    {
        $novoStatus = $data['status'] ?? null;
        DB::transaction(function () use ($agendamento, $data, $novoStatus, $actor, $retemSinal, $remarcando, $authorizedOperation) {
            // Trava a linha e relê o estado ATUAL. Updates concorrentes do mesmo
            // agendamento (duplo-clique/retry de cancelamento) serializam aqui: o
            // segundo já vê o novo status e NÃO reprocessa os efeitos colaterais —
            // senão o crédito voltaria em dobro e o evento/mensagem repetiria.
            $agendamento = Agendamento::whereKey($agendamento->getKey())->lockForUpdate()->firstOrFail();
            $barbeiroAnterior = $agendamento->barbeiro_id;
            $mudouBarbeiro = isset($data['barbeiroId']) && $data['barbeiroId'] !== $barbeiroAnterior;
            if ($actor instanceof User && $authorizedOperation === null) {
                app(AcessoDoBarbeiro::class)->exigirAgendamento($actor, $agendamento);
                if (isset($data['barbeiroId'])) {
                    app(AcessoDoBarbeiro::class)->exigirProfissional($actor, $data['barbeiroId']);
                }
            }

            app(PaymentRefundService::class)->assertMutable($agendamento, $authorizedOperation);
            if ($mudouBarbeiro && Comanda::where('agendamento_id', $agendamento->id)->exists()) {
                throw ValidationException::withMessages(['barbeiroId' => 'Este atendimento já possui comanda. Não é possível trocar o profissional.']);
            }
            if ($mudouBarbeiro && in_array($agendamento->status, ['andamento', 'concluido', 'noshow'], true)) {
                throw ValidationException::withMessages(['barbeiroId' => 'Não é possível trocar o profissional de um atendimento iniciado ou encerrado.']);
            }
            if (($data['formaPagamento'] ?? null) === 'plano' && (! $agendamento->assinante || $agendamento->forma_pagamento !== 'plano')) {
                throw ValidationException::withMessages(['formaPagamento' => 'Para utilizar o beneficio, crie um agendamento pelo plano.']);
            }

            // Remarcar ou reabrir um cancelado volta a ocupar horário (e, no
            // plano, um uso): revalida sob o lock do barbeiro, como na criação.
            // Ordem dos locks: agendamento → barbeiro → assinatura.
            $reabrindo = $agendamento->status === 'cancelado' && $novoStatus !== null && $novoStatus !== 'cancelado';
            $usoDoPlano = null;
            if ($remarcando || $mudouBarbeiro || $reabrindo) {
                $usoDoPlano = $this->revalidarHorarioEPlano($agendamento, $data, $novoStatus, $reabrindo);
            }

            // Transição decidida sobre o valor travado (não sobre o que o request
            // carregou antes de outro processo escrever).
            $statusAnterior = $agendamento->status;
            $mudouStatus = $novoStatus !== null && $novoStatus !== $statusAnterior;
            $dataAnterior = $agendamento->data->toDateString();
            $inicioAnterior = (int) $agendamento->inicio_min;
            $duracaoAnterior = (int) $agendamento->duracao_min;

            $agendamento->update(array_filter([
                'status' => $data['status'] ?? null,
                'barbeiro_id' => $data['barbeiroId'] ?? null,
                'pago' => array_key_exists('pago', $data) ? $data['pago'] : null,
                'forma_pagamento' => $data['formaPagamento'] ?? null,
                'inicio_min' => $data['inicioMin'] ?? null,
                'duracao_min' => $data['duracaoMin'] ?? null,
                'data' => $data['data'] ?? null,
                'observacoes' => $data['observacoes'] ?? null,
            ], fn ($v) => $v !== null));
            // Uso revalidado: o mesmo horário passa a apontar para a assinatura
            // (e o serviço da origem) que o cobre agora — sem contar duas vezes.
            if ($usoDoPlano !== null) {
                $agendamento->forceFill([
                    'assinatura_id' => $usoDoPlano['_assinaturaId'] ?? $agendamento->assinatura_id,
                    'servico_origem_id' => $usoDoPlano['_servicoOrigemId'] ?? null,
                    'benefit_version_id' => $usoDoPlano['_benefitVersionId'] ?? null,
                    'benefit_group_id' => $usoDoPlano['_benefitGroupId'] ?? null,
                ])->save();
                // Na nova data, cada extra é conferido de novo (saldo do ciclo).
                if (array_key_exists('_adicionais', $usoDoPlano)) {
                    $agendamento->forceFill(['servicos_adicionais' => $usoDoPlano['_adicionais'] ?: null])->save();
                }
            }

            // Ao concluir, conta a visita e — se a barbearia tem o programa de
            // fidelidade ligado e o serviço conta selo — credita 1 selo até a meta
            // do cartão. O teto é aplicado em PHP porque LEAST() não existe no
            // SQLite — driver padrão do .env.example e da suíte de testes.
            if ($mudouStatus && $novoStatus === 'concluido' && $agendamento->cliente_id) {
                $cliente = Cliente::find($agendamento->cliente_id);
                if ($cliente) {
                    $fidelidade = app(CurrentTenant::class)->getOrFail()->fidelidade();
                    $contaSelo = $fidelidade['ativa'] && ($agendamento->servico?->conta_fidelidade ?? true);

                    $cliente->update([
                        'visitas' => $cliente->visitas + 1,
                        'fidelidade_selos' => $contaSelo
                            // Meta reduzida depois não tira selos já ganhos.
                            ? min($cliente->fidelidade_selos + 1, max($fidelidade['meta'], $cliente->fidelidade_selos))
                            : $cliente->fidelidade_selos,
                    ]);
                }
            }

            // Cancelar mantém o agendamento no histórico (some da agenda só o
            // horário, que volta a ficar livre) e devolve o valor pago em crédito.
            // "Não compareceu" conta falta (e pode bloquear o cliente); corrigir
            // o status desfaz a contagem.
            if ($mudouStatus && $agendamento->cliente_id && ($novoStatus === 'noshow' || $statusAnterior === 'noshow')) {
                $cliente = Cliente::find($agendamento->cliente_id);
                if ($cliente) {
                    $protecao = ProtecaoFaltas::for(app(CurrentTenant::class)->getOrFail());
                    $novoStatus === 'noshow' ? $protecao->registrarFalta($cliente) : $protecao->desfazerFalta($cliente);
                }
            }

            if ($mudouStatus && $novoStatus === 'cancelado') {
                $this->devolverCreditoSePago($agendamento, $retemSinal);

                // Aviso de cancelamento no WhatsApp só quando a barbearia cancela:
                // quem cancelou pelo site já sabe (e é uma mensagem a menos).
                if ($agendamento->cliente_id && $actor instanceof User) {
                    AppointmentCancelled::dispatch($agendamento->tenant_id, $agendamento->id);
                }
                // Horário com PIX que nunca foi pago não chegou a avisar ninguém.
                if ($statusAnterior !== 'aguardando_pagamento') {
                    AvisosDeAgendamento::cancelado($agendamento, $actor);
                }
                $this->avisarListaDeEspera($agendamento, $dataAnterior, $barbeiroAnterior);
            }

            // Mudou data, horário ou duração? Reconstrói os lembretes: os antigos
            // (ainda não enviados) são cancelados e um novo é criado.
            $mudouHorario = $agendamento->data->toDateString() !== $dataAnterior
                || (int) $agendamento->inicio_min !== $inicioAnterior
                || (int) $agendamento->duracao_min !== $duracaoAnterior
                || $mudouBarbeiro;
            if ($mudouHorario) {
                // Trilha imutável para controle interno. O agendamento continua
                // sendo o mesmo registro; cada mudança guarda o antes/depois e
                // quem a realizou, dentro da mesma transação do PATCH.
                TenantAudit::log('appointment_rescheduled', 'agendamento', $agendamento->id, [
                    'actorType' => $actor instanceof Cliente ? 'cliente' : 'equipe',
                    'actorId' => $actor?->id,
                    'actorName' => $actor?->nome,
                    'from' => [
                        'data' => $dataAnterior,
                        'inicioMin' => $inicioAnterior,
                        'duracaoMin' => $duracaoAnterior,
                        ...($mudouBarbeiro ? ['barbeiroId' => $barbeiroAnterior] : []),
                    ],
                    'to' => [
                        'data' => $agendamento->data->toDateString(),
                        'inicioMin' => (int) $agendamento->inicio_min,
                        'duracaoMin' => (int) $agendamento->duracao_min,
                        ...($mudouBarbeiro ? ['barbeiroId' => $agendamento->barbeiro_id] : []),
                    ],
                ]);
            }
            if ($mudouHorario && $agendamento->cliente_id) {
                AppointmentRescheduled::dispatch($agendamento->tenant_id, $agendamento->id);
            }
            if ($mudouHorario && ! ($mudouStatus && $novoStatus === 'cancelado') && $agendamento->status !== 'aguardando_pagamento') {
                AvisosDeAgendamento::remarcado($agendamento, $actor);
            }
            // O horário antigo ficou livre (o cancelamento já avisou acima).
            if ($mudouHorario && ! ($mudouStatus && $novoStatus === 'cancelado')) {
                $this->avisarListaDeEspera($agendamento, $dataAnterior, $barbeiroAnterior);
            }
        });
    }

    /** Internal capability: only a stored, previously authorized intent can reach this method. */
    public function finalizeRefund(PaymentRefundOperation $operation): void
    {
        DB::transaction(function () use ($operation) {
            $appointment = Agendamento::whereKey($operation->agendamento_id)->lockForUpdate()->first();
            Payment::whereKey($operation->payment_id)->lockForUpdate()->firstOrFail();
            $operation = PaymentRefundOperation::whereKey($operation->id)->lockForUpdate()->firstOrFail();
            if ($operation->finalized_at || ! $operation->intent || (! $operation->accepted_at && $operation->status !== 'completed') || $operation->status === 'failed') {
                return;
            }
            if (! $appointment) {
                $operation->update(['finalized_at' => now()]);

                return;
            }
            $intent = $operation->intent;
            $actor = ($intent['actorType'] ?? null) === 'cliente' ? new Cliente : new User;
            $actor->forceFill(['id' => $intent['actorId'], 'nome' => $intent['actorName'] ?? null]);
            // Authorization and the time-dependent policy were evaluated before the committed claim.
            // All incompatible writes are blocked until this exact intent has been finalized.
            if (($intent['purpose'] ?? null) === 'delete') {
                $this->applyDelete($appointment, $operation->id);
            } else {
                $this->applyUpdate($appointment, ['status' => 'cancelado'], $actor, false, false, $operation->id);
            }
            $operation->update(['finalized_at' => now()]);
        });
    }

    /** Histórico interno e imutável das remarcações deste agendamento. */
    public function rescheduleHistory(Request $request, Agendamento $agendamento)
    {
        app(AcessoDoBarbeiro::class)->exigirAgendamento($request->user(), $agendamento);

        return response()->json(
            TenantAuditLog::query()
                ->where('action', 'appointment_rescheduled')
                ->where('target_type', 'agendamento')
                ->where('target_id', $agendamento->id)
                ->orderByDesc('created_at')
                ->get()
                ->map(fn (TenantAuditLog $log) => [
                    'id' => $log->id,
                    'actorType' => $log->metadata['actorType'] ?? 'sistema',
                    'actorName' => $log->metadata['actorName'] ?? null,
                    'from' => $log->metadata['from'] ?? null,
                    'to' => $log->metadata['to'] ?? null,
                    'createdAt' => optional($log->created_at)->toIso8601String(),
                ])
                ->values(),
        );
    }

    public function destroy(Agendamento $agendamento)
    {
        // Sob lock e com o status relido: um cancelamento ou conclusão ao mesmo
        // tempo não repete devolução nem apaga um uso do plano recém-consumido.
        $refunds = app(PaymentRefundService::class);
        if (! in_array($agendamento->status, ['cancelado', 'concluido', 'noshow'], true) && $refunds->online($agendamento)) {
            if ($agendamento->assinante && $agendamento->forma_pagamento === 'plano' && $agendamento->status === 'andamento') {
                throw ValidationException::withMessages(['agendamento' => 'Este horário já usou o plano do cliente e não pode ser excluído.']);
            }
            $actor = request()->user();
            $operation = $refunds->request($agendamento, [
                'purpose' => 'delete', 'actorType' => 'equipe', 'actorId' => (string) $actor->id,
                'actorName' => $actor->nome, 'snapshot' => PaymentRefundService::fingerprint($agendamento),
            ]);
            $refunds->finalize($operation);
        } else {
            $this->applyDelete($agendamento);
        }

        return response()->noContent();
    }

    private function applyDelete(Agendamento $agendamento, ?string $authorizedOperation = null): void
    {
        $agendamento = DB::transaction(function () use ($agendamento, $authorizedOperation) {
            $agendamento = Agendamento::whereKey($agendamento->getKey())->lockForUpdate()->firstOrFail();
            app(PaymentRefundService::class)->assertMutable($agendamento, $authorizedOperation);

            // Atendimento feito ou falta pelo plano já consumiu o uso: apagar
            // devolveria o uso sem registro. O caminho é corrigir o status.
            if ($agendamento->assinante && $agendamento->forma_pagamento === 'plano'
                && in_array($agendamento->status, ['concluido', 'noshow', 'andamento'], true)) {
                throw ValidationException::withMessages([
                    'agendamento' => 'Este horário já usou o plano do cliente e não pode ser excluído. Corrija o status, se precisar.',
                ]);
            }

            // Cancelado já teve a devolução; concluído e falta não devolvem.
            if (! in_array($agendamento->status, ['cancelado', 'concluido', 'noshow'], true)) {
                $this->devolverCreditoSePago($agendamento);
            }

            TenantAudit::log('appointment_deleted', 'agendamento', $agendamento->id, [
                'clienteId' => $agendamento->cliente_id,
                'barbeiroId' => $agendamento->barbeiro_id,
                'servico' => $agendamento->servico_nome,
                'data' => $agendamento->data?->toDateString(),
                'inicioMin' => (int) $agendamento->inicio_min,
                'status' => $agendamento->status,
                'formaPagamento' => $agendamento->forma_pagamento,
                'pago' => (bool) $agendamento->pago,
            ]);

            $agendamento->delete();

            return $agendamento;
        });

        if (! in_array($agendamento->status, ['cancelado', 'noshow'], true)) {
            $this->avisarListaDeEspera($agendamento, $agendamento->data->toDateString());
        }

    }

    /**
     * PIX, cartão e link antecipado exigem que a barbearia receba online. Sem
     * isso a reserva ficava ocupada como "agendado", sem cobrança nem
     * confirmação, até alguém da equipe liberar o horário.
     */
    private function assertFormaOnlineDisponivel(?string $forma): void
    {
        if (! in_array($forma, ['pix', 'antecipado', 'cartao'], true)) {
            return;
        }

        $metodos = MetodosOnline::para(app(CurrentTenant::class)->getOrFail());
        if ($forma === 'cartao' && ! $metodos['cartao']) {
            throw ValidationException::withMessages([
                'formaPagamento' => 'Esta barbearia não recebe pagamento com cartão pelo site. Escolha outra forma de pagamento.',
            ]);
        }
        if ($forma !== 'cartao' && ! $metodos['pix']) {
            throw ValidationException::withMessages([
                'formaPagamento' => 'Esta barbearia não recebe PIX pelo site. Escolha pagar na barbearia.',
            ]);
        }
    }

    /** Liberou horário do profissional nesse dia: avisa a lista de espera (após o commit). */
    private function avisarListaDeEspera(Agendamento $agendamento, string $data, ?string $barbeiroId = null): void
    {
        $barbeiroId ??= $agendamento->barbeiro_id;
        if ($barbeiroId) {
            NotifyWaitlist::dispatch($agendamento->tenant_id, $barbeiroId, $data)->afterCommit();
        }
    }

    /**
     * Política de reembolso de horário pago que não será prestado:
     *  - pago ONLINE (PIX ou cartão) → estorno automático e integral pelo Asaas
     *    (PIX volta para a conta do pagador; cartão, para a fatura). Consome
     *    o aceite já persistido antes desta transação. Só a confirmação
     *    efetiva do provedor preenche devolvido_em;
     *  - cobrança online ainda pendente (PIX não pago / cartão em análise) →
     *    cancelada no provider, para não poder ser paga depois;
     *  - pago fora do sistema (ex.: marcado como pago no balcão) → crédito
     *    integral na conta do cliente (valor aproximado pelo serviço vinculado).
     */
    private function devolverCreditoSePago(Agendamento $agendamento, bool $retemSinal = false): void
    {
        $online = Payment::where('agendamento_id', $agendamento->id)
            ->whereIn('method', [PaymentMethod::CreditCard, PaymentMethod::Pix])
            ->whereIn('status', [PaymentStatus::Paid, PaymentStatus::Pending, PaymentStatus::Refunded])
            ->latest()->orderByDesc('id')
            ->first();

        if ($online) {
            $pagamentos = PaymentManager::for(app(CurrentTenant::class)->getOrFail());
            if ($online->status === PaymentStatus::Pending) {
                // PIX gerado e não pago / cartão em análise: cancela no provider
                // para o QR (ou a cobrança) não poder mais ser paga depois.
                $pagamentos->cancelPendingPayment($online);

                return;
            }
            // An earlier refund does not prevent cancelling a newly issued pending charge.
            if ($agendamento->devolvido_em !== null && $online->status === PaymentStatus::Refunded) {
                return;
            }
            if ($retemSinal) {
                // Cancelamento tardio: o sinal pago fica com a barbearia.
                TenantAudit::log('late_cancellation_fee_retained', 'agendamento', $agendamento->id, [
                    'payment' => $online->id, 'amount' => (string) $online->amount,
                ]);

                return;
            }
            if (! $pagamentos->refundPayment($online)) {
                $meio = $online->method === PaymentMethod::Pix ? 'PIX' : 'cartão';
                throw ValidationException::withMessages([
                    'pagamento' => "Não foi possível estornar o pagamento no {$meio} agora. O agendamento não foi cancelado — tente novamente em instantes.",
                ]);
            }
            if ($online->fresh()->status === PaymentStatus::Refunded) {
                $agendamento->forceFill(['devolvido_em' => $online->fresh()->refunded_at, 'pago' => false])->save();
            }

            return; // estorno automático substitui o crédito
        }

        if ($agendamento->devolvido_em !== null || ! $agendamento->pago || ! $agendamento->cliente_id || ! $agendamento->servico_id) {
            return;
        }
        if ($retemSinal) {
            TenantAudit::log('late_cancellation_fee_retained', 'agendamento', $agendamento->id, ['credito' => false]);

            return;
        }

        $preco = $agendamento->valorServicosCents() / 100;
        if ($preco > 0) {
            Cliente::where('id', $agendamento->cliente_id)
                ->increment('creditos', $preco);
            $agendamento->forceFill(['devolvido_em' => now()])->save();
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
     * Remarcação pelo próprio cliente respeita a política do tenant
     * (allow_reschedule) e o mesmo prazo do cancelamento: em cima da hora não
     * dá para remarcar (senão a remarcação escaparia da regra do cancelamento
     * tardio). Desligada = só admin/recepção remarca.
     */
    private function assertClientePodeReagendar(Agendamento $agendamento): void
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        if (! $tenant->allow_reschedule) {
            throw ValidationException::withMessages([
                'data' => 'Remarcação online está desativada. Fale com a barbearia.',
            ]);
        }

        $limiteHoras = (int) $tenant->cancellation_limit_hours;
        if ($limiteHoras > 0) {
            $tz = app(CurrentTenant::class)->timezone();
            $inicio = Carbon::parse($agendamento->data->toDateString(), $tz)->addMinutes((int) $agendamento->inicio_min);
            if (Carbon::now($tz)->diffInMinutes($inicio, false) < $limiteHoras * 60) {
                throw ValidationException::withMessages([
                    'data' => "Remarcação permitida só até {$limiteHoras}h antes do horário. Fale com a barbearia.",
                ]);
            }
        }
    }

    /**
     * Cancelamento pelo próprio cliente respeita a política do tenant:
     * allow_cancellation (liga/desliga) e cancellation_limit_hours (antecedência
     * mínima). Admin/recepção não passa por aqui.
     */
    /** @return bool true quando o cancelamento é tardio e a política retém o sinal */
    private function assertClientePodeCancelar(Agendamento $agendamento): bool
    {
        $tenant = app(CurrentTenant::class)->getOrFail();

        if (! $tenant->allow_cancellation) {
            throw ValidationException::withMessages([
                'status' => 'Cancelamento online está desativado. Fale com a barbearia.',
            ]);
        }

        $limiteHoras = (int) $tenant->cancellation_limit_hours;
        if ($limiteHoras > 0) {
            $tz = app(CurrentTenant::class)->timezone();
            $inicio = Carbon::parse($agendamento->data->toDateString(), $tz)->addMinutes((int) $agendamento->inicio_min);
            $minutosAte = Carbon::now($tz)->diffInMinutes($inicio, false);

            if ($minutosAte < $limiteHoras * 60) {
                if (ProtecaoFaltas::for($tenant)->retemSinalNoCancelamentoTardio()) {
                    return true;
                }
                throw ValidationException::withMessages([
                    'status' => "Cancelamento permitido só até {$limiteHoras}h antes do horário. Fale com a barbearia.",
                ]);
            }
        }

        return false;
    }

    /**
     * Quando o tenant exige telefone verificado (require_verified_phone) e o
     * agendamento parte do próprio cliente, o telefone precisa ter passado pelo
     * OTP. Admin/recepção (token de User) seguem livres para encaixar walk-ins.
     */
    private function assertTelefoneVerificado(Request $request): void
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        if (! $tenant->require_verified_phone) {
            return;
        }

        $autenticado = $request->user('sanctum');
        if ($autenticado instanceof Cliente && blank($autenticado->telefone_verificado_em)) {
            throw ValidationException::withMessages([
                'telefone' => 'Confirme seu telefone (código por WhatsApp) antes de agendar.',
            ]);
        }
    }

    /**
     * Respeita a janela de antecedência do tenant: nem cedo demais
     * (min_advance_minutes, só relevante quando é hoje) nem tarde demais
     * (max_advance_days a partir de hoje).
     */
    private function assertDentroDaAntecedencia(string $data, int $inicio): void
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $tz = app(CurrentTenant::class)->timezone();
        $agora = Carbon::now($tz);
        $dia = Carbon::parse($data, $tz);

        $minAdvance = (int) $tenant->min_advance_minutes;
        if ($minAdvance > 0 && $dia->isSameDay($agora)) {
            $agoraMin = $agora->hour * 60 + $agora->minute;
            if ($inicio < $agoraMin + $minAdvance) {
                throw ValidationException::withMessages([
                    'inicioMin' => "É preciso agendar com pelo menos {$minAdvance} min de antecedência.",
                ]);
            }
        }

        $maxDays = (int) $tenant->max_advance_days;
        if ($maxDays > 0) {
            $limite = $agora->copy()->startOfDay()->addDays($maxDays);
            if ($dia->startOfDay()->gt($limite)) {
                throw ValidationException::withMessages([
                    'data' => "Só é possível agendar até {$maxDays} dias à frente.",
                ]);
            }
        }
    }

    /**
     * Bloqueia o horário quando há exceção de agenda (folga/férias/feriado/
     * bloqueio/ausência) cobrindo o intervalo — do barbeiro ou da barbearia
     * inteira (barbeiro_id null).
     */
    private function assertSemExcecao(string $barbeiroId, string $data, int $inicio, int $duracao): void
    {
        $fim = $inicio + $duracao;

        $excecao = ScheduleException::whereDate('data', $data)
            ->where(fn ($q) => $q->whereNull('barbeiro_id')->orWhere('barbeiro_id', $barbeiroId))
            ->get()
            ->first(fn (ScheduleException $e) => $e->cobre($inicio, $fim));

        if ($excecao) {
            throw ValidationException::withMessages([
                'data' => 'Este horário está bloqueado na agenda (folga/feriado/bloqueio).',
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
        $tz = app(CurrentTenant::class)->timezone();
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
        $tz = app(CurrentTenant::class)->timezone();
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

        $barbearia = app(CurrentTenant::class)->getOrFail();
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

        if ($barbeiro->colideComIntervalo($inicio, $fim)) {
            $de = Expediente::formatarMinutos((int) $barbeiro->intervalo_inicio_min);
            $ate = Expediente::formatarMinutos((int) $barbeiro->intervalo_fim_min);
            throw ValidationException::withMessages([
                'inicioMin' => "Horário de intervalo de {$barbeiro->nome} ({$de}–{$ate}).",
            ]);
        }
    }

    /**
     * Revalida, dentro da transação do PATCH, o horário que volta a ser ocupado
     * (remarcação ou reabertura) e, quando o horário usa o plano, o saldo do
     * ciclo da nova data — sem contar o próprio horário. Devolve o benefício
     * revalidado (null quando o plano não precisou ser conferido).
     *
     * Uso de plano de rede (gravado com o serviço da origem) revalida em toda
     * remarcação: a hora local pode mudar a data no fuso da origem, e o
     * mapeamento da unidade pode ter sido retirado.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>|null
     */
    private function revalidarHorarioEPlano(Agendamento $agendamento, array $data, ?string $novoStatus, bool $reabrindo): ?array
    {
        $novaData = $data['data'] ?? $agendamento->data->toDateString();
        $novoInicio = (int) ($data['inicioMin'] ?? $agendamento->inicio_min);
        $novaDuracao = (int) ($data['duracaoMin'] ?? $agendamento->duracao_min);
        $statusFinal = $novoStatus ?? $agendamento->status;
        $barbeiroId = $data['barbeiroId'] ?? $agendamento->barbeiro_id;
        $mudouProfissional = $barbeiroId !== $agendamento->barbeiro_id;

        // Cancelado e falta não seguram a vaga (mesma regra do assertSemConflito).
        if ($barbeiroId && ($mudouProfissional || ! in_array($statusFinal, ['cancelado', 'noshow'], true))) {
            $barbers = Barbeiro::whereIn('id', [$agendamento->barbeiro_id, $barbeiroId])->orderBy('id')->lockForUpdate()->get();
            $target = $barbers->firstWhere('id', $barbeiroId);
            if (! $target || ! $target->ativo) {
                throw ValidationException::withMessages(['barbeiroId' => 'Escolha um profissional ativo desta barbearia.']);
            }
            $this->assertDentroDoExpediente($barbeiroId, $novaData, $novoInicio, $novaDuracao);
            $this->assertSemExcecao($barbeiroId, $novaData, $novoInicio, $novaDuracao);
            $this->assertSemConflito($barbeiroId, $novaData, $novoInicio, $novaDuracao, $agendamento->id);
        }

        $usaPlano = $agendamento->assinante && $agendamento->forma_pagamento === 'plano';
        $mudouDia = $novaData !== $agendamento->data->toDateString();
        $daRede = $agendamento->servico_origem_id !== null;
        $mudouHora = $novoInicio !== (int) $agendamento->inicio_min;
        $mudouDuracao = $novaDuracao !== (int) $agendamento->duracao_min;
        if (! $usaPlano || $statusFinal === 'cancelado' || ! ($mudouDia || $mudouProfissional || $reabrindo || ($daRede && ($mudouHora || $mudouDuracao)))) {
            return null;
        }
        // Reabrir um horário de data passada é correção de histórico pela equipe
        // (concluir, marcar falta): o ciclo já fechou; não depende da assinatura de hoje.
        $tz = app(CurrentTenant::class)->timezone();
        if (Carbon::parse($novaData, $tz)->lt(Carbon::now($tz)->startOfDay())) {
            return null;
        }

        $cliente = $agendamento->cliente_id ? Cliente::find($agendamento->cliente_id) : null;
        if (! $cliente || ! $agendamento->servico_id) {
            return null;
        }

        $beneficio = app(MembershipEntitlementService::class)
            ->forService($cliente, $agendamento->servico_id, $novaData, true, $agendamento->id, $novoInicio, $barbeiroId, $novaDuracao);
        if (! ($beneficio['canUse'] ?? false)) {
            throw ValidationException::withMessages([
                'formaPagamento' => $beneficio['message'] ?? 'O plano não cobre este horário.',
            ]);
        }
        if ($agendamento->adicionais() !== []) {
            $extras = array_map(fn (array $e) => array_diff_key($e, ['plano' => true]), $agendamento->adicionais());
            $beneficio['_adicionais'] = app(MembershipEntitlementService::class)
                ->cobrirAdicionais($cliente, $agendamento->servico_id, $extras, $novaData, $barbeiroId, $agendamento->id);
        }

        return $beneficio;
    }

    /** O cliente não cancela nem remarca pelo site um horário que já começou. */
    private function assertHorarioAindaNaoComecou(Agendamento $agendamento, string $acao): void
    {
        $tz = app(CurrentTenant::class)->timezone();
        $inicio = Carbon::parse($agendamento->data->toDateString(), $tz)->addMinutes((int) $agendamento->inicio_min);
        if (Carbon::now($tz)->gte($inicio)) {
            throw ValidationException::withMessages([
                'status' => "Este horário já começou e não pode mais ser {$acao} pelo site. Fale com a barbearia.",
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
