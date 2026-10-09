<?php

namespace App\Http\Controllers\Api\Onboarding;

use App\Enums\TenantStatus;
use App\Http\Controllers\Controller;
use App\Mail\LembreteAcessoMail;
use App\Models\Tenant;
use App\Models\User;
use App\Support\Platform\SubdomainValidator;
use App\Support\TenantUrlGenerator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;

/**
 * "Entrar no painel da barbearia" a partir do site da AW Code. O login do dono
 * fica no endereço da barbearia (<sub>.<domínio>/admin/login), que é onde
 * também está o "Esqueci minha senha"; o login da plataforma é só da equipe
 * AW Code. Aqui o dono informa o endereço (ou pede o lembrete por e-mail).
 */
class AcessoBarbeariaController extends Controller
{
    public function __construct(private readonly TenantUrlGenerator $urls) {}

    /** Endereço da barbearia → link do login do painel (só barbearias ativas). */
    public function buscar(string $subdomain)
    {
        $tenant = Tenant::where('subdomain', SubdomainValidator::normalize($subdomain))
            ->where('status', TenantStatus::Active->value)->first();

        if (! $tenant) {
            return response()->json(['message' => 'Não encontramos uma barbearia com esse endereço.'], 404);
        }

        return response()->json([
            'nome' => $tenant->nome,
            'loginUrl' => $this->urls->frontend($tenant, '/admin/login'),
        ]);
    }

    /**
     * Envia ao e-mail os links de login de todas as barbearias em que ele tem
     * acesso. A resposta é sempre a mesma: não revela se o e-mail existe.
     */
    public function lembrar(Request $request)
    {
        $email = mb_strtolower(trim($request->validate(['email' => ['required', 'email', 'max:120']])['email']));

        $barbearias = User::withoutGlobalScopes()
            ->whereNotNull('tenant_id')
            ->whereRaw('LOWER(email) = ?', [$email])
            ->pluck('tenant_id')
            ->unique()
            ->map(fn (string $id) => Tenant::where('id', $id)->where('status', TenantStatus::Active->value)->first())
            ->filter()
            ->map(fn (Tenant $t) => ['nome' => (string) $t->nome, 'loginUrl' => $this->urls->frontend($t, '/admin/login')])
            ->values()
            ->all();

        if ($barbearias) {
            Mail::to($email)->send(new LembreteAcessoMail($barbearias));
        }

        return response()->json([
            'message' => 'Se esse e-mail tiver acesso a alguma barbearia, enviamos o link do painel para ele.',
        ]);
    }
}
