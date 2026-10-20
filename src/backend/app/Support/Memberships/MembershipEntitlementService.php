<?php

namespace App\Support\Memberships;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaVinculo;
use App\Models\Cliente;
use App\Models\PlanoServico;
use App\Models\PlanoServicoUnidade;
use App\Models\Scopes\TenantScope;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Rede\PlanoEmRede;
use App\Support\Tenant\TenantAudit;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Decide, no backend, se um serviço pode ser consumido pela assinatura. */
class MembershipEntitlementService
{
    /**
     * `$ignorarAgendamentoId`: na remarcação/reabertura, o próprio horário não
     * conta como uso (senão mudar de dia dentro do ciclo pareceria estourar).
     * `$inicioMin`: hora do horário; na rede, data + hora locais viram a data
     * no fuso da origem (sem ela, considera meio-dia — só para exibição).
     *
     * Chaves com `_` (assinatura e serviço da origem do uso) são internas: a
     * reserva as grava no agendamento e a API não as devolve.
     *
     * @return array<string, mixed>
     */
    public function forService(
        Cliente $cliente,
        ?string $servicoId,
        ?string $data = null,
        bool $lock = false,
        ?string $ignorarAgendamentoId = null,
        ?int $inicioMin = null,
        ?string $barbeiroId = null,
        ?int $duracaoMin = null,
    ): array {
        $assinatura = $this->assinaturaVigente($cliente, $lock);
        $rede = app(PlanoEmRede::class);
        $vinculo = $rede->vinculoAtivo($cliente);

        // Plano local e plano de rede ao mesmo tempo: nenhum dos dois é usado.
        if ($assinatura && $vinculo && $rede->vinculoVigente($vinculo)) {
            return $this->emptyResult('Seu cadastro tem um plano desta barbearia e um plano de outra unidade da rede ao mesmo tempo. Fale com a barbearia.');
        }
        if (! $assinatura && $vinculo) {
            return $this->forServiceNaRede($cliente, $vinculo, $servicoId, $data, $lock, $ignorarAgendamentoId, $inicioMin, $barbeiroId, $duracaoMin);
        }
        if (! $assinatura) {
            return $this->emptyResult('Você não possui uma assinatura ativa.');
        }

        $base = [
            'isSubscriber' => true,
            'subscriptionId' => $assinatura->id,
            'subscriptionStatus' => $assinatura->status,
            'planId' => $assinatura->plano_id,
            'planName' => $assinatura->plano?->nome,
            'serviceCovered' => false,
            'canUse' => false,
            'unlimited' => false,
            'limit' => null,
            'used' => 0,
            'remaining' => 0,
            'cycleStartsAt' => null,
            'cycleEndsAt' => null,
            'message' => null,
            'origem' => 'local',
            'redeOrigemNome' => null,
            '_assinaturaId' => $assinatura->id,
            '_servicoOrigemId' => null,
        ];

        if (! $servicoId) {
            return $base;
        }

        $servico = Servico::find($servicoId);
        if (! $servico) {
            return array_merge($base, ['message' => 'Serviço não encontrado.']);
        }

        $item = app(MembershipBenefitVersions::class)->items($assinatura)->first(
            fn (PlanoServico $item) => $this->itemCobreServico($item, $servico),
        );

        if (! $item) {
            return array_merge($base, [
                'message' => "Este serviço não está incluído no {$assinatura->plano?->nome}.",
            ]);
        }

        $tz = app(CurrentTenant::class)->timezone();
        $alvo = Carbon::parse($data ?: now($tz)->toDateString(), $tz)->startOfDay();
        $inicioAssinatura = Carbon::parse($assinatura->created_at, $tz)->startOfDay();

        if ($alvo->lt($inicioAssinatura)) {
            return array_merge($base, [
                'serviceCovered' => true,
                'message' => 'O benefício do plano ainda não estava ativo nesta data.',
            ]);
        }

        // Cancelada: o benefício vale só até o fim do período já pago.
        if ($assinatura->status === 'cancelado') {
            $fimPago = $this->fimDoCicloPago($assinatura, $tz);
            if ($fimPago === null || $alvo->gte($fimPago)) {
                return array_merge($base, [
                    'serviceCovered' => true,
                    'message' => $fimPago
                        ? 'Sua assinatura foi cancelada. O plano vale para horários até '.$fimPago->copy()->subDay()->format('d/m').'.'
                        : 'Sua assinatura foi cancelada.',
                ]);
            }
        }

        [$inicio, $fim] = $this->cicloDaData($assinatura, $alvo);
        $todos = $this->usosNoCiclo($assinatura, $inicio, $fim, $ignorarAgendamentoId);
        // Um horário aparece uma vez por uso do item (principal e extras cobertos):
        // as cotas por grupo de profissionais contam os extras também.
        $uses = $this->usosDoItemPorHorario($item, $todos, $assinatura);
        $total = $this->saldo($item, $this->vezesDoItem($item, $todos, $assinatura), $inicio, $fim);
        $professional = app(ProfessionalBenefitRule::class)->balance($item, $uses, $total, $assinatura->tenant_id, $barbeiroId, $data, $inicioMin, $duracaoMin ?? $servico->duracao_min, $ignorarAgendamentoId);

        return array_merge($base, $total, $professional);
    }

