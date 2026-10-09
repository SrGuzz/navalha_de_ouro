<?php

namespace App\Jobs;

use App\Mail\VagaListaEsperaMail;
use App\Models\Agendamento;
use App\Models\ListaEspera;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Tenant\AvailabilityService;
use App\Support\TenantUrlGenerator;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Um horário do profissional foi liberado (cancelamento, remarcação ou
 * exclusão): avisa por e-mail quem está na lista de espera daquele dia e cabe
 * em algum horário livre agora. Não reserva: o primeiro a agendar leva.
 *
 * Cada pedido é avisado no máximo uma vez por hora, para uma sequência de
 * cancelamentos não virar uma sequência de e-mails.
 */
class NotifyWaitlist implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [30, 120];

    private const DURACAO_PADRAO = 30;

    public function __construct(
        public string $tenantId,
        public string $barbeiroId,
        public string $data,
    ) {}

    public function handle(AvailabilityService $availability): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $availability) {
            $hoje = Carbon::now($tenant->timezone ?: config('tenant.timezone'))->toDateString();
            if ($this->data < $hoje) {
                return;
            }

            $pedidos = ListaEspera::with(['cliente', 'servico'])
                ->whereDate('data', $this->data)
                ->whereIn('status', ListaEspera::ATIVOS)
                ->where(fn ($q) => $q->whereNull('barbeiro_id')->orWhere('barbeiro_id', $this->barbeiroId))
                ->where(fn ($q) => $q->whereNull('avisado_em')->orWhere('avisado_em', '<', now()->subHour()))
                ->orderBy('created_at')
                ->get();

            foreach ($pedidos as $pedido) {
                $cliente = $pedido->cliente;
                if ($cliente === null) {
                    continue;
                }
                // Já agendou algo nesse dia: o pedido foi atendido.
                $jaAgendou = Agendamento::where('cliente_id', $cliente->id)->whereDate('data', $this->data)
                    ->whereNotIn('status', ['cancelado', 'noshow'])->exists();
                if ($jaAgendou) {
                    $pedido->update(['status' => 'atendido']);

                    continue;
                }

                $duracao = (int) ($pedido->servico?->duracao_min ?: self::DURACAO_PADRAO);
                $horarios = collect($availability->slots($this->barbeiroId, $this->data, $duracao))
                    ->filter(fn ($slot) => $pedido->aceitaInicio((int) $slot['inicioMin']))
                    ->pluck('hora')->values();
                if ($horarios->isEmpty() || blank($cliente->email)) {
                    continue;
                }

                try {
                    Mail::to($cliente->email)->send(new VagaListaEsperaMail([
                        'nome' => (string) $cliente->nome,
                        'barbearia' => (string) $tenant->nome,
                        'data' => Carbon::parse($this->data)->locale('pt_BR')->translatedFormat('l, d/m'),
                        'horarios' => $horarios->take(6)->all(),
                        'servico' => $pedido->servico?->nome,
                        'url' => app(TenantUrlGenerator::class)->frontend($tenant, '/agendar'),
                    ]));
                } catch (Throwable $e) {
                    // Um destinatário com problema não impede os demais avisos.
                    Log::warning('Aviso da lista de espera não enviado.', ['tenant' => $tenant->id, 'pedido' => $pedido->id, 'erro' => class_basename($e)]);

                    continue;
                }

                $pedido->update(['status' => 'avisado', 'avisado_em' => now()]);
            }
        });
    }
}
