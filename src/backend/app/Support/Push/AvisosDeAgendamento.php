<?php

namespace App\Support\Push;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use Illuminate\Support\Carbon;

/**
 * O que cada pessoa fica sabendo pelo app quando um horário muda:
 * - o profissional: horário novo, cancelado ou remarcado na agenda dele,
 *   quando não foi ele mesmo quem mexeu;
 * - o cliente: o que a barbearia fez no horário dele, o pagamento confirmado
 *   e o lembrete (o que ele mesmo fez no site não volta como notificação).
 *
 * `$autor` é quem fez a ação: User da equipe, Cliente, ou null (sistema).
 */
class AvisosDeAgendamento
{
    private const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

    public static function novo(Agendamento $ag, User|Cliente|null $autor): void
    {
        if (! self::temAgenda($ag)) {
            return;
        }

        NotificacoesPush::paraBarbeiro($ag->barbeiro_id, self::userId($autor), new Notificacao(
            'Novo horário na sua agenda',
            self::quemEOque($ag).' — '.self::quando($ag),
            self::urlDaAgenda($ag),
            "agendamento-{$ag->id}",
        ));

        if ($autor instanceof User) {
            NotificacoesPush::paraCliente($ag->cliente_id, new Notificacao(
                'Horário marcado',
                self::servicoComProfissional($ag).' — '.self::quando($ag).' na '.self::barbearia().'.',
                '/agendamentos',
                "agendamento-{$ag->id}",
            ));
        }
    }

    /** PIX do horário pago: só agora o horário é do cliente. */
    public static function pago(Agendamento $ag): void
    {
        if (! self::temAgenda($ag)) {
            return;
        }

        NotificacoesPush::paraBarbeiro($ag->barbeiro_id, null, new Notificacao(
            'Novo horário na sua agenda',
            self::quemEOque($ag).' — '.self::quando($ag).' (pago pelo site)',
            self::urlDaAgenda($ag),
            "agendamento-{$ag->id}",
        ));
        NotificacoesPush::paraCliente($ag->cliente_id, new Notificacao(
            'Pagamento confirmado',
            'Seu horário está garantido: '.self::servicoComProfissional($ag).', '.self::quando($ag).'.',
            '/agendamentos',
            "agendamento-{$ag->id}",
        ));
    }

    public static function cancelado(Agendamento $ag, User|Cliente|null $autor): void
    {
        if (! $ag->barbeiro_id) {
            return;
        }

        $quem = $autor instanceof Cliente ? self::primeiroNome($ag).' cancelou' : 'Cancelado';
        NotificacoesPush::paraBarbeiro($ag->barbeiro_id, self::userId($autor), new Notificacao(
            'Horário cancelado',
            "{$quem}: ".self::servico($ag).' de '.self::quando($ag, minusculo: true).'.',
            self::urlDaAgenda($ag),
            "agendamento-{$ag->id}",
        ));

        if ($autor instanceof User) {
            NotificacoesPush::paraCliente($ag->cliente_id, new Notificacao(
                'Seu horário foi cancelado',
                self::servico($ag).' de '.self::quando($ag, minusculo: true).' na '.self::barbearia().'. Se quiser, é só marcar outro.',
                '/agendar',
                "agendamento-{$ag->id}",
            ));
        }
    }

    public static function remarcado(Agendamento $ag, User|Cliente|null $autor): void
    {
        if (! self::temAgenda($ag)) {
            return;
        }

        NotificacoesPush::paraBarbeiro($ag->barbeiro_id, self::userId($autor), new Notificacao(
            'Horário remarcado',
            self::quemEOque($ag).' — agora '.self::quando($ag, minusculo: true),
            self::urlDaAgenda($ag),
            "agendamento-{$ag->id}",
        ));

        if ($autor instanceof User) {
            NotificacoesPush::paraCliente($ag->cliente_id, new Notificacao(
                'Seu horário mudou',
                self::servicoComProfissional($ag).' agora é '.self::quando($ag, minusculo: true).' na '.self::barbearia().'.',
                '/agendamentos',
                "agendamento-{$ag->id}",
            ));
        }
    }

    public static function lembrete(Agendamento $ag): void
    {
        NotificacoesPush::paraCliente($ag->cliente_id, new Notificacao(
            'Lembrete do seu horário',
            self::servicoComProfissional($ag).' — '.self::quando($ag).' na '.self::barbearia().'.',
            '/agendamentos',
            "lembrete-{$ag->id}",
        ));
    }

    // -- Textos --------------------------------------------------------------

    /** "Hoje às 15h", "Amanhã às 9h30" ou "Sex, 17/10 às 15h", no fuso da barbearia. */
    public static function quando(Agendamento $ag, bool $minusculo = false): string
    {
        $tz = app(CurrentTenant::class)->timezone();
        $dia = Carbon::parse($ag->data->toDateString(), $tz)->startOfDay();
        $hoje = Carbon::now($tz)->startOfDay();
        $hora = Expediente::formatarMinutos((int) $ag->inicio_min);

        $rotulo = match ((int) $hoje->diffInDays($dia, false)) {
            0 => 'Hoje',
            1 => 'Amanhã',
            default => ucfirst(self::DIAS[$dia->dayOfWeek]).', '.$dia->format('d/m'),
        };
        if ($minusculo && in_array($rotulo, ['Hoje', 'Amanhã'], true)) {
            $rotulo = mb_strtolower($rotulo);
        }

        return "{$rotulo} às {$hora}";
    }

    private static function temAgenda(Agendamento $ag): bool
    {
        return (bool) $ag->barbeiro_id && ! in_array($ag->status, ['bloqueio', 'cancelado'], true);
    }

    private static function userId(User|Cliente|null $autor): ?int
    {
        return $autor instanceof User ? (int) $autor->id : null;
    }

    private static function servico(Agendamento $ag): string
    {
        return (string) ($ag->servico_nome ?: 'Atendimento');
    }

    private static function primeiroNome(Agendamento $ag): string
    {
        $nome = trim((string) ($ag->cliente?->nome ?? $ag->cliente_nome ?? ''));

        return $nome === '' ? 'Cliente' : explode(' ', $nome)[0];
    }

    /** "João · Corte + Barba" */
    private static function quemEOque(Agendamento $ag): string
    {
        return self::primeiroNome($ag).' · '.self::servico($ag);
    }

    /** "Corte com Rafael" */
    private static function servicoComProfissional(Agendamento $ag): string
    {
        $profissional = $ag->barbeiro?->nome;

        return self::servico($ag).($profissional ? " com {$profissional}" : '');
    }

    private static function barbearia(): string
    {
        return (string) app(CurrentTenant::class)->getOrFail()->nome;
    }

    private static function urlDaAgenda(Agendamento $ag): string
    {
        return '/admin/agenda?'.http_build_query(['data' => $ag->data->toDateString(), 'agendamento' => $ag->id]);
    }
}