    /**
     * Cliente da filial vinculado ao plano de outra unidade: tudo é decidido
     * sobre a assinatura da ORIGEM (travada, no contexto dela), só no ciclo
     * pago e com o serviço local mapeado explicitamente pelo dono da origem.
     *
     * @return array<string, mixed>
     */
    private function forServiceNaRede(
        Cliente $cliente,
        AssinaturaVinculo $vinculo,
        ?string $servicoId,
        ?string $data,
        bool $lock,
        ?string $ignorarAgendamentoId,
        ?int $inicioMin,
        ?string $barbeiroId,
        ?int $duracaoMin,
    ): array {
        $rede = app(PlanoEmRede::class);
        $unidade = app(CurrentTenant::class)->getOrFail();
        $tzLocal = app(CurrentTenant::class)->timezone();
        $servico = $servicoId ? Servico::find($servicoId) : null;
        $origem = Tenant::find($vinculo->origem_tenant_id);
        if ($origem === null) {
            return $this->emptyResult('O plano da rede não está disponível nesta unidade.');
        }

        return app(CurrentTenant::class)->run($origem, function () use (
            $rede, $unidade, $tzLocal, $servico, $servicoId, $origem, $cliente, $vinculo, $data, $lock, $ignorarAgendamentoId, $inicioMin, $barbeiroId, $duracaoMin,
        ) {
            $query = Assinatura::with(['plano.itens'])->whereKey($vinculo->assinatura_id);
            if ($lock) {
                $query->lockForUpdate();
            }
            $assinatura = $query->first();
            // Ordem: AS local → AS origem → Cliente local → vínculo. O conjunto
            // vazio de AS locais não bloqueia um INSERT concorrente no PostgreSQL.
            $conflitoLocal = app(CurrentTenant::class)->run($unidade, function () use ($cliente, $lock, $rede) {
                if ($lock) {
                    Cliente::whereKey($cliente->id)->lockForUpdate()->first();
                }

                return $rede->contratacaoLocalPendente($cliente) || $rede->temPlanoLocalEmVigor($cliente);
            });
            $vinculo = $lock ? AssinaturaVinculo::query()->whereKey($vinculo->id)->lockForUpdate()->first() : $vinculo;
            if ($conflitoLocal) {
                return $this->emptyResult('Há uma contratação ou um plano desta barbearia em vigor. Conclua a operação antes de usar o plano da rede.');
            }
            if (! $assinatura || ! $vinculo?->ativo() || $vinculo->tenant_id !== $unidade->id || $vinculo->cliente_id !== $cliente->id) {
                return $this->emptyResult('Seu vínculo com o plano da rede não está mais ativo.');
            }

            $tzOrigem = app(CurrentTenant::class)->timezone();
            $ciclo = $rede->cicloPago($assinatura, $tzOrigem);
            $planoNome = $assinatura->plano?->nome;
            $base = [
                'isSubscriber' => true,
                // O id da assinatura da origem não sai para a filial.
                'subscriptionId' => null,
                'subscriptionStatus' => $assinatura->status,
                'planId' => null,
                'planName' => $planoNome,
                'serviceCovered' => false,
                'canUse' => false,
                'unlimited' => false,
                'limit' => null,
                'used' => 0,
                'remaining' => 0,
                'cycleStartsAt' => $ciclo ? $ciclo[0]->toDateString() : null,
                'cycleEndsAt' => $ciclo && $ciclo[0]->lt($ciclo[1]) ? $ciclo[1]->copy()->subDay()->toDateString() : null,
                'message' => null,
                'origem' => 'rede',
                'redeOrigemNome' => $origem->nome,
                '_assinaturaId' => $assinatura->id,
                '_servicoOrigemId' => null,
            ];

            $bloqueio = $rede->bloqueio($assinatura, $origem, $unidade);
            if (! $servicoId) {
                return array_merge($base, ['message' => $bloqueio]);
            }
            if (! $servico) {
                return array_merge($base, ['message' => 'Serviço não encontrado.']);
            }

            $mapa = PlanoServicoUnidade::query()
                ->where('tenant_id', $origem->id)
                ->where('plano_id', $assinatura->plano_id)
                ->where('unidade_tenant_id', $unidade->id)
                ->where('servico_local_id', $servico->id)
                ->first();
            $item = $mapa ? app(MembershipBenefitVersions::class)->items($assinatura)->first(fn (PlanoServico $i) => $i->servico_id === $mapa->servico_origem_id) : null;
            if (! $item) {
                return array_merge($base, ['message' => "Este serviço não está incluído no {$planoNome} nesta unidade."]);
            }
            if (($item->professional_rule['mode'] ?? 'any') !== 'any') {
                return array_merge($base, ['serviceCovered' => true, 'message' => 'Este beneficio possui regras de profissionais da origem e nao pode ser utilizado em outra unidade.']);
            }
            $base['serviceCovered'] = true;
            $base['_servicoOrigemId'] = $item->servico_id;
            if ($bloqueio !== null) {
                return array_merge($base, ['message' => $bloqueio]);
            }

            [$inicio, $fim] = $ciclo;
            $alvo = $data
                ? PlanoEmRede::dataNaOrigem($data, $inicioMin ?? 720, $tzLocal, $tzOrigem)
                : now($tzOrigem)->toDateString();
            if ($alvo < $inicio->toDateString() || $alvo >= $fim->toDateString()) {
                return array_merge($base, [
                    'message' => 'O plano da rede vale para horários de '.$inicio->format('d/m').' a '.$fim->copy()->subDay()->format('d/m').' (período pago).',
                ]);
            }

            $usados = $this->vezesDoItem($item, $this->usosNoCiclo($assinatura, $inicio, $fim, $ignorarAgendamentoId), $assinatura);

            $total = $this->saldo($item, $usados, $inicio, $fim);
            $professional = app(CurrentTenant::class)->run($unidade, fn () => app(ProfessionalBenefitRule::class)->balance($item, collect(), $total, $unidade->id, $barbeiroId, $data, $inicioMin, $duracaoMin ?? $servico->duracao_min, $ignorarAgendamentoId));

            return array_merge($base, $total, $professional);
        });
    }

