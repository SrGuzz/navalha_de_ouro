<?php

namespace App\Support\Rede;

use App\Models\Organization;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Platform\PlatformAudit;
use App\Support\Tenant\ProtecaoFaltas;
use App\Support\Tenant\TenantAudit;
use App\Support\WhatsApp\ReminderSchedule;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Copia configurações da matriz para filiais escolhidas da mesma rede (ação
 * da AW Code, sob confirmação). Não é herança: a filial pode mudar depois.
 *
 * Só os grupos abaixo (lista fechada); pagamento, aparência, horários e
 * catálogo nunca entram. Os valores são os que as telas de Configurações
 * mostram (com os mesmos padrões) e só passam se valerem pelas mesmas regras
 * dessas telas. A matriz nunca é alterada.
 *
 * Aplicar recalcula a diferença sobre a unidade travada, dentro de
 * `CurrentTenant::run($unidade)` + transação: repetir não grava de novo.
 * A prévia devolve uma `versao` (hash da matriz, dos valores dela nos grupos
 * pedidos e da seleção); aplicar com essa versão recusa sem gravar nada se
 * algo mudou desde a prévia, e grava exatamente os valores conferidos. Sem
 * `versao` (chamada direta da API), aplica os valores atuais da matriz.
 * Lembretes já agendados seguem como estão (Configurações também não os
 * refaz ao mudar a antecedência; o envio usa a antecedência atual).
 */
class CopiaDeConfiguracoes
{
    public const GRUPOS = ['agendamento', 'lembrete', 'faltas', 'fidelidade'];

    /**
     * campo da tela => [grupo, coluna em tenants].
     *
     * @var array<string, array{0: string, 1: string}>
     */
    private const CAMPOS = [
        'minAdvanceMinutes' => ['agendamento', 'min_advance_minutes'],
        'maxAdvanceDays' => ['agendamento', 'max_advance_days'],
        'slotMinutes' => ['agendamento', 'slot_minutes'],
        'allowCancellation' => ['agendamento', 'allow_cancellation'],
        'cancellationLimitHours' => ['agendamento', 'cancellation_limit_hours'],
        'allowReschedule' => ['agendamento', 'allow_reschedule'],
        'allowNoPreference' => ['agendamento', 'allow_no_preference'],
        'requireVerifiedPhone' => ['agendamento', 'require_verified_phone'],
        'reminderLeadMinutes' => ['lembrete', 'lembrete_antecedencia_min'],
        'sinalObrigatorio' => ['faltas', 'sinal_obrigatorio'],
        'faltasParaSinal' => ['faltas', 'faltas_para_sinal'],
        'faltasParaBloqueio' => ['faltas', 'faltas_para_bloqueio'],
        'cancelamentoTardio' => ['faltas', 'cancelamento_tardio'],
        'fidelidadeAtiva' => ['fidelidade', 'fidelidade_ativa'],
        'fidelidadeMeta' => ['fidelidade', 'fidelidade_meta'],
    ];

    private const SEM_PAGAMENTO_ONLINE = 'A unidade não tem pagamento online ligado; o sinal obrigatório dela fica como está.';

    private const VALOR_INVALIDO = 'O valor da matriz não é aceito nas configurações; o da unidade fica como está.';

    /**
     * O que mudaria em cada unidade, sem gravar nada.
     *
     * @param  list<string>  $grupos
     * @param  list<string>  $unidadeIds
     * @return array<string, mixed>
     */
    public function previa(Organization $organization, array $grupos, array $unidadeIds): array
    {
        [, $matriz, $unidades] = $this->conferir($organization, $grupos, $unidadeIds);
        $valores = $this->valoresDaMatriz($matriz);

        $linhas = [];
        foreach ($unidades as $unidade) {
            $linhas[] = app(CurrentTenant::class)->run($unidade, function () use ($unidade, $valores, $grupos) {
                [$mudancas, $pulados] = $this->diferencas($unidade, $valores, $grupos);

                return $this->linha($unidade, $mudancas ? 'diferencas' : ($pulados ? 'pulado' : 'igual'), $mudancas, $pulados);
            });
        }

        return $this->resposta(true, $matriz, $grupos, $linhas, $this->versao($matriz, $valores, $grupos, $unidadeIds));
    }

