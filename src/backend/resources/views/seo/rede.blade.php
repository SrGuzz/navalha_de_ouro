{{--
    HTML inicial do site da rede (diretório das unidades), para buscadores e
    IAs que não rodam JavaScript. O React substitui ao montar a página. Só o
    que é público: nome, endereço e o link de cada unidade disponível.
--}}
<div class="seo-pre" data-seo>
    <main>
        <h1>{{ $nome }}</h1>
        <p>Escolha uma unidade para ver serviços, horários e agendar.</p>
        @if ($unidades === [])
            <p>Nenhuma unidade disponível no momento.</p>
        @else
            <section>
                <h2>Unidades</h2>
                <ul>
                    @foreach ($unidades as $unidade)
                        <li>
                            @if ($unidade['url'])
                                <a href="{{ $unidade['url'] }}">{{ $unidade['nome'] }}</a>
                            @else
                                {{ $unidade['nome'] }} — Em breve
                            @endif
                            @if ($unidade['endereco'])
                                <br>{{ $unidade['endereco'] }}
                            @endif
                        </li>
                    @endforeach
                </ul>
            </section>
        @endif
    </main>
</div>
