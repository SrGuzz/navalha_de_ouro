<?php

namespace App\Console\Commands;

use App\Enums\UserType;
use App\Models\Scopes\TenantScope;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;

use function Laravel\Prompts\password;
use function Laravel\Prompts\text;

/**
 * Cria um Super Admin da plataforma (user_type=platform_admin, tenant_id null)
 * de forma SEGURA: a senha é digitada interativamente (nunca em argumento/CLI
 * history nem no repositório) e confirmada. Idempotente por e-mail.
 *
 *   php artisan platform:create-admin
 *   php artisan platform:create-admin --email=admin@dominio.com --name="Fulano"
 */
class CreatePlatformAdmin extends Command
{
    protected $signature = 'platform:create-admin {--email=} {--name=}';

    protected $description = 'Cria (ou informa que já existe) um Super Admin da plataforma com senha segura.';

    public function handle(): int
    {
        $email = $this->option('email') ?: text('E-mail do Super Admin', required: true);
        $name = $this->option('name') ?: text('Nome', default: 'Super Admin');

        $jaExiste = User::withoutGlobalScope(TenantScope::class)->where('email', $email)->exists();
        if ($jaExiste) {
            $this->warn("Já existe um usuário com o e-mail {$email}. Nada a fazer.");

            return self::SUCCESS;
        }

        // Senha só por prompt oculto + confirmação. Nunca via argumento.
        $senha = password('Senha (mín. 8 caracteres)');
        $confirma = password('Confirme a senha');

        $validacao = Validator::make(
            ['email' => $email, 'password' => $senha, 'password_confirmation' => $confirma],
            [
                'email' => ['required', 'email'],
                'password' => ['required', 'string', 'min:8', 'confirmed'],
            ],
        );

        if ($validacao->fails()) {
            foreach ($validacao->errors()->all() as $erro) {
                $this->error($erro);
            }

            return self::FAILURE;
        }

        // saveQuietly pula o creating hook do BelongsToTenant — o Super Admin é o
        // único usuário que pode ter tenant_id null.
        $admin = new User;
        $admin->forceFill([
            'name' => $name,
            'email' => $email,
            'password' => $senha, // cast 'hashed' cuida do hash
            'user_type' => UserType::PlatformAdmin,
            'tenant_id' => null,
        ]);
        $admin->saveQuietly();

        $this->info("Super Admin criado: {$email}");

        return self::SUCCESS;
    }
}
