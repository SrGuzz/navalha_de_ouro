<?php

namespace App\Support\Rede;

use App\Enums\TenantStatus;
use App\Models\Assinatura;
use App\Models\AssinaturaVinculo;
use App\Models\Cliente;
use App\Models\PlanoServico;
use App\Models\PlanoServicoUnidade;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBenefitVersions;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Memberships\MembershipManager;
use App\Support\Tenant\TenantAudit;
use App\Support\TenantUrlGenerator;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

/**
 * Vínculo da ficha local (filial) com a assinatura da origem, por código de
 * uso único. Cada unidade continua com o próprio login: nada de sessão,
 * histórico ou dado pessoal da origem vai para a filial.
 *
 * Código: 8 caracteres de ALFABETO (sem 0/1/I/L/O), exibido XXXX-XXXX, TTL de
 * 15 min, guardado só como HMAC-SHA256 (APP_KEY), preso à unidade escolhida e
 * consumido uma única vez sob trava da linha. Gerar outro para a mesma
 * unidade invalida o pendente. Nunca vai para URL, log ou auditoria.
 */
class VinculoDoPlano
{
    public const ALFABETO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

    public const TAMANHO = 8;

    public const TTL_MINUTOS = 15;

    /** Códigos gerados por cliente da origem a cada 15 min. */
    public const LIMITE_GERAR = 6;

    /** Tentativas erradas por ficha local a cada 15 min. */
    public const LIMITE_FALHAS = 5;

    private const JANELA_SEGUNDOS = 900;

    private const CODIGO_INVALIDO = 'Código inválido ou expirado. Gere um novo na unidade onde você assina.';

    public function __construct(
        private readonly PlanoEmRede $rede,
        private readonly MembershipEntitlementService $beneficios,
    ) {}

    // ----- Origem: cliente que assina --------------------------------------

    /** @return array<string, mixed> GET /api/assinatura/rede */
    public function resumoNaOrigem(Cliente $cliente): array
    {
        $origem = app(CurrentTenant::class)->getOrFail();
        $assinatura = $this->assinaturaEmVigor($cliente);
        if ($assinatura === null) {
            return $this->resumoVazio('Você não possui uma assinatura ativa.');
        }

        $tz = $origem->timezone ?: config('tenant.timezone');
        $unidades = $this->unidadesDoPlano($origem, $assinatura);
        $motivo = match (true) {
            $this->rede->redeAtiva($origem) === null => 'Esta barbearia não faz parte de uma rede.',
            $unidades->isEmpty() => 'O seu plano ainda não vale em outras unidades.',
            default => $this->rede->bloqueioDoPagamento($assinatura, $tz),
        };

        $vinculadas = AssinaturaVinculo::query()->ativos()
            ->where('assinatura_id', $assinatura->id)
            ->pluck('tenant_id')->all();
        $nomesOrigem = $this->nomesDosServicosDoPlano($assinatura);
        $urls = app(TenantUrlGenerator::class);

        return [
            'disponivel' => $motivo === null,
            'motivo' => $motivo,
            'assinaturaId' => $assinatura->id,
            'planoNome' => $assinatura->plano?->nome,
            'fimDoCicloPago' => $this->ultimoDiaPago($assinatura, $tz),
            'unidades' => $unidades->map(function (array $u) use ($vinculadas, $nomesOrigem, $urls) {
                $nomesLocais = app(CurrentTenant::class)->run($u['tenant'], fn () => Servico::withTrashed()
                    ->whereIn('id', $u['mapas']->pluck('servico_local_id'))->pluck('nome', 'id'));

                return [
                    'id' => $u['tenant']->id,
                    'nome' => $u['tenant']->nome,
                    'url' => $urls->frontend($u['tenant'], '/login'),
                    'servicos' => $u['mapas']->map(fn (PlanoServicoUnidade $m) => [
                        'servicoOrigemNome' => $nomesOrigem[$m->servico_origem_id] ?? '',
                        'servicoLocalNome' => $nomesLocais[$m->servico_local_id] ?? '',
                    ])->values()->all(),
                    'vinculado' => in_array($u['tenant']->id, $vinculadas, true),
                ];
            })->values()->all(),
        ];
    }

