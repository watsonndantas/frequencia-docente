// =====================================================================
// Configuração do app. É o ÚNICO arquivo que você precisa editar.
//
// Deixe SUPABASE_URL vazio para rodar em MODO DEMONSTRAÇÃO
// (tudo fica salvo só neste navegador; bom para ensaiar a apresentação).
// =====================================================================
window.APP_CONFIG = {
  // Supabase > Project Settings > API (ou Data API)
  SUPABASE_URL: "https://kbvopfgcgcqmccgpuwqj.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_zV_AA9BpK8E0e_xE-AWHdg_xEHzNcq3", // chave pública (publishable): pode ficar no código

  // A matrícula vira login: 1001 -> 1001@frequencia.local
  // Use o mesmo domínio no script de importação dos professores.
  EMAIL_DOMINIO: "frequencia.local",

  INSTITUICAO: "UNIFACID",
  NOME_APP: "Frequência Docente",
  FUSO: "America/Fortaleza",

  // Reconhecimento facial (biblioteca carregada pela internet)
  FACE_API_URL: "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js",
  FACE_MODELOS_URL: "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/",
  FACE_LIMIAR: 0.45 // só usado no modo demonstração; no servidor vale o da tabela config
};
