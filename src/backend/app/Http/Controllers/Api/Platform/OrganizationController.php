<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Rules\Subdomain;
use App\Support\Auth\RevogacaoLoginRede;
use App\Support\Platform\EnderecoIndisponivel;
use App\Support\Platform\PlatformAudit;
use App\Support\Platform\SubdomainValidator;
use App\Support\Rede\CoberturaDaMatriz;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Redes de barbearias (plataforma). Agrupa unidades existentes sem mexer na
 * operação delas: cada barbearia continua com o próprio endereço, equipe,
 * agenda e cobrança. A matriz é uma unidade da própria rede.
 *
 * Concorrência: toda escrita trava a rede e depois a unidade (sempre nessa
 * ordem), então incluir, tirar e trocar a matriz nunca se cruzam. O banco
 * garante o resto: FK composta (matriz precisa ser unidade da rede) e
 * matriz única. O endereço da rede é gravado sob a trava do nome
 * (SubdomainValidator::reservar), o mesmo espaço dos subdomínios.
 */
class OrganizationController extends Controller
{
    private const CAMPOS_AUDITADOS = ['nome', 'slug', 'status', 'primary_tenant_id'];

    public function index()
    {
        return response()->json(
            Organization::withCount('tenants')->with('matriz:id,nome')->orderBy('nome')->get()
                ->map(fn (Organization $o) => $this->resumo($o)),
        );
    }

    public function store(Request $request)
    {
        $this->normalizarSlug($request);
        $data = $request->validate($this->regras(), $this->mensagens());
        $slug = $data['slug'] ?? null;

        $org = $this->gravarEndereco($slug, null, function () use ($request, $data, $slug) {
            $org = Organization::create([
                'nome' => trim($data['nome']),
                'slug' => $slug,
                'status' => Organization::STATUS_ACTIVE,
            ]);
            PlatformAudit::log($this->ator($request), 'organization_created', 'organization', $org->id,
                ['nome' => $org->nome, 'slug' => $org->slug]);

            return $org;
        });

        return response()->json($this->detalhe($org->fresh()), 201);
    }

    public function show(Organization $organization)
    {
        return response()->json($this->detalhe($organization));
    }

    public function update(Request $request, Organization $organization)
    {
        $this->normalizarSlug($request);
        $data = $request->validate($this->regras($organization) + [
            'status' => ['sometimes', Rule::in([Organization::STATUS_ACTIVE, Organization::STATUS_DISABLED])],
            'matrizId' => ['sometimes', 'nullable', 'string'],
        ], $this->mensagens());

        // Todo endereço enviado passa pela trava, mesmo igual ao do binding: o
        // binding pode estar velho (outra requisição trocou o endereço e uma
        // barbearia pegou o antigo). A conferência ignora só a própria rede.
        $slug = $data['slug'] ?? null;

        $org = $this->gravarEndereco($slug, $organization->id, function () use ($request, $organization, $data) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            $antes = $org->only(self::CAMPOS_AUDITADOS);

            if (array_key_exists('matrizId', $data) && $data['matrizId'] !== $org->primary_tenant_id) {
                // Filiais pagas pela matriz atual ficariam sem quem pague.
                if ($org->primary_tenant_id !== null
                    && Tenant::where('saas_billing_owner_id', $org->primary_tenant_id)->lockForUpdate()->exists()) {
                    throw ValidationException::withMessages(['matrizId' => 'Há unidades pagas pela matriz atual. Tire a cobertura delas antes de trocar a matriz.']);
                }
                if ($data['matrizId'] !== null) {
                    // Trava a unidade: não pode sair da rede enquanto vira matriz.
                    $matriz = Tenant::whereKey($data['matrizId'])->lockForUpdate()->first();
                    if (! $matriz || $matriz->organization_id !== $org->id) {
                        throw ValidationException::withMessages(['matrizId' => 'A matriz precisa ser uma unidade desta rede.']);
                    }
                }
                $org->primary_tenant_id = $data['matrizId'];
            }
            if (isset($data['nome'])) {
                $org->nome = trim($data['nome']);
            }
            if (isset($data['status'])) {
                if ($data['status'] === Organization::STATUS_DISABLED && $org->ativa()) {
                    Tenant::where('organization_id', $org->id)->orderBy('id')->lockForUpdate()->get();
                    app(RevogacaoLoginRede::class)->organizacao($org->id, $this->ator($request));
                }
                $org->status = $data['status'];
            }
            if (array_key_exists('slug', $data)) {
                $org->slug = $data['slug'];
            }

            if ($org->isDirty()) {
                $org->save();
                PlatformAudit::log($this->ator($request), 'organization_updated', 'organization', $org->id, [
                    'antes' => array_intersect_key($antes, $org->getChanges()),
                    'depois' => array_intersect_key($org->only(self::CAMPOS_AUDITADOS), $org->getChanges()),
                ]);
            }

            return $org;
        });

