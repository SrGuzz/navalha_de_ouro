<?php

namespace App\Support\Rede;

use App\Enums\TenantStatus;
use App\Models\Assinatura;
use App\Models\AssinaturaVinculo;
use App\Models\Plano;
use App\Models\PlanoServicoUnidade;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Tenant\TenantAudit;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Dono da ORIGEM escolhe as unidades da mesma rede onde o plano vale e liga,
 * explicitamente, cada serviço do plano a serviços locais (nunca por nome).
 * Duração, profissional e disponibilidade continuam sendo da unidade.
 *
 * Retirar uma unidade/serviço só interrompe NOVOS usos e códigos: vínculos
 * não são revogados, horários já reservados ficam, e a contagem do ciclo não
 * muda (cada uso guarda o serviço da origem consumido).
 */
class MapeamentoDoPlano
{
    public function __construct(private readonly PlanoEmRede $rede) {}

    /** @return array<string, mixed> */
    public function mostrar(Plano $plano): array
    {
        $origem = app(CurrentTenant::class)->getOrFail();
        $rede = $this->rede->redeAtiva($origem);
        $servicosDoPlano = $this->servicosDoPlano($plano);

        if ($rede === null) {
            return ['rede' => null, 'servicosDoPlano' => $servicosDoPlano, 'unidades' => [], 'mapeamentos' => []];
        }

        $unidades = $this->unidades($origem);
        $assinaturasDoPlano = Assinatura::query()->select('id')->where('plano_id', $plano->id);

        return [
            'rede' => ['id' => $rede->id, 'nome' => $rede->nome],
            'servicosDoPlano' => $servicosDoPlano,
            'unidades' => $unidades->map(fn (Tenant $unidade) => [
                'id' => $unidade->id,
                'nome' => $unidade->nome,
                'servicos' => app(CurrentTenant::class)->run($unidade, fn () => Servico::query()
                    ->orderBy('nome')
                    ->get(['id', 'nome', 'duracao_min', 'ativo'])
                    ->map(fn (Servico $s) => [
                        'id' => $s->id,
                        'nome' => $s->nome,
                        'duracaoMin' => (int) $s->duracao_min,
                        'ativo' => (bool) $s->ativo,
                    ])->values()->all()),
                // Só o número: nenhum dado de quem está vinculado.
                'vinculosAtivos' => AssinaturaVinculo::query()->ativos()
                    ->where('origem_tenant_id', $origem->id)
                    ->where('tenant_id', $unidade->id)
                    ->whereIn('assinatura_id', $assinaturasDoPlano)
                    ->count(),
            ])->values()->all(),
            'mapeamentos' => PlanoServicoUnidade::query()
                ->where('tenant_id', $origem->id)
                ->where('plano_id', $plano->id)
                ->whereIn('unidade_tenant_id', $unidades->pluck('id'))
                ->orderBy('unidade_tenant_id')->orderBy('servico_origem_id')->orderBy('servico_local_id')
                ->get()
                ->map(fn (PlanoServicoUnidade $m) => [
                    'unidadeId' => $m->unidade_tenant_id,
                    'servicoOrigemId' => $m->servico_origem_id,
                    'servicoLocalId' => $m->servico_local_id,
                ])->values()->all(),
        ];
    }

