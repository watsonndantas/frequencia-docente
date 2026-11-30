# Frequência Docente (beta)

> **Já está no ar:** https://watsonndantas.github.io/frequencia-docente/
> Banco: projeto Supabase **frequencia-docente** (região São Paulo), já com o `schema.sql` aplicado, cadastro público desligado e confirmação de e-mail desligada.

App web instalável no celular (PWA) para o professor registrar **entrada e saída** com **reconhecimento facial com prova de vida** e **localização**. A coordenação e a reitoria acompanham tudo num **painel em tempo real**.

- **Professor:** faz login com matrícula e senha, aceita o termo (LGPD), cadastra o rosto uma única vez e depois registra com um toque.
- **Coordenação/Reitoria:** veem a frequência do dia, analisam justificativas, geram o relatório mensal (planilha ou PDF), refazem cadastros de rosto e configuram o campus.
- **Custo:** zero com os planos gratuitos (Supabase + Vercel).

---

## 1. Testar agora no computador (modo demonstração, 2 min)

Com `SUPABASE_URL` vazio em `js/config.js`, o app roda sem servidor e salva tudo no navegador. (A versão publicada já aponta para o Supabase; para ensaiar offline, apague a URL e a chave numa cópia local.)

```bash
cd frequencia-docente
python3 -m http.server 8080     # ou: npx serve .
```

Abra **http://localhost:8080**. Com a câmera do notebook, o fluxo completo funciona em localhost.

| Quem | Matrícula | Senha |
|---|---|---|
| Professores | 1001, 1002, 1003 | 1234 |
| Coordenação | 9001 | 1234 |
| Reitoria | 9002 | 1234 |

Ordem para testar:
1. O campus já vem configurado. Para testar longe da faculdade, entre como **9001** e use **Configurações > Usar minha localização atual**. Depois volte o ponto do campus.
2. Entre como **1001**: aceite o termo, cadastre o rosto e registre a entrada.
3. Entre como **9002** e veja o painel.

> No celular, câmera e GPS só funcionam com **HTTPS**, por isso o passo 3 (Vercel).

---

## 2. Banco de dados no Supabase (15 min)

1. Crie uma conta em **supabase.com**, depois **New project**, região **South America (São Paulo)**.
2. Vá em **SQL Editor > New query**, cole todo o arquivo `supabase/schema.sql` e clique em **Run**.
3. Em **Authentication > Sign In / Providers**:
   - **desative** "Allow new users to sign up". Assim ninguém cria conta sozinho.
   - em **Email**, desative "Confirm email".
4. Em **Project Settings > API Keys** (ou **Data API**), copie:
   - **Project URL** e a chave **publishable/anon**, que vão para o `js/config.js`;
   - a chave **secret/service_role**, que fica **só no seu computador** e é usada no passo 2.5.
5. **Cadastrar os professores pela planilha:**
   - Abra `scripts/professores.csv` no Excel, coloque as matrículas, os nomes, as senhas (mínimo de 6 caracteres; a coluna vem vazia de propósito) e o papel (`professor`, `coordenador` ou `reitora`). **Não suba esse arquivo preenchido para o GitHub.**
   - Salve como **CSV UTF-8**.
   - Rode no terminal (WSL):
     ```bash
     export SUPABASE_URL="https://SEU-PROJETO.supabase.co"
     export SUPABASE_SERVICE_ROLE_KEY="sua-chave-secreta"
     node scripts/importar-professores.mjs scripts/professores.csv
     ```
   Para mudar uma senha ou um nome, é só rodar de novo.
6. Edite o `js/config.js`:
   ```js
   SUPABASE_URL: "https://SEU-PROJETO.supabase.co",
   SUPABASE_ANON_KEY: "sua-chave-publishable-ou-anon",
   ```

> A chave **secreta** nunca entra no `config.js` nem no GitHub. A chave publishable/anon pode ficar pública, porque quem protege os dados são as regras do banco (RLS).

---

## 3. Publicar com HTTPS (GitHub Pages)

O site é publicado pelo **GitHub Pages**: Settings > Pages > Deploy from a branch > `main` / `(root)`. Toda alteração enviada para o branch `main` vai ao ar em 1 ou 2 minutos.

Nos celulares, abra o link pelo **Chrome** (Android) ou **Safari** (iPhone) e use **Adicionar à tela inicial**. Assim o app abre como um aplicativo.