        return response()->json($this->detalhe($org->fresh()));
    }

    /** Inclui uma barbearia independente na rede (a operação dela não muda). */
    public function attach(Request $request, Organization $organization)
    {
        $data = $request->validate(['tenantId' => ['required', 'string']], ['tenantId.required' => 'Escolha a barbearia.']);

        $org = DB::transaction(function () use ($request, $organization, $data) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            $tenant = Tenant::whereKey($data['tenantId'])->lockForUpdate()->first();
            if (! $tenant || $tenant->is_system) {
                throw ValidationException::withMessages(['tenantId' => 'Barbearia não encontrada.']);
            }
            if ($tenant->organization_id !== null) {
                throw ValidationException::withMessages(['tenantId' => $tenant->organization_id === $org->id
                    ? 'Esta barbearia já está nesta rede.'
                    : 'Esta barbearia já faz parte de outra rede. Tire-a de lá antes.']);
            }

            $tenant->forceFill(['organization_id' => $org->id])->save();
            // A primeira unidade vira a matriz até alguém escolher outra.
            if ($org->primary_tenant_id === null) {
                $org->forceFill(['primary_tenant_id' => $tenant->id])->save();
            }
            PlatformAudit::log($this->ator($request), 'organization_unit_added', 'organization', $org->id,
                ['tenant' => $tenant->id, 'matriz' => $org->primary_tenant_id === $tenant->id]);

            return $org;
        });

        return response()->json($this->detalhe($org->fresh()));
    }

    /** Tira a unidade da rede (ela volta a ser independente). */
    public function detach(Request $request, Organization $organization, Tenant $tenant)
    {
        $org = DB::transaction(function () use ($request, $organization, $tenant) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            $tenant = Tenant::whereKey($tenant->id)->lockForUpdate()->firstOrFail();
            if ($tenant->organization_id !== $org->id) {
                abort(404);
            }
            if ($org->primary_tenant_id === $tenant->id) {
                throw ValidationException::withMessages(['tenantId' => 'Esta é a matriz. Escolha outra matriz antes de tirá-la da rede.']);
            }
            foreach (OrganizationGuards::bloqueiosParaSair($tenant) as $motivo) {
                throw ValidationException::withMessages(['tenantId' => $motivo]);
            }

            app(RevogacaoLoginRede::class)->tenant($tenant->id, 'unidade_removida', true, $this->ator($request));
            $tenant->forceFill(['organization_id' => null])->save();
            PlatformAudit::log($this->ator($request), 'organization_unit_removed', 'organization', $org->id, ['tenant' => $tenant->id]);

            return $org;
        });

        return response()->json($this->detalhe($org->fresh()));
    }

    /**
     * A matriz passa a pagar a mensalidade da plataforma por esta unidade
     * (cobrir) ou deixa de pagar; nesse caso a AW Code escolhe na mesma ação
     * o plano próprio da unidade (nunca volta ao acesso grátis).
     */
    public function cobertura(Request $request, Organization $organization, Tenant $tenant, CoberturaDaMatriz $cobertura)
    {
        $data = $request->validate([
            'cobrir' => ['required', 'boolean'],
            'saasPlanId' => ['required_if:cobrir,false', 'nullable', 'string', 'exists:saas_plans,id'],
        ], [
            'saasPlanId.required_if' => 'Escolha o plano que a unidade vai pagar.',
            'saasPlanId.exists' => 'Plano não encontrado.',
        ]);

        $request->boolean('cobrir')
            ? $cobertura->cobrir($organization, $tenant, $this->ator($request))
            : $cobertura->descobrir($organization, $tenant, SaasPlan::findOrFail($data['saasPlanId']), $this->ator($request));

        return response()->json($this->detalhe($organization->fresh()));
    }

    /**
     * Grava numa transação; com endereço novo, sob a trava do nome (o mesmo
     * espaço dos subdomínios), conferindo de novo dentro dela.
     *
     * @template T
     *
     * @param  Closure(): T  $gravar
     * @return T
     */
    private function gravarEndereco(?string $slug, ?string $organizationId, Closure $gravar): mixed
    {
        if ($slug === null) {
            return DB::transaction($gravar);
        }

        try {
            return SubdomainValidator::reservar($slug, $gravar, ignorarOrganizacao: $organizationId);
        } catch (EnderecoIndisponivel $e) {
            throw ValidationException::withMessages(['slug' => $e->getMessage()]);
        }
    }

    /** Endereço em minúsculas e sem espaços; vazio = sem endereço. */
    private function normalizarSlug(Request $request): void
    {
        if (is_string($request->input('slug'))) {
            $slug = strtolower(trim($request->input('slug')));
            $request->merge(['slug' => $slug === '' ? null : $slug]);
        }
    }

    /** @return array<string, mixed> */
    private function regras(?Organization $org = null): array
    {
        return [
            'nome' => [$org ? 'sometimes' : 'required', 'string', 'min:3', 'max:120'],
            // Subdomain confere formato, reservados e endereço de outra rede
            // (ignorando a própria); unique cobre o subdomínio das barbearias.
            'slug' => ['sometimes', 'nullable', 'string', new Subdomain(ignorarOrganizacao: $org?->id), Rule::unique('tenants', 'subdomain')],
        ];
    }

    /** @return array<string, string> */
    private function mensagens(): array
    {
        return [
            'nome.required' => 'Informe o nome da rede.',
            'nome.min' => 'O nome precisa de pelo menos 3 letras.',
            'slug.unique' => 'Este endereço já está em uso por uma barbearia.',
        ];
    }

    /** @return array<string, mixed> */
    private function resumo(Organization $o): array
    {
        return [
            'id' => $o->id,
            'nome' => $o->nome,
            'slug' => $o->slug,
            'status' => $o->status,
            'matrizId' => $o->primary_tenant_id,
            'matrizNome' => $o->matriz?->nome,
            'unidades' => (int) ($o->tenants_count ?? $o->tenants()->count()),
        ];
    }

    /** @return array<string, mixed> */
    private function detalhe(Organization $o): array
    {
        $o->loadMissing('matriz:id,nome');

        return $this->resumo($o) + [
            'unidadesLista' => $o->tenants()->orderBy('nome')->get(['id', 'nome', 'subdomain', 'status', 'saas_billing_owner_id'])
                ->map(fn (Tenant $t) => [
                    'id' => $t->id,
                    'nome' => $t->nome,
                    'subdomain' => $t->subdomain,
                    'status' => $t->status?->value ?? (string) $t->status,
                    'matriz' => $t->id === $o->primary_tenant_id,
                    // Mensalidade paga pela matriz; senão, a situação da própria.
                    'coberta' => $t->coberta(),
                    'assinaturaPropria' => $t->currentSaasSubscription()?->status->value,
                ])->values(),
        ];
    }

    private function ator(Request $request): ?string
    {
        $id = $request->user()?->id;

        return $id !== null ? (string) $id : null;
    }
}
