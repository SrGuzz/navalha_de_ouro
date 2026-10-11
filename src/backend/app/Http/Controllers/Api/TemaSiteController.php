<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\TemaSite;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Tenant\TemasDoSite;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Galeria de temas do site (só o dono). Criar, editar e aplicar temas
 * personalizados é recurso do Pro (`custom_branding`); escolher o modo do Tema
 * padrão (escuro, claro ou automático), aplicá-lo e excluir valem em qualquer
 * plano. Toda resposta devolve a galeria inteira (TemasDoSite::payload).
 */
class TemaSiteController extends Controller
{
    public function store(Request $request)
    {
        $tenant = $this->tenantComRecurso();
        $data = $this->validar($request);

        $tema = DB::transaction(function () use ($tenant, $data) {
            // Serializa a contagem: dois cliques não passam do limite.
            Tenant::whereKey($tenant->id)->lockForUpdate()->first();
            if (TemaSite::where('tenant_id', $tenant->id)->count() >= TemasDoSite::PERSONALIZADOS) {
                throw ValidationException::withMessages([
                    'nome' => 'Você já tem '.TemasDoSite::PERSONALIZADOS.' temas personalizados. Exclua um para criar outro.',
                ]);
            }

            return TemaSite::create([
                'nome' => $data['nome'],
                'tema' => $data['tema'],
                'cor_destaque' => $data['corDestaque'] ?? null,
            ]);
        });

        TenantAudit::log('site_theme_created', 'tema_site', $tema->id, ['nome' => $tema->nome]);

        return response()->json([...TemasDoSite::for($tenant->fresh())->payload(), 'criadoId' => $tema->id], 201);
    }

    /** Salva o tema (nome, modo e cor). Não mexe no site, mesmo se for o tema ativo. */
    public function update(Request $request, TemaSite $tema)
    {
        $tenant = $this->tenantComRecurso();
        $data = $this->validar($request, $tema);

        $tema->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'tema' => $data['tema'] ?? null,
        ], fn ($v) => $v !== null) + (array_key_exists('corDestaque', $data) ? ['cor_destaque' => $data['corDestaque']] : []));

        TenantAudit::log('site_theme_updated', 'tema_site', $tema->id, ['nome' => $tema->nome]);

        return response()->json(TemasDoSite::for($tenant->fresh())->payload());
    }

    /**
     * Modo do Tema padrão: escuro, claro ou automático (nome e cor não mudam).
     * Como nos outros temas, salvar não muda o site — só aplicar.
     */
    public function salvarPadrao(Request $request)
    {
        $data = $request->validate(['tema' => ['required', Rule::in(Tenant::TEMAS_SITE)]], [
            'tema.required' => 'Escolha entre escuro, claro ou automático.',
            'tema.in' => 'Escolha entre escuro, claro ou automático.',
        ]);
        $tenant = $this->tenant();

        TemasDoSite::for($tenant)->salvarPadrao($data['tema']);
        TenantAudit::log('site_theme_updated', 'tenant', $tenant->id, ['temaId' => TemasDoSite::PADRAO, 'tema' => $data['tema']]);

        return response()->json(TemasDoSite::for($tenant->fresh())->payload());
    }

    /** Excluir o tema que está no site devolve o site ao Tema padrão. */
    public function destroy(TemaSite $tema)
    {
        $tenant = $this->tenant();

        DB::transaction(function () use ($tenant, $tema) {
            if ($tenant->tema_site_id === $tema->id) {
                TemasDoSite::for($tenant)->publicar(null);
            }
            $tema->delete();
        });

        TenantAudit::log('site_theme_deleted', 'tema_site', $tema->id, ['nome' => $tema->nome]);

        return response()->json(TemasDoSite::for($tenant->fresh())->payload());
    }

    /** Coloca um tema da galeria no site (o anterior continua salvo). */
    public function aplicar(Request $request)
    {
        $data = $request->validate(['temaId' => ['required', 'string']], ['temaId.required' => 'Escolha o tema.']);
        $tenant = $this->tenant();

        if ($data['temaId'] === TemasDoSite::PADRAO) {
            TemasDoSite::for($tenant)->publicar(null);
        } else {
            $tema = TemaSite::where('tenant_id', $tenant->id)->find($data['temaId']);
            abort_if($tema === null, 404, 'Tema não encontrado.');
            $this->exigirRecurso($tenant);
            TemasDoSite::for($tenant)->publicar($tema);
        }

        TenantAudit::log('site_theme_applied', 'tenant', $tenant->id, [
            'temaId' => $data['temaId'],
            'tema' => $tenant->tema_site,
            'corDestaque' => $tenant->cor_destaque,
        ]);

        return response()->json(TemasDoSite::for($tenant->fresh())->payload());
    }

    /** @return array{nome?: string, tema?: string, corDestaque?: ?string} */
    private function validar(Request $request, ?TemaSite $atual = null): array
    {
        $exigido = $atual === null ? 'required' : 'sometimes';
        $data = $request->validate([
            'nome' => [$exigido, 'string', 'max:40'],
            'tema' => [$exigido, Rule::in(Tenant::TEMAS_SITE)],
            'corDestaque' => ['sometimes', 'nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
        ], [
            'nome.required' => 'Dê um nome ao tema.',
            'nome.max' => 'Use no máximo 40 caracteres no nome.',
            'tema.required' => 'Escolha entre escuro, claro ou automático.',
            'tema.in' => 'Escolha entre escuro, claro ou automático.',
            'corDestaque.regex' => 'Informe a cor no formato #RRGGBB.',
        ]);

        if (array_key_exists('nome', $data)) {
            $nome = trim((string) preg_replace('/\s+/u', ' ', $data['nome']));
            $chave = mb_strtolower($nome);
            if ($nome === '') {
                throw ValidationException::withMessages(['nome' => 'Dê um nome ao tema.']);
            }
            if ($chave === 'tema padrão' || $chave === 'tema padrao') {
                throw ValidationException::withMessages(['nome' => 'Esse nome é do Tema padrão. Escolha outro.']);
            }
            $repetido = TemaSite::whereRaw('LOWER(nome) = ?', [$chave])
                ->when($atual, fn ($q) => $q->whereKeyNot($atual->id))
                ->exists();
            if ($repetido) {
                throw ValidationException::withMessages(['nome' => 'Já existe um tema com esse nome.']);
            }
            $data['nome'] = $nome;
        }
        if (array_key_exists('corDestaque', $data) && $data['corDestaque'] !== null) {
            $data['corDestaque'] = strtolower($data['corDestaque']);
        }

        return $data;
    }

    private function tenant(): Tenant
    {
        return app(CurrentTenant::class)->getOrFail();
    }

    private function tenantComRecurso(): Tenant
    {
        $tenant = $this->tenant();
        $this->exigirRecurso($tenant);

        return $tenant;
    }

    private function exigirRecurso(Tenant $tenant): void
    {
        if (! $tenant->hasFeature('custom_branding')) {
            throw ValidationException::withMessages([
                'tema' => 'Personalizar as cores e o tema do site é um recurso do plano Pro. Altere o plano em Faturas para liberar.',
            ]);
        }
    }
}
