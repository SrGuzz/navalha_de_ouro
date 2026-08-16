<?php

return [
    /*
    | Unidade padrão (single-tenant nesta demo). Toda a estrutura já carrega
    | barbearia_id, então evoluir para multi-tenant depois é trivial.
    */
    'id' => env('BARBEARIA_ID', 'unidade-pinheiros'),
    'nome' => 'Barbearia Navalha de Ouro',

    /*
    | Fuso da unidade. A aplicação roda em UTC (config/app.php), mas "hoje" para
    | efeito de agenda é o dia no relógio da barbearia — sem isto, à noite (UTC-3)
    | um agendamento para o próprio dia seria recusado como se fosse passado.
    */
    'timezone' => env('BARBEARIA_TIMEZONE', 'America/Sao_Paulo'),
];