    /**
     * Lista não vazia substitui apenas unidades visíveis/ativas: preserva
     * mapeamentos ocultos (ex.: unidade suspensa). Lista vazia desliga tudo,
     * inclusive unidades ocultas, por decisão explícita do dono.
     *
     * @param  list<array{unidadeId?: mixed, servicoOrigemId?: mixed, servicoLocalId?: mixed}>  $mapeamentos
     * @return array<string, mixed>
     */
    public function salvar(Plano $plano, array $mapeamentos): array
    {
        $origem = app(CurrentTenant::class)->getOrFail();
        if ($this->rede->redeAtiva($origem) === null) {
            $this->recusar('Esta barbearia não faz parte de uma rede ativa.');
        }

        DB::transaction(function () use ($plano, $mapeamentos, $origem) {
            // Dois salvamentos ao mesmo tempo serializam no plano.
            Plano::query()->whereKey($plano->id)->lockForUpdate()->first();

            $plano->refresh();
            $unidades = $this->unidades($origem)->keyBy('id');
            $doPlano = collect($this->servicosDoPlano($plano))->pluck('id')->all();
            $linhas = [];
            $vistos = [];

            foreach ($mapeamentos as $m) {
                $unidadeId = is_string($m['unidadeId'] ?? null) ? $m['unidadeId'] : null;
                $origemId = is_string($m['servicoOrigemId'] ?? null) ? $m['servicoOrigemId'] : null;
                $localId = is_string($m['servicoLocalId'] ?? null) ? $m['servicoLocalId'] : null;
                $unidade = $unidadeId ? $unidades->get($unidadeId) : null;

                if ($unidade === null) {
                    $this->recusar('Escolha unidades ativas da mesma rede (a própria barbearia não entra).');
                }
                if ($origemId === null || ! in_array($origemId, $doPlano, true)) {
                    $this->recusar('Um dos serviços escolhidos não faz parte deste plano.');
                }
                $item = $plano->itens()->where('servico_id', $origemId)->first();
                if (($item?->professional_rule['mode'] ?? 'any') !== 'any' && ! PlanoServicoUnidade::where('plano_id', $plano->id)->where('tenant_id', $origem->id)->where('unidade_tenant_id', $unidadeId)->where('servico_origem_id', $origemId)->where('servico_local_id', $localId)->exists()) {
                    $this->recusar('Beneficios com regras de profissionais da origem nao podem ser mapeados para outra unidade.');
                }
                $localValido = $localId !== null && app(CurrentTenant::class)->run($unidade, fn () => Servico::query()
                    ->whereKey($localId)->where('ativo', true)->exists());
                if (! $localValido) {
                    $this->recusar("Um dos serviços escolhidos para {$unidade->nome} não existe ou está inativo.");
                }
                $chave = $unidadeId.'|'.$localId;
                if (isset($vistos[$chave])) {
                    $this->recusar("Cada serviço de {$unidade->nome} só pode estar ligado a um serviço do plano.");
                }
                $vistos[$chave] = true;
                $linhas[] = [$unidadeId, $origemId, $localId];
            }

            PlanoServicoUnidade::query()->where('tenant_id', $origem->id)->where('plano_id', $plano->id)
                ->when($mapeamentos !== [], fn ($q) => $q->whereIn('unidade_tenant_id', $unidades->keys()))
                ->delete();
            foreach ($linhas as [$unidadeId, $origemId, $localId]) {
                PlanoServicoUnidade::create([
                    'tenant_id' => $origem->id,
                    'plano_id' => $plano->id,
                    'servico_origem_id' => $origemId,
                    'unidade_tenant_id' => $unidadeId,
                    'servico_local_id' => $localId,
                ]);
            }

            TenantAudit::log('network_plan_mapping_updated', 'plano', $plano->id, [
                'unidades' => collect($linhas)->countBy(fn ($l) => $l[0])->all(),
            ]);
        });

        return $this->mostrar($plano);
    }

    /** @return Collection<int, Tenant> unidades Active da mesma rede, exceto a origem */
    private function unidades(Tenant $origem): Collection
    {
        if (! $origem->organization_id) {
            return collect();
        }

        return Tenant::query()
            ->where('organization_id', $origem->organization_id)
            ->where('status', TenantStatus::Active)
            ->where('id', '!=', $origem->id)
            ->orderBy('nome')
            ->get();
    }

    /** @return list<array{id: string, nome: string}> serviços da origem que o plano inclui */
    private function servicosDoPlano(Plano $plano): array
    {
        $ids = $plano->itens()->whereNotNull('servico_id')->pluck('servico_id')->unique()->values();

        return Servico::query()->whereIn('id', $ids)->orderBy('nome')->get(['id', 'nome'])
            ->map(fn (Servico $s) => ['id' => $s->id, 'nome' => $s->nome])
            ->values()->all();
    }

    private function recusar(string $mensagem): never
    {
        throw ValidationException::withMessages(['mapeamentos' => $mensagem]);
    }
}
