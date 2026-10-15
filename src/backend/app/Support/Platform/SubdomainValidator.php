<?php

namespace App\Support\Platform;

use App\Models\Organization;
use App\Models\Tenant;
use Closure;
use Illuminate\Support\Facades\DB;

/**
 * Validação/normalização CENTRALIZADA de subdomínio de tenant. Regras de formato,
 * lista de reservados (config) e disponibilidade num só lugar — reutilizado pelo
 * onboarding público, pelo painel admin e pela verificação de disponibilidade.
 * O endereço público de uma rede (organizations.slug) divide o mesmo espaço de
 * nomes: um nome é de uma barbearia OU de uma rede, nunca dos dois.
 */
class SubdomainValidator
{
    public static function normalize(string $raw): string
    {
        $s = strtolower(trim($raw));
        $s = preg_replace('/[^a-z0-9-]+/', '-', $s); // caracteres inválidos → hífen
        $s = preg_replace('/-+/', '-', (string) $s);  // colapsa hifens
        $s = preg_replace('/-+$/', '', (string) $s);  // remove sufixo hífen (comum ao normalizar)

        return preg_replace('/^-+/', '', (string) $s) ?? '';
    }

    public static function isValidFormat(string $s): bool
    {
        return strlen($s) >= 3 && strlen($s) <= 60
            && (bool) preg_match('/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])?$/', $s);
    }

    public static function isReserved(string $s): bool
    {
        return in_array($s, config('onboarding.reserved_subdomains', []), true);
    }

    /** Já usado por uma barbearia ou pelo endereço público de uma rede (fora o próprio registro). */
    public static function isTaken(string $s, ?string $ignorarTenant = null, ?string $ignorarOrganizacao = null): bool
    {
        return Tenant::where('subdomain', $s)->when($ignorarTenant, fn ($q) => $q->whereKeyNot($ignorarTenant))->exists()
            || Organization::where('slug', $s)->when($ignorarOrganizacao, fn ($q) => $q->whereKeyNot($ignorarOrganizacao))->exists();
    }

    /**
     * Grava um endereço com o nome travado. Cada tabela tem o seu UNIQUE, mas
     * nada no banco cruza tenants.subdomain com organizations.slug: sem a trava,
     * uma barbearia e uma rede pegariam o mesmo nome ao mesmo tempo. Na mesma
     * transação da gravação: trava o nome, confere de novo e só então grava.
     *
     * @template T
     *
     * @param  Closure(): T  $gravar
     * @return T
     *
     * @throws EnderecoIndisponivel
     */
    public static function reservar(string $s, Closure $gravar, ?string $ignorarTenant = null, ?string $ignorarOrganizacao = null): mixed
    {
        return DB::transaction(function () use ($s, $gravar, $ignorarTenant, $ignorarOrganizacao) {
            self::travarNome($s);
            if (self::isTaken($s, $ignorarTenant, $ignorarOrganizacao)) {
                throw new EnderecoIndisponivel;
            }

            return $gravar();
        });
    }

    /**
     * Trava transacional do PostgreSQL: só é solta no commit/rollback (sem TTL,
     * por mais que a gravação demore), vale entre todas as instâncias e funciona
     * com pooler em modo transação. Quem espera relê depois do commit do outro
     * (READ COMMITTED). No SQLite dos testes a escrita já é serializada.
     */
    private static function travarNome(string $s): void
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::select("select pg_advisory_xact_lock(hashtext('host-namespace'), hashtext(?))", [$s]);
        }
    }

    /** Disponível = formato válido, não reservado e não existente. */
    public static function isAvailable(string $s): bool
    {
        return self::isValidFormat($s) && ! self::isReserved($s) && ! self::isTaken($s);
    }

    /** Motivo da indisponibilidade (para UX), ou null se disponível. */
    public static function unavailableReason(string $s): ?string
    {
        if (! self::isValidFormat($s)) {
            return 'invalid_format';
        }
        if (self::isReserved($s)) {
            return 'reserved';
        }
        if (self::isTaken($s)) {
            return 'taken';
        }

        return null;
    }
}
