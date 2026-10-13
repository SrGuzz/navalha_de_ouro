<?php

namespace App\Support\Seo;

use Illuminate\Support\Str;

/**
 * Títulos e descrições das páginas públicas da barbearia, montados só com o
 * que ela cadastrou (nome, bairro, cidade, serviços e planos). O SPA repete os
 * títulos (src/frontend/src/lib/seo.ts) ao trocar de página.
 */
final class TextosDaBarbearia
{
    /** "Barbearia X em Centro, Belo Horizonte | Agende online" */
    public static function tituloDaVitrine(array $d): string
    {
        $nome = (string) $d['nome'];
        $local = self::local($d);
        $temPalavra = Str::contains(Str::lower($nome), 'barbearia');

        $base = match (true) {
            $local === null => $temPalavra ? $nome : "{$nome} – Barbearia",
            $temPalavra => "{$nome} em {$local}",
            default => "{$nome} – Barbearia em {$local}",
        };

        return "{$base} | Agende online";
    }

    public static function descricaoDaVitrine(array $d): string
    {
        $local = self::local($d);
        // Sem "na/no": o nome pode ser feminino ou masculino.
        $texto = $d['nome'].($local ? " em {$local}" : '').': agende online.';
        $servicos = array_slice(array_column($d['servicos'], 'nome'), 0, 3);
        if ($servicos !== []) {
            $texto .= ' '.self::lista($servicos).self::aPartirDe($d['servicos']).'.';
        }

        return self::limitar($texto.' Escolha o profissional e o horário pelo celular.');
    }

    public static function tituloDosServicos(string $nome): string
    {
        return "Serviços e preços | {$nome}";
    }

    public static function descricaoDosServicos(array $d): string
    {
        $nomes = array_column($d['servicos'], 'nome');

        return self::limitar($d['nome'].': serviços com preço e duração — '.self::lista(array_slice($nomes, 0, 5)).'. Agende o seu horário online.');
    }

    public static function tituloDosPlanos(string $nome): string
    {
        return "Planos de assinatura | {$nome}";
    }

    public static function descricaoDosPlanos(array $d): string
    {
        $planos = array_map(fn ($p) => $p['nome'].' por '.self::reais($p['preco']).self::porCiclo($p['ciclo']), array_slice($d['planos'], 0, 3));

        return self::limitar($d['nome'].': planos de assinatura — '.self::lista($planos).'. Assine pelo site e pague no cartão, com renovação automática.');
    }

    // -- Apoio -------------------------------------------------------------------

    /** "Centro, Belo Horizonte" ou "Belo Horizonte"; null sem cidade cadastrada. */
    public static function local(array $d): ?string
    {
        $partes = $d['partes'] ?? null;
        if (! $partes || blank($partes['cidade'] ?? null)) {
            return null;
        }

        return filled($partes['bairro'] ?? null) ? $partes['bairro'].', '.$partes['cidade'] : (string) $partes['cidade'];
    }

    public static function reais(float $valor): string
    {
        return 'R$ '.number_format($valor, 2, ',', '.');
    }

    public static function porCiclo(string $ciclo): string
    {
        return match ($ciclo) {
            'trimestral' => '/trimestre',
            'anual' => '/ano',
            default => '/mês',
        };
    }

    /** @param list<string> $itens */
    private static function lista(array $itens): string
    {
        if (count($itens) <= 1) {
            return implode('', $itens);
        }
        $ultimo = array_pop($itens);

        return implode(', ', $itens).' e '.$ultimo;
    }

    private static function aPartirDe(array $servicos): string
    {
        $precos = array_filter(array_column($servicos, 'preco'), fn ($p) => $p > 0);

        return $precos === [] ? '' : ', a partir de '.self::reais(min($precos));
    }

    /** Até ~160 caracteres, cortando numa palavra. */
    private static function limitar(string $texto): string
    {
        return Str::limit($texto, 157, '…', preserveWords: true);
    }
}
