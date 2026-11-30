// =====================================================================
// Importa professores da planilha para o Supabase.
//
// 1) No Excel, preencha professores.csv (colunas: matricula;nome;senha;papel)
//    e salve como "CSV UTF-8 (separado por vírgulas)". Pode ser ; ou ,
// 2) No terminal (WSL), dentro da pasta do projeto:
//      export SUPABASE_URL="https://xxxx.supabase.co"
//      export SUPABASE_SERVICE_ROLE_KEY="chave secreta (sb_secret_... ou service_role)"
//      node scripts/importar-professores.mjs scripts/professores.csv
//
// A chave service_role dá acesso total ao banco: NUNCA coloque no config.js
// nem suba para o GitHub. Ela só é usada aqui, no seu computador.
// Rodar de novo atualiza nome/senha/papel de quem já existe.
// =====================================================================
import { readFileSync } from "node:fs";

const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const DOMINIO = process.env.EMAIL_DOMINIO || "frequencia.local"; // igual ao config.js
const arquivo = process.argv[2] || "scripts/professores.csv";

if (!URL_ || !KEY) {
  console.error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY antes de rodar.");
  process.exit(1);
}

const texto = readFileSync(arquivo, "utf8").replace(/^﻿/, "");
const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
const sep = linhas[0].includes(";") ? ";" : ",";
const cab = linhas[0].split(sep).map((c) => c.trim().toLowerCase());
const idx = (n) => cab.indexOf(n);
for (const c of ["matricula", "nome", "senha"]) {
  if (idx(c) < 0) { console.error(`Coluna "${c}" não encontrada. Cabeçalho esperado: matricula;nome;senha;papel`); process.exit(1); }
}

// Chave antiga (service_role, começa com eyJ) vai também no Authorization; a nova (sb_secret_) só no apikey.
const h = { apikey: KEY, "Content-Type": "application/json", ...(KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {}) };

async function existentes() {
  const mapa = new Map();
  for (let page = 1; page < 50; page++) {
    const r = await fetch(`${URL_}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: h });
    const j = await r.json();
    const lista = j.users || [];
    lista.forEach((u) => mapa.set(u.email, u.id));
    if (lista.length < 200) break;
  }
  return mapa;
}

const ja = await existentes();
let ok = 0, falhas = 0;

for (const linha of linhas.slice(1)) {
  const col = linha.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
  const matricula = col[idx("matricula")];
  const nome = col[idx("nome")];
  const senha = col[idx("senha")];
  const papel = (idx("papel") >= 0 && col[idx("papel")]) ? col[idx("papel")].toLowerCase() : "professor";
  if (!matricula) continue;
  if (!["professor", "coordenador", "reitora"].includes(papel)) { console.log(`✗ ${matricula}: papel "${papel}" inválido`); falhas++; continue; }
  if (!senha || senha.length < 6) { console.log(`✗ ${matricula}: a senha precisa ter pelo menos 6 caracteres`); falhas++; continue; }

  const email = `${matricula.toLowerCase()}@${DOMINIO}`;
  const meta = { matricula, nome, papel };
  const id = ja.get(email);

  if (id) {
    const r = await fetch(`${URL_}/auth/v1/admin/users/${id}`, {
      method: "PUT", headers: h, body: JSON.stringify({ password: senha, user_metadata: meta })
    });
    const r2 = await fetch(`${URL_}/rest/v1/perfis?id=eq.${id}`, {
      method: "PATCH", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ nome, papel })
    });
    if (r.ok && r2.ok) { console.log(`↻ ${matricula} ${nome} (${papel}) atualizado`); ok++; }
    else { console.log(`✗ ${matricula}: ${await r.text()} ${await r2.text()}`); falhas++; }
  } else {
    const r = await fetch(`${URL_}/auth/v1/admin/users`, {
      method: "POST", headers: h,
      body: JSON.stringify({ email, password: senha, email_confirm: true, user_metadata: meta })
    });
    if (!r.ok) { console.log(`✗ ${matricula}: ${await r.text()}`); falhas++; continue; }
    const novo = await r.json();
    const novoId = novo.id || (novo.user && novo.user.id);
    const r2 = await fetch(`${URL_}/rest/v1/perfis?id=eq.${novoId}`, {
      method: "PATCH", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ nome, papel })
    });
    if (r2.ok) { console.log(`✓ ${matricula} ${nome} (${papel}) criado`); ok++; }
    else { console.log(`✗ ${matricula}: usuário criado, mas o perfil não atualizou: ${await r2.text()}`); falhas++; }
  }
}
console.log(`\nConcluído: ${ok} ok, ${falhas} com erro.`);
