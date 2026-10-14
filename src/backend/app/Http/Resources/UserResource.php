<?php

namespace App\Http\Resources;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin User
 *
 * Mesmo formato do payload devolvido pelo AuthController no login, para o SPA
 * ter uma única forma de "usuário" (ver Usuario em src/types/domain.ts).
 */
class UserResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => (string) $this->id,
            'nome' => $this->name,
            'email' => $this->email,
            'perfil' => $this->getRoleNames()->first(),
            'barbeiroId' => $this->barbeiro_id,
            // Acesso desativado pelo dono: não entra no painel, histórico fica.
            'ativo' => $this->disabled_at === null,
        ];
    }
}
