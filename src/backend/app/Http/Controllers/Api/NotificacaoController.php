<?php

namespace App\Http\Controllers\Api;

use App\Enums\WhatsAppMode;
use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Produto;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\AcessoDoBarbeiro;
use App\Support\Tenant\TenantReadinessService;
use Illuminate\Http\Request;

/**
 * Notificações do painel, derivadas dos dados vivos do tenant (não há tabela
 * própria). Escopadas pelo tenant atual (global scope) e filtradas por perfil:
 * gestão (dono/gerente) vê estoque e inadimplência; barbeiro vê só a própria
 * agenda. Cada item traz um `id` estável para o front controlar "lida" (local).
 */
class NotificacaoController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        $ehGestao = $user->hasAnyRole(['dono', 'gerente']);
        $notes = [];

        // 1) Agendamentos recentes (48h) com cliente. Barbeiro vê só a sua agenda.
        $query = Agendamento::whereNotNull('cliente_id')
            ->where('created_at', '>=', now()->subDays(2))
            ->whereIn('status', ['agendado', 'aguardando_pagamento', 'confirmado']);

        $query = app(AcessoDoBarbeiro::class)->agendamentos($query, $user);

        foreach ($query->latest('created_at')->limit(12)->get() as $a) {
            $aguardando = $a->status === 'aguardando_pagamento';
            $hora = sprintf('%02d:%02d', intdiv((int) $a->inicio_min, 60), (int) $a->inicio_min % 60);

            $notes[] = [
                'id' => 'agendamento:'.$a->id,
                'tipo' => 'agendamento',
                'nivel' => $aguardando ? 'alerta' : 'sucesso',
                'texto' => ($aguardando ? 'Aguardando pagamento — ' : 'Novo agendamento — ')
                    .$a->cliente_nome.', '.$a->data->format('d/m').' às '.$hora,
                'quando' => $a->created_at?->toIso8601String(),
                'link' => '/admin/agenda',
            ];
        }

        // 2) Estoque abaixo do mínimo (gestão).
        if ($ehGestao) {
            $baixos = Produto::whereColumn('quantidade', '<', 'minimo')->count();
            if ($baixos > 0) {
                $notes[] = [
                    'id' => 'estoque-baixo',
                    'tipo' => 'estoque',
                    'nivel' => 'alerta',
                    'texto' => $baixos.($baixos === 1 ? ' item abaixo do mínimo' : ' itens abaixo do mínimo').' no estoque',
                    'quando' => null,
                    'link' => '/admin/estoque',
                ];
            }
        }

        // 3) Assinaturas inadimplentes (gestão).
        if ($ehGestao) {
            foreach (Assinatura::with(['cliente', 'plano'])->where('status', 'inadimplente')->latest('updated_at')->limit(8)->get() as $s) {
                $notes[] = [
                    'id' => 'assinatura:'.$s->id,
                    'tipo' => 'assinatura',
                    'nivel' => 'perigo',
                    'texto' => 'Assinatura inadimplente — '.$s->cliente?->nome
                        .($s->plano ? ' ('.$s->plano->nome.')' : ''),
                    'quando' => $s->updated_at?->toIso8601String(),
                    'link' => '/admin/assinaturas',
                ];
            }
        }

        // 4) Limite mensal de WhatsApp do plano atingido (gestão, conta central).
        if ($ehGestao) {
            $tenant = app(CurrentTenant::class)->getOrFail();
            $uso = UsageLimitManager::for($tenant)->usage('whatsapp_messages');
            if ($tenant->whatsapp_mode !== WhatsAppMode::Tenant && $uso['limit'] !== null && $uso['used'] >= $uso['limit']) {
                $notes[] = [
                    'id' => 'whatsapp:limite',
                    'tipo' => 'whatsapp',
                    'nivel' => 'perigo',
                    'texto' => "Limite de WhatsApp do plano atingido ({$uso['used']}/{$uso['limit']}) — confirmações e lembretes não serão enviados até o próximo mês.",
                    'quando' => null,
                    'link' => '/admin/configuracoes',
                ];
            }
        }

        // 5) Boas-vindas ao dono nos primeiros 30 dias da conta. Barbearia ainda
        // sem serviço/profissional/horário → primeiros passos; pronta → divulgar.
        if ($user->hasRole('dono') && $user->created_at?->gt(now()->subDays(self::DIAS_BOAS_VINDAS))) {
            $tenant = app(CurrentTenant::class)->getOrFail();
            $pronta = TenantReadinessService::for($tenant)->isBookingReady();
            $notes[] = [
                'id' => 'boas-vindas:'.$user->id,
                'tipo' => 'boas_vindas',
                'nivel' => 'info',
                'texto' => 'Boas-vindas à AW Code! '.($pronta
                    ? "A {$tenant->nome} já recebe agendamentos online: compartilhe o link com seus clientes em Configurações › Divulgação."
                    : "Siga os primeiros passos para deixar a {$tenant->nome} pronta para receber agendamentos online."),
                'quando' => $user->created_at->toIso8601String(),
                'link' => $pronta ? '/admin/configuracoes?aba=divulgacao' : '/admin/primeiros-passos',
            ];
        }

        return response()->json($notes);
    }

    /** Por quantos dias a conta nova do dono vê a mensagem de boas-vindas. */
    private const DIAS_BOAS_VINDAS = 30;
}
