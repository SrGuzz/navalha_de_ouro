<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\PlatformAuditLog;
use Illuminate\Http\Request;

/** Trilha de auditoria administrativa (somente leitura). */
class PlatformAuditController extends Controller
{
    public function index(Request $request)
    {
        $perPage = min((int) $request->integer('perPage', 30), 100);

        $page = PlatformAuditLog::query()
            ->when($request->filled('action'), fn ($q) => $q->where('action', $request->string('action')))
            ->when($request->filled('targetId'), fn ($q) => $q->where('target_id', $request->string('targetId')))
            ->orderByDesc('created_at')
            ->paginate($perPage)
            ->through(fn (PlatformAuditLog $l) => [
                'id' => $l->id,
                'actorUserId' => $l->actor_user_id,
                'action' => $l->action,
                'targetType' => $l->target_type,
                'targetId' => $l->target_id,
                'metadata' => $l->metadata,
                'criadoEm' => $l->created_at?->toIso8601String(),
            ]);

        return response()->json($page);
    }
}
