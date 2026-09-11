<?php

namespace App\Support\Auth;

use Illuminate\Support\Facades\Hash;

/** Compara senhas sem entregar por tempo se a conta/hash existe. */
final class PasswordVerifier
{
    private const DUMMY_HASH = '$2y$12$ZS6MQ84muVBW0MPVbGX8JukJCGJU/GCqyVLPJ82M62GeqWzFdqG9S';

    public static function matches(string $plainText, ?string $hash): bool
    {
        $matches = Hash::check($plainText, $hash ?: self::DUMMY_HASH);

        return $hash !== null && $hash !== '' && $matches;
    }
}
