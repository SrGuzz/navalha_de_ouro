<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\PlanoResource;
use App\Models\Assinatura;
use App\Models\Plano;
use App\Models\PlanoServico;
use App\Models\Servico;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBenefitVersions;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipManager;
use App\Support\Memberships\ProfessionalBenefitRule;
use App\Support\Payments\PaymentNotConfiguredException;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class PlanoController extends Controller
{
    /**
     * Rota pública (site). Clientes e visitantes veem só os planos ATIVOS; a
     * equipe vê também os desativados, para poder reativá-los. Excluídos nunca
     * aparecem (SoftDeletes).
     */
    public function index(Request $request)
    {
        $equipe = $request->user('sanctum') instanceof User;

        return PlanoResource::collection(
            Plano::with(['itens', 'assinaturas'])
                ->when(! $equipe, fn ($q) => $q->where('ativo', true))
                ->orderBy('preco_mensal')
                ->get()
        );
    }

    public function store(Request $request)
    {
        $data = $this->validatePlano($request);
        $servicos = $this->validarServicos($data['servicosIncluidos'] ?? []);

        $plano = DB::transaction(function () use ($data, $servicos) {
            $plano = Plano::create([
                'nome' => $data['nome'],
                'preco_mensal' => $data['precoMensal'],
                'ciclo' => $data['ciclo'] ?? 'mensal',
                'beneficios_extras' => $data['beneficiosExtras'] ?? null,
                'ativo' => $data['ativo'] ?? true,
            ]);

            $this->syncItens($plano, $data['servicosIncluidos'] ?? [], $servicos);
            app(MembershipBenefitVersions::class)->publish($plano);

            return $plano;
        });

        return (new PlanoResource($plano->load(['itens', 'assinaturas'])))
            ->response()->setStatusCode(201);
    }

    public function update(Request $request, Plano $plano)
    {
        $data = $this->validatePlano($request, partial: true);
        $servicos = array_key_exists('servicosIncluidos', $data)
            ? $this->validarServicos($data['servicosIncluidos'], $plano)
            : [];

        $tenant = app(CurrentTenant::class)->getOrFail();
        $newPrice = (float) ($data['precoMensal'] ?? $plano->preco_mensal);
        $newCycle = (string) ($data['ciclo'] ?? $plano->ciclo);
        $commercialTermsChanged = $newPrice !== (float) $plano->preco_mensal || $newCycle !== $plano->ciclo;
        $updateExisting = $commercialTermsChanged
            && $tenant->membership_plan_change_policy === 'update_existing';
        $membershipManager = MembershipManager::for($tenant);
        $remoteUpdated = [];

        if ($updateExisting) {
            try {
                $remoteUpdated = $membershipManager->updatePlanTerms($plano, $newPrice, $newCycle);
            } catch (MembershipBillingException|PaymentNotConfiguredException $e) {
                throw ValidationException::withMessages([
                    'precoMensal' => 'O plano não foi alterado porque uma assinatura não pôde ser atualizada no Asaas: '.$e->getMessage(),
                ]);
            }
        }

        try {
            DB::transaction(function () use ($plano, $data, $updateExisting, $newPrice, $newCycle, $servicos) {
                $plano = Plano::whereKey($plano->id)->lockForUpdate()->firstOrFail();
                if (array_key_exists('servicosIncluidos', $data)) {
                    app(MembershipBenefitVersions::class)->preserveLegacy($plano);
                }
                $plano->update(array_filter([
                    'nome' => $data['nome'] ?? null,
                    'preco_mensal' => $data['precoMensal'] ?? null,
                    'ciclo' => $data['ciclo'] ?? null,
                    'beneficios_extras' => $data['beneficiosExtras'] ?? null,
                    'ativo' => $data['ativo'] ?? null,
                ], fn ($v) => $v !== null));

                if (array_key_exists('servicosIncluidos', $data)) {
                    $plano->itens()->delete();
                    $this->syncItens($plano, $data['servicosIncluidos'], $servicos);
                    app(MembershipBenefitVersions::class)->publish($plano);
                }

                $subscriptionUpdates = [];
                if ($updateExisting) {
                    $subscriptionUpdates['contracted_price'] = $newPrice;
                    $subscriptionUpdates['billing_cycle'] = $newCycle;
                }
                if ($subscriptionUpdates !== []) {
                    Assinatura::where('plano_id', $plano->id)
                        ->whereIn('status', ['ativo', 'inadimplente'])
                        ->update($subscriptionUpdates);
                }
            });
        } catch (\Throwable $e) {
            if ($remoteUpdated !== []) {
                $membershipManager->rollbackPlanTerms($remoteUpdated);
            }
            throw $e;
        }

        TenantAudit::log('membership_plan_changed', 'plano', $plano->id, [
            'commercial_terms_changed' => $commercialTermsChanged,
            'policy' => $tenant->membership_plan_change_policy ?: 'preserve_existing',
            'existing_subscriptions_updated' => $updateExisting,
        ]);

        return new PlanoResource($plano->fresh()->load(['itens', 'assinaturas']));
    }

    /**
     * Exclusão LÓGICA: o plano some do site e do painel, mas fica no banco para
     * o histórico das assinaturas antigas. Com assinantes ativos, não exclui —
     * a recorrência deles continua no Asaas; o caminho é desativar o plano.
     */
    public function destroy(Plano $plano)
    {
        $ativos = $plano->assinaturas()->whereIn('status', ['ativo', 'inadimplente'])->count();
        if ($ativos > 0) {
            throw ValidationException::withMessages([
                'plano' => "Este plano tem {$ativos} assinante(s) ativo(s). Desative o plano para parar novas assinaturas e exclua quando não houver mais assinantes.",
            ]);
        }

        $plano->delete();
        TenantAudit::log('plano_excluido', 'plano', $plano->id, ['nome' => $plano->nome]);

        return response()->noContent();
    }

    private function validatePlano(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        $data = $request->validate([
            'nome' => [$req, 'string'],
            'precoMensal' => [$req, 'numeric', 'min:0'],
            'ciclo' => ['sometimes', 'in:mensal,trimestral,anual'],
            'beneficiosExtras' => ['sometimes', 'nullable', 'string'],
            'ativo' => ['sometimes', 'boolean'],
            'servicosIncluidos' => ['sometimes', 'array'],
            'servicosIncluidos.*.servicoId' => ['required', 'string', 'distinct'],
            'servicosIncluidos.*.professionalRule' => ['sometimes', 'nullable', 'array'],
            'servicosIncluidos.*.servicoNome' => ['nullable', 'string'],
            // Inteiro de 1 a 99 ou "ilimitado" (null também = ilimitado). Antes,
            // qualquer texto virava 0 em silêncio e o serviço ficava inutilizável.
            'servicosIncluidos.*.quantidade' => ['nullable', function (string $attribute, mixed $value, \Closure $fail) {
                if ($value === null || $value === 'ilimitado') {
                    return;
                }
                $inteiro = is_int($value) || (is_string($value) && ctype_digit(trim($value)));
                if (! $inteiro || (int) $value < 1 || (int) $value > 99) {
                    $fail('A quantidade de usos deve ser um número inteiro de 1 a 99, ou "ilimitado".');
                }
            }],
        ], [
            'servicosIncluidos.*.servicoId.required' => 'Selecione o serviço de cada item do plano.',
        ]);
        foreach ($data['servicosIncluidos'] ?? [] as $i => $item) {
            $qtd = $item['quantidade'] ?? null;
            $data['servicosIncluidos'][$i]['professionalRule'] = app(ProfessionalBenefitRule::class)->validate($item['professionalRule'] ?? null, $qtd === null || $qtd === 'ilimitado' ? null : (int) $qtd, "servicosIncluidos.{$i}.professionalRule");
        }

        return $data;
    }

    /**
     * Só entra no plano serviço DESTA barbearia, não excluído e marcado como
     * "Incluído nos planos". Serviço inativo não pode ser ADICIONADO — mas um
     * que já estava no plano e foi desativado depois não bloqueia a edição.
     *
     * @param  array<int, array<string, mixed>>  $itens
     * @return array<string, Servico> id => serviço
     */
    private function validarServicos(array $itens, ?Plano $plano = null): array
    {
        $ids = collect($itens)->pluck('servicoId')->filter()->unique()->values();
        $servicos = Servico::whereIn('id', $ids)->get()->keyBy('id'); // tenant-scoped, sem excluídos
        $jaNoPlano = $plano ? $plano->itens()->pluck('servico_id')->filter()->all() : [];
        $erros = [];

        foreach ($itens as $i => $item) {
            $campo = "servicosIncluidos.{$i}.servicoId";
            $servico = $servicos->get($item['servicoId'] ?? '');

            if ($servico === null) {
                $erros[$campo] = 'Um dos serviços do plano não existe mais. Remova-o e salve de novo.';
            } elseif (! $servico->cobre_por_assinatura) {
                $erros[$campo] = "O serviço \"{$servico->nome}\" não está marcado como \"Incluído nos planos\".";
            } elseif (! $servico->ativo && ! in_array($servico->id, $jaNoPlano, true)) {
                $erros[$campo] = "O serviço \"{$servico->nome}\" está inativo e não pode ser adicionado ao plano.";
            }
        }

        if ($erros !== []) {
            throw ValidationException::withMessages($erros);
        }

        return $servicos->all();
    }

    /**
     * @param  array<int, array<string, mixed>>  $itens
     * @param  array<string, Servico>  $servicos
     */
    private function syncItens(Plano $plano, array $itens, array $servicos): void
    {
        foreach ($itens as $item) {
            $qtd = $item['quantidade'] ?? null;
            PlanoServico::create([
                'plano_id' => $plano->id,
                'servico_id' => $item['servicoId'],
                // O nome vem do cadastro do serviço, não do navegador.
                'servico_nome' => $servicos[$item['servicoId']]->nome ?? ($item['servicoNome'] ?? ''),
                'quantidade' => ($qtd === 'ilimitado' || $qtd === null) ? null : (int) $qtd,
                'professional_rule' => $item['professionalRule'] ?? ProfessionalBenefitRule::any(),
            ]);
        }
    }
}