    /** @return array{codigo: string, expiraEm: string, unidade: array{id: string, nome: string, url: string}} */
    public function gerarCodigo(Cliente $cliente, string $unidadeId): array
    {
        $origem = app(CurrentTenant::class)->getOrFail();
        $chave = "rede-codigo-gerar:{$origem->id}:{$cliente->id}";
        $this->recusarSeExcedeu($chave, self::LIMITE_GERAR, 'Você gerou muitos códigos. Tente de novo em alguns minutos.');

        $assinatura = $this->assinaturaEmVigor($cliente);
        if ($assinatura === null) {
            throw ValidationException::withMessages(['assinatura' => 'Você não possui uma assinatura ativa.']);
        }
        $unidade = $this->unidadesDoPlano($origem, $assinatura)->first(fn (array $u) => $u['tenant']->id === $unidadeId)['tenant'] ?? null;
        if ($unidade === null) {
            throw ValidationException::withMessages(['unidadeId' => 'Escolha uma unidade onde o seu plano vale.']);
        }

        $codigo = DB::transaction(function () use ($origem, $assinatura, $unidade) {
            // Ordem: assinatura da origem → vínculos.
            $assinatura = Assinatura::query()->whereKey($assinatura->id)->lockForUpdate()->first();
            $motivo = $assinatura ? $this->rede->bloqueio($assinatura, $origem, $unidade) : 'Você não possui uma assinatura ativa.';
            if ($motivo !== null) {
                throw ValidationException::withMessages(['assinatura' => $motivo]);
            }

            AssinaturaVinculo::query()->pendentes()
                ->where('assinatura_id', $assinatura->id)
                ->where('tenant_id', $unidade->id)
                ->lockForUpdate()
                ->get()
                ->each(fn (AssinaturaVinculo $v) => $v->update([
                    'codigo_hash' => null, 'codigo_expira_em' => null,
                    'revogado_em' => now(), 'revogado_motivo' => 'novo_codigo',
                ]));

            do {
                $codigo = $this->novoCodigo();
                $hash = $this->hash($codigo);
            } while (AssinaturaVinculo::query()->where('codigo_hash', $hash)->exists());

            AssinaturaVinculo::create([
                'assinatura_id' => $assinatura->id,
                'origem_tenant_id' => $origem->id,
                'tenant_id' => $unidade->id,
                'codigo_hash' => $hash,
                'codigo_expira_em' => now()->addMinutes(self::TTL_MINUTOS),
            ]);
            TenantAudit::log('network_plan_code_created', 'assinatura', $assinatura->id, ['unidade' => $unidade->id]);

            return $codigo;
        });
        RateLimiter::hit($chave, self::JANELA_SEGUNDOS);

        return [
            'codigo' => substr($codigo, 0, 4).'-'.substr($codigo, 4),
            'expiraEm' => now()->addMinutes(self::TTL_MINUTOS)->toIso8601String(),
            'unidade' => [
                'id' => $unidade->id,
                'nome' => $unidade->nome,
                'url' => app(TenantUrlGenerator::class)->frontend($unidade, '/login'),
            ],
        ];
    }

    /** Desfaz o vínculo (e o código pendente) do plano do cliente numa unidade. */
    public function revogarNaOrigem(Cliente $cliente, string $unidadeId): void
    {
        $origem = app(CurrentTenant::class)->getOrFail();

        DB::transaction(function () use ($cliente, $unidadeId, $origem) {
            $assinaturas = Assinatura::query()->where('cliente_id', $cliente->id)->orderBy('id')->lockForUpdate()->pluck('id');
            $vinculos = AssinaturaVinculo::query()
                ->where('origem_tenant_id', $origem->id)
                ->where('tenant_id', $unidadeId)
                ->whereIn('assinatura_id', $assinaturas)
                ->whereNull('revogado_em')
                ->lockForUpdate()
                ->get();
            foreach ($vinculos as $vinculo) {
                $vinculo->update(['codigo_hash' => null, 'codigo_expira_em' => null, 'revogado_em' => now(), 'revogado_motivo' => 'origem']);
                TenantAudit::log('network_plan_link_revoked', 'assinatura', $vinculo->assinatura_id, ['unidade' => $unidadeId, 'motivo' => 'origem']);
            }
        });
    }

