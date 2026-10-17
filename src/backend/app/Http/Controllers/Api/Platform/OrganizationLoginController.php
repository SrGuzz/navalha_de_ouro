<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\TenantStatus;
use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\OrganizationLoginBinding as Binding;
use App\Models\OrganizationLoginGroup as Group;
use App\Models\OrganizationLoginSession as Family;
use App\Models\Tenant;
use App\Models\User;
use App\Support\Auth\LoginRede;
use App\Support\Auth\RevogacaoLoginRede;
use App\Support\CurrentTenant;
use App\Support\Platform\PlatformAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Only AW Code can attest that existing local accounts belong to one person. */
class OrganizationLoginController extends Controller
{
    public function index(Organization $organization)
    {
        return response()->json(['gestores' => Group::where('organization_id', $organization->id)
            ->orderBy('nome')->get()->map(fn ($g) => $this->payload($g))]);
    }

    public function show(Organization $organization, Group $gestor)
    {
        $this->escopo($organization, $gestor);

        return response()->json($this->payload($gestor));
    }

    public function store(Request $request, Organization $organization)
    {
        $data = $request->validate(['nome' => ['required', 'string', 'min:3', 'max:120']]);
        $group = DB::transaction(function () use ($request, $organization, $data) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            abort_unless($org->ativa(), 422, 'A rede está desativada.');
            $g = Group::create(['organization_id' => $org->id, 'nome' => trim($data['nome'])]);
            PlatformAudit::log((string) $request->user()->id, 'organization_login_group_created', 'organization', $org->id, ['gestorId' => $g->id]);

            return $g;
        });

