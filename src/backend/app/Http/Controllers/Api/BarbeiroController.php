<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\BarbeiroResource;
use App\Models\Barbeiro;

class BarbeiroController extends Controller
{
    public function index()
    {
        return BarbeiroResource::collection(
            Barbeiro::where('ativo', true)->orderBy('nome')->get()
        );
    }
}