Para usar a Vercel em vez do Pages: Add New > Project > Import do repositório, Framework **Other**, sem build.

## 4. Primeira configuração no campus

O campus **UNIFACID Wyden · Horto** (Rua Lilizinha Castelo Branco de Carvalho, 1256) já vem configurado: -5.0692048, -42.7788554.

1. Confira o ponto em **Configurações > conferir no mapa**.
2. Se o ponto não estiver no meio do prédio, a coordenação entra **no celular, no centro do campus**, toca em **Usar minha localização atual** e depois em **Salvar**.
3. Raio padrão de **150 m**: aumente se o campus for grande. A precisão mínima do GPS é de **100 m**.
4. A rigidez do reconhecimento facial fica na tabela `config`, campo `limiar_face`, com padrão **0,45**. Quanto menor o número, mais rígido. Se professores legítimos estiverem sendo recusados com frequência, suba para 0,5.

---

## 5. Como funciona a segurança

| O quê | Como |
|---|---|
| Hora do registro | Vem do **servidor**, então mudar o relógio do celular não adianta |
| Comparação do rosto | Feita **no servidor**. A assinatura facial nunca volta para o celular |
| Foto | **Não é salva**. Só fica guardada uma assinatura de 128 números |
| Foto de outra pessoa na frente da câmera | Barrada pela prova de vida: é preciso virar o rosto para os dois lados (testado com foto, e a foto não passa) |
| Fora do campus, GPS ruim ou rosto não confere | Não registra automaticamente: o professor envia uma justificativa e a coordenação aprova ou recusa |
| Permissões | Professor só vê os próprios registros. Só coordenação e reitoria veem tudo. Ninguém grava direto nas tabelas, só pelas funções do servidor |

---

## 6. Roteiro da apresentação (8 a 10 min)

1. **O problema (1 min):** mostre a folha de papel. Tem campos em branco, nomes ilegíveis, sala repetida e nada que prove o horário.
2. **Professor (3 min):** no seu celular, faça o login, mostre o termo LGPD, faça o cadastro do rosto e registre a entrada. Mostre o relógio do servidor e o resultado com Localização ✓ e Rosto ✓.
3. **Tempo real (1 min):** a reitora fica com o painel aberto no notebook dela. Quando você registra, o nome aparece na hora.
4. **Tentativa de fraude (1 min):**
   - Aponte a câmera para a foto de um colega na tela de outro celular: a prova de vida trava.
   - Ou faça um registro "fora do campus": vai para justificativa e a coordenação aprova ali mesmo.
5. **Relatório (1 min):** mostre o mês, baixe a planilha e use **Imprimir ou PDF**, que sai no formato de folha com campos de assinatura.
6. **Próximos passos (1 min):** veja a seção 7.

**Plano B:** se a internet falhar, rode o modo demonstração no notebook (seção 1).

---

## 7. Limitações do beta e próximos passos

- **Prova de vida básica:** barra foto parada, mas um vídeo bem feito pode enganar. A próxima etapa é um desafio aleatório (piscar ou sorrir) ou um serviço com liveness certificado.
- **GPS pode ser falsificado** com apps no Android. Dá para somar um **QR code dinâmico por sala**.
- **LGPD:** biometria é dado sensível. Antes de usar com os 50 professores, peça o aval do jurídico ou encarregado de dados da instituição e defina o prazo de guarda.
- **Integração** com o sistema acadêmico para usar a matrícula e a senha oficiais, e com a **grade de horários**, para marcar atraso e falta automaticamente.
- **Notificações** para a coordenação quando chegar uma justificativa.

---

## Estrutura

```
index.html                  telas (um único app)
css/styles.css              visual (claro/escuro, celular e computador, impressão)
js/config.js                ← o único arquivo que você edita
js/api.js                   Supabase + modo demonstração
js/face.js                  reconhecimento facial com prova de vida
js/app.js                   telas e fluxo
sw.js, manifest.webmanifest instalação no celular (PWA)
supabase/schema.sql         banco, regras de segurança e funções
scripts/importar-professores.mjs + professores.csv
```

Bibliotecas, carregadas por CDN: `@supabase/supabase-js@2.119.0` e `@vladmandic/face-api@1.7.15`.