    /**
     * Grava, por unidade, só os campos dos grupos pedidos que mudam e valem.
     *
     * @param  list<string>  $grupos
     * @param  list<string>  $unidadeIds
     * @return array<string, mixed>
     */
    public function aplicar(Organization $organization, array $grupos, array $unidadeIds, ?string $ator, ?string $versao = null): array
    {
        [$org, $matriz, $unidades] = $this->conferir($organization, $grupos, $unidadeIds);
        // Um só retrato da matriz: o conferido com a versão é o gravado.
        $valores = $this->valoresDaMatriz($matriz);
        $versaoAtual = $this->versao($matriz, $valores, $grupos, $unidadeIds);
        if ($versao !== null && ! hash_equals($versaoAtual, $versao)) {
            $this->recusar('versao', 'As configurações da matriz ou a escolha mudaram depois da prévia. Veja as diferenças de novo antes de copiar.');
        }

        $linhas = [];
        $concluida = false;
        try {
            foreach ($unidades as $unidade) {
                $linhas[] = $this->aplicarNaUnidade($org, $matriz, $unidade, $valores, $grupos);
            }
            $concluida = true;
        } finally {
            // Cada unidade grava na própria transação: se uma parar (a rede
            // mudou no meio), o registro diz quais já tinham recebido a cópia.
            PlatformAudit::log($ator, 'organization_settings_copied', 'organization', $org->id, array_filter([
                'matriz' => $matriz->id,
                'grupos' => $grupos,
                'unidades' => array_column($linhas, 'resultado', 'id'),
                'interrompida' => $concluida ? null : true,
            ], fn ($v) => $v !== null));
        }

        return $this->resposta(false, $matriz, $grupos, $linhas, $versaoAtual);
    }

    /**
     * @param  array<string, int|bool|string|null>  $valores
     * @param  list<string>  $grupos
     * @return array<string, mixed>
     */
    private function aplicarNaUnidade(Organization $org, Tenant $matriz, Tenant $unidade, array $valores, array $grupos): array
    {
        return app(CurrentTenant::class)->run($unidade, fn () => DB::transaction(function () use ($org, $matriz, $unidade, $valores, $grupos) {
            // Rede → unidade, a mesma ordem das outras escritas da rede.
            $rede = Organization::whereKey($org->id)->lockForUpdate()->firstOrFail();
            $atual = Tenant::whereKey($unidade->id)->lockForUpdate()->firstOrFail();
            if (! $rede->ativa() || $rede->primary_tenant_id !== $matriz->id
                || $atual->organization_id !== $rede->id || $atual->id === $matriz->id) {
                $this->recusar('unidades', 'A rede mudou enquanto a cópia era feita. As unidades anteriores da lista podem já ter recebido a cópia: veja as diferenças de novo antes de repetir.');
            }

            [$mudancas, $pulados] = $this->diferencas($atual, $valores, $grupos);
            if (! $mudancas) {
                return $this->linha($atual, $pulados ? 'pulado' : 'sem_mudancas', [], $pulados);
            }

            $colunas = [];
            foreach ($mudancas as $m) {
                $colunas[self::CAMPOS[$m['campo']][1]] = $m['para'];
            }
            $atual->forceFill($colunas)->save();
            TenantAudit::log('settings_copied_from_matrix', 'tenant', $atual->id, [
                'grupos' => $grupos,
                'campos' => array_column($mudancas, 'campo'),
                'pulados' => array_column($pulados, 'campo'),
                'matriz' => $matriz->id,
            ]);

            return $this->linha($atual, 'aplicado', $mudancas, $pulados);
        }));
    }

    /**
     * Valores da matriz, lidos no contexto dela.
     *
     * @return array<string, int|bool|string|null>
     */
    private function valoresDaMatriz(Tenant $matriz): array
    {
        return app(CurrentTenant::class)->run($matriz, fn () => $this->valores($matriz));
    }

