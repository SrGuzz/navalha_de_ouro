<?php

namespace Database\Seeders;

use App\Enums\UserType;
use App\Models\Scopes\TenantScope;
use App\Models\User;
use Illuminate\Database\Seeder;

class PlatformAdminSeeder extends Seeder
{
    public function run(): void
    {
        $email = 'admin@barberflow.com.br';

        $existe = User::withoutGlobalScope(TenantScope::class)->where('email', $email)->exists();
        if ($existe) {
            return;
        }

        // saveQuietly pula o creating hook do BelongsToTenant — o Super Admin é
        // o único usuário que pode ter tenant_id null.
        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin',
            'email' => $email,
            'password' => 'senha1234', // cast 'hashed' cuida do hash
            'user_type' => UserType::PlatformAdmin,
            'tenant_id' => null,
        ]);
        $admin->saveQuietly();
    }
}
