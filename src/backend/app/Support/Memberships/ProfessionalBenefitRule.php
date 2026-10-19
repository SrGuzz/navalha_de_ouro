<?php

namespace App\Support\Memberships;

use App\Models\Barbeiro;
use App\Models\PlanoServico;
use App\Support\Tenant\AvailabilityService;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class ProfessionalBenefitRule
{
    public static function any(): array
    {
        return ['mode' => 'any', 'barberIds' => [], 'groups' => []];
    }

    public function validate(mixed $input, ?int $total, string $field): array
    {
        if ($input === null) {
            return self::any();
        }
        $validator = Validator::make(['rule' => $input], [
            'rule' => ['required', 'array:mode,barberIds,groups'],
            'rule.mode' => ['required', 'in:any,selected,flexible,separate'],
            'rule.barberIds' => ['sometimes', 'array', 'list', 'max:100'],
            'rule.barberIds.*' => ['required', 'string', 'distinct'],
            'rule.groups' => ['sometimes', 'array', 'list', 'max:100'],
            'rule.groups.*' => ['array:id,barberIds,limit'],
            'rule.groups.*.id' => ['sometimes', 'string', 'max:64', 'distinct'],
            'rule.groups.*.barberIds' => ['required', 'array', 'list', 'min:1', 'max:100'],
            'rule.groups.*.barberIds.*' => ['required', 'string'],
            'rule.groups.*.limit' => ['required', 'integer', 'min:1', 'max:99'],
        ]);
        if ($validator->fails()) {
            throw ValidationException::withMessages([$field => 'Configure uma modalidade válida, profissionais e cotas inteiras de 1 a 99.']);
        }
        $mode = $input['mode'];
        $ids = $input['barberIds'] ?? [];
        $groups = $input['groups'] ?? [];
        $fail = fn ($message) => throw ValidationException::withMessages([$field => $message]);
        if (($mode === 'any' && ($ids !== [] || $groups !== []))
            || ($mode === 'selected' && ($ids === [] || $groups !== []))
            || (in_array($mode, ['flexible', 'separate'], true) && ($groups === [] || $ids !== [] || $total === null))) {
            $fail('Selecione profissionais ou grupos conforme a modalidade. Cotas exigem quantidade total finita.');
        }
        $all = $ids;
        foreach ($groups as $i => &$group) {
            $group['id'] ??= 'g'.($i + 1);
            $group['limit'] = (int) $group['limit'];
            $all = array_merge($all, $group['barberIds']);
            if ($group['limit'] > $total) {
                $fail('A cota de um grupo não pode superar a quantidade total.');
            }
        }
        unset($group);
        if (count($all) !== count(array_unique($all)) || count(array_column($groups, 'id')) !== count(array_unique(array_column($groups, 'id')))) {
            $fail('Um profissional não pode aparecer em mais de um grupo; os grupos devem ter identificadores únicos.');
        }
        if ($mode === 'separate' && array_sum(array_column($groups, 'limit')) !== $total) {
            $fail('A soma das cotas separadas deve ser igual à quantidade total.');
        }
        if (Barbeiro::whereIn('id', $all)->where('ativo', true)->count() !== count($all)) {
            $fail('Escolha somente profissionais ativos desta barbearia.');
        }

        return ['mode' => $mode, 'barberIds' => array_values($ids), 'groups' => array_values($groups)];
    }

    /** Usage collections contain origin and network rows; group counts never compare foreign barber IDs. */
    public function balance(PlanoServico $item, Collection $uses, array $total, string $tenantId, ?string $barberId, ?string $date, ?int $start, ?int $duration, ?string $ignore): array
    {
        $rule = $item->professional_rule ?? self::any();
        $professionals = Barbeiro::orderBy('id')->get()->map(function (Barbeiro $barber) use ($rule, $uses, $total, $tenantId, $date, $start, $duration, $ignore) {
            $group = collect($rule['groups'])->first(fn ($g) => in_array($barber->id, $g['barberIds'], true));
            $eligible = (bool) $barber->ativo && match ($rule['mode']) {
                'selected' => in_array($barber->id, $rule['barberIds'], true),
                'separate' => $group !== null,
                default => true,
            };
            $used = $group ? $uses->filter(fn ($a) => $a->tenant_id === $tenantId && in_array($a->barbeiro_id, $group['barberIds'], true))->count() : $total['used'];
            $limit = $group['limit'] ?? $total['limit'];
            $remaining = $limit === null ? null : max(0, $limit - $used);
            if ($total['remaining'] !== null) {
                $remaining = $remaining === null ? $total['remaining'] : min($remaining, $total['remaining']);
            }
            $canUse = $eligible && $total['canUse'] && ($remaining === null || $remaining > 0);
            $message = ! $eligible ? 'Este profissional não está incluído no benefício do plano.' : (! $canUse ? 'Não há saldo do plano disponível para este profissional neste ciclo.' : null);
            if ($canUse && $date !== null && $start !== null && $duration !== null) {
                $available = collect(app(AvailabilityService::class)->slots($barber->id, $date, $duration, $ignore))->contains('inicioMin', $start);
                if (! $available) {
                    $canUse = false;
                    $message = 'Este profissional não está disponível no horário escolhido.';
                }
            }

            return ['barberId' => $barber->id, 'barberName' => $barber->nome, 'eligible' => $eligible, 'canUse' => $canUse, 'groupId' => $group['id'] ?? null, 'limit' => $limit, 'used' => $used, 'remaining' => $remaining, 'message' => $message];
        });
        $selected = $barberId ? $professionals->firstWhere('barberId', $barberId) : null;
        $canUse = $barberId ? ($selected['canUse'] ?? false) : $professionals->contains('canUse', true);
        $message = $canUse ? null : ($total['message'] ?? $selected['message'] ?? 'Nenhum profissional elegível com saldo está disponível para este benefício.');

        return ['professionalRule' => $rule, 'eligibleBarberIds' => $professionals->where('eligible', true)->pluck('barberId')->values()->all(), 'professionals' => $professionals->values()->all(), 'selectedBarberId' => $barberId, 'professionalMessage' => $message, 'canUse' => $canUse, 'message' => $message ?? $total['message'], '_benefitVersionId' => $item->benefit_version_id, '_benefitGroupId' => $selected['groupId'] ?? null];
    }
}
