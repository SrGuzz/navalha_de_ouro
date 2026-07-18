<?php

return [
    /*
    | Unidade padrão (single-tenant nesta demo). Toda a estrutura já carrega
    | barbearia_id, então evoluir para multi-tenant depois é trivial.
    */
    'id' => env('BARBEARIA_ID', 'unidade-pinheiros'),
    'nome' => 'Barbearia Navalha de Ouro',
];