    // ----- Filial: ficha local autenticada ----------------------------------

    /** @return array<string, mixed> GET /api/rede/vinculo */
    public function resumoNaFilial(Cliente $cliente): array
    {
        $unidade = app(CurrentTenant::class)->getOrFail();
        $vinculo = $this->rede->vinculoAtivo($cliente);
        [$podeVincular, $motivo] = match (true) {
            $this->rede->contratacaoLocalPendente($cliente) => [false, 'Estamos concluindo a contratação de um plano desta barbearia. Tente novamente para recuperar o resultado.'],
            $this->rede->temPlanoLocalEmVigor($cliente) => [false, 'Você já tem um plano desta barbearia.'],
            $vinculo !== null => [false, 'Você já está vinculado a um plano da rede.'],
            $this->rede->redeAtiva($unidade) === null => [false, 'Esta barbearia não faz parte de uma rede.'],
            default => [true, null],
        };

        return [
            'vinculo' => $vinculo ? $this->detalheNaFilial($vinculo, $unidade) : null,
            'podeVincular' => $podeVincular,
            'motivo' => $motivo,
            // O vínculo ainda prende o cliente (assinatura da origem em vigor):
            // contratar plano local aqui é recusado até desfazê-lo.
            'impedePlanoLocal' => $vinculo !== null && $this->rede->vinculoVigente($vinculo),
        ];
    }

    /** @return array<string, mixed> mesma forma do resumoNaFilial */
    public function resgatar(Cliente $cliente, string $codigo): array
    {
        $unidade = app(CurrentTenant::class)->getOrFail();
        $chave = "rede-codigo-usar:{$unidade->id}:{$cliente->id}";
        $this->recusarSeExcedeu($chave, self::LIMITE_FALHAS, 'Muitas tentativas com código errado. Tente de novo em alguns minutos.');

        $normalizado = strtoupper((string) preg_replace('/[^A-Za-z0-9]/', '', $codigo));
        if (strlen($normalizado) !== self::TAMANHO || strspn($normalizado, self::ALFABETO) !== self::TAMANHO) {
            $this->falhou($chave);
        }
        $hash = $this->hash($normalizado);

        try {
            // A MESMA trava da contratação/troca de plano local deste cliente.
            Cache::lock(MembershipManager::chaveDaTrava($unidade, $cliente), 75)
                ->block((int) config('rede.espera_trava_segundos', 10), fn () => $this->consumir($cliente, $unidade, $hash, $chave));
        } catch (LockTimeoutException) {
            throw ValidationException::withMessages([
                'codigo' => 'Estamos concluindo outra operação do seu plano. Tente de novo em instantes.',
            ]);
        }

        return $this->resumoNaFilial($cliente);
    }

    /** Cliente da filial desfaz o próprio vínculo (necessário para assinar um plano local). */
    public function revogarNaFilial(Cliente $cliente): void
    {
        $unidade = app(CurrentTenant::class)->getOrFail();
        $vinculo = $this->rede->vinculoAtivo($cliente);
        $origem = $vinculo ? Tenant::find($vinculo->origem_tenant_id) : null;
        if ($vinculo === null || $origem === null) {
            return;
        }

        DB::transaction(function () use ($vinculo, $origem, $cliente, $unidade) {
            // Ordem: assinatura da origem → cliente local → vínculos.
            app(CurrentTenant::class)->run($origem, fn () => Assinatura::query()->whereKey($vinculo->assinatura_id)->lockForUpdate()->first());
            Cliente::query()->whereKey($cliente->id)->lockForUpdate()->first();
            $vinculo = AssinaturaVinculo::query()->whereKey($vinculo->id)->lockForUpdate()->first();
            if (! $vinculo?->ativo()) {
                return;
            }
            $vinculo->update(['revogado_em' => now(), 'revogado_motivo' => 'filial']);
            TenantAudit::log('network_plan_link_revoked', 'assinatura_vinculo', $vinculo->id, ['motivo' => 'filial']);
            app(CurrentTenant::class)->run($origem, fn () => TenantAudit::log('network_plan_link_revoked', 'assinatura', $vinculo->assinatura_id, [
                'unidade' => $unidade->id, 'motivo' => 'filial',
            ]));
        });
    }

