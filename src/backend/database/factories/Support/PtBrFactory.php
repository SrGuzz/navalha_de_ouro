<?php

namespace Database\Factories\Support;

use Faker\Factory as FakerFactory;
use Faker\Generator;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * Base das factories do domínio: força o Faker em pt_BR (nomes, telefones,
 * frases brasileiras) independentemente de `config('app.faker_locale')`, de
 * modo que as factories produzam dados brasileiros mesmo fora do Docker
 * (tinker, testes) sem depender de variável de ambiente.
 */
abstract class PtBrFactory extends Factory
{
    protected function withFaker(): Generator
    {
        return FakerFactory::create('pt_BR');
    }

    /** Unidade padrão (single-tenant) usada por todos os registros. */
    protected function barbearia(): string
    {
        return config('barbearia.id');
    }

    /**
     * Nome completo brasileiro sem títulos (Sr./Dr.) — como num cadastro real:
     * primeiro nome + 1 ou 2 sobrenomes (que podem ser compostos, ex. "de Aguiar").
     */
    protected function nomeCompleto(string $genero = 'male'): string
    {
        $nome = $this->faker->firstName($genero).' '.$this->faker->lastName();
        if ($this->faker->boolean(60)) {
            $nome .= ' '.$this->faker->lastName();
        }

        return $nome;
    }
}