    /**
     * Usos de um item do plano no período [início, fim) da origem, em todas
     * as unidades (mesma contagem da reserva). Para as telas do vínculo.
     */
    public function usosDoItem(Assinatura $assinatura, PlanoServico $item, Carbon $inicio, Carbon $fim): int
    {
        return $this->vezesDoItem($item, $this->usosNoCiclo($assinatura, $inicio, $fim), $assinatura);
    }

    /** @return array<string, mixed> */
    private function saldo(PlanoServico $item, int $usados, Carbon $inicio, Carbon $fim): array
    {
        $limite = $item->quantidade === null ? null : (int) $item->quantidade;
        $ilimitado = $limite === null;
        $restantes = $ilimitado ? null : max(0, $limite - $usados);
        $disponivel = $ilimitado || $restantes > 0;

        return [
            'serviceCovered' => true,
            'canUse' => $disponivel,
            'unlimited' => $ilimitado,
            'limit' => $limite,
            'used' => $usados,
            'remaining' => $restantes,
            'cycleStartsAt' => $inicio->toDateString(),
            'cycleEndsAt' => $fim->copy()->subDay()->toDateString(),
            'message' => $disponivel
                ? null
                : "Você já utilizou todos os {$limite} usos deste serviço no ciclo atual.",
        ];
    }

