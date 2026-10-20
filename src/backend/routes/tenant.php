<?php

use App\Http\Controllers\Api\AgendamentoController;
use App\Http\Controllers\Api\AssinanteController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\AuthRedeController;
use App\Http\Controllers\Api\AvaliacaoController;
use App\Http\Controllers\Api\BarbeariaController;
use App\Http\Controllers\Api\BarbeiroController;
use App\Http\Controllers\Api\BillingController;
use App\Http\Controllers\Api\BuscaController;
use App\Http\Controllers\Api\CaixaController;
use App\Http\Controllers\Api\CepController;
use App\Http\Controllers\Api\ClienteAuthController;
use App\Http\Controllers\Api\ClienteController;
use App\Http\Controllers\Api\ClienteEmailVerificationController;
use App\Http\Controllers\Api\ClienteNotaController;
use App\Http\Controllers\Api\ComandaController;
use App\Http\Controllers\Api\ComissaoController;
use App\Http\Controllers\Api\CustomerCardController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DespesaController;
use App\Http\Controllers\Api\ExtratoClienteController;
use App\Http\Controllers\Api\FotoController;
use App\Http\Controllers\Api\GoogleAuthController;
use App\Http\Controllers\Api\ImportacaoClientesController;
use App\Http\Controllers\Api\ListaEsperaController;
use App\Http\Controllers\Api\MembershipBenefitController;
use App\Http\Controllers\Api\NotificacaoController;
use App\Http\Controllers\Api\PaymentController;
use App\Http\Controllers\Api\PhoneVerificationController;
use App\Http\Controllers\Api\PlanoController;
use App\Http\Controllers\Api\PlanoRedeController;
use App\Http\Controllers\Api\ProdutoController;
use App\Http\Controllers\Api\PushController;
use App\Http\Controllers\Api\RedeController;
use App\Http\Controllers\Api\RelatorioClientesController;
use App\Http\Controllers\Api\RelatorioController;
use App\Http\Controllers\Api\RelatorioPainelController;
use App\Http\Controllers\Api\ScheduleExceptionController;
use App\Http\Controllers\Api\ServicoController;
use App\Http\Controllers\Api\TemaSiteController;
use App\Http\Controllers\Api\TenantReadinessController;
use App\Http\Controllers\Api\TenantSettingsController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\VinculoRedeController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Rotas TENANT (subdomínio) — resolvidas pelo ResolveTenant (ver bootstrap).
|--------------------------------------------------------------------------
| Tudo aqui roda no contexto de um tenant (barbearia). Três camadas:
|   1) PÚBLICO      — vitrine e fluxo público de agendamento/pagamento.
|   2) AUTENTICADO  — cliente OU funcionário (endpoints "duais"; o controller
|                     autoriza por dono do recurso).
|   3) PAINEL       — só funcionário do tenant (tenant_staff); parte só do dono.
| Nada do painel fica aberto sem login.
*/

/*
| 1) PÚBLICO (sem login)
*/
// Autenticação do painel (equipe/dono) + recuperação de senha.
Route::post('/auth/rede/iniciar', [AuthRedeController::class, 'iniciar'])->middleware('throttle:login-rede-publico');
Route::post('/auth/rede/trocar', [AuthRedeController::class, 'trocar'])->middleware('throttle:login-rede-publico');
Route::post('/auth/rede/autorizar', [AuthRedeController::class, 'autorizar'])->middleware(['auth:sanctum', 'tenant_staff:dono,gerente', 'throttle:login-rede-autorizar']);
Route::post('/auth/rede/descartar', [AuthRedeController::class, 'descartar'])->middleware(['auth:sanctum', 'throttle:login-rede-descartar']);

Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/auth/password/forgot', [AuthController::class, 'forgotPassword'])->middleware('throttle:login');
Route::post('/auth/password/reset', [AuthController::class, 'resetPassword'])->middleware('throttle:login');

