{{--
    HTML inicial da landing (domínio-base), para buscadores e IAs que não rodam
    JavaScript. O React substitui ao montar a página; o texto é o mesmo da
    landing (resources/seo/landing.json).
--}}
<div class="seo-pre" data-seo>
    <nav aria-label="Seções">
        <a href="/">{{ $landing['produto'] }}</a>
        <a href="#recursos">Recursos</a>
        <a href="#como-funciona">Como funciona</a>
        <a href="#planos">Planos</a>
        <a href="#perguntas">Perguntas frequentes</a>
        <a href="{{ $entrar }}">Entrar</a>
        <a href="{{ $cadastro }}">Começar agora</a>
    </nav>
    <main>
        <p>{{ $landing['produto'] }} · Gestão para barbearias, por {{ $landing['empresa'] }}</p>
        <h1>{{ $landing['h1'] }}</h1>
        <p>{{ $landing['apoio'] }}</p>
        <p><a href="{{ $cadastro }}">Cadastrar minha barbearia</a></p>

        <section id="recursos">
            <h2>Tudo o que a barbearia usa no dia a dia</h2>
            <ul>
                @foreach ($landing['recursos'] as $recurso)
                    <li><h3>{{ $recurso['titulo'] }}</h3><p>{{ $recurso['texto'] }}</p></li>
                @endforeach
            </ul>
        </section>

        <section id="como-funciona">
            <h2>Do cadastro ao primeiro agendamento</h2>
            <ol>
                @foreach ($landing['passos'] as $passo)
                    <li><h3>{{ $passo['titulo'] }}</h3><p>{{ $passo['texto'] }}</p></li>
                @endforeach
            </ol>
        </section>

        @if ($planos !== [])
            <section id="planos">
                <h2>Planos</h2>
                <ul>
                    @foreach ($planos as $plano)
                        <li>
                            <h3>{{ $plano['nome'] }}</h3>
                            <p>
                                @if ($plano['sobConsulta'])
                                    Sob consulta
                                @else
                                    {{ \App\Support\Seo\TextosDaBarbearia::reais($plano['preco']) }}{{ $plano['intervalo'] === 'yearly' ? '/ano' : '/mês' }}
                                @endif
                                @if ($plano['testeDias'] > 0)
                                    · {{ $plano['testeDias'] }} dias de teste grátis
                                @endif
                            </p>
                            @if ($plano['recursos'] !== [])
                                <ul>
                                    @foreach ($plano['recursos'] as $item)
                                        <li>{{ $item }}</li>
                                    @endforeach
                                </ul>
                            @endif
                        </li>
                    @endforeach
                </ul>
            </section>
        @endif

        <section id="perguntas">
            <h2>Perguntas frequentes</h2>
            @foreach ($landing['perguntas'] as $item)
                <h3>{{ $item['pergunta'] }}</h3>
                <p>{{ $item['resposta'] }}</p>
            @endforeach
        </section>
    </main>
    <footer>
        <p>A {{ $landing['empresa'] }} cria software para negócios de serviço. O {{ $landing['produto'] }} é o nosso sistema de gestão para barbearias.</p>
        <p><a href="mailto:{{ $email }}">{{ $email }}</a> · <a href="/termos-de-uso">Termos de uso</a> · <a href="/politica-de-privacidade">Privacidade</a> · <a href="/exclusao-de-dados">Exclusão de dados</a></p>
    </footer>
</div>
