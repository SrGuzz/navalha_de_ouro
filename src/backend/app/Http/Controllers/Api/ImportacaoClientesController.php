<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Models\ClienteNota;
use App\Rules\Cpf;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\TenantAudit;
use App\Support\WhatsApp\PhoneNumber;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Importação de clientes de uma planilha. O navegador lê o arquivo e envia as
 * linhas; aqui cada uma é validada de novo. `simular=true` só informa o que
 * aconteceria (prévia), sem gravar. Telefone já cadastrado é ignorado (nunca
 * sobrescreve a ficha existente) e o limite de clientes do plano é respeitado.
 */
class ImportacaoClientesController extends Controller
{
    /** Linhas por envio; o front divide planilhas maiores em lotes. */
    public const MAX_LINHAS = 500;

    public function store(Request $request)
    {
        $data = $request->validate([
            'simular' => ['sometimes', 'boolean'],
            'linhas' => ['required', 'array', 'min:1', 'max:'.self::MAX_LINHAS],
            'linhas.*.linha' => ['required', 'integer', 'min:1'],
            'linhas.*.nome' => ['nullable', 'string', 'max:200'],
            'linhas.*.telefone' => ['nullable', 'string', 'max:40'],
            'linhas.*.email' => ['nullable', 'string', 'max:200'],
            'linhas.*.cpf' => ['nullable', 'string', 'max:20'],
            'linhas.*.observacoes' => ['nullable', 'string', 'max:2000'],
        ], [
            'linhas.max' => 'Envie no máximo '.self::MAX_LINHAS.' linhas por vez.',
        ]);

        $simular = (bool) ($data['simular'] ?? false);
        $tenant = app(CurrentTenant::class)->getOrFail();

        // Telefones e e-mails já usados na barbearia (comparação normalizada).
        $telefonesExistentes = Cliente::pluck('telefone')
            ->map(fn ($t) => PhoneNumber::nationalDigits($t))->filter()->flip();
        $emailsExistentes = Cliente::whereNotNull('email')->pluck('email')
            ->map(fn ($e) => mb_strtolower(trim($e)))->flip();

        $uso = UsageLimitManager::for($tenant)->usage('clients');
        $vagas = $uso['limit'] === null ? PHP_INT_MAX : max(0, $uso['limit'] - $uso['used']);

        $novos = [];
        $ignorados = [];
        $vistosTelefone = [];
        $vistosEmail = [];

        foreach ($data['linhas'] as $linha) {
            $n = (int) $linha['linha'];
            $nome = trim(preg_replace('/\s+/', ' ', (string) ($linha['nome'] ?? '')) ?? '');
            $telefoneBruto = (string) ($linha['telefone'] ?? '');
            $email = mb_strtolower(trim((string) ($linha['email'] ?? ''))) ?: null;
            $cpf = trim((string) ($linha['cpf'] ?? ''));

            $motivo = match (true) {
                mb_strlen($nome) < 2 => 'Nome em branco ou curto demais.',
                trim($telefoneBruto) === '' => 'Sem telefone.',
                ! PhoneNumber::isValid($telefoneBruto) => 'Telefone inválido (use DDD + número).',
                default => null,
            };
            $digitos = $motivo ? '' : PhoneNumber::nationalDigits($telefoneBruto);

            $motivo ??= match (true) {
                isset($telefonesExistentes[$digitos]) => 'Telefone já cadastrado.',
                isset($vistosTelefone[$digitos]) => 'Telefone repetido na planilha (linha '.$vistosTelefone[$digitos].').',
                $email !== null && ! filter_var($email, FILTER_VALIDATE_EMAIL) => 'E-mail inválido.',
                $email !== null && isset($emailsExistentes[$email]) => 'E-mail já usado por outro cliente.',
                $email !== null && isset($vistosEmail[$email]) => 'E-mail repetido na planilha (linha '.$vistosEmail[$email].').',
                $cpf !== '' && ! Cpf::isValid($cpf) => 'CPF inválido.',
                count($novos) >= $vagas => 'Limite de clientes do plano atingido.',
                default => null,
            };

            if ($motivo !== null) {
                $ignorados[] = ['linha' => $n, 'nome' => $nome ?: null, 'motivo' => $motivo];

                continue;
            }

            $vistosTelefone[$digitos] = $n;
            if ($email !== null) {
                $vistosEmail[$email] = $n;
            }
            $novos[] = [
                'linha' => $n,
                'nome' => mb_substr($nome, 0, 120),
                'telefone' => PhoneNumber::format($telefoneBruto),
                'email' => $email,
                'cpf' => $cpf !== '' ? Cpf::digits($cpf) : null,
                'observacoes' => trim((string) ($linha['observacoes'] ?? '')) ?: null,
            ];
        }

        if (! $simular && $novos !== []) {
            $autor = $request->user();
            DB::transaction(function () use ($novos, $autor) {
                foreach ($novos as $c) {
                    $cliente = Cliente::create([
                        'nome' => $c['nome'],
                        'telefone' => $c['telefone'],
                        'email' => $c['email'],
                        'cpf' => $c['cpf'],
                        'cliente_desde' => now()->toDateString(),
                        'visitas' => 0,
                        'faltas' => 0,
                        'fidelidade_selos' => 0,
                        'creditos' => 0,
                    ]);
                    // A observação da planilha vira uma nota da equipe, em nome de quem importou.
                    if ($c['observacoes']) {
                        ClienteNota::create([
                            'cliente_id' => $cliente->id,
                            'user_id' => $autor?->id,
                            'autor_nome' => mb_substr((string) ($autor?->name ?: 'Equipe'), 0, 120),
                            'texto' => mb_substr($c['observacoes'], 0, ClienteNota::LIMITE),
                            'privada' => false,
                        ]);
                    }
                }
            });
            TenantAudit::log('clients_imported', 'cliente', null, ['criados' => count($novos), 'ignorados' => count($ignorados)]);
        }

        return response()->json([
            'simulado' => $simular,
            'criados' => count($novos),
            'ignorados' => $ignorados,
            'limite' => $uso['limit'],
        ]);
    }
}