// Login e auto-cadastro da área do cliente (e-mail ou telefone + senha).
Route::post('/auth/cliente/login', [ClienteAuthController::class, 'login'])->middleware('throttle:login');
Route::post('/auth/cliente/google/vincular', [GoogleAuthController::class, 'vincularCliente'])->middleware('throttle:login');
Route::post('/auth/cliente/registrar', [ClienteAuthController::class, 'registrar'])->middleware('throttle:login');
// Confirmação do e-mail no cadastro (RFC + DNS + já cadastrado; código de 6 dígitos).
Route::post('/auth/cliente/email/check', [ClienteEmailVerificationController::class, 'check'])->middleware('throttle:20,1');
Route::post('/auth/cliente/email/send', [ClienteEmailVerificationController::class, 'send'])->middleware('throttle:6,1');
Route::post('/auth/cliente/email/verify', [ClienteEmailVerificationController::class, 'verify'])->middleware('throttle:15,1');
Route::post('/auth/cliente/password/forgot', [ClienteAuthController::class, 'forgotPassword'])->middleware('throttle:login');
Route::post('/auth/cliente/password/reset', [ClienteAuthController::class, 'resetPassword'])->middleware('throttle:login');

// Verificação de telefone por OTP (conta central da plataforma).
Route::get('/phone-verification/config', [PhoneVerificationController::class, 'config']);
Route::post('/phone-verification/diagnostic', [PhoneVerificationController::class, 'diagnostic'])->middleware('throttle:30,1');
Route::post('/phone-verification/send', [PhoneVerificationController::class, 'send'])->middleware('throttle:otp');
Route::post('/phone-verification/verify', [PhoneVerificationController::class, 'verify'])->middleware('throttle:otp');

// Google OAuth: status e início no contexto do tenant (callback é global).
Route::get('/auth/google/status', [GoogleAuthController::class, 'status']);
Route::get('/auth/google/redirect', [GoogleAuthController::class, 'redirect']);

// Vitrine da unidade (leitura, sem PII).
Route::get('/barbearia', [BarbeariaController::class, 'show']);
Route::get('/barbeiros', [BarbeiroController::class, 'index']);
Route::get('/servicos', [ServicoController::class, 'index']);
Route::get('/servicos/mais-usados', [ServicoController::class, 'maisUsados']);
Route::get('/planos', [PlanoController::class, 'index']);

// Horários disponíveis calculados no backend (fonte da verdade).
Route::get('/agendamentos/disponibilidade', [AgendamentoController::class, 'disponibilidade'])
    ->middleware('throttle:availability');

// PIX (cliente → barbearia): status só muda por webhook; show é polling.
Route::post('/agendamentos/{agendamento}/pagamentos', [PaymentController::class, 'store']);
// Métodos disponíveis (público) — ANTES de /pagamentos/{payment} para não virar um id.
Route::get('/pagamentos/metodos', [PaymentController::class, 'metodos']);
Route::get('/pagamentos/{payment}', [PaymentController::class, 'show']);

// Fotos: a do profissional é pública; a do cliente só com link assinado (a API entrega).
Route::get('/fotos/{foto}', [FotoController::class, 'show'])->middleware('throttle:240,1')->name('fotos.show');

// Notificações do app: chave pública para o navegador se inscrever.
Route::get('/push/chave', [PushController::class, 'chave'])->middleware('throttle:60,1');

// Avaliações: destaques públicos; lista e envio restritos ao cliente autenticado.
Route::get('/avaliacoes/destaques', [AvaliacaoController::class, 'destaques']);
Route::get('/avaliacoes', [AvaliacaoController::class, 'index'])->middleware('auth:sanctum');
Route::post('/avaliacoes', [AvaliacaoController::class, 'store'])->middleware('auth:sanctum');

