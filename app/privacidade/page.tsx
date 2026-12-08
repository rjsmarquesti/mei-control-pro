import Link from 'next/link'

export const metadata = { title: 'Política de Privacidade — MEI Control Pro' }

export default function PrivacidadePage() {
  return (
    <div style={{ background: '#0b0b18', minHeight: '100vh', fontFamily: "'Segoe UI', Arial, sans-serif" }}>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '48px 24px' }}>

        <div style={{ marginBottom: 32 }}>
          <Link href="/" style={{ color: '#7C3AED', fontSize: 13, textDecoration: 'none' }}>← Voltar</Link>
        </div>

        <h1 style={{ color: '#fff', fontSize: 28, fontWeight: 700, marginBottom: 8 }}>Política de Privacidade</h1>
        <p style={{ color: '#6b7280', fontSize: 13, marginBottom: 40 }}>Última atualização: dezembro de 2026</p>

        <div style={{ color: '#d1d5db', fontSize: 14, lineHeight: 1.8 }}>

          <Section title="1. Quem somos">
            <p>O MEI Control Pro é operado pela empresa com CNPJ <strong>50.406.025/0001-68</strong>, com sede no Brasil, que é a controladora dos seus dados pessoais. Esta política descreve como coletamos, usamos e protegemos seus dados, em conformidade com a <strong>Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018)</strong>.</p>
          </Section>

          <Section title="2. Dados que coletamos">
            <p>Coletamos apenas os dados necessários para a prestação do serviço:</p>
            <ul style={{ paddingLeft: 20, marginTop: 8 }}>
              <li><strong>Cadastro:</strong> nome, e-mail, telefone, cidade e, se você informar, nome da empresa, CNPJ e atividade</li>
              <li><strong>Financeiros:</strong> receitas, despesas, guias DAS e demais lançamentos que você mesmo registra, inclusive nomes de clientes e fornecedores que você decidir informar</li>
              <li><strong>Pagamentos:</strong> plano contratado, valor e data; os dados de pagamento são processados pelo Mercado Pago (não armazenamos cartões)</li>
              <li><strong>Uso e segurança:</strong> registros de acesso (data, endereço IP e navegador)</li>
            </ul>
          </Section>

          <Section title="3. Como usamos seus dados">
            <p>Seus dados são usados exclusivamente para:</p>
            <ul style={{ paddingLeft: 20, marginTop: 8 }}>
              <li>Prestar os serviços contratados</li>
              <li>Enviar alertas e notificações relacionados ao seu MEI e à sua conta, por e-mail e WhatsApp</li>
              <li>Responder ao seu atendimento</li>
              <li>Processar pagamentos</li>
              <li>Proteger a conta contra acessos indevidos</li>
              <li>Cumprir obrigações legais</li>
            </ul>
            <p style={{ marginTop: 12 }}>Não vendemos nem alugamos seus dados, e não os usamos para publicidade de terceiros.</p>
          </Section>

          <Section title="4. Com quem compartilhamos">
            <p>Para operar o serviço, alguns fornecedores tratam dados em nosso nome:</p>
            <ul style={{ paddingLeft: 20, marginTop: 8 }}>
              <li><strong>Hostinger:</strong> servidor onde o sistema e o banco de dados funcionam, e envio de e-mails</li>
              <li><strong>Mercado Pago:</strong> processamento dos pagamentos</li>
              <li><strong>WhatsApp:</strong> envio de avisos e atendimento pelo nosso número, por meio da Evolution API; o conteúdo das mensagens passa pelo WhatsApp (Meta)</li>
              <li><strong>Anthropic (Claude) e Google (Gemini):</strong> inteligência artificial que responde as mensagens enviadas ao nosso atendimento por WhatsApp. Recebem o texto da mensagem, dados básicos da conta (nome e plano) e, quando você pergunta sobre eles, os totais de faturamento e despesas e a situação das guias DAS; não recebem os lançamentos individuais</li>
              <li><strong>Autoridades competentes:</strong> quando exigido por lei ou ordem judicial</li>
            </ul>
          </Section>

          <Section title="5. Transferência internacional">
            <p>A Anthropic e o Google podem tratar as mensagens do atendimento por WhatsApp em servidores fora do Brasil, principalmente nos Estados Unidos. Se preferir evitar esse tratamento, fale conosco pelo e-mail <a href="mailto:suporte@sismeipro.com.br" style={{ color: '#7C3AED' }}>suporte@sismeipro.com.br</a> em vez do WhatsApp.</p>
          </Section>

          <Section title="6. Seus direitos (LGPD)">
            <p>Você tem direito a:</p>
            <ul style={{ paddingLeft: 20, marginTop: 8 }}>
              <li>Confirmar se tratamos seus dados e acessá-los</li>
              <li>Corrigir dados incompletos ou incorretos</li>
              <li>Receber uma cópia dos seus dados (portabilidade)</li>
              <li>Solicitar a exclusão dos seus dados</li>
              <li>Saber com quem compartilhamos seus dados</li>
              <li>Revogar o consentimento a qualquer momento</li>
            </ul>
            <p style={{ marginTop: 12 }}>Para exercer esses direitos, escreva para <a href="mailto:suporte@sismeipro.com.br" style={{ color: '#7C3AED' }}>suporte@sismeipro.com.br</a> a partir do e-mail cadastrado.</p>
          </Section>

          <Section title="7. Segurança">
            <p>Utilizamos conexão criptografada (HTTPS), senhas armazenadas com criptografia irreversível, separação dos dados por conta e registros de acesso para proteger seus dados. Em caso de incidente de segurança que possa trazer risco ou dano relevante, comunicaremos os usuários afetados e a ANPD, conforme exige a LGPD.</p>
          </Section>

          <Section title="8. Cookies e armazenamento no navegador">
            <p>Para manter você conectado, guardamos o código de acesso da sua sessão no armazenamento do navegador. Não usamos cookies de rastreamento nem de publicidade de terceiros.</p>
          </Section>

          <Section title="9. Por quanto tempo guardamos">
            <p>Seus dados são mantidos enquanto sua conta estiver ativa. Depois que você pede a exclusão, há um prazo de 30 dias em que é possível desistir, falando com o suporte. Terminado esse prazo, a conta é anonimizada: apagamos nome, e-mail, telefone, CNPJ, lançamentos, categorias, guias DAS e registros de acesso.</p>
            <p style={{ marginTop: 12 }}>Mantemos apenas o registro dos pagamentos recebidos (data, valor e plano) e o registro da própria exclusão, sem dados que identifiquem você, pelo prazo exigido pela legislação fiscal. As cópias de segurança do banco de dados são substituídas em até 30 dias.</p>
          </Section>

          <Section title="10. Contato">
            <p>Encarregado de Proteção de Dados: <a href="mailto:suporte@sismeipro.com.br" style={{ color: '#7C3AED' }}>suporte@sismeipro.com.br</a></p>
          </Section>

        </div>

        <div style={{ marginTop: 48, paddingTop: 24, borderTop: '1px solid rgba(255,255,255,0.06)', textAlign: 'center' }}>
          <p style={{ color: '#374151', fontSize: 11 }}>
            © 2025 MEI Control Pro · CNPJ 50.406.025/0001-68 ·{' '}
            <Link href="/termos" style={{ color: '#7C3AED', textDecoration: 'none' }}>Termos de Uso</Link>
          </p>
        </div>

      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 32 }}>
      <h2 style={{ color: '#fff', fontSize: 16, fontWeight: 600, marginBottom: 12 }}>{title}</h2>
      {children}
    </div>
  )
}