    /**
     * Assinatura que dá direito ao plano: a ativa ou, se não houver, a
     * cancelada cujo período pago ainda não terminou (cancelar a renovação não
     * tira o que já foi pago). Inadimplente não usa o plano.
     */
    private function assinaturaVigente(Cliente $cliente, bool $lock): ?Assinatura
    {
        $query = Assinatura::with(['plano.itens'])
            ->where('cliente_id', $cliente->id)
            ->where(fn ($q) => $q->where('status', 'ativo')
                ->orWhere(fn ($q) => $q->where('status', 'cancelado')->whereNotNull('ciclo_pago_em')))
            ->latest();

        if ($lock) {
            $query->lockForUpdate();
        }

        $candidatas = $query->get();
        $ativa = $candidatas->firstWhere('status', 'ativo');
        if ($ativa) {
            return $ativa;
        }

        $tz = app(CurrentTenant::class)->timezone();
        $hoje = now($tz)->startOfDay();

        return $candidatas->first(function (Assinatura $a) use ($tz, $hoje) {
            $fim = $this->fimDoCicloPago($a, $tz);

            return $fim !== null && $hoje->lt($fim);
        });
    }

    /**
     * Fim (exclusivo) do período pago pela última cobrança; null sem pagamento
     * registrado. Vale o gravado no pagamento (ciclo que foi cobrado); só
     * registros antigos, sem ele, calculam pelo ciclo atual.
     */
    public function fimDoCicloPago(Assinatura $assinatura, string $tz): ?Carbon
    {
        if (! $assinatura->ciclo_pago_em) {
            return null;
        }
        if ($assinatura->ciclo_pago_ate) {
            return Carbon::parse($assinatura->ciclo_pago_ate->toDateString(), $tz);
        }

        return $this->addCycle(
            Carbon::parse($assinatura->ciclo_pago_em->toDateString(), $tz),
            (string) ($assinatura->billing_cycle ?: 'mensal'),
        );
    }

    /**
     * Assinatura cancelada: horários pelo plano marcados para depois do período
     * pago passam a ser pagos na barbearia (o plano não cobre mais essas datas),
     * na origem e nas outras unidades da rede (pelo id da assinatura e pela
     * data na origem). Devolve quantos foram ajustados.
     *
     * Chame DEPOIS de gravar o cancelamento (fora da transação dele): cada
     * horário é travado e relido antes da assinatura autoritativa, na mesma
     * ordem agendamento → assinatura da remarcação. A lista inicial é apenas
     * candidata: ownership, estado e período pago são revalidados sob locks.
     * Repetir é seguro.
     */
    public function liberarHorariosForaDoPeriodo(Assinatura $assinatura): int
    {
        $origem = Tenant::find($assinatura->tenant_id);
        if ($origem === null) {
            return 0;
        }
        $tzOrigem = $origem->timezone ?: config('tenant.timezone');
        $fim = ($this->fimDoCicloPago($assinatura, $tzOrigem) ?? now($tzOrigem)->startOfDay())->toDateString();
        $emAberto = ['agendado', 'aguardando_pagamento', 'confirmado'];

        $candidatos = Agendamento::withoutGlobalScope(TenantScope::class)
            ->where('assinante', true)
            ->where('forma_pagamento', 'plano')
            ->whereIn('status', $emAberto)
            ->where(fn ($q) => $q
                ->where(fn ($q) => $q->where('tenant_id', $origem->id)
                    ->where('cliente_id', $assinatura->cliente_id)
                    ->where(fn ($q) => $q->whereNull('assinatura_id')->orWhere('assinatura_id', $assinatura->id))
                    ->whereDate('data', '>=', $fim))
                ->orWhere(fn ($q) => $q->where('tenant_id', '!=', $origem->id)
                    ->where('assinatura_id', $assinatura->id)
                    ->whereDate('data', '>=', Carbon::parse($fim)->subDay()->toDateString())))
            ->orderBy('id')
            ->get(['id', 'tenant_id']);

        $liberados = 0;
        foreach ($candidatos as $candidato) {
            $tenant = $candidato->tenant_id === $origem->id ? $origem : Tenant::find($candidato->tenant_id);
            if ($tenant === null) {
                continue;
            }
            $liberados += (int) app(CurrentTenant::class)->run($tenant, fn () => DB::transaction(function () use ($candidato, $tenant, $origem, $assinatura, $tzOrigem, $emAberto) {
                $agendamento = Agendamento::query()->whereKey($candidato->id)->lockForUpdate()->first();
                if (! $agendamento || ! $agendamento->assinante || $agendamento->forma_pagamento !== 'plano'
                    || ! in_array($agendamento->status, $emAberto, true)) {
                    return false;
                }
                $atual = app(CurrentTenant::class)->run($origem, fn () => Assinatura::query()
                    ->whereKey($assinatura->id)->lockForUpdate()->first());
                if ($atual === null || $atual->status !== 'cancelado') {
                    return false;
                }
                $legadoDaOrigem = $agendamento->assinatura_id === null && $tenant->id === $origem->id
                    && $agendamento->cliente_id === $atual->cliente_id;
                if (($agendamento->assinatura_id !== $atual->id && ! $legadoDaOrigem)
                    || ($tenant->id === $origem->id && $agendamento->cliente_id !== $atual->cliente_id)) {
                    return false;
                }
                $fim = ($this->fimDoCicloPago($atual, $tzOrigem) ?? now($tzOrigem)->startOfDay())->toDateString();
                $dia = $tenant->id === $origem->id
                    ? $agendamento->data->toDateString()
                    : PlanoEmRede::dataNaOrigem($agendamento->data->toDateString(), (int) $agendamento->inicio_min, $tenant->timezone ?: config('tenant.timezone'), $tzOrigem);
                if ($dia < $fim) {
                    return false;
                }

                $agendamento->update(['assinante' => false, 'forma_pagamento' => 'local']);
                TenantAudit::log('plan_appointment_released', 'agendamento', $agendamento->id, $tenant->id === $origem->id
                    ? ['assinatura' => $assinatura->id, 'data' => $agendamento->data?->toDateString()]
                    // Na filial, sem o id da assinatura da origem.
                    : ['planoDaRede' => true, 'data' => $agendamento->data?->toDateString()]);

                return true;
            }));
        }

        return $liberados;
    }

