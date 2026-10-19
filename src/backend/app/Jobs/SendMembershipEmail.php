<?php

namespace App\Jobs;

use App\Mail\MembershipPlanChangedMail;
use App\Mail\MembershipWelcomeMail;
use App\Models\Assinatura;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBenefitVersions;
use App\Support\TenantUrlGenerator;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;

/**
 * E-mails da assinatura do cliente (boas-vindas e troca de plano). Roda na fila
 * para que falha de e-mail nunca afete a contratação — que já foi cobrada. Como
 * o worker não tem Request/subdomínio, o contexto do tenant é restabelecido aqui.
 */
class SendMembershipEmail implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public const BOAS_VINDAS = 'boas_vindas';

    public const TROCA_PLANO = 'troca_plano';

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [30, 120];

    public function __construct(
        public string $tenantId,
        public string $assinaturaId,
        public string $tipo,
        public ?string $planoAnteriorNome = null,
    ) {}

    public function handle(): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($tenant) {
            $assinatura = Assinatura::with(['cliente', 'plano.itens'])->find($this->assinaturaId);
            $email = $assinatura?->cliente?->email;
            if ($assinatura === null || blank($email)) {
                return; // sem destinatário: nada a enviar
            }

            $dados = $this->dados($tenant, $assinatura);
            $mail = $this->tipo === self::TROCA_PLANO
                ? new MembershipPlanChangedMail($dados + ['planoAnterior' => (string) $this->planoAnteriorNome])
                : new MembershipWelcomeMail($dados);

            Mail::to($email)->send($mail);
        });
    }

    /**
     * Resumo da assinatura já formatado para o e-mail (sem dados de cartão).
     *
     * @return array<string, mixed>
     */
    private function dados(Tenant $tenant, Assinatura $assinatura): array
    {
        $plano = $assinatura->plano;
        $ciclo = (string) ($assinatura->billing_cycle ?: $plano?->ciclo ?: 'mensal');
        $valor = (float) ($assinatura->contracted_price ?? $plano?->preco_mensal ?? 0);
        $proxima = $assinatura->next_due_date ?? ($assinatura->proxima_cobranca ? Carbon::parse($assinatura->proxima_cobranca) : null);

        return [
            'nome' => (string) $assinatura->cliente->nome,
            'barbearia' => (string) $tenant->nome,
            'plano' => (string) $plano?->nome,
            'valor' => 'R$ '.number_format($valor, 2, ',', '.'),
            'periodicidade' => match ($ciclo) {
                'trimestral' => 'a cada 3 meses',
                'anual' => 'por ano',
                default => 'por mês',
            },
            'proximaCobranca' => $proxima?->format('d/m/Y'),
            'itens' => app(MembershipBenefitVersions::class)->items($assinatura)->map(fn ($item) => $item->quantidade === null
                ? "{$item->servico_nome} ilimitado"
                : "{$item->quantidade}× {$item->servico_nome}"
            )->values()->all(),
            'extras' => $plano?->beneficios_extras,
            'url' => app(TenantUrlGenerator::class)->frontend($tenant, '/conta/assinaturas'),
        ];
    }
}