/*
| 2) AUTENTICADO (Sanctum) — cliente OU funcionário
|    Endpoints "duais": o controller autoriza por dono do recurso (o cliente só
|    acessa o próprio; a equipe acessa qualquer um do tenant). Nunca abertos.
*/
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::patch('/auth/me/preferencias', [AuthController::class, 'atualizarPreferencias']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    // Foto do cliente: a equipe ou o próprio cliente.
    Route::post('/clientes/{cliente}/foto', [FotoController::class, 'salvarCliente'])->middleware('throttle:20,1');
    Route::delete('/clientes/{cliente}/foto', [FotoController::class, 'removerCliente'])->middleware('throttle:20,1');

    // Notificações do app (Web Push): o aparelho de quem está logado, equipe ou cliente.
    Route::post('/push/inscricoes', [PushController::class, 'inscrever'])->middleware('throttle:30,1');
    Route::post('/push/inscricoes/remover', [PushController::class, 'cancelar'])->middleware('throttle:30,1');

    Route::get('/auth/cliente/me', [ClienteAuthController::class, 'me']);
    Route::patch('/auth/cliente/me', [ClienteAuthController::class, 'atualizarPerfil']);
    Route::post('/auth/cliente/logout', [ClienteAuthController::class, 'logout']);

    // Agenda: cliente vê só os próprios / ocupação do dia sem PII; equipe vê tudo.
    Route::get('/agendamentos', [AgendamentoController::class, 'index']);
    Route::post('/agendamentos', [AgendamentoController::class, 'store'])->middleware('throttle:booking');
    Route::patch('/agendamentos/{agendamento}', [AgendamentoController::class, 'update']);

    // Ficha/conta do cliente: cliente só a própria; equipe qualquer uma.
    // Lista de espera: cliente vê/sai da própria; equipe vê e inclui qualquer cliente.
    Route::get('/lista-espera', [ListaEsperaController::class, 'index']);
    Route::post('/lista-espera', [ListaEsperaController::class, 'store'])->middleware('throttle:20,1');
    Route::delete('/lista-espera/{listaEspera}', [ListaEsperaController::class, 'destroy']);

    Route::get('/clientes/{cliente}', [ClienteController::class, 'show']);
    Route::patch('/clientes/{cliente}', [ClienteController::class, 'update']);

    // Assinatura: cliente vê só a própria; equipe vê todas.
    Route::get('/assinantes', [AssinanteController::class, 'index']);
    Route::get('/assinatura/beneficio', [MembershipBenefitController::class, 'show']);
    Route::post('/assinantes', [AssinanteController::class, 'store'])->middleware('throttle:10,1');
    Route::delete('/assinantes/{assinante}', [AssinanteController::class, 'destroy'])->middleware('throttle:10,1');
    Route::patch('/assinantes/{assinante}/cartao', [AssinanteController::class, 'changeCard'])->middleware('throttle:10,1');

    // Plano em outras unidades da rede (só Cliente; cada unidade tem o próprio login).
    // Na origem: onde vale, código de uso único e desfazer vínculo.
    Route::get('/assinatura/rede', [VinculoRedeController::class, 'origem'])->middleware('throttle:60,1');
    Route::post('/assinatura/rede/codigos', [VinculoRedeController::class, 'gerarCodigo'])->middleware('throttle:10,1');
    Route::delete('/assinatura/rede/vinculos/{unidade}', [VinculoRedeController::class, 'revogarNaOrigem'])->middleware('throttle:10,1');
    // Na filial: usar o código, ver o saldo e desfazer o vínculo.
    Route::get('/rede/vinculo', [VinculoRedeController::class, 'filial'])->middleware('throttle:60,1');
    Route::post('/rede/vinculo', [VinculoRedeController::class, 'resgatar'])->middleware('throttle:10,1');
    Route::delete('/rede/vinculo', [VinculoRedeController::class, 'revogarNaFilial'])->middleware('throttle:10,1');

    // Cartão (cliente → barbearia): à vista, com cartão da carteira; estorno automático ao cancelar.
    Route::post('/agendamentos/{agendamento}/pagamentos/cartao', [PaymentController::class, 'storeCard'])->middleware('throttle:10,1');

    // Extrato do cliente: todas as cobranças (serviços, assinatura, balcão, estornos).
    Route::get('/cliente/extrato', [ExtratoClienteController::class, 'index'])->middleware('throttle:60,1');

    Route::get('/cartoes', [CustomerCardController::class, 'index']);
    Route::post('/cartoes', [CustomerCardController::class, 'store'])->middleware('throttle:10,1');
    Route::patch('/cartoes/{card}/padrao', [CustomerCardController::class, 'makeDefault']);
    Route::delete('/cartoes/{card}', [CustomerCardController::class, 'destroy']);
});

