<?php

use App\Http\Controllers\Api\AgendamentoController;
use App\Http\Controllers\Api\AssinanteController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\AvaliacaoController;
use App\Http\Controllers\Api\BarbeariaController;
use App\Http\Controllers\Api\BarbeiroController;
use App\Http\Controllers\Api\ClienteAuthController;
use App\Http\Controllers\Api\ClienteController;
use App\Http\Controllers\Api\GoogleAuthController;
use App\Http\Controllers\Api\ComandaController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\PlanoController;
use App\Http\Controllers\Api\ProdutoController;
use App\Http\Controllers\Api\ServicoController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Rotas públicas (site do cliente + agendamento sem login)
|--------------------------------------------------------------------------
| Espelham o contrato consumido pelo SPA em src/frontend (ver src/mocks).
*/
Route::post('/auth/login', [AuthController::class, 'login']);

// Login e auto-cadastro da área do cliente (e-mail ou telefone + senha).
Route::post('/auth/cliente/login', [ClienteAuthController::class, 'login']);
Route::post('/auth/cliente/registrar', [ClienteAuthController::class, 'registrar']);

// Login com Google (OAuth). O redirect/callback são acessados pelo navegador.
Route::get('/auth/google/status', [GoogleAuthController::class, 'status']);
Route::get('/auth/google/redirect', [GoogleAuthController::class, 'redirect']);
Route::get('/auth/google/callback', [GoogleAuthController::class, 'callback']);

// Dados e expediente da unidade — o site e o wizard precisam saber quais dias
// a barbearia abre antes de oferecer horários.
Route::get('/barbearia', [BarbeariaController::class, 'show']);

Route::get('/barbeiros', [BarbeiroController::class, 'index']);
Route::get('/servicos', [ServicoController::class, 'index']);
Route::get('/planos', [PlanoController::class, 'index']);

// Fluxo de agendamento público: consulta a agenda do dia e cria/atualiza reserva
Route::get('/agendamentos', [AgendamentoController::class, 'index']);
Route::post('/agendamentos', [AgendamentoController::class, 'store']);
Route::patch('/agendamentos/{agendamento}', [AgendamentoController::class, 'update']);
Route::delete('/agendamentos/{agendamento}', [AgendamentoController::class, 'destroy']);

// Conta do cliente (demo sem login): perfil, assinatura e avaliação
Route::get('/clientes/{cliente}', [ClienteController::class, 'show']);
Route::patch('/clientes/{cliente}', [ClienteController::class, 'update']);
Route::get('/assinantes', [AssinanteController::class, 'index']);
Route::get('/avaliacoes/destaques', [AvaliacaoController::class, 'destaques']);
Route::get('/avaliacoes', [AvaliacaoController::class, 'index']);
Route::post('/avaliacoes', [AvaliacaoController::class, 'store']);

/*
|--------------------------------------------------------------------------
| Rotas autenticadas (painel administrativo — Sanctum)
|--------------------------------------------------------------------------
| No demo o SPA opera sem login real; para produção basta o SPA anexar o
| token Bearer e estas rotas ficam protegidas por perfil (RBAC).
*/
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    // Conta autenticada do cliente (token emitido no login do cliente).
    Route::get('/auth/cliente/me', [ClienteAuthController::class, 'me']);
    Route::patch('/auth/cliente/me', [ClienteAuthController::class, 'atualizarPerfil']);
    Route::post('/auth/cliente/logout', [ClienteAuthController::class, 'logout']);
});

/*
| Operação do painel — deixadas abertas nesta demonstração para o SPA
| consumir sem fluxo de login; troque para o grupo `auth:sanctum` acima
| (com middleware `role:...`) ao ligar a autenticação real.
*/
Route::patch('/barbearia', [BarbeariaController::class, 'update']);

Route::get('/dashboard', [DashboardController::class, 'index']);
Route::get('/clientes', [ClienteController::class, 'index']);
Route::post('/clientes', [ClienteController::class, 'store']);

Route::post('/servicos', [ServicoController::class, 'store']);
Route::patch('/servicos/{servico}', [ServicoController::class, 'update']);

// Equipe. O GET fica nas rotas públicas acima (site e agenda consomem a lista
// de ativos); a escrita é operação de painel.
Route::post('/barbeiros', [BarbeiroController::class, 'store']);
Route::patch('/barbeiros/{barbeiro}', [BarbeiroController::class, 'update']);

Route::post('/planos', [PlanoController::class, 'store']);
Route::patch('/planos/{plano}', [PlanoController::class, 'update']);

Route::patch('/assinantes/{assinante}', [AssinanteController::class, 'update']);

Route::get('/produtos', [ProdutoController::class, 'index']);
Route::patch('/produtos/{produto}', [ProdutoController::class, 'update']);

// Usuários e permissões (Configurações). Em produção, restringir ao perfil
// `dono` — é a tela que concede acesso ao painel.
Route::get('/usuarios', [UserController::class, 'index']);
Route::post('/usuarios', [UserController::class, 'store']);
Route::patch('/usuarios/{user}', [UserController::class, 'update']);

Route::get('/comandas', [ComandaController::class, 'index']);
Route::patch('/comandas/{comanda}', [ComandaController::class, 'update']);