    /**
     * Rede ativa com matriz; grupos da lista fechada; unidades da própria
     * rede, sem a matriz.
     *
     * @param  list<string>  $grupos
     * @param  list<string>  $unidadeIds
     * @return array{0: Organization, 1: Tenant, 2: list<Tenant>}
     */
    private function conferir(Organization $organization, array $grupos, array $unidadeIds): array
    {
        if ($grupos === [] || array_diff($grupos, self::GRUPOS) !== [] || count(array_unique($grupos)) !== count($grupos)) {
            $this->recusar('grupos', 'Escolha o que copiar.');
        }
        $org = Organization::query()->whereKey($organization->id)->firstOrFail();
        if (! $org->ativa()) {
            $this->recusar('unidades', 'A rede está desativada.');
        }
        $matriz = $org->primary_tenant_id ? Tenant::query()->whereKey($org->primary_tenant_id)->first() : null;
        if ($matriz === null || $matriz->organization_id !== $org->id) {
            $this->recusar('unidades', 'A rede ainda não tem matriz.');
        }
        if ($unidadeIds === [] || count(array_unique($unidadeIds)) !== count($unidadeIds)) {
            $this->recusar('unidades', 'Escolha as unidades que vão receber a cópia.');
        }
        if (in_array($matriz->id, $unidadeIds, true)) {
            $this->recusar('unidades', 'A matriz não recebe a cópia. Tire-a da lista.');
        }

        // Tenant não tem TenantScope: o filtro é a rede, explicitamente.
        $unidades = Tenant::query()->where('organization_id', $org->id)->whereIn('id', $unidadeIds)->orderBy('nome')->get();
        if ($unidades->count() !== count($unidadeIds)) {
            $this->recusar('unidades', 'Há unidade que não é desta rede.');
        }

        return [$org, $matriz, $unidades->all()];
    }

    /**
     * Valores como as telas de Configurações mostram (com os padrões).
     *
     * @return array<string, int|bool|string|null>
     */
    private function valores(Tenant $t): array
    {
        $protecao = ProtecaoFaltas::for($t)->payload();
        $fidelidade = $t->fidelidade();

        return [
            // Mesma leitura de TenantSettingsController::payloadAgendamento.
            'minAdvanceMinutes' => (int) $t->min_advance_minutes,
            'maxAdvanceDays' => (int) $t->max_advance_days,
            'slotMinutes' => (int) ($t->slot_minutes ?: 30),
            'allowCancellation' => (bool) $t->allow_cancellation,
            'cancellationLimitHours' => (int) $t->cancellation_limit_hours,
            'allowReschedule' => (bool) $t->allow_reschedule,
            'allowNoPreference' => (bool) $t->allow_no_preference,
            'requireVerifiedPhone' => (bool) $t->require_verified_phone,
            'reminderLeadMinutes' => ReminderSchedule::antecedenciaMin($t),
            'sinalObrigatorio' => $protecao['sinalObrigatorio'],
            'faltasParaSinal' => $protecao['faltasParaSinal'],
            'faltasParaBloqueio' => $protecao['faltasParaBloqueio'],
            'cancelamentoTardio' => $protecao['cancelamentoTardio'],
            'fidelidadeAtiva' => $fidelidade['ativa'],
            'fidelidadeMeta' => $fidelidade['meta'],
        ];
    }

    /**
     * Campos dos grupos pedidos em que a unidade difere da matriz, separando
     * os que não podem ser gravados nela (com o motivo).
     *
     * @param  array<string, int|bool|string|null>  $matriz
     * @param  list<string>  $grupos
     * @return array{0: list<array{grupo: string, campo: string, de: mixed, para: mixed}>, 1: list<array{grupo: string, campo: string, motivo: string}>}
     */
    private function diferencas(Tenant $unidade, array $matriz, array $grupos): array
    {
        $daUnidade = $this->valores($unidade);
        $mudancas = [];
        $pulados = [];
        foreach (self::CAMPOS as $campo => [$grupo]) {
            if (! in_array($grupo, $grupos, true) || $daUnidade[$campo] === $matriz[$campo]) {
                continue;
            }
            $motivo = $this->motivoParaPular($unidade, $campo, $matriz[$campo]);
            if ($motivo !== null) {
                $pulados[] = ['grupo' => $grupo, 'campo' => $campo, 'motivo' => $motivo];

                continue;
            }
            $mudancas[] = ['grupo' => $grupo, 'campo' => $campo, 'de' => $daUnidade[$campo], 'para' => $matriz[$campo]];
        }

        return [$mudancas, $pulados];
    }

