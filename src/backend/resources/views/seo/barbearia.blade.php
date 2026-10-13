{{--
    HTML inicial do site da barbearia (início, serviços ou planos), para
    buscadores e IAs que não rodam JavaScript. O React substitui ao montar a
    página. Só o que a barbearia cadastrou.
--}}
@php($local = \App\Support\Seo\TextosDaBarbearia::local($d))
<div class="seo-pre" data-seo>
    <nav aria-label="Site da barbearia">
        <a href="/">{{ $d['nome'] }}</a>
        <a href="/servicos">Serviços</a>
        @if ($d['planos'] !== [])
            <a href="/planos">Planos</a>
        @endif
        <a href="/agendar">Agendar horário</a>
    </nav>
    <main>
        @if ($pagina === 'servicos')
            <h1>Serviços</h1>
            <p>{{ $d['nome'] }}{{ $local ? ' — '.$local : '' }}</p>
        @elseif ($pagina === 'planos')
            <h1>Planos de assinatura</h1>
            <p>{{ $d['nome'] }}{{ $local ? ' — '.$local : '' }}</p>
        @else
            <h1>{{ $d['nome'] }}</h1>
            <p>Barbearia{{ $local ? ' em '.$local : '' }}. Agende online pelo celular.</p>
        @endif

        @if ($d['endereco'])
            <p>Endereço: {{ $d['endereco'] }}</p>
        @endif
        @if ($d['whatsappExibido'])
            <p>WhatsApp: {{ $d['whatsappExibido'] }}</p>
        @endif

        @if ($pagina !== 'planos' && $d['servicos'] !== [])
            <section>
                <h2>{{ $pagina === 'servicos' ? 'Preços e duração' : 'Serviços' }}</h2>
                <ul>
                    @foreach ($d['servicos'] as $servico)
                        <li>{{ $servico['nome'] }} — {{ \App\Support\Seo\TextosDaBarbearia::reais($servico['preco']) }}{{ $servico['duracaoMin'] > 0 ? ' · '.$servico['duracaoMin'].' min' : '' }}</li>
                    @endforeach
                </ul>
            </section>
        @endif

        @if ($pagina !== 'servicos' && $d['planos'] !== [])
            <section>
                <h2>{{ $pagina === 'planos' ? 'Planos disponíveis' : 'Planos de assinatura' }}</h2>
                <ul>
                    @foreach ($d['planos'] as $plano)
                        <li>{{ $plano['nome'] }} — {{ \App\Support\Seo\TextosDaBarbearia::reais($plano['preco']) }}{{ \App\Support\Seo\TextosDaBarbearia::porCiclo($plano['ciclo']) }}{{ $plano['beneficios'] ? ' · '.$plano['beneficios'] : '' }}</li>
                    @endforeach
                </ul>
            </section>
        @endif

        @if ($pagina === '' && $d['profissionais'] !== [])
            <section>
                <h2>Profissionais</h2>
                <ul>
                    @foreach ($d['profissionais'] as $profissional)
                        <li>{{ $profissional }}</li>
                    @endforeach
                </ul>
            </section>
        @endif

        @if ($pagina === '' && $d['horarios'] !== [])
            <section>
                <h2>Horário de funcionamento</h2>
                <ul>
                    @foreach ($d['horarios'] as $h)
                        <li>{{ $h['dia'] }}: {{ $h['abre'] }} às {{ $h['fecha'] }}</li>
                    @endforeach
                </ul>
            </section>
        @endif

        <p><a href="/agendar">Agendar horário</a></p>
    </main>
</div>