    /** @return array<string, mixed> */
    private function emptyResult(string $message): array
    {
        return [
            'isSubscriber' => false,
            'subscriptionId' => null,
            'subscriptionStatus' => null,
            'planId' => null,
            'planName' => null,
            'serviceCovered' => false,
            'canUse' => false,
            'unlimited' => false,
            'limit' => null,
            'used' => 0,
            'remaining' => 0,
            'cycleStartsAt' => null,
            'cycleEndsAt' => null,
            'message' => $message,
            'origem' => null,
            'redeOrigemNome' => null,
            '_assinaturaId' => null,
            '_servicoOrigemId' => null,
        ];
    }

    /**
     * Uso REAL do ciclo atual, por serviço do plano — é o que as telas mostram
     * (painel, perfil do cliente e "Minha conta"). Mesmas regras do forService.
     *
     * @return array{inicio: string, fim: string, itens: list<array{servicoNome: string, usados: int, limite: int|null}>}|null
     */
    public function resumoDoCiclo(Assinatura $assinatura, ?Carbon $alvo = null): ?array
    {
        $plano = $assinatura->plano;
        if ($plano === null) {
            return null;
        }

        $tz = app(CurrentTenant::class)->timezone();
        $alvo = ($alvo ?? now($tz))->copy()->setTimezone($tz)->startOfDay();
        [$inicio, $fim] = $this->cicloDaData($assinatura, $alvo);
        $agendamentos = $this->usosNoCiclo($assinatura, $inicio, $fim);

        return [
            'inicio' => $inicio->toDateString(),
            'fim' => $fim->copy()->subDay()->toDateString(),
            'itens' => app(MembershipBenefitVersions::class)->items($assinatura)->map(fn (PlanoServico $item) => [
                'servicoNome' => (string) $item->servico_nome,
                'usados' => $this->vezesDoItem($item, $agendamentos, $assinatura),
                'limite' => $item->quantidade === null ? null : (int) $item->quantidade,
            ])->values()->all(),
        ];
    }

