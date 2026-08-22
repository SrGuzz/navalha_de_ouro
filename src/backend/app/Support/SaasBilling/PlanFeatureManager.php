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
        $sub = $this->tenant->currentSaasSubscription();
        $planId = $sub?->saas_plan_id ?? $this->tenant->saas_plan_id;

        return $planId ? SaasPlan::find($planId) : null;
    }
}
