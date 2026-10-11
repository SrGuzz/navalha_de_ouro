<?php

namespace App\Support\Tenant;

use App\Models\TemaSite;
use App\Models\Tenant;
use Illuminate\Database\Eloquent\Collection;

/**
 * Galeria de temas do site: o Tema padrão (o visual original, com o dourado)
 * e até 2 temas personalizados por barbearia. Salvar um tema não muda o site;
 * publicar copia o tema para tenants.tema_site/cor_destaque (o que o site lê,
 * via Tenant::aparenciaDoSite) e marca tenants.tema_site_id. Assim os temas
 * salvos e a aparência no ar ficam separados.
 *
 * O Tema padrão não tem linha no banco: o nome e a cor são fixos e só o modo
 * (escuro, claro ou automático) é escolhido, em tenants.tema_padrao.
 */
class TemasDoSite
{
    public const PERSONALIZADOS = 2;

    /** Quantos temas cabem na galeria, contando o Tema padrão. */
    public const LIMITE = self::PERSONALIZADOS + 1;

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

    /** Modo salvo do Tema padrão (escuro quando nunca foi escolhido). */
    public static function modoDoPadrao(Tenant $tenant): string
    {
        return in_array($tenant->tema_padrao, Tenant::TEMAS_SITE, true) ? $tenant->tema_padrao : 'escuro';
    }

    /** Coloca o tema no site; null = Tema padrão, no modo salvo dele. */
    public function publicar(?TemaSite $tema): void
    {
        $this->tenant->forceFill([
            'tema_site' => $tema !== null ? $tema->tema : self::modoDoPadrao($this->tenant),
            'cor_destaque' => $tema?->cor_destaque,
            'tema_site_id' => $tema?->id,
        ])->save();
    }

    /** Salva o modo do Tema padrão (não mexe no site, mesmo se ele estiver no ar). */
    public function salvarPadrao(string $modo): void
    {
        $this->tenant->forceFill(['tema_padrao' => $modo])->save();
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
                ['id' => self::PADRAO, 'nome' => 'Tema padrão', 'tema' => self::modoDoPadrao($t), 'corDestaque' => null, 'padrao' => true],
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