    /**
     * Usos do plano dentro do ciclo (fuso da origem), em TODAS as unidades.
     * Falta (no-show) CONTA como uso — a vaga foi reservada; só o cancelamento
     * devolve o uso.
     *
     * - Na barbearia da assinatura: os usos do cliente dela pelo plano local —
     *   com o id EXATO desta assinatura ou sem id (legado, de antes da
     *   rede: continua contando, como sempre). Usos ligados a um plano de rede
     *   de OUTRA barbearia não contam aqui.
     * - Nas outras unidades: só os gravados com o id desta assinatura. Cada
     *   um vira data na origem pela data + hora locais da unidade.
     *
     * @return Collection<int, Agendamento>
     */
    private function usosNoCiclo(Assinatura $assinatura, Carbon $inicio, Carbon $fim, ?string $ignorarAgendamentoId = null)
    {
        $pelosPlanos = fn ($q) => $q->where('assinante', true)
            ->where('forma_pagamento', 'plano')
            ->where('status', '!=', 'cancelado')
            ->when($ignorarAgendamentoId, fn ($q) => $q->where('id', '!=', $ignorarAgendamentoId));
        $colunas = ['id', 'tenant_id', 'servico_id', 'servico_nome', 'servico_origem_id', 'servicos_adicionais', 'data', 'inicio_min', 'barbeiro_id', 'benefit_version_id', 'benefit_group_id'];

        $naOrigem = Agendamento::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $assinatura->tenant_id)
            ->where('cliente_id', $assinatura->cliente_id)
            ->tap($pelosPlanos)
            ->where(fn ($q) => $q->whereNull('assinatura_id')->orWhere('assinatura_id', $assinatura->id))
            ->whereDate('data', '>=', $inicio->toDateString())
            ->whereDate('data', '<', $fim->toDateString())
            ->get($colunas);

        // Margem de um dia para cada lado: o filtro exato é feito no fuso da origem.
        $nasUnidades = Agendamento::withoutGlobalScope(TenantScope::class)
            ->where('assinatura_id', $assinatura->id)
            ->where('tenant_id', '!=', $assinatura->tenant_id)
            ->tap($pelosPlanos)
            ->whereDate('data', '>=', $inicio->copy()->subDay()->toDateString())
            ->whereDate('data', '<', $fim->copy()->addDay()->toDateString())
            ->get($colunas);
        if ($nasUnidades->isEmpty()) {
            return $naOrigem;
        }

        $tzOrigem = $inicio->getTimezone()->getName();
        $fusos = Tenant::query()->whereIn('id', $nasUnidades->pluck('tenant_id')->unique()->values())->pluck('timezone', 'id');
        $de = $inicio->toDateString();
        $ate = $fim->toDateString();

