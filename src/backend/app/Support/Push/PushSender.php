<?php

namespace App\Support\Push;

use App\Models\PushInscricao;

/** Entrega a notificação aos serviços de push. Trocado por um falso nos testes. */
interface PushSender
{
    public const ENVIADA = 'enviada';

    /** O aparelho saiu (desinstalou, limpou dados, revogou): a inscrição deve ser apagada. */
    public const EXPIRADA = 'expirada';

    public const FALHOU = 'falhou';

    /**
     * @param  iterable<PushInscricao>  $inscricoes
     * @return array<string, string> resultado por id de inscrição
     */
    public function enviar(iterable $inscricoes, Notificacao $notificacao): array;
}