    // ----- Internos ---------------------------------------------------------

    /** Consome o código numa transação: assinatura da origem → cliente local → vínculos. */
    private function consumir(Cliente $cliente, Tenant $unidade, string $hash, string $chave): void
    {
        $pendente = AssinaturaVinculo::query()->pendentes()->where('codigo_hash', $hash)->first();
        if ($pendente === null || $pendente->tenant_id !== $unidade->id || $pendente->codigo_expira_em?->isPast() !== false) {
            $this->falhou($chave);
        }
        $origem = Tenant::find($pendente->origem_tenant_id);
        if ($origem === null || $origem->status !== TenantStatus::Active) {
            $this->falhou($chave);
        }

        DB::transaction(function () use ($cliente, $unidade, $hash, $chave, $pendente, $origem) {
            $assinatura = app(CurrentTenant::class)->run($origem, fn () => Assinatura::query()
                ->whereKey($pendente->assinatura_id)->lockForUpdate()->first());
            if ($assinatura === null) {
                $this->falhou($chave);
            }
            $motivo = $this->rede->bloqueio($assinatura, $origem, $unidade)
                ?? (PlanoServicoUnidade::query()
                    ->where('tenant_id', $origem->id)
                    ->where('plano_id', $assinatura->plano_id)
                    ->where('unidade_tenant_id', $unidade->id)
                    ->exists() ? null : 'O plano não vale nesta unidade.');
            if ($motivo !== null) {
                throw ValidationException::withMessages(['codigo' => $motivo]);
            }

            Cliente::query()->whereKey($cliente->id)->lockForUpdate()->first();
            // Revalidação durável: a contratação local grava sob a mesma linha.
            if ($this->rede->contratacaoLocalPendente($cliente)) {
                throw ValidationException::withMessages([
                    'codigo' => 'Estamos concluindo a contratação de um plano desta barbearia. Tente novamente para recuperar o resultado.',
                ]);
            }
            if ($this->rede->temPlanoLocalEmVigor($cliente)) {
                throw ValidationException::withMessages([
                    'codigo' => 'Você já tem um plano desta barbearia. Para usar o plano da rede, ele precisa ter terminado.',
                ]);
            }

            $codigo = AssinaturaVinculo::query()->whereKey($pendente->id)->lockForUpdate()->first();
            if ($codigo === null || $codigo->vinculado_em !== null || $codigo->revogado_em !== null
                || $codigo->codigo_hash !== $hash || $codigo->codigo_expira_em?->isPast() !== false) {
                $this->falhou($chave);
            }

            $anteriores = AssinaturaVinculo::query()->ativos()
                ->where('tenant_id', $unidade->id)
                ->where(fn ($q) => $q->where('cliente_id', $cliente->id)->orWhere('assinatura_id', $assinatura->id))
                ->lockForUpdate()
                ->get();
            foreach ($anteriores as $anterior) {
                if ($anterior->cliente_id === $cliente->id && $anterior->assinatura_id !== $assinatura->id
                    && $this->rede->vinculoVigente($anterior)) {
                    throw ValidationException::withMessages([
                        'codigo' => 'Você já usa o plano de outra unidade da rede. Desfaça esse vínculo antes de usar um novo código.',
                    ]);
                }
            }
            foreach ($anteriores as $anterior) {
                // Mesma ficha (vínculo antigo encerrado) ou outra ficha desta
                // unidade com a mesma assinatura: o código novo substitui.
                $anterior->update([
                    'revogado_em' => now(),
                    'revogado_motivo' => $anterior->cliente_id === $cliente->id ? 'substituido' : 'nova_ficha',
                ]);
            }

            $codigo->update([
                'cliente_id' => $cliente->id,
                'vinculado_em' => now(),
                'codigo_hash' => null,
                'codigo_expira_em' => null,
            ]);
            TenantAudit::log('network_plan_linked', 'assinatura_vinculo', $codigo->id, ['origem' => $origem->id]);
            app(CurrentTenant::class)->run($origem, fn () => TenantAudit::log('network_plan_link_used', 'assinatura', $assinatura->id, [
                'unidade' => $unidade->id,
            ]));
        });
    }

