<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Foto;
use App\Models\User;
use App\Support\Tenant\AcessoDoBarbeiro;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Fotos de cliente e de profissional. O navegador manda a imagem já reduzida
 * (data URL); aqui conferimos o tipo pelo conteúdo e o tamanho. Sem foto
 * própria, o sistema usa a foto da conta Google (guardada no login).
 */
class FotoController extends Controller
{
    /** GET /api/fotos/{foto}: a do profissional é pública; a do cliente exige link assinado. */
    public function show(Request $request, Foto $foto)
    {
        $cliente = $foto->dono_tipo === Foto::CLIENTE;
        abort_if($cliente && ! $request->hasValidSignature(false), 403);

        $dados = base64_decode((string) $foto->getAttribute('dados'), true);
        abort_if($dados === false, 404);

        return response($dados, 200, [
            'Content-Type' => $foto->mime,
            'Content-Length' => (string) strlen($dados),
            // Trocar a foto cria outro id (outra URL): pode guardar à vontade.
            'Cache-Control' => $cliente ? 'private, max-age=604800' : 'public, max-age=31536000, immutable',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function salvarCliente(Request $request, Cliente $cliente)
    {
        $this->podeMexerNoCliente($request, $cliente);
        $foto = $this->gravar($request, Foto::CLIENTE, $cliente->id);
        TenantAudit::log('client_photo_changed', 'cliente', $cliente->id, ['bytes' => $foto->bytes]);

        return response()->json(['fotoUrl' => $foto->url(), 'fotoPropria' => true]);
    }

    public function removerCliente(Request $request, Cliente $cliente)
    {
        $this->podeMexerNoCliente($request, $cliente);
        Foto::where('dono_tipo', Foto::CLIENTE)->where('dono_id', $cliente->id)->delete();
        TenantAudit::log('client_photo_removed', 'cliente', $cliente->id);

        return response()->json(['fotoUrl' => $cliente->foto_google_url, 'fotoPropria' => false]);
    }

    public function salvarBarbeiro(Request $request, Barbeiro $barbeiro)
    {
        $this->podeMexerNoBarbeiro($request, $barbeiro);
        $foto = $this->gravar($request, Foto::BARBEIRO, $barbeiro->id);
        TenantAudit::log('barber_photo_changed', 'barbeiro', $barbeiro->id, ['bytes' => $foto->bytes]);

        return response()->json(['fotoUrl' => $foto->url(), 'fotoPropria' => true]);
    }

    public function removerBarbeiro(Request $request, Barbeiro $barbeiro)
    {
        $this->podeMexerNoBarbeiro($request, $barbeiro);
        Foto::where('dono_tipo', Foto::BARBEIRO)->where('dono_id', $barbeiro->id)->delete();
        TenantAudit::log('barber_photo_removed', 'barbeiro', $barbeiro->id);

        return response()->json(['fotoUrl' => $barbeiro->fotoDoGoogle(), 'fotoPropria' => false]);
    }

    private function gravar(Request $request, string $tipo, string $donoId): Foto
    {
        $data = $request->validate(['imagem' => ['required', 'string', 'max:'.(int) ceil(Foto::MAX_BYTES * 1.4)]], [
            'imagem.required' => 'Escolha uma foto.',
            'imagem.max' => 'A foto é grande demais. Use uma imagem menor.',
        ]);

        $bytes = $this->decodificar($data['imagem']);
        $mime = $this->validarImagem($bytes);

        return DB::transaction(function () use ($tipo, $donoId, $bytes, $mime) {
            Foto::where('dono_tipo', $tipo)->where('dono_id', $donoId)->lockForUpdate()->delete();

            return Foto::create([
                'dono_tipo' => $tipo,
                'dono_id' => $donoId,
                'mime' => $mime,
                'bytes' => strlen($bytes),
                'dados' => base64_encode($bytes),
            ]);
        });
    }

    /** data:image/...;base64,XXXX → bytes. */
    private function decodificar(string $imagem): string
    {
        $base64 = preg_match('#^data:[^;,]+;base64,#', $imagem) ? substr($imagem, strpos($imagem, ',') + 1) : $imagem;
        $bytes = base64_decode($base64, true);
        if ($bytes === false || $bytes === '') {
            throw ValidationException::withMessages(['imagem' => 'Não foi possível ler a foto. Tente outra imagem.']);
        }

        return $bytes;
    }

    /** Confere tamanho, dimensões, MIME real e decodificação integral antes de gravar. */
    private function validarImagem(string $bytes): string
    {
        if (strlen($bytes) > Foto::MAX_BYTES) {
            throw ValidationException::withMessages(['imagem' => 'A foto é grande demais. Use uma imagem menor.']);
        }

        $info = @getimagesizefromstring($bytes);
        if (! is_array($info)) {
            throw ValidationException::withMessages(['imagem' => 'Use uma foto em JPG, PNG ou WebP.']);
        }

        $mime = $info['mime'] ?? null;
        if (! in_array($mime, Foto::TIPOS, true)) {
            throw ValidationException::withMessages(['imagem' => 'Use uma foto em JPG, PNG ou WebP.']);
        }

        $largura = $info[0] ?? 0;
        $altura = $info[1] ?? 0;
        if ($largura < 1 || $altura < 1
            || $largura > Foto::MAX_DIMENSION || $altura > Foto::MAX_DIMENSION
            || $largura * $altura > Foto::MAX_PIXELS) {
            throw ValidationException::withMessages([
                'imagem' => 'A imagem tem resolução alta demais. Use até 1024 px por lado e 1 megapixel.',
            ]);
        }

        if (! $this->decodificaImagemCompleta($bytes)) {
            throw ValidationException::withMessages(['imagem' => 'Use uma foto em JPG, PNG ou WebP.']);
        }

        return $mime;
    }

    /** GD deve consumir a imagem completa; qualquer warning invalida arquivos truncados/malformados. */
    private function decodificaImagemCompleta(string $bytes): bool
    {
        $avisos = [];
        $imagem = false;
        set_error_handler(static function (int $severidade, string $mensagem) use (&$avisos): bool {
            if (error_reporting() & $severidade) {
                $avisos[] = $mensagem;
            }

            return true;
        });

        try {
            $imagem = imagecreatefromstring($bytes);
        } catch (\Throwable) {
            $imagem = false;
        } finally {
            restore_error_handler();
        }

        $valida = $imagem instanceof \GdImage && $avisos === [];
        // GdImage libera o buffer ao perder a última referência; imagedestroy() é deprecated no PHP 8.5.
        $imagem = null;

        return $valida;
    }

    /** A foto segue a autorização da ficha; o cliente altera a própria. */
    private function podeMexerNoCliente(Request $request, Cliente $cliente): void
    {
        app(AcessoDoBarbeiro::class)->exigirCliente($request->user(), $cliente);
    }

    /** Dono e gerente mexem em qualquer profissional; o profissional, na própria foto. */
    private function podeMexerNoBarbeiro(Request $request, Barbeiro $barbeiro): void
    {
        $ator = $request->user();
        abort_unless($ator instanceof User, 403);
        abort_unless($ator->hasAnyRole(['dono', 'gerente']) || $ator->barbeiro_id === $barbeiro->id, 403, 'Você só pode trocar a sua própria foto.');
    }
}
