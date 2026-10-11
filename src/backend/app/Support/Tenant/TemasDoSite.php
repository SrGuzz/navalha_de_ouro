<?php

namespace App\Support\Tenant;

use App\Models\TemaSite;
use App\Models\Tenant;
use Illuminate\Database\Eloquent\Collection;

/**
 * Galeria de temas do site: o Tema padrão (fixo — o visual original) e até 2
 * temas personalizados por barbearia. Salvar um tema não muda o site;
 * publicar copia o tema para tenants.tema_site/cor_destaque (o que o site lê,
 * via Tenant::aparenciaDoSite) e marca tenants.tema_site_id. Assim os temas
 * salvos e a aparência no ar ficam separados.
 */
class TemasDoSite
{
    /** Inclui o Tema padrão. */
    public const LIMITE = 3;

    public const PADRAO = 'padrao';

    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    /** @return Collection<int, TemaSite> */
    public function personalizados()
    {
        return TemaSite::where('tenant_id', $this->tenant->id)->orderBy('created_at')->orderBy('id')->get();
    }

    /** Coloca o tema no site; null = Tema padrão (restaura o visual original). */
    public function publicar(?TemaSite $tema): void
    {
        $this->tenant->forceFill([
            'tema_site' => $tema !== null ? $tema->tema : 'escuro',
            'cor_destaque' => $tema?->cor_destaque,
            'tema_site_id' => $tema?->id,
        ])->save();
    }

    /**
     * Aparência publicada (guardada mesmo sem o recurso no plano), se o plano
     * permite personalizar e a galeria.
     *
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $t = $this->tenant;
        $temas = $this->personalizados();
        $ativo = $t->tema_site_id && $temas->contains('id', $t->tema_site_id) ? $t->tema_site_id : self::PADRAO;

        return [
            'tema' => in_array($t->tema_site, Tenant::TEMAS_SITE, true) ? $t->tema_site : 'escuro',
            'corDestaque' => $t->cor_destaque ?: null,
            'permitido' => $t->hasFeature('custom_branding'),
            'ativoId' => $ativo,
            'limite' => self::LIMITE,
            'temas' => [
                ['id' => self::PADRAO, 'nome' => 'Tema padrão', 'tema' => 'escuro', 'corDestaque' => null, 'padrao' => true],
                ...$temas->map(fn (TemaSite $tema) => [
                    'id' => $tema->id,
                    'nome' => $tema->nome,
                    'tema' => $tema->tema,
                    'corDestaque' => $tema->cor_destaque ?: null,
                    'padrao' => false,
                ])->all(),
            ],
        ];
    }
}
