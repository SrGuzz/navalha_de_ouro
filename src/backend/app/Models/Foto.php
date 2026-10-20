<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\URL;

/**
 * Foto de um cliente ou profissional (base64 no banco). A do profissional é
 * pública (aparece no site); a do cliente só abre com link assinado, que a API
 * entrega à equipe e ao próprio cliente.
 */
class Foto extends Model
{
    use BelongsToTenant;
    use HasStringId;

    public const CLIENTE = 'cliente';

    public const BARBEIRO = 'barbeiro';

    /** Maior foto aceita (já reduzida pelo navegador). */
    public const MAX_BYTES = 400 * 1024;

    /** O frontend reduz para 320 px; 1024 px por lado dá margem para telas densas. */
    public const MAX_DIMENSION = 1024;

    /** Limita o buffer RGBA do decoder GD a aproximadamente 4 MiB por imagem. */
    public const MAX_PIXELS = 1024 * 1024;

    public const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];

    protected $table = 'fotos';

    protected $fillable = ['id', 'tenant_id', 'dono_tipo', 'dono_id', 'mime', 'bytes', 'dados'];

    protected $hidden = ['dados'];

    /** Colunas para mostrar a foto sem carregar a imagem. */
    public const SEM_DADOS = ['id', 'tenant_id', 'dono_tipo', 'dono_id'];

    /** Caminho da foto (relativo ao site). A do cliente vem assinada e vale por algumas semanas. */
    public function url(): string
    {
        if ($this->dono_tipo !== self::CLIENTE) {
            return '/api/fotos/'.$this->id;
        }

        // Validade presa ao início da semana: o mesmo link a semana toda (cache do navegador).
        $expira = now()->startOfWeek()->addWeeks(3);

        return URL::temporarySignedRoute('fotos.show', $expira, ['foto' => $this->id], false);
    }
}