    /** @return array<string, mixed> */
    private function detalheNaFilial(AssinaturaVinculo $vinculo, Tenant $unidade): array
    {
        $origem = Tenant::find($vinculo->origem_tenant_id);
        $assinatura = $origem ? app(CurrentTenant::class)->run($origem, fn () => Assinatura::with(['plano.itens'])->find($vinculo->assinatura_id)) : null;
        if ($origem === null || $assinatura === null) {
            return [
                'origemNome' => '', 'planoNome' => '', 'status' => 'bloqueado',
                'motivo' => 'O plano da rede não está disponível.', 'fimDoCicloPago' => null, 'servicos' => [],
            ];
        }

        $tzOrigem = $origem->timezone ?: config('tenant.timezone');
        $mapas = PlanoServicoUnidade::query()
            ->where('tenant_id', $origem->id)
            ->where('plano_id', $assinatura->plano_id)
            ->where('unidade_tenant_id', $unidade->id)
            ->orderBy('servico_local_id')
            ->get();
        $nomesLocais = Servico::withTrashed()->whereIn('id', $mapas->pluck('servico_local_id'))->pluck('nome', 'id');
        $motivo = $this->rede->bloqueio($assinatura, $origem, $unidade)
            ?? ($mapas->isEmpty() ? 'O plano não vale mais nesta unidade.' : null);
        $ciclo = $this->rede->cicloPago($assinatura, $tzOrigem);
        $comCiclo = $ciclo !== null && $ciclo[0]->lt($ciclo[1]);

        $servicos = app(CurrentTenant::class)->run($origem, fn () => $mapas->groupBy('servico_origem_id')
            ->map(function (Collection $grupo, string $servicoOrigemId) use ($assinatura, $ciclo, $comCiclo, $nomesLocais) {
                $item = app(MembershipBenefitVersions::class)->items($assinatura)->first(fn (PlanoServico $i) => $i->servico_id === $servicoOrigemId);
                if ($item === null) {
                    return null;
                }
                $limite = $item->quantidade === null ? null : (int) $item->quantidade;
                $usados = $comCiclo ? $this->beneficios->usosDoItem($assinatura, $item, $ciclo[0], $ciclo[1]) : 0;
                $ids = $grupo->pluck('servico_local_id')->values()->all();

                return [
                    'servicoId' => $ids[0],
                    'servicoIds' => $ids,
                    'servicoNome' => collect($ids)->map(fn ($id) => $nomesLocais[$id] ?? '')->filter()->implode(' ou '),
                    'ilimitado' => $limite === null,
                    'limite' => $limite,
                    'usados' => $usados,
                    'restantes' => $limite === null ? null : max(0, $limite - $usados),
                    'disponivel' => ($item->professional_rule['mode'] ?? 'any') === 'any',
                    'motivo' => ($item->professional_rule['mode'] ?? 'any') === 'any' ? null : 'Beneficio restrito a profissionais da origem.',
                ];
            })->filter()->values()->all());

        return [
            'origemNome' => $origem->nome,
            'planoNome' => (string) $assinatura->plano?->nome,
            'status' => $motivo === null ? 'ativo' : 'bloqueado',
            'motivo' => $motivo,
            'fimDoCicloPago' => $this->ultimoDiaPago($assinatura, $tzOrigem),
            'servicos' => $servicos,
        ];
    }

