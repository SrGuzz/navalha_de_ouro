<?php

namespace App\Support\Onboarding;

use App\Mail\EmailVerificationCodeMail;
use App\Models\Tenant;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/**
 * Confirmação de e-mail por código: código numérico enviado por e-mail → token
 * de uso único exigido no cadastro. Tudo fica no cache compartilhado; o código é
 * guardado só como hash. Cada contexto (cadastro de barbearia, clientes de cada
 * barbearia) tem chaves próprias: um token de uma barbearia não vale em outra.
 */
class EmailVerification
{
    public const TAMANHO_CODIGO = 6;

    public const VALIDADE_CODIGO = 600;      // 10 min

    public const ESPERA_REENVIO = 60;        // segundos entre envios

    public const MAX_ENVIOS_POR_HORA = 5;    // por e-mail: evita usar o cadastro para spam

    public const MAX_TENTATIVAS = 5;         // códigos errados antes de exigir novo envio

    public const VALIDADE_TOKEN = 1800;      // 30 min para concluir o cadastro

    public function __construct(
        private readonly string $prefixo = 'onboarding',
        private readonly string $motivo = 'continuar o cadastro da sua barbearia',
        private readonly string $assinatura = 'Equipe AW Code',
    ) {}

    /** Contexto do cadastro de clientes de UMA barbearia. */
    public static function paraClientes(Tenant $tenant): self
    {
        return new self("cliente:{$tenant->id}", "criar sua conta na {$tenant->nome}", (string) $tenant->nome);
    }

    /**
     * Envia um novo código. Retorna os segundos de espera quando ainda não pode
     * reenviar (0 = enviado).
     */
    public function enviar(string $email): int
    {
        $email = $this->normalizar($email);
        $chave = $this->chaveCodigo($email);
        $atual = Cache::get($chave);

        if (is_array($atual) && ($espera = $atual['enviado_em'] + self::ESPERA_REENVIO - now()->timestamp) > 0) {
            return $espera;
        }

        $chaveEnvios = "{$this->prefixo}:email-envios:".hash('sha256', $email);
        if ((int) Cache::get($chaveEnvios, 0) >= self::MAX_ENVIOS_POR_HORA) {
            return self::ESPERA_REENVIO * 10;
        }

        $codigo = str_pad((string) random_int(0, 10 ** self::TAMANHO_CODIGO - 1), self::TAMANHO_CODIGO, '0', STR_PAD_LEFT);

        // Envia primeiro: se o provedor de e-mail falhar, nada fica registrado.
        Mail::to($email)->send(new EmailVerificationCodeMail($codigo, (int) (self::VALIDADE_CODIGO / 60), $this->motivo, $this->assinatura));

        Cache::put($chave, [
            'hash' => hash('sha256', $codigo),
            'enviado_em' => now()->timestamp,
            'tentativas' => 0,
        ], self::VALIDADE_CODIGO);
        Cache::add($chaveEnvios, 0, 3600);
        Cache::increment($chaveEnvios);

        return 0;
    }

    /**
     * Confere o código.
     *
     * @return array{token: ?string, erro: ?string} erro: 'expirado' | 'tentativas' | 'incorreto'
     */
    public function confirmar(string $email, string $codigo): array
    {
        $email = $this->normalizar($email);
        $chave = $this->chaveCodigo($email);
        $atual = Cache::get($chave);

        if (! is_array($atual)) {
            return ['token' => null, 'erro' => 'expirado'];
        }
        if ($atual['tentativas'] >= self::MAX_TENTATIVAS) {
            return ['token' => null, 'erro' => 'tentativas'];
        }

        if (! hash_equals($atual['hash'], hash('sha256', trim($codigo)))) {
            $atual['tentativas']++;
            Cache::put($chave, $atual, max(1, $atual['enviado_em'] + self::VALIDADE_CODIGO - now()->timestamp));

            return ['token' => null, 'erro' => $atual['tentativas'] >= self::MAX_TENTATIVAS ? 'tentativas' : 'incorreto'];
        }

        Cache::forget($chave);
        $token = Str::random(64);
        Cache::put($this->chaveToken($token), $email, self::VALIDADE_TOKEN);

        return ['token' => $token, 'erro' => null];
    }

    /** O token confirma ESTE e-mail? (não consome) */
    public function confere(string $email, string $token): bool
    {
        $confirmado = Cache::get($this->chaveToken($token));

        return is_string($confirmado) && hash_equals($confirmado, $this->normalizar($email));
    }

    /**
     * E-mail já confirmado por um provedor confiável (login com Google, que só
     * devolve e-mails verificados): emite o mesmo token do código por e-mail.
     */
    public function emitirConfirmado(string $email, string $origem): string
    {
        $token = Str::random(64);
        Cache::put($this->chaveToken($token), $this->normalizar($email), self::VALIDADE_TOKEN);
        Cache::put($this->chaveOrigem($token), $origem, self::VALIDADE_TOKEN);

        return $token;
    }

    /** De onde veio a confirmação ('google'), ou null para o código por e-mail. */
    public function origem(string $token): ?string
    {
        $origem = Cache::get($this->chaveOrigem($token));

        return is_string($origem) ? $origem : null;
    }

    /** Uso único: invalida o token depois do cadastro. */
    public function consumir(string $token): void
    {
        Cache::forget($this->chaveToken($token));
        Cache::forget($this->chaveOrigem($token));
    }

    private function chaveOrigem(string $token): string
    {
        return "{$this->prefixo}:email-origem:".hash('sha256', $token);
    }

    private function normalizar(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    private function chaveCodigo(string $email): string
    {
        return "{$this->prefixo}:email-codigo:".hash('sha256', $email);
    }

    private function chaveToken(string $token): string
    {
        return "{$this->prefixo}:email-ok:".hash('sha256', $token);
    }
}