/*
| 3a) PAINEL — AGENDA E CLIENTES: qualquer funcionário do tenant.
|     (RBAC por perfil espelha a matriz da sidebar; dono acessa tudo.)
*/
Route::middleware(['auth:sanctum', 'tenant_staff'])->group(function () {
    // Foto do profissional: dono e gerente, ou o próprio profissional.
    Route::post('/barbeiros/{barbeiro}/foto', [FotoController::class, 'salvarBarbeiro'])->middleware('throttle:20,1');
    Route::delete('/barbeiros/{barbeiro}/foto', [FotoController::class, 'removerBarbeiro'])->middleware('throttle:20,1');

    // Notas internas do cliente: várias, com autor; a privada só o autor vê.
    Route::get('/clientes/{cliente}/notas', [ClienteNotaController::class, 'index']);
    Route::post('/clientes/{cliente}/notas', [ClienteNotaController::class, 'store'])->middleware('throttle:60,1');
    Route::patch('/clientes/{cliente}/notas/{nota}', [ClienteNotaController::class, 'update'])->middleware('throttle:60,1');
    Route::delete('/clientes/{cliente}/notas/{nota}', [ClienteNotaController::class, 'destroy'])->middleware('throttle:60,1');
    Route::get('/clientes', [ClienteController::class, 'index']);
    Route::get('/clientes-limite', [ClienteController::class, 'limite']);
    Route::post('/clientes', [ClienteController::class, 'store']);

    // Exceções de agenda (folga/férias/feriado/bloqueio/ausência).
    Route::get('/schedule-exceptions', [ScheduleExceptionController::class, 'index']);
    Route::post('/schedule-exceptions', [ScheduleExceptionController::class, 'store']);
    Route::delete('/schedule-exceptions/{scheduleException}', [ScheduleExceptionController::class, 'destroy']);
    Route::patch('/lista-espera/{listaEspera}', [ListaEsperaController::class, 'update']);

    Route::get('/agendamentos/{agendamento}/reagendamentos', [AgendamentoController::class, 'rescheduleHistory']);

    // Notificações do painel (derivadas dos dados; filtradas por perfil dentro).
    Route::get('/notificacoes', [NotificacaoController::class, 'index']);

    // Busca do topo do painel: clientes, agendamentos e comandas (filtrados por perfil dentro).
    Route::get('/busca', [BuscaController::class, 'index'])->middleware('throttle:60,1');

    // Trocar de unidade: só lista as unidades ativas da mesma rede (cada uma tem o próprio login).
    Route::get('/rede/unidades', [RedeController::class, 'unidades'])->middleware('throttle:30,1');
    // Consolidado da rede: o menu pergunta se mostra (a resposta é conferida de novo a cada pedido).
    Route::get('/rede/consolidado/acesso', [RedeController::class, 'acessoConsolidado'])->middleware('throttle:60,1');
});

/*
| 3b) GESTÃO — DONO e GERENTE: dashboard, serviços, equipe, estoque, prontidão.
|     (barbeiro/recepção não gerenciam isso, conforme a matriz de perfis.)
*/
// Comissões: a gestão vê a equipe; o barbeiro vê só a própria.
Route::middleware(['auth:sanctum', 'tenant_staff:dono,gerente,barbeiro'])->get('/comissoes', [ComissaoController::class, 'index']);