    /** As mesmas regras das telas de Configurações (agendamento, proteção e fidelidade). */
    private function motivoParaPular(Tenant $unidade, string $campo, int|bool|string|null $valor): ?string
    {
        $entre = fn (int $min, int $max) => is_int($valor) && $valor >= $min && $valor <= $max;
        $valido = match ($campo) {
            'minAdvanceMinutes' => $entre(0, 20160),
            'maxAdvanceDays' => $entre(1, 365),
            'slotMinutes' => $entre(5, 240),
            'cancellationLimitHours' => $entre(0, 168),
            'reminderLeadMinutes' => in_array($valor, ReminderSchedule::ANTECEDENCIAS_MIN, true),
            'sinalObrigatorio' => in_array($valor, ProtecaoFaltas::SINAL, true),
            'faltasParaSinal' => $entre(1, 10),
            'faltasParaBloqueio' => $valor === null || $entre(1, 20),
            'cancelamentoTardio' => in_array($valor, ProtecaoFaltas::CANCELAMENTO_TARDIO, true),
            'fidelidadeMeta' => $entre(3, 30),
            default => is_bool($valor),
        };
        if (! $valido) {
            return self::VALOR_INVALIDO;
        }
        // Sinal só existe com pagamento online: sem ele o cliente não teria como pagar.
        if ($campo === 'sinalObrigatorio' && $valor !== 'nao' && ! $unidade->pagamentoOnlineAtivo()) {
            return self::SEM_PAGAMENTO_ONLINE;
        }

        return null;
    }

    /**
     * @param  list<array<string, mixed>>  $mudancas
     * @param  list<array<string, mixed>>  $pulados
     * @return array<string, mixed>
     */
    private function linha(Tenant $unidade, string $resultado, array $mudancas, array $pulados): array
    {
        return [
            'id' => $unidade->id,
            'nome' => $unidade->nome,
            'resultado' => $resultado,
            'mudancas' => $mudancas,
            'pulados' => $pulados,
        ];
    }

    /**
     * @param  list<string>  $grupos
     * @param  list<array<string, mixed>>  $linhas
     * @return array<string, mixed>
     */
    private function resposta(bool $previa, Tenant $matriz, array $grupos, array $linhas, string $versao): array
    {
        return [
            'previa' => $previa,
            'versao' => $versao,
            'matriz' => ['id' => $matriz->id, 'nome' => $matriz->nome],
            'grupos' => array_values(array_intersect(self::GRUPOS, $grupos)),
            'unidades' => $linhas,
        ];
    }

    /**
     * Identifica o que a prévia mostrou: matriz, valores dela nos grupos
     * pedidos e a seleção (sem depender da ordem).
     *
     * @param  array<string, int|bool|string|null>  $valores
     * @param  list<string>  $grupos
     * @param  list<string>  $unidadeIds
     */
    private function versao(Tenant $matriz, array $valores, array $grupos, array $unidadeIds): string
    {
        $doGrupo = array_filter($valores, fn (string $campo) => in_array(self::CAMPOS[$campo][0], $grupos, true), ARRAY_FILTER_USE_KEY);
        ksort($doGrupo);
        sort($grupos);
        sort($unidadeIds);

        return hash('sha256', json_encode([$matriz->id, $grupos, $unidadeIds, $doGrupo], JSON_THROW_ON_ERROR));
    }

    private function recusar(string $campo, string $mensagem): never
    {
        throw ValidationException::withMessages([$campo => $mensagem]);
    }
}
