<?php

namespace App\Support\Pwa;

use App\Models\Tenant;

/**
 * Monta o Web App Manifest de cada superfície instalável. Só usa dados
 * públicos (o nome da barbearia) — nunca CNPJ, telefone, endereço, e-mails ou
 * configurações. Os caminhos são relativos: cada subdomínio é uma origem
 * própria e o navegador resolve id/start_url/scope contra ela, então uma
 * instalação nunca aponta para outra barbearia.
 */
class WebManifestBuilder
{
    private const SHORT_NAME_MAX = 12;

    /** Palavras que não fazem sentido no fim de um nome curto ("Navalha de"). */
    private const CONECTIVOS = ['de', 'da', 'do', 'das', 'dos', 'e', '&'];

    /** @return array<string, mixed> */
    public function forTenant(Tenant $tenant): array
    {
        $nome = trim((string) $tenant->nome) ?: 'Barbearia';
        // Barra do app instalado na cor do fundo do site (claro ou escuro).
        $claro = $tenant->aparenciaDoSite()['tema'] === 'claro';

        return $this->base(array_merge($claro ? ['theme_color' => self::FUNDO_CLARO, 'background_color' => self::FUNDO_CLARO] : [], [
            'id' => '/',
            'name' => $nome,
            'short_name' => $this->shortName($nome),
            'description' => "Agende seus horários na {$nome}.",
            'start_url' => '/',
            'scope' => '/',
            'shortcuts' => [
                $this->shortcut('Agendar', 'Agendar horário', '/agendar'),
                $this->shortcut('Meus agendamentos', 'Ver meus agendamentos', '/agendamentos'),
                $this->shortcut('Minha conta', 'Abrir minha conta', '/conta'),
            ],
        ]));
    }

    /** Fundo do site no tema claro (mesmo valor de --site-surface no front). */
    private const FUNDO_CLARO = '#f7f6f2';

    /** @return array<string, mixed> */
    public function forPlatform(): array
    {
        return $this->base([
            'id' => '/platform',
            'name' => config('pwa.platform.name'),
            'short_name' => config('pwa.platform.short_name'),
            'description' => config('pwa.platform.description'),
            'start_url' => '/platform',
            'scope' => '/',
            'shortcuts' => [
                $this->shortcut('Barbearias', 'Barbearias da plataforma', '/platform/tenants'),
                $this->shortcut('Planos', 'Planos SaaS', '/platform/planos'),
            ],
        ]);
    }

    /** Manifesto genérico e previsível do ambiente local. @return array<string, mixed> */
    public function forLocal(): array
    {
        return $this->base([
            'id' => '/',
            'name' => config('pwa.local.name'),
            'short_name' => config('pwa.local.short_name'),
            'description' => config('pwa.local.description'),
            'start_url' => '/',
            'scope' => '/',
            'shortcuts' => [],
        ]);
    }

    /**
     * Nome curto para a tela inicial: tira o "Barbearia" do começo e corta em
     * palavra inteira até 12 caracteres, sem terminar em conectivo.
     */
    public function shortName(string $nome): string
    {
        $nome = trim((string) preg_replace('/\s+/u', ' ', $nome));
        $semPrefixo = trim((string) preg_replace('/^barbearia\s+/iu', '', $nome));
        $base = $semPrefixo !== '' ? $semPrefixo : $nome;

        if (mb_strlen($base) <= self::SHORT_NAME_MAX) {
            return $base;
        }

        $palavras = [];
        foreach (explode(' ', $base) as $palavra) {
            if (mb_strlen(implode(' ', [...$palavras, $palavra])) > self::SHORT_NAME_MAX) {
                break;
            }
            $palavras[] = $palavra;
        }

        while ($palavras !== [] && in_array(mb_strtolower((string) end($palavras)), self::CONECTIVOS, true)) {
            array_pop($palavras);
        }

        return $palavras !== [] ? implode(' ', $palavras) : mb_substr($base, 0, self::SHORT_NAME_MAX);
    }

    /**
     * @param  array<string, mixed>  $especifico
     * @return array<string, mixed>
     */
    private function base(array $especifico): array
    {
        $manifest = array_merge([
            'lang' => 'pt-BR',
            'dir' => 'ltr',
            'display' => 'standalone',
            'orientation' => 'any',
            'theme_color' => config('pwa.theme_color'),
            'background_color' => config('pwa.background_color'),
            'categories' => ['business', 'lifestyle'],
            'prefer_related_applications' => false,
            'icons' => config('pwa.icons'),
        ], $especifico);

        if ($manifest['shortcuts'] === []) {
            unset($manifest['shortcuts']);
        }

        return $manifest;
    }

    /** @return array<string, mixed> */
    private function shortcut(string $nome, string $descricao, string $url): array
    {
        return [
            'name' => $nome,
            'short_name' => $nome,
            'description' => $descricao,
            'url' => $url,
            'icons' => [['src' => '/pwa-192x192.png', 'sizes' => '192x192', 'type' => 'image/png']],
        ];
    }
}