        return response()->json($this->payload($group), 201);
    }

    public function usuarios(Request $request, Organization $organization)
    {
        $data = $request->validate(['tenantId' => ['required', 'string']]);
        $tenant = Tenant::where('organization_id', $organization->id)->whereKey($data['tenantId'])->firstOrFail();
        $users = app(CurrentTenant::class)->run($tenant, fn () => User::with('roles')->orderBy('name')->get());

        return response()->json(['usuarios' => $users->map(function ($u) use ($organization, $tenant) {
            $b = Binding::where('organization_id', $organization->id)->where('user_id', $u->id)->whereNull('revoked_at')->first();
            $reason = $this->motivo($u, $tenant, $organization);

            return ['id' => (string) $u->id, 'nome' => $u->name, 'email' => $u->email,
                'perfil' => $u->getRoleNames()->first(), 'ativo' => $u->disabled_at === null,
                'elegivel' => $reason === null, 'motivo' => $reason,
                'gestorId' => $b?->group_id, 'vinculoId' => $b?->id];
        })]);
    }

    public function vincular(Request $request, Organization $organization, Group $gestor)
    {
        $this->escopo($organization, $gestor);
        $data = $request->validate([
            'tenantId' => ['required', 'string'], 'userId' => ['required', 'string'],
            'evidencia' => ['required', 'string', 'min:10', 'max:2000'],
        ]);
        [$b, $created] = DB::transaction(function () use ($request, $organization, $gestor, $data) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            $tenant = Tenant::whereKey($data['tenantId'])->where('organization_id', $org->id)->lockForUpdate()->firstOrFail();
            $user = app(LoginRede::class)->localUser($tenant->id, $data['userId'], true);
            $reason = $this->motivo($user, $tenant, $org);
            if ($reason !== null) {
                throw ValidationException::withMessages(['userId' => $reason]);
            }
            $existing = Binding::where('organization_id', $org->id)->whereNull('revoked_at')
                ->where(fn ($q) => $q->where('user_id', $user->id)
                    ->orWhere(fn ($q) => $q->where('group_id', $gestor->id)->where('tenant_id', $tenant->id)))
                ->orderBy('id')->lockForUpdate()->first();
            if ($existing) {
                if ($existing->group_id === $gestor->id && (string) $existing->user_id === (string) $user->id && $existing->tenant_id === $tenant->id) {
                    return [$existing, false];
                }
                throw ValidationException::withMessages(['userId' => 'A conta ou a unidade já tem outro vínculo ativo. Revogue-o antes.']);
            }
            $b = Binding::create(['organization_id' => $org->id, 'group_id' => $gestor->id,
                'tenant_id' => $tenant->id, 'user_id' => $user->id, 'granted_by' => (string) $request->user()->id,
                'granted_at' => now(), 'evidencia' => trim($data['evidencia'])]);
            PlatformAudit::log((string) $request->user()->id, 'organization_login_binding_granted', 'organization', $org->id,
                ['gestorId' => $gestor->id, 'vinculoId' => $b->id, 'tenantId' => $tenant->id, 'userId' => (string) $user->id, 'evidencia' => $b->evidencia]);

            return [$b, true];
        });

        return response()->json($this->bindingPayload($b), $created ? 201 : 200);
    }

    public function revogar(Request $request, Organization $organization, Group $gestor, Binding $vinculo)
    {
        $this->escopo($organization, $gestor);
        abort_unless($vinculo->group_id === $gestor->id && $vinculo->organization_id === $organization->id, 404);
        DB::transaction(function () use ($request, $organization, $gestor, $vinculo) {
            Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            Tenant::whereKey($vinculo->tenant_id)->lockForUpdate()->firstOrFail();
            app(LoginRede::class)->localUser($vinculo->tenant_id, (string) $vinculo->user_id, true);
            $b = Binding::whereKey($vinculo->id)->lockForUpdate()->firstOrFail();
            app(RevogacaoLoginRede::class)->vinculo($b, 'aw_code_revogou', (string) $request->user()->id);
            PlatformAudit::log((string) $request->user()->id, 'organization_login_binding_revoked', 'organization', $organization->id,
                ['gestorId' => $gestor->id, 'vinculoId' => $b->id]);
        });

        return response()->noContent();
    }

    private function escopo(Organization $o, Group $g): void
    {
        abort_unless($g->organization_id === $o->id, 404);
    }

    private function motivo(?User $u, Tenant $t, Organization $o): ?string
    {
        return match (true) {
            ! $o->ativa() => 'A rede está desativada.',
            $t->status !== TenantStatus::Active || $t->is_system => 'A unidade está indisponível.',
            ! $u || ! app(LoginRede::class)->gestor($u) => 'É necessária uma conta local ativa de dono ou gerente.',
            default => null,
        };
    }

    private function bindingPayload(Binding $b): array
    {
        $t = Tenant::findOrFail($b->tenant_id);
        $u = app(LoginRede::class)->localUser($t->id, (string) $b->user_id);
        $reason = $b->revoked_at ? 'Vínculo revogado. É necessária nova comprovação pela AW Code.' : $this->motivo($u, $t, Organization::findOrFail($b->organization_id));

        return ['id' => $b->id, 'tenantId' => $t->id, 'tenantNome' => $t->nome, 'userId' => (string) $b->user_id,
            'nome' => $u?->name, 'email' => $u?->email, 'perfil' => $u?->getRoleNames()->first(),
            'ativo' => $u !== null && $u->disabled_at === null, 'elegivel' => $reason === null, 'motivo' => $reason,
            'concedidoPor' => $b->granted_by, 'concedidoEm' => $b->granted_at->toIso8601String(),
            'revogadoEm' => $b->revoked_at?->toIso8601String(), 'revogadoPor' => $b->revoked_by, 'evidencia' => $b->evidencia];
    }

    private function payload(Group $g): array
    {
        return ['id' => $g->id, 'nome' => $g->nome,
            'vinculos' => Binding::where('group_id', $g->id)->orderBy('created_at')->get()->map(fn ($b) => $this->bindingPayload($b)),
            'sessoes' => Family::where('group_id', $g->id)->orderByDesc('created_at')->get()->map(fn ($f) => [
                'id' => $f->id, 'expiraEm' => $f->expires_at->toIso8601String(), 'revogadoEm' => $f->revoked_at?->toIso8601String(), 'motivo' => $f->motivo,
            ])];
    }
}