Route::middleware(['auth:sanctum', 'tenant_staff:dono,gerente'])->group(function () {
    // Créditos do cliente: ajuste manual com motivo (auditado) e histórico.
    Route::post('/clientes/{cliente}/creditos', [ClienteController::class, 'ajustarCreditos'])->middleware('throttle:30,1');
    Route::get('/clientes/{cliente}/creditos', [ClienteController::class, 'historicoCreditos']);
    // Excluir agendamento é ação de gestão (a equipe e o cliente cancelam via PATCH).
    Route::delete('/agendamentos/{agendamento}', [AgendamentoController::class, 'destroy']);
    Route::get('/dashboard', [DashboardController::class, 'index']);
    Route::get('/relatorios', [RelatorioController::class, 'index']);
    // Relatórios › Clientes: uma aba por pedido; "já chamei" da lista Chame de volta.
    Route::get('/relatorios/clientes/{relatorio}', [RelatorioClientesController::class, 'show'])->middleware('throttle:60,1');
    Route::post('/relatorios/clientes/contatos', [RelatorioClientesController::class, 'registrarContato'])->middleware('throttle:60,1');
    Route::get('/relatorios/{grupo}/{relatorio}', [RelatorioPainelController::class, 'show'])
        ->whereIn('grupo', array_keys(RelatorioPainelController::GRUPOS))->middleware('throttle:60,1');
    Route::get('/tenant/readiness', [TenantReadinessController::class, 'index']);

    // Despesas da barbearia (entram no lucro de Relatórios › Faturamento › Lucro).
    Route::get('/despesas', [DespesaController::class, 'index']);
    Route::post('/despesas', [DespesaController::class, 'store']);
    Route::patch('/despesas/{despesa}', [DespesaController::class, 'update']);
    Route::delete('/despesas/{despesa}', [DespesaController::class, 'destroy']);
    Route::post('/despesas/fixas', [DespesaController::class, 'storeFixa']);
    Route::post('/despesas/fixas/lancar', [DespesaController::class, 'lancarFixas']);
    Route::patch('/despesas/fixas/{despesaFixa}', [DespesaController::class, 'updateFixa']);
    Route::delete('/despesas/fixas/{despesaFixa}', [DespesaController::class, 'destroyFixa']);

    Route::post('/servicos', [ServicoController::class, 'store']);
    Route::patch('/servicos/{servico}', [ServicoController::class, 'update']);
    Route::delete('/servicos/{servico}', [ServicoController::class, 'destroy']); // exclusão lógica

    Route::post('/barbeiros', [BarbeiroController::class, 'store']);
    Route::patch('/barbeiros/{barbeiro}', [BarbeiroController::class, 'update']);

    Route::get('/produtos', [ProdutoController::class, 'index']);
    Route::post('/produtos', [ProdutoController::class, 'store']);
    Route::patch('/produtos/{produto}', [ProdutoController::class, 'update']);
    Route::delete('/produtos/{produto}', [ProdutoController::class, 'destroy']);
});

/*
| 3c) CAIXA — DONO, GERENTE e RECEPÇÃO (barbeiro não mexe no caixa).
*/
Route::middleware(['auth:sanctum', 'tenant_staff:dono,gerente,recepcao'])->group(function () {
    Route::get('/caixa', [CaixaController::class, 'atual']);
    Route::post('/caixa/abrir', [CaixaController::class, 'abrir']);
    Route::post('/caixa/movimento', [CaixaController::class, 'movimento']);
    Route::post('/caixa/fechar', [CaixaController::class, 'fechar']);

    // Importação de clientes de planilha (o navegador lê o arquivo).
    Route::post('/clientes/importar', [ImportacaoClientesController::class, 'store'])->middleware('throttle:20,1');

    // Bloqueio do agendamento online (proteção contra faltas).
    Route::patch('/clientes/{cliente}/bloqueio', [ClienteController::class, 'bloqueio']);

    // Extrato financeiro de um cliente (mesma visão da área do cliente).
    Route::get('/clientes/{cliente}/extrato', [ExtratoClienteController::class, 'doCliente'])->middleware('throttle:60,1');

    Route::get('/comandas', [ComandaController::class, 'index']);
    Route::post('/comandas', [ComandaController::class, 'store']);
    Route::patch('/comandas/{comanda}', [ComandaController::class, 'update']);
    Route::post('/comandas/{comanda}/itens', [ComandaController::class, 'adicionarItem']);
    Route::delete('/comandas/{comanda}/itens/{item}', [ComandaController::class, 'removerItem']);
    Route::post('/comandas/{comanda}/pagar', [ComandaController::class, 'pagar']);
});

