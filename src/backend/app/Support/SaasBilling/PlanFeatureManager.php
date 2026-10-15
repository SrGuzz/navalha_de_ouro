<?php

namespace App\Support\SaasBilling;

use App\Models\SaasPlan;
use App\Models\Tenant;

/**
 * Camada central de FEATURES e LIMITES do plano — evita `if ($plan->nome==='PRO')`
 * espalhado. Resolve o plano vigente a partir da assinatura (ou do vínculo
 * tenant→plano como fallback).
 *
 *   PlanFeatureManager::for($tenant)->allows('custom_whatsapp');
 *   PlanFeatureManager::for($tenant)->limit('max_barbers');
 */
class PlanFeatureManager
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    public function allows(string $feature): bool
    {
        return (bool) $this->plan()?->allowsFeature($feature);
    }

    /** Limite (null = ilimitado ou sem plano). */
    public function limit(string $chave): ?int
    {
        return $this->plan()?->limit($chave);
    }

    public function plan(): ?SaasPlan
    {
        // Filial coberta usa o plano da matriz; sem a assinatura dela, nenhum
        // (não cai no plano antigo gravado na filial).
        $sub = $this->tenant->assinaturaQueCobre();
        $planId = $sub?->saas_plan_id ?? ($this->tenant->coberta() ? null : $this->tenant->saas_plan_id);
        // Rebaixamento agendado vale a partir da data, mesmo antes do ciclo de
        // vida gravar a troca (o fim do período pago é exato).
        if ($sub?->pending_saas_plan_id && $sub->pending_plan_effective_at?->isFuture() === false) {
            $planId = $sub->pending_saas_plan_id;
        }

        return $planId ? SaasPlan::find($planId) : null;
    }

    /** Plano de um rebaixamento agendado que ainda não chegou à data. */
    public function scheduledPlan(): ?SaasPlan
    {
        $sub = $this->tenant->assinaturaQueCobre();

        return $sub?->trocaAgendada() ? SaasPlan::find($sub->pending_saas_plan_id) : null;
    }
}
