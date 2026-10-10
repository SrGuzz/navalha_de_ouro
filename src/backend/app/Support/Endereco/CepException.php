<?php

namespace App\Support\Endereco;

/** Falha da consulta de CEP com mensagem para a tela (sem detalhe técnico). */
class CepException extends \RuntimeException
{
    public function __construct(public readonly string $codigo, string $mensagem)
    {
        parent::__construct($mensagem);
    }

    public function status(): int
    {
        return match ($this->codigo) {
            'invalid' => 422,
            'not_found' => 404,
            default => 503,
        };
    }
}