    /**
     * Unidades onde o plano atual da assinatura vale (ativas, mesma rede ativa).
     *
     * @return Collection<int, array{tenant: Tenant, mapas: Collection<int, PlanoServicoUnidade>}>
     */
    private function unidadesDoPlano(Tenant $origem, Assinatura $assinatura): Collection
    {
        if ($this->rede->redeAtiva($origem) === null) {
            return collect();
        }
        $allowedServices = app(MembershipBenefitVersions::class)->items($assinatura)->filter(fn (PlanoServico $item) => ($item->professional_rule['mode'] ?? 'any') === 'any')->pluck('servico_id')->filter()->all();
        $mapas = PlanoServicoUnidade::query()
            ->whereIn('servico_origem_id', $allowedServices)
            ->where('tenant_id', $origem->id)
            ->where('plano_id', $assinatura->plano_id)
            ->orderBy('servico_origem_id')
            ->get()
            ->groupBy('unidade_tenant_id');

        return Tenant::query()
            ->whereIn('id', $mapas->keys())
            ->where('organization_id', $origem->organization_id)
            ->where('status', TenantStatus::Active)
            ->where('id', '!=', $origem->id)
            ->orderBy('nome')
            ->get()
            ->map(fn (Tenant $t) => ['tenant' => $t, 'mapas' => $mapas[$t->id]])
            ->values();
    }

    /** Assinatura do cliente na barbearia atual que ainda está em vigor (ativa primeiro). */
    private function assinaturaEmVigor(Cliente $cliente): ?Assinatura
    {
        return Assinatura::with(['plano.itens'])
            ->where('cliente_id', $cliente->id)
            ->whereIn('status', ['ativo', 'inadimplente', 'cancelado'])
            ->latest()
            ->get()
            ->sortBy(fn (Assinatura $a) => $a->status === 'ativo' ? 0 : 1)
            ->first(fn (Assinatura $a) => $this->rede->assinaturaEmVigor($a));
    }

    /** @return array<string, string> nome dos serviços da origem do plano, por id */
    private function nomesDosServicosDoPlano(Assinatura $assinatura): array
    {
        $itens = app(MembershipBenefitVersions::class)->items($assinatura);
        $nomes = Servico::withTrashed()->whereIn('id', $itens->pluck('servico_id')->filter())->pluck('nome', 'id')->all();

        return $itens->filter(fn (PlanoServico $i) => $i->servico_id)
            ->mapWithKeys(fn (PlanoServico $i) => [$i->servico_id => $nomes[$i->servico_id] ?? (string) $i->servico_nome])
            ->all();
    }

    /** Último dia coberto (INCLUSIVO, fuso da origem); null sem período pago. */
    private function ultimoDiaPago(Assinatura $assinatura, string $tz): ?string
    {
        $ciclo = $this->rede->cicloPago($assinatura, $tz);

        return $ciclo !== null && $ciclo[0]->lt($ciclo[1]) ? $ciclo[1]->copy()->subDay()->toDateString() : null;
    }

    /** @return array<string, mixed> */
    private function resumoVazio(string $motivo): array
    {
        return [
            'disponivel' => false, 'motivo' => $motivo, 'assinaturaId' => null,
            'planoNome' => null, 'fimDoCicloPago' => null, 'unidades' => [],
        ];
    }

    private function novoCodigo(): string
    {
        $codigo = '';
        for ($i = 0; $i < self::TAMANHO; $i++) {
            $codigo .= self::ALFABETO[random_int(0, strlen(self::ALFABETO) - 1)];
        }

        return $codigo;
    }

    private function hash(string $normalizado): string
    {
        return hash_hmac('sha256', 'rede-vinculo|'.$normalizado, (string) config('app.key'));
    }

    private function recusarSeExcedeu(string $chave, int $limite, string $mensagem): void
    {
        if (RateLimiter::tooManyAttempts($chave, $limite)) {
            throw new ThrottleRequestsException($mensagem, null, ['Retry-After' => RateLimiter::availableIn($chave)]);
        }
    }

    private function falhou(string $chave): never
    {
        RateLimiter::hit($chave, self::JANELA_SEGUNDOS);
        throw ValidationException::withMessages(['codigo' => self::CODIGO_INVALIDO]);
    }
}
