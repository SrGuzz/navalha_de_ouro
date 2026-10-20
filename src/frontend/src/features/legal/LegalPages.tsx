import { useEffect, type ReactNode } from "react";
import { ArrowLeft, ExternalLink, ShieldCheck } from "lucide-react";

const UPDATED_AT = "24 de agosto de 2026";
const PRIVACY_EMAIL = "navalhasass@gmail.com";

type LegalPageProps = {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
};

function LegalPage({ eyebrow, title, description, children }: LegalPageProps) {
  useEffect(() => {
    document.title = `${title} | Navalha`;
  }, [title]);

  return (
    <div className="min-h-screen bg-surface-1 text-foreground">
      <header className="border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-y-3 px-5 py-4">
          <a
            href="/"
            className="flex items-center gap-3"
            aria-label="Página inicial do Navalha de Ouro"
          >
            <span className="flex size-10 items-center justify-center rounded-full border border-gold font-display text-lg text-gold">
              N
            </span>
            <span className="font-display text-lg text-ink">
              Navalha de Ouro
            </span>
          </a>
          <a
            href="/cadastrar-barbearia"
            className="inline-flex items-center gap-2 text-sm text-gold hover:text-gold-hover"
          >
            <ArrowLeft className="size-4" /> Voltar ao cadastro
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-4xl wrap-break-word px-5 py-12 sm:py-16">
        <div className="mb-10 border-b border-border pb-8">
          <p className="mb-3 text-xs font-semibold tracking-[0.18em] text-gold uppercase">
            {eyebrow}
          </p>
          <h1 className="font-display text-3xl leading-tight text-ink sm:text-5xl">
            {title}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">
            {description}
          </p>
          <p className="mt-4 text-xs text-muted-2">
            Versão 2026-08 · Atualizado em {UPDATED_AT}
          </p>
        </div>

        <article className="legal-content space-y-8 text-[15px] leading-7 text-foreground/85">
          {children}
        </article>
      </main>

      <footer className="border-t border-border bg-background">
        <div className="mx-auto flex max-w-4xl flex-col gap-3 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 Navalha de Ouro</span>
          <nav
            className="flex flex-wrap gap-x-5 gap-y-2"
            aria-label="Documentos legais"
          >
            <a className="hover:text-gold" href="/termos-de-uso">
              Termos
            </a>
            <a className="hover:text-gold" href="/politica-de-privacidade">
              Privacidade
            </a>
            <a className="hover:text-gold" href="/exclusao-de-dados">
              Exclusão de dados
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 font-display text-xl text-ink sm:text-2xl">
        {title}
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function ContactLink() {
  return (
    <a
      className="text-gold underline underline-offset-4 hover:text-gold-hover"
      href={`mailto:${PRIVACY_EMAIL}`}
    >
      {PRIVACY_EMAIL}
    </a>
  );
}

export function PrivacyPolicyPage() {
  return (
    <LegalPage
      eyebrow="Privacidade e proteção de dados"
      title="Política de Privacidade"
      description="Esta política explica como a plataforma Navalha de Ouro trata dados pessoais de proprietários, equipes e clientes de barbearias."
    >
      <Section title="1. Quem trata os dados">
        <p>
          O Navalha de Ouro fornece uma plataforma de gestão e agendamento para
          barbearias. Nos dados administrativos da plataforma, atuamos como
          controlador. Nos dados de clientes inseridos por cada barbearia, a
          barbearia é a controladora e o Navalha de Ouro atua como operador,
          seguindo suas instruções e a legislação aplicável.
        </p>
      </Section>

      <Section title="2. Dados que podemos tratar">
        <ul>
          <li>
            dados de cadastro e autenticação, como nome, e-mail, telefone e
            credenciais protegidas;
          </li>
          <li>
            dados da barbearia, de profissionais, serviços, horários, clientes e
            agendamentos;
          </li>
          <li>
            informações de cobrança e pagamento, incluindo identificadores,
            valores e situação da transação — sem armazenar o número completo do
            cartão;
          </li>
          <li>
            dados de mensagens, como número de destino, modelo enviado, estado
            de entrega e registros técnicos do WhatsApp;
          </li>
          <li>
            dados técnicos e de segurança, como endereço IP, navegador, data,
            hora, logs e eventos de auditoria;
          </li>
          <li>
            dados recebidos de integrações autorizadas, como Google,
            Meta/WhatsApp e Asaas.
          </li>
        </ul>
      </Section>

      <Section title="3. Para que usamos os dados">
        <p>
          Tratamos dados para criar e proteger contas; disponibilizar agenda,
          gestão e cobrança; enviar confirmações, lembretes e códigos de
          verificação; prestar suporte; prevenir fraude e abuso; cumprir
          obrigações legais; e melhorar a confiabilidade do serviço.
        </p>
        <p>
          As bases legais podem incluir execução de contrato, cumprimento de
          obrigação legal ou regulatória, legítimo interesse, exercício regular
          de direitos e consentimento, conforme o caso.
        </p>
      </Section>

      <Section title="4. Compartilhamento e operadores">
        <p>
          Compartilhamos somente o necessário com fornecedores que sustentam o
          serviço, incluindo infraestrutura em nuvem (Northflank), banco de
          dados (Neon), pagamentos (Asaas), mensagens (Meta/WhatsApp) e
          autenticação (Google, quando escolhida). Também podemos compartilhar
          dados por obrigação legal, ordem de autoridade competente ou para
          proteger direitos e segurança.
        </p>
        <p>
          Esses fornecedores possuem políticas e medidas próprias. Alguns
          tratamentos podem ocorrer fora do Brasil, com salvaguardas compatíveis
          com a LGPD.
        </p>
      </Section>

      <Section title="5. Retenção, segurança e cookies">
        <p>
          Mantemos os dados pelo tempo necessário para fornecer o serviço,
          cumprir obrigações legais e defender direitos. Depois disso, eles são
          eliminados ou anonimizados, salvo quando a conservação for exigida por
          lei.
        </p>
        <p>
          Adotamos controle de acesso, criptografia em trânsito, proteção de
          credenciais, isolamento entre barbearias, registros de auditoria e
          monitoramento. Nenhum ambiente é absolutamente imune a riscos.
        </p>
        <p>
          Usamos cookies e armazenamento local estritamente necessários para
          sessão, segurança e preferências. Integrações autorizadas podem usar
          seus próprios mecanismos conforme suas políticas.
        </p>
      </Section>

      <Section title="6. Seus direitos">
        <p>
          Nos termos da LGPD, você pode solicitar confirmação e acesso;
          correção; anonimização, bloqueio ou eliminação; portabilidade quando
          aplicável; informações sobre compartilhamento; revisão de decisões
          automatizadas; e revogação do consentimento.
        </p>
        <p>
          Se seus dados foram cadastrados por uma barbearia, procure primeiro
          essa barbearia. Você também pode seguir as nossas{" "}
          <a
            className="text-gold underline underline-offset-4"
            href="/exclusao-de-dados"
          >
            instruções de exclusão de dados
          </a>
          .
        </p>
      </Section>

      <Section title="7. Crianças e adolescentes">
        <p>
          A plataforma é destinada a usuários capazes de contratar serviços.
          Quando uma barbearia cadastrar dados de criança ou adolescente para um
          agendamento, deverá possuir a autorização e a base legal adequadas.
        </p>
      </Section>

      <Section title="8. Alterações e contato">
        <p>
          Podemos atualizar esta política para refletir mudanças legais ou do
          serviço. A versão e a data vigentes permanecerão indicadas nesta
          página.
        </p>
        <p>
          Para questões de privacidade ou exercício de direitos, escreva para{" "}
          <ContactLink />.
        </p>
      </Section>
    </LegalPage>
  );
}

export function TermsOfUsePage() {
  return (
    <LegalPage
      eyebrow="Condições do serviço"
      title="Termos de Uso"
      description="Estes termos regem o acesso e o uso da plataforma Navalha de Ouro por barbearias, profissionais e clientes."
    >
      <Section title="1. Aceite e elegibilidade">
        <p>
          Ao criar uma conta ou usar a plataforma, você declara que leu e
          concorda com estes Termos e com a Política de Privacidade. Quem cria
          uma barbearia declara possuir poderes para representá-la e capacidade
          legal para contratar.
        </p>
      </Section>

      <Section title="2. O serviço">
        <p>
          O Navalha de Ouro disponibiliza recursos de cadastro, agenda, gestão
          de clientes e profissionais, cobrança, relatórios e comunicação.
          Funcionalidades podem variar conforme o plano contratado, a
          configuração da barbearia e a disponibilidade de integrações de
          terceiros.
        </p>
      </Section>

      <Section title="3. Conta e responsabilidades">
        <p>
          Você deve fornecer dados corretos, manter suas credenciais protegidas
          e comunicar qualquer uso não autorizado. A barbearia é responsável por
          seus usuários, pelo conteúdo cadastrado, pela prestação dos serviços
          ao consumidor e pela licitude do tratamento de dados de seus clientes.
        </p>
        <p>
          É proibido usar a plataforma para fraude, assédio, spam, violação de
          direitos, tentativa de acesso indevido, interferência técnica ou
          qualquer atividade ilícita.
        </p>
      </Section>

      <Section title="4. Planos, cobrança e cancelamento">
        <p>
          Preços, período de teste, limites e periodicidade são apresentados
          antes da contratação. Pagamentos são processados por parceiros
          autorizados. A falta de pagamento pode limitar ou suspender recursos,
          respeitadas as regras informadas no plano e a legislação aplicável.
        </p>
        <p>
          O cancelamento impede novas renovações, mas não elimina obrigações já
          vencidas. Dados podem ser mantidos durante o prazo técnico e legal
          necessário, conforme a Política de Privacidade.
        </p>
      </Section>

      <Section title="5. Serviços de terceiros">
        <p>
          Recursos de pagamento, autenticação, mensagens e infraestrutura
          dependem de fornecedores como Asaas, Google, Meta/WhatsApp, Northflank
          e Neon. O uso dessas integrações também se sujeita às regras dos
          respectivos fornecedores. Não controlamos indisponibilidades ou
          mudanças impostas por terceiros.
        </p>
      </Section>

      <Section title="6. Propriedade intelectual">
        <p>
          A plataforma, seu código, identidade visual e documentação pertencem
          aos respectivos titulares. O contrato concede apenas uma licença
          limitada, revogável, não exclusiva e intransferível para uso do
          serviço durante sua vigência. Os dados e conteúdos legítimos inseridos
          pelo usuário continuam sob sua titularidade.
        </p>
      </Section>

      <Section title="7. Disponibilidade e responsabilidade">
        <p>
          Buscamos manter o serviço seguro e disponível, mas podem ocorrer
          manutenções, falhas ou eventos fora do nosso controle. Na extensão
          permitida pela lei, não respondemos por lucros cessantes, perdas
          indiretas ou danos causados por uso indevido, credenciais
          comprometidas, informações incorretas ou serviços de terceiros.
        </p>
        <p>
          Nada nestes Termos limita direitos indisponíveis garantidos pelo
          Código de Defesa do Consumidor ou por outra legislação aplicável.
        </p>
      </Section>

      <Section title="8. Suspensão e encerramento">
        <p>
          Podemos suspender ou encerrar contas que violem estes Termos,
          apresentem risco de segurança, pratiquem fraude ou permaneçam
          inadimplentes, observados aviso e oportunidade de regularização quando
          cabíveis.
        </p>
      </Section>

      <Section title="9. Lei aplicável e contato">
        <p>
          Aplicam-se as leis da República Federativa do Brasil. Eventuais
          controvérsias serão tratadas no foro competente conforme a legislação,
          preservado o foro do consumidor quando aplicável.
        </p>
        <p>
          Dúvidas sobre estes Termos podem ser enviadas para <ContactLink />.
        </p>
      </Section>
    </LegalPage>
  );
}

export function DataDeletionPage() {
  return (
    <LegalPage
      eyebrow="LGPD e controle dos seus dados"
      title="Exclusão de dados"
      description="Saiba como solicitar a exclusão da sua conta e dos dados pessoais associados ao Navalha de Ouro."
    >
      <div className="rounded-xl border border-gold/30 bg-gold-soft p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-gold" />
          <p>
            Sua solicitação é gratuita. Para proteger seus dados, confirmaremos
            sua identidade antes de executar a exclusão.
          </p>
        </div>
      </div>

      <Section title="Como solicitar">
        <ol>
          <li>
            Envie um e-mail para <ContactLink /> com o assunto{" "}
            <strong>“Exclusão de dados”</strong>.
          </li>
          <li>
            Informe o e-mail ou telefone usado na conta e, se aplicável, o nome
            e o endereço da barbearia à qual os dados estão vinculados.
          </li>
          <li>
            Aguarde nossa mensagem de confirmação. Poderemos solicitar uma
            verificação adicional, mas nunca sua senha.
          </li>
          <li>
            Após a confirmação, concluiremos a análise e informaremos o
            resultado e o prazo aplicável.
          </li>
        </ol>
      </Section>

      <Section title="Dados recebidos da Meta ou do Google">
        <p>
          O mesmo procedimento se aplica a dados associados a login, WhatsApp ou
          outras integrações. Se desejar apenas desconectar uma integração,
          revogue também o acesso nas configurações da respectiva conta Meta ou
          Google.
        </p>
        <a
          className="inline-flex items-center gap-2 text-gold underline underline-offset-4"
          href="https://www.facebook.com/settings?tab=business_tools"
          target="_blank"
          rel="noreferrer"
        >
          Apps e sites no Facebook <ExternalLink className="size-3.5" />
        </a>
      </Section>

      <Section title="O que será excluído">
        <p>
          Excluiremos ou anonimizaremos os dados pessoais vinculados à conta e
          interromperemos seu uso para as finalidades do serviço. Se a
          solicitação vier de um cliente de barbearia, podemos encaminhá-la à
          barbearia controladora para validação e atendimento.
        </p>
      </Section>

      <Section title="Exceções e prazo">
        <p>
          Alguns registros podem ser conservados pelo período exigido para
          obrigações legais, prevenção a fraude, segurança, cobrança e exercício
          regular de direitos. Esses dados ficam restritos às finalidades de
          retenção e são eliminados ao fim do prazo aplicável.
        </p>
        <p>
          Responderemos em prazo compatível com a LGPD e informaremos caso seja
          necessário tempo adicional devido à complexidade da solicitação.
        </p>
      </Section>

      <Section title="Acompanhamento">
        <p>
          Use o mesmo e-mail <ContactLink /> para acompanhar a solicitação.
          Guarde a resposta de confirmação como referência do atendimento.
        </p>
      </Section>
    </LegalPage>
  );
}
