<?php

namespace App\Support\Tenant;

use App\Models\TemaSite;
use App\Models\Tenant;
use Illuminate\Database\Eloquent\Collection;

/**
 * Galeria de temas do site: os temas padrão (fixos — o visual original, no
 * escuro e no claro, com o dourado) e até 2 temas personalizados por
 * barbearia. Salvar um tema não muda o site; publicar copia o tema para
 * tenants.tema_site/cor_destaque (o que o site lê, via Tenant::aparenciaDoSite)
 * e marca tenants.tema_site_id. Assim os temas salvos e a aparência no ar
 * ficam separados.
 *
 * Os temas padrão não têm linha no banco: com tema_site_id vazio, o site no
 * claro e sem cor é o Tema padrão claro; qualquer outra coisa, o Tema padrão.
 */
class TemasDoSite
{
    public const PERSONALIZADOS = 2;

    public const PADRAO = 'padrao';

    public const PADRAO_CLARO = 'padrao-claro';

    /** Temas fixos (sem cor = dourado), na ordem da galeria. */
    public const FIXOS = [
        self::PADRAO => ['nome' => 'Tema padrão', 'tema' => 'escuro'],
        self::PADRAO_CLARO => ['nome' => 'Tema padrão claro', 'tema' => 'claro'],
    ];

    /** Quantos temas cabem na galeria, contando os temas padrão. */
    public const LIMITE = self::PERSONALIZADOS + 2;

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

    /** Coloca um dos temas padrão no site (qualquer plano). */
    public function publicarFixo(string $id): void
    {
        $this->tenant->forceFill([
            'tema_site' => self::FIXOS[$id]['tema'],
            'cor_destaque' => null,
            'tema_site_id' => null,
        ])->save();
    }

    /** Sem tema personalizado no ar: claro e sem cor é o Tema padrão claro. */
    public static function fixoNoSite(Tenant $tenant): string
    {
        return $tenant->tema_site === 'claro' && ! $tenant->cor_destaque ? self::PADRAO_CLARO : self::PADRAO;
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
        $ativo = $t->tema_site_id && $temas->contains('id', $t->tema_site_id) ? $t->tema_site_id : self::fixoNoSite($t);

        return [
            'tema' => in_array($t->tema_site, Tenant::TEMAS_SITE, true) ? $t->tema_site : 'escuro',
            'corDestaque' => $t->cor_destaque ?: null,
            'permitido' => $t->hasFeature('custom_branding'),
            'ativoId' => $ativo,
            'limite' => self::LIMITE,
            'temas' => [
                ...array_map(
                    fn (string $id) => ['id' => $id, ...self::FIXOS[$id], 'corDestaque' => null, 'padrao' => true],
                    array_keys(self::FIXOS),
                ),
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