/*
| 3d) SENSÍVEL — SOMENTE DONO (configurações, usuários, planos, billing).
*/
Route::middleware(['auth:sanctum', 'tenant_staff:dono'])->group(function () {
    Route::patch('/barbearia', [BarbeariaController::class, 'update']);
    // Relatório consolidado da rede (só na matriz, com acesso liberado pela AW Code).
    Route::get('/rede/consolidado', [RedeController::class, 'consolidado'])->middleware('throttle:30,1');
    // Busca de CEP para o formulário de endereço (ViaCEP pelo servidor).
    Route::get('/cep/{cep}', [CepController::class, 'show'])->middleware('throttle:30,1');

    Route::get('/configuracoes/agendamento', [TenantSettingsController::class, 'agendamento']);
    Route::patch('/configuracoes/agendamento', [TenantSettingsController::class, 'atualizarAgendamento']);
    Route::get('/configuracoes/protecao', [TenantSettingsController::class, 'protecao']);
    Route::patch('/configuracoes/protecao', [TenantSettingsController::class, 'atualizarProtecao']);
    Route::get('/configuracoes/aparencia', [TenantSettingsController::class, 'aparencia']);
    // Galeria de temas do site: salvar não publica; "aplicar" coloca no ar.
    Route::post('/configuracoes/aparencia/temas', [TemaSiteController::class, 'store']);
    Route::patch('/configuracoes/aparencia/temas/{tema}', [TemaSiteController::class, 'update']);
    Route::delete('/configuracoes/aparencia/temas/{tema}', [TemaSiteController::class, 'destroy']);
    Route::post('/configuracoes/aparencia/aplicar', [TemaSiteController::class, 'aplicar']);
    Route::patch('/configuracoes/aparencia/padrao', [TemaSiteController::class, 'salvarPadrao']);
    Route::get('/configuracoes/fidelidade', [TenantSettingsController::class, 'fidelidade']);
    Route::patch('/configuracoes/fidelidade', [TenantSettingsController::class, 'atualizarFidelidade']);
    Route::get('/configuracoes/pagamento', [TenantSettingsController::class, 'pagamento']);
    Route::patch('/configuracoes/pagamento', [TenantSettingsController::class, 'atualizarPagamento']);
    // Conta Asaas do dono: conectar/trocar (valida a chave e cadastra o webhook) e formas aceitas.
    Route::post('/configuracoes/pagamento/conta', [TenantSettingsController::class, 'conectarConta'])->middleware('throttle:10,1');
    Route::patch('/configuracoes/pagamento/conta', [TenantSettingsController::class, 'atualizarConta']);
    Route::get('/configuracoes/whatsapp', [TenantSettingsController::class, 'whatsapp']);
    Route::patch('/configuracoes/whatsapp', [TenantSettingsController::class, 'atualizarWhatsapp']);

    Route::post('/planos', [PlanoController::class, 'store']);
    Route::patch('/planos/{plano}', [PlanoController::class, 'update']);
    Route::delete('/planos/{plano}', [PlanoController::class, 'destroy']); // exclusão lógica
    // Unidades da rede onde o plano vale e o serviço local de cada uma.
    Route::get('/planos/{plano}/rede', [PlanoRedeController::class, 'show']);
    Route::put('/planos/{plano}/rede', [PlanoRedeController::class, 'update'])->middleware('throttle:30,1');
    Route::patch('/assinantes/{assinante}', [AssinanteController::class, 'update']);

    Route::get('/usuarios', [UserController::class, 'index']);
    Route::post('/usuarios', [UserController::class, 'store']);
    Route::patch('/usuarios/{user}', [UserController::class, 'update']);
    Route::patch('/usuarios/{user}/acesso', [UserController::class, 'acesso']);

    // Billing self-service (whitelisted no CheckTenantSubscription para o dono
    // regularizar mesmo com assinatura suspensa).
    Route::get('/billing', [BillingController::class, 'show']);
    Route::get('/billing/invoices', [BillingController::class, 'invoices']);
    Route::get('/billing/plans', [BillingController::class, 'plans']);
    Route::post('/billing/plan', [BillingController::class, 'changePlan'])->middleware('throttle:6,1');
    Route::delete('/billing/plan/scheduled', [BillingController::class, 'cancelScheduledPlan'])->middleware('throttle:6,1');
    Route::get('/billing/invoices/{invoice}', [BillingController::class, 'invoice'])->middleware('throttle:30,1');
    Route::put('/billing/profile', [BillingController::class, 'updateProfile'])->middleware('throttle:10,1');
    Route::post('/billing/payment-method', [BillingController::class, 'updatePaymentMethod'])->middleware('throttle:6,1');
    // Escolher como pagar UMA fatura (PIX/boleto/cartão) — só ela; preferência intacta.
    Route::post('/billing/invoices/{invoice}/pay', [BillingController::class, 'pay'])->middleware('throttle:10,1');
});

// Situação da mensalidade para QUALQUER membro da equipe: o painel decide se
// mostra a área restrita (dono → Faturas; demais → aviso para falar com o dono).
Route::middleware(['auth:sanctum', 'tenant_staff'])->get('/billing/status', [BillingController::class, 'status']);
