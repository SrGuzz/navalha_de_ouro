<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\CustomerCardResource;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipManager;
use App\Support\Payments\PaymentNotConfiguredException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class CustomerCardController extends Controller
{
    public function index(Request $request)
    {
        $cliente = $this->cliente($request);

        return CustomerCardResource::collection(
            CustomerCard::where('cliente_id', $cliente->id)->orderByDesc('is_default')->latest()->get()
        );
    }

    public function store(Request $request)
    {
        $cliente = $this->cliente($request);
        $payload = $this->cardPayload($request, $cliente);

        try {
            $card = MembershipManager::for(app(CurrentTenant::class)->getOrFail())
                ->addCard($cliente, $payload, $request->ip());
        } catch (MembershipBillingException $e) {
            throw ValidationException::withMessages(['card' => $e->getMessage()]);
        } catch (PaymentNotConfiguredException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        return (new CustomerCardResource($card))->response()->setStatusCode(201);
    }

    public function makeDefault(Request $request, CustomerCard $card)
    {
        $cliente = $this->cliente($request);
        abort_unless($card->cliente_id === $cliente->id, 404);
        try {
            return new CustomerCardResource(
                MembershipManager::for(app(CurrentTenant::class)->getOrFail())->makeDefault($cliente, $card)
            );
        } catch (MembershipBillingException $e) {
            throw ValidationException::withMessages(['card' => $e->getMessage()]);
        }
    }

    public function destroy(Request $request, CustomerCard $card)
    {
        $cliente = $this->cliente($request);
        abort_unless($card->cliente_id === $cliente->id, 404);
        try {
            MembershipManager::for(app(CurrentTenant::class)->getOrFail())->removeCard($cliente, $card);
        } catch (MembershipBillingException $e) {
            throw ValidationException::withMessages(['card' => $e->getMessage()]);
        }

        return response()->noContent();
    }

    /** @return array{card: array<string, string>, holder: array<string, string|null>} */
    public function cardPayload(Request $request, Cliente $cliente): array
    {
        if (! filled($cliente->cpf) || ! filled($cliente->email) || ! filled($cliente->telefone)) {
            throw ValidationException::withMessages([
                'profile' => 'Complete CPF, e-mail e telefone no perfil antes de cadastrar um cartão.',
            ]);
        }

        $request->merge([
            'number' => preg_replace('/\D/', '', (string) $request->input('number')),
            'postalCode' => preg_replace('/\D/', '', (string) $request->input('postalCode')),
        ]);
        $data = $request->validate([
            'number' => ['required', 'digits_between:13,19', function ($attribute, $value, $fail) {
                $officialSandboxCard = config('payments.asaas.environment') === 'sandbox'
                    && (string) $value === '4444444444444444';
                if (! $officialSandboxCard && ! $this->luhn((string) $value)) {
                    $fail('Número do cartão inválido.');
                }
            }],
            'holderName' => ['required', 'string', 'min:3', 'max:120'],
            'expiryMonth' => ['required', 'integer', 'between:1,12'],
            'expiryYear' => ['required', 'integer', 'min:'.now()->year, 'max:'.(now()->year + 25)],
            'ccv' => ['required', 'digits_between:3,4'],
            'postalCode' => ['required', 'digits:8'],
            'addressNumber' => ['required', 'string', 'max:20'],
            'addressComplement' => ['nullable', 'string', 'max:80'],
        ]);

        if ((int) $data['expiryYear'] === now()->year && (int) $data['expiryMonth'] < now()->month) {
            throw ValidationException::withMessages(['expiryMonth' => 'O cartão está vencido.']);
        }

        return [
            'card' => [
                'holderName' => strtoupper($data['holderName']),
                'number' => $data['number'],
                'expiryMonth' => str_pad((string) $data['expiryMonth'], 2, '0', STR_PAD_LEFT),
                'expiryYear' => (string) $data['expiryYear'],
                'ccv' => $data['ccv'],
            ],
            'holder' => [
                'name' => $cliente->nome,
                'email' => $cliente->email,
                'cpfCnpj' => $cliente->cpf,
                'postalCode' => $data['postalCode'],
                'addressNumber' => $data['addressNumber'],
                'addressComplement' => $data['addressComplement'] ?? null,
                'mobilePhone' => preg_replace('/\D/', '', (string) $cliente->telefone),
            ],
        ];
    }

    private function cliente(Request $request): Cliente
    {
        $actor = $request->user();
        abort_unless($actor instanceof Cliente, 403, 'Apenas clientes podem gerenciar cartões.');

        return $actor;
    }

    private function luhn(string $number): bool
    {
        $sum = 0;
        $parity = strlen($number) % 2;
        foreach (str_split($number) as $index => $digit) {
            $value = (int) $digit;
            if ($index % 2 === $parity && ($value *= 2) > 9) {
                $value -= 9;
            }
            $sum += $value;
        }

        return $sum % 10 === 0;
    }
}
