<?php

namespace App\Support\Endereco;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Consulta de CEP no ViaCEP (público, sem chave). Feita pelo servidor: a CSP do
 * site não libera chamadas a terceiros e assim há cache e limite de uso.
 * CEP encontrado fica em cache; não encontrado/falha nunca é guardado.
 */
class ViaCep
{
    private const CACHE_DIAS = 30;

    /**
     * @return array{cep: string, logradouro: string, bairro: string, cidade: string, uf: string}
     *
     * @throws CepException
     */
    public function buscar(string $cep): array
    {
        $digitos = preg_replace('/\D/', '', $cep) ?? '';
        if (strlen($digitos) !== 8) {
            throw new CepException('invalid', 'CEP inválido. Use os 8 números do CEP.');
        }

        $chave = "viacep:{$digitos}";
        if (($salvo = Cache::get($chave)) !== null) {
            return $salvo;
        }

        try {
            $resp = Http::timeout((int) config('services.viacep.timeout', 5))
                ->connectTimeout(3)
                ->acceptJson()
                ->get(rtrim((string) config('services.viacep.url'), '/')."/{$digitos}/json/");
        } catch (ConnectionException) {
            throw new CepException('unavailable', 'Não foi possível consultar o CEP agora. Preencha o endereço manualmente.');
        }

        if ($resp->status() === 400) {
            throw new CepException('invalid', 'CEP inválido. Use os 8 números do CEP.');
        }
        if (! $resp->successful() || ! is_array($resp->json())) {
            throw new CepException('unavailable', 'Não foi possível consultar o CEP agora. Preencha o endereço manualmente.');
        }

        $dados = $resp->json();
        // O ViaCEP responde 200 com {"erro": true} (ou "true") para CEP que não existe.
        if (filter_var($dados['erro'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
            throw new CepException('not_found', 'CEP não encontrado. Confira o número ou preencha o endereço manualmente.');
        }

        $endereco = [
            'cep' => Endereco::formatarCep($digitos),
            'logradouro' => trim((string) ($dados['logradouro'] ?? '')),
            'bairro' => trim((string) ($dados['bairro'] ?? '')),
            'cidade' => trim((string) ($dados['localidade'] ?? '')),
            'uf' => strtoupper(trim((string) ($dados['uf'] ?? ''))),
        ];
        Cache::put($chave, $endereco, now()->addDays(self::CACHE_DIAS));

        return $endereco;
    }
}
