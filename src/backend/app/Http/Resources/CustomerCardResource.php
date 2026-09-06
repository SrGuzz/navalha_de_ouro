<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\CustomerCard */
class CustomerCardResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'brand' => $this->brand ?: 'Cartão',
            'lastFour' => $this->last_four,
            'expiryMonth' => $this->expiry_month,
            'expiryYear' => $this->expiry_year,
            'holderName' => $this->holder_name,
            'isDefault' => $this->is_default,
        ];
    }
}
