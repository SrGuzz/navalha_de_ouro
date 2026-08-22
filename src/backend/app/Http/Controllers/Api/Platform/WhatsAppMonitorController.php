<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppMessage;
use App\Support\SaasBilling\PlanFeatureManager;
use Illuminate\Http\Request;

/**
 * Monitoramento administrativo de WhatsApp. Agregações em massa (sem N+1) e
 * bypass explícito do TenantScope. NUNCA expõe access_token/app_secret/credenciais.
 */
class WhatsAppMonitorController extends Controller
{
    public function overview(Request $request)
    {
        $perPage = min((int) $request->integer('perPage', 20), 100);
        $inicioMes = now()->startOfMonth();

        $page = Tenant::query()->where('is_system', false)->orderBy('nome')->paginate($perPage);
        $ids = collect($page->items())->pluck('id');

        // 2 queries agregadas para toda a página (evita N+1).
        $stats = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->selectRaw('tenant_id')
            ->selectRaw('count(*) as total')
            ->selectRaw("sum(case when status = 'failed' then 1 else 0 end) as falhas")
            ->selectRaw('max(created_at) as ultima')
            ->whereIn('tenant_id', $ids)
            ->where('direction', 'outbound')
            ->where('created_at', '>=', $inicioMes)
            ->groupBy('tenant_id')
            ->get()->keyBy('tenant_id');

        $comConta = WhatsAppAccount::withoutGlobalScope(TenantScope::class)
            ->whereIn('tenant_id', $ids)->where('status', 'active')
            ->pluck('tenant_id')->flip();

        $page->setCollection($page->getCollection()->map(function (Tenant $t) use ($stats, $comConta) {
            $s = $stats->get($t->id);

            return [
                'id' => $t->id,
                'nome' => $t->nome,
                'whatsappMode' => $t->whatsapp_mode->value,
                'mensagensNoMes' => (int) ($s->total ?? 0),
                'limite' => PlanFeatureManager::for($t)->limit('max_whatsapp_messages'),
                'falhas' => (int) ($s->falhas ?? 0),
                'ultimaMensagem' => $s->ultima ?? null,
                'contaPropriaConectada' => $comConta->has($t->id),
            ];
        }));

        return response()->json($page);
    }

    public function messages(Request $request)
    {
        $perPage = min((int) $request->integer('perPage', 30), 100);

        $page = WhatsAppMessage::withoutGlobalScope(TenantScope::class) // bypass explícito
            ->when($request->filled('tenantId'), fn ($q) => $q->where('tenant_id', $request->string('tenantId')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('template'), fn ($q) => $q->where('template_name', $request->string('template')))
            ->when($request->filled('provider'), fn ($q) => $q->where('provider', $request->string('provider')))
            ->when($request->filled('direction'), fn ($q) => $q->where('direction', $request->string('direction')))
            ->orderByDesc('created_at')
            ->paginate($perPage)
            ->through(fn (WhatsAppMessage $m) => [
                'id' => $m->id,
                'tenantId' => $m->tenant_id,
                'direction' => $m->direction,
                'template' => $m->template_name,
                'messageType' => $m->message_type,
                'provider' => $m->provider,
                'accountType' => $m->account_type,
                'recipient' => $m->recipient,
                'status' => $m->status->value,
                'criadoEm' => $m->created_at?->toIso8601String(),
                // Sem access_token/segredos: WhatsAppMessage não os contém.
            ]);

        return response()->json($page);
    }
}
