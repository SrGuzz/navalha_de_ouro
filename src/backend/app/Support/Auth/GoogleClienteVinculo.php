<?php

namespace App\Support\Auth;

use App\Models\Cliente;
use App\Models\Tenant;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Throwable;

/** Une a prova Google à senha local, sem inferir identidade pelo e-mail. */
final class GoogleClienteVinculo
{
    /** Chamado somente com tenant e candidato travados pelo callback Google. */
    public function emitir(Tenant $tenant, Cliente $cliente, string $subject, string $email): string
    {
        $codigo = Str::random(48);
        $expira = now()->addMinutes(10);
        $gravado = Cache::put($this->chave($codigo), [
            'tenant_id' => $tenant->id,
            'cliente_id' => $cliente->id,
            'subject' => $subject,
            'email' => $email,
            'credencial' => $this->credencial($cliente),
            'exp' => $expira->getTimestamp(),
        ], $expira);
        if (! $gravado) {
            throw new RuntimeException('Não foi possível iniciar a confirmação de acesso.');
        }

        return $codigo;
    }

    /** @return array{token: string, cliente: Cliente} */
    public function confirmar(Tenant $tenant, string $codigo, string $identificador, string $password): array
    {
        $chave = $this->chave($codigo);
        $consumoIniciado = false;
        $falhaNaSessao = null;

        try {
            $sessao = DB::transaction(function () use ($tenant, $chave, $identificador, $password, &$consumoIniciado, &$falhaNaSessao) {
                // Mesma ordem dos callbacks: inclusive dois submits concorrentes
                // leem/consomem o cache somente DEPOIS de obter este lock.
                $tenant = Tenant::whereKey($tenant->id)->lockForUpdate()->firstOrFail();
                $prova = Cache::get($chave);
                if (! $tenant->status->podeOperar() || ! is_array($prova)
                    || ($prova['tenant_id'] ?? null) !== $tenant->id
                    || ! is_string($prova['cliente_id'] ?? null)
                    || ! is_string($prova['subject'] ?? null) || $prova['subject'] === ''
                    || ! is_string($prova['email'] ?? null)
                    || ! is_string($prova['credencial'] ?? null)
                    || ! is_int($prova['exp'] ?? null) || $prova['exp'] <= now()->getTimestamp()) {
                    PasswordVerifier::matches($password, null);
                    $this->recusar();
                }

                $cliente = Cliente::where('tenant_id', $tenant->id)->whereKey($prova['cliente_id'])->lockForUpdate()->first();
                $senhaConfere = PasswordVerifier::matches($password, $cliente?->password);
                if (! $cliente || ! $senhaConfere || $cliente->google_sub !== null
                    || mb_strtolower(trim((string) $cliente->email)) !== $prova['email']
                    || ! hash_equals($prova['credencial'], $this->credencial($cliente))
                    || ! $this->identificadorConfere($cliente, $identificador)) {
                    $this->recusar();
                }

                // Outra ficha pode ter recebido o mesmo endereço ou subject
                // desde o callback. Não escolher nem substituir uma delas.
                $mesmoEmail = Cliente::whereRaw('LOWER(TRIM(email)) = ?', [$prova['email']])->lockForUpdate()->get(['id']);
                if ($mesmoEmail->count() !== 1 || $mesmoEmail->first()->id !== $cliente->id
                    || Cliente::where('google_sub', $prova['subject'])->lockForUpdate()->first(['id'])) {
                    $this->recusar();
                }

                // Não usar Cache::pull como operação atômica: o lock Tenant é
                // compartilhado com todos os consumidores desta prova.
                $consumoIniciado = true;
                if (! Cache::forget($chave)) {
                    $this->recusar();
                }
                try {
                    return DB::transaction(function () use ($cliente, $prova) {
                        $cliente->google_sub = $prova['subject'];
                        $cliente->save();

                        return [
                            'token' => $cliente->createToken('cliente-google-v2')->plainTextToken,
                            'cliente' => $cliente,
                        ];
                    });
                } catch (Throwable $erro) {
                    // O savepoint reverte vínculo/token. A transação externa
                    // confirma só o consumo, ainda sob o lock Tenant, também
                    // quando o cache usa a mesma conexão database.
                    $falhaNaSessao = $erro;

                    return null;
                }
            });
            if ($falhaNaSessao !== null) {
                throw $falhaNaSessao;
            }

            return $sessao;
        } catch (Throwable $erro) {
            // Com cache database na mesma conexão, rollback também desfaz o
            // forget. Remover após o rollback exige repetir o Google após falha.
            if ($consumoIniciado) {
                Cache::forget($chave);
            }

            throw $erro;
        }
    }

    private function chave(string $codigo): string
    {
        return 'google-cliente-vinculo:'.hash_hmac('sha256', $codigo, (string) config('app.key'));
    }

    private function credencial(Cliente $cliente): string
    {
        return hash_hmac('sha256', json_encode([
            $cliente->getRawOriginal('email'), $cliente->getRawOriginal('password'),
        ], JSON_THROW_ON_ERROR), (string) config('app.key'));
    }

    private function identificadorConfere(Cliente $cliente, string $identificador): bool
    {
        $identificador = trim($identificador);
        if (mb_strtolower($identificador) === mb_strtolower(trim((string) $cliente->email))) {
            return true;
        }
        $digitos = preg_replace('/\D/', '', $identificador);

        return $digitos !== '' && $digitos === preg_replace('/\D/', '', (string) $cliente->telefone);
    }

    private function recusar(): never
    {
        throw ValidationException::withMessages([
            'identificador' => 'Não foi possível confirmar o vínculo. Confira seus dados ou entre com o Google novamente.',
        ]);
    }
}
