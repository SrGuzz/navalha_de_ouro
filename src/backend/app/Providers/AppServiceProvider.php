<?php

namespace App\Providers;

use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // O SPA consome arrays crus (ex.: apiGet<Barbeiro[]>('/api/barbeiros')),
        // então removemos o envelope { "data": ... } padrão das API Resources.
        JsonResource::withoutWrapping();
    }
}