        return $naOrigem->concat($nasUnidades->filter(function (Agendamento $a) use ($fusos, $tzOrigem, $de, $ate) {
            $dia = PlanoEmRede::dataNaOrigem(
                $a->data->toDateString(),
                (int) $a->inicio_min,
                $fusos[$a->tenant_id] ?? null ?: config('tenant.timezone'),
                $tzOrigem,
            );

            return $dia >= $de && $dia < $ate;
        }))->values();
    }

    /**
     * O ciclo conta a partir do PAGAMENTO: a âncora é a data da última cobrança
     * confirmada (webhook do Asaas). Sem pagamento registrado ainda, usa a data
     * da assinatura. Datas após a âncora caem nos ciclos seguintes (projetados)
     * e datas anteriores, nos ciclos anteriores.
     *
     * @return array{Carbon, Carbon}
     */
    private function cicloDaData(Assinatura $assinatura, Carbon $alvo): array
    {
        $tz = $alvo->getTimezone();
        $ancora = $assinatura->ciclo_pago_em
            ? Carbon::parse($assinatura->ciclo_pago_em->toDateString(), $tz)
            : Carbon::parse($assinatura->created_at, $tz)->startOfDay();
        $ciclo = (string) ($assinatura->billing_cycle ?: 'mensal');

        $inicio = $ancora->copy();
        $fim = $this->addCycle($inicio, $ciclo);

        while ($alvo->gte($fim)) {
            $inicio = $fim->copy();
            $fim = $this->addCycle($inicio, $ciclo);
        }
        while ($alvo->lt($inicio)) {
            $fim = $inicio->copy();
            $inicio = $this->addCycle($inicio, $ciclo, -1);
        }

        return [$inicio, $fim];
    }

    private function addCycle(Carbon $data, string $ciclo, int $sinal = 1): Carbon
    {
        return match ($ciclo) {
            'trimestral' => $data->copy()->addMonthsNoOverflow(3 * $sinal),
            'anual' => $data->copy()->addYearsNoOverflow($sinal),
            default => $data->copy()->addMonthsNoOverflow($sinal),
        };
    }

    private function itemCobreAgendamento(PlanoServico $item, Agendamento $agendamento, Assinatura $assinatura): bool
    {
        // Uso em outra unidade: vale o serviço da origem gravado na reserva
        // (mudar o mapeamento depois não tira o uso do saldo).
        if ($agendamento->tenant_id !== $assinatura->tenant_id) {
            return $item->servico_id !== null && $agendamento->servico_origem_id === $item->servico_id;
        }

        if ($item->servico_id && $item->servico_id === $agendamento->servico_id) {
            return true;
        }

        return $this->legacyNameMatch((string) $item->servico_nome, $this->nomeDoPrincipal($agendamento));
    }

    /**
     * Quantos usos do item o conjunto de horários consome: o serviço principal
     * e, na barbearia da assinatura, cada serviço extra marcado como coberto
     * pelo plano na reserva (`plano: true` no snapshot).
     *
     * @param  Collection<int, Agendamento>  $agendamentos
     */
    private function vezesDoItem(PlanoServico $item, Collection $agendamentos, Assinatura $assinatura): int
    {
        return (int) $agendamentos->sum(fn (Agendamento $a) => ($this->itemCobreAgendamento($item, $a, $assinatura) ? 1 : 0)
            + ($a->tenant_id === $assinatura->tenant_id
                ? collect($a->adicionais())->filter(fn (array $extra) => ($extra['plano'] ?? false) === true
                    && $this->itemCobreExtra($item, $extra))->count()
                : 0));
    }

    /**
     * Cada horário repetido tantas vezes quantas usa o item (principal + extras
     * cobertos) — base das cotas por grupo de profissionais.
     *
     * @param  Collection<int, Agendamento>  $agendamentos
     * @return Collection<int, Agendamento>
     */
    private function usosDoItemPorHorario(PlanoServico $item, Collection $agendamentos, Assinatura $assinatura): Collection
    {
        return $agendamentos->flatMap(fn (Agendamento $a) => array_fill(0, $this->vezesDoItem($item, collect([$a]), $assinatura), $a))->values();
    }

    /** @param  array<string, mixed>  $extra */
    private function itemCobreExtra(PlanoServico $item, array $extra): bool
    {
        if ($item->servico_id && $item->servico_id === ($extra['servicoId'] ?? null)) {
            return true;
        }

        return $this->legacyNameMatch((string) $item->servico_nome, (string) ($extra['nome'] ?? ''));
    }

    /** Nome do serviço principal: com extras, servico_nome é "Corte + Barba". */
    private function nomeDoPrincipal(Agendamento $agendamento): string
    {
        $nome = (string) $agendamento->servico_nome;
        $extras = array_filter(array_map(fn (array $e) => (string) ($e['nome'] ?? ''), $agendamento->adicionais()));
        $sufixo = $extras === [] ? '' : ' + '.implode(' + ', $extras);

        return $sufixo !== '' && str_ends_with($nome, $sufixo) ? substr($nome, 0, -strlen($sufixo)) : $nome;
    }

    /**
     * Serviços extras de um horário pelo plano: cada um que o plano cobre (e
     * ainda tem saldo no ciclo, contando o principal e os extras anteriores do
     * mesmo horário) entra como `plano: true`; os demais, pagos na barbearia.
     *
     * Chame dentro da transação da reserva, depois do forService com lock (a
     * assinatura já está travada). Só o plano desta barbearia cobre extras (no
     * plano da rede, o extra é pago). Itens com grupos de profissionais usam a
     * cota do grupo do profissional do horário.
     *
     * @param  list<array<string, mixed>>  $adicionais
     * @return list<array<string, mixed>>
     */
    public function cobrirAdicionais(Cliente $cliente, string $servicoPrincipalId, array $adicionais, string $data, ?string $barbeiroId, ?string $ignorarAgendamentoId = null): array
    {
        $marcar = fn (array $extra, bool $coberto) => [...$extra, 'plano' => $coberto];
        if ($adicionais === []) {
            return [];
        }
        $assinatura = $this->assinaturaVigente($cliente, false);
        $principal = Servico::withTrashed()->find($servicoPrincipalId);
        if (! $assinatura || ! $principal) {
            return array_map(fn (array $e) => $marcar($e, false), $adicionais);
        }

        $tz = app(CurrentTenant::class)->timezone();
        $alvo = Carbon::parse($data, $tz)->startOfDay();
        [$inicio, $fim] = $this->cicloDaData($assinatura, $alvo);
        $usos = $this->usosNoCiclo($assinatura, $inicio, $fim, $ignorarAgendamentoId);
        $itens = app(MembershipBenefitVersions::class)->items($assinatura)->values();
        // Usos já no ciclo (por item e no grupo do profissional) + os deste horário.
        $noCiclo = [];
        $noGrupo = [];
        $neste = [];
        $total = function (int $i) use (&$noCiclo, &$neste, $itens, $usos, $assinatura) {
            return ($noCiclo[$i] ??= $this->vezesDoItem($itens[$i], $usos, $assinatura)) + ($neste[$i] ?? 0);
        };
        $doGrupo = function (int $i, array $grupo) use (&$noGrupo, &$neste, $itens, $usos, $assinatura) {
            $noGrupo[$i] ??= $this->usosDoItemPorHorario($itens[$i], $usos, $assinatura)
                ->filter(fn (Agendamento $a) => $a->tenant_id === $assinatura->tenant_id && in_array($a->barbeiro_id, $grupo['barberIds'], true))
                ->count();

            return $noGrupo[$i] + ($neste[$i] ?? 0);
        };

        $doPrincipal = $itens->search(fn (PlanoServico $item) => $this->itemCobreServico($item, $principal));
        if ($doPrincipal !== false) {
            $neste[$doPrincipal] = 1;
        }

        return array_map(function (array $extra) use ($itens, $total, $doGrupo, &$neste, $barbeiroId, $marcar) {
            $servico = Servico::withTrashed()->find($extra['servicoId'] ?? null);
            $i = $servico ? $itens->search(fn (PlanoServico $item) => $this->itemCobreServico($item, $servico)) : false;
            if ($i === false || ! $this->temSaldoParaExtra($itens[$i], $barbeiroId, $total($i), fn (array $g) => $doGrupo($i, $g))) {
                return $marcar($extra, false);
            }
            $neste[$i] = ($neste[$i] ?? 0) + 1;

            return $marcar($extra, true);
        }, $adicionais);
    }

    /**
     * O extra cabe no plano com este profissional: dentro do total do item e,
     * quando o item tem grupos, na cota do grupo dele (no modo "separado", só
     * quem está num grupo usa; no "flexível", quem não está usa o total).
     *
     * @param  callable(array<string, mixed>): int  $usadosNoGrupo
     */
    private function temSaldoParaExtra(PlanoServico $item, ?string $barbeiroId, int $usados, callable $usadosNoGrupo): bool
    {
        $limite = $item->quantidade === null ? null : (int) $item->quantidade;
        if ($limite !== null && $usados >= $limite) {
            return false;
        }
        $regra = $item->professional_rule ?? ProfessionalBenefitRule::any();
        $grupo = $barbeiroId === null ? null : collect($regra['groups'] ?? [])->first(fn ($g) => in_array($barbeiroId, $g['barberIds'] ?? [], true));

        return match ($regra['mode'] ?? 'any') {
            'any' => true,
            'selected' => $barbeiroId !== null && in_array($barbeiroId, $regra['barberIds'] ?? [], true),
            'flexible' => $grupo === null ? $barbeiroId !== null : $usadosNoGrupo($grupo) < (int) $grupo['limit'],
            'separate' => $grupo !== null && $usadosNoGrupo($grupo) < (int) $grupo['limit'],
            default => false,
        };
    }

    private function itemCobreServico(PlanoServico $item, Servico $servico): bool
    {
        if ($item->servico_id && $item->servico_id === $servico->id) {
            return true;
        }

        // Compatibilidade com planos antigos que agrupavam variantes no nome,
        // por exemplo "Corte (Clássico ou Degradê)", usando um único serviço_id.
        return (bool) $servico->cobre_por_assinatura
            && $this->legacyNameMatch((string) $item->servico_nome, (string) $servico->nome);
    }

    private function legacyNameMatch(string $itemNome, string $servicoNome): bool
    {
        $itemNormalizado = $this->normalize($itemNome);
        if (! str_contains($itemNormalizado, ' ou ') && ! str_contains($itemNome, '(')) {
            return false;
        }

        $ignoradas = ['para', 'com', 'sem', 'servico'];
        $palavrasItem = collect(explode(' ', $itemNormalizado))
            ->filter(fn (string $p) => mb_strlen($p) >= 4 && ! in_array($p, $ignoradas, true));
        $palavrasServico = collect(explode(' ', $this->normalize($servicoNome)))
            ->filter(fn (string $p) => mb_strlen($p) >= 4 && ! in_array($p, $ignoradas, true));

        return $palavrasItem->intersect($palavrasServico)->isNotEmpty();
    }

    private function normalize(string $value): string
    {
        return preg_replace('/[^a-z0-9]+/', ' ', strtolower(Str::ascii($value))) ?: '';
    }
}
