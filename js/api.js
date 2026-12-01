// =====================================================================
// Camada de dados. Duas implementações com os mesmos métodos:
//  - SupaApi: Supabase (servidor real, vários aparelhos)
//  - DemoApi: modo demonstração (só este navegador)
// =====================================================================
(function () {
  const COLS = "id, matricula, nome, papel, face_cadastrada_em, consentimento_em, senha_trocada_em, ativo, criado_em";

  function erro(e) {
    const m = (e && e.message) || String(e || "Erro desconhecido");
    if (/Invalid login credentials/i.test(m)) return new Error("Matrícula ou senha incorretos.");
    if (/rate limit|too many requests|429/i.test(m)) return new Error("Muitas tentativas seguidas. Por segurança, aguarde 5 minutos e tente de novo.");
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return new Error("Sem conexão com o servidor. Verifique a internet.");
    if (/should be different from the old password/i.test(m)) return new Error("A nova senha precisa ser diferente da atual.");
    if (/Password should be at least|weak/i.test(m)) return new Error("Senha fraca. Use pelo menos 6 caracteres.");
    return new Error(m);
  }

  // ---------------------------------------------------------- Supabase
  class SupaApi {
    constructor(cfg) {
      this.modo = "servidor";
      this.cfg = cfg;
      this.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true }
      });
    }
    email(m) { return `${String(m).trim().toLowerCase()}@${this.cfg.EMAIL_DOMINIO}`; }
    async rpc(nome, args) {
      const { data, error } = await this.sb.rpc(nome, args);
      if (error) throw erro(error);
      return data;
    }
    async login(matricula, senha) {
      const { error } = await this.sb.auth.signInWithPassword({ email: this.email(matricula), password: senha });
      if (error) throw erro(error);
      return this.meuPerfil();
    }
    async sessao() {
      const { data } = await this.sb.auth.getSession();
      if (!data.session) return null;
      try { return await this.meuPerfil(); } catch { return null; }
    }
    async meuPerfil() {
      const { data: u } = await this.sb.auth.getUser();
      if (!u || !u.user) throw new Error("Sessão expirada.");
      const { data, error } = await this.sb.from("perfis").select(COLS).eq("id", u.user.id).single();
      if (error) throw erro(error);
      if (!data.ativo) { await this.sair(); throw new Error("Usuário desativado."); }
      return data;
    }
    async sair() { await this.sb.auth.signOut(); }
    async agora() { return new Date(await this.rpc("agora")); }
    async salvarFace(descritor) { return this.rpc("salvar_face", { p_descritor: Array.from(descritor) }); }
    async registrar({ lat, lng, precisao, descritor, justificativa }) {
      return this.rpc("registrar_presenca", {
        p_lat: lat ?? null, p_lng: lng ?? null, p_precisao: precisao ?? null,
        p_descritor: descritor ? Array.from(descritor) : null,
        p_justificativa: justificativa || null
      });
    }
    async meusRegistros(limite = 12) {
      const { data: u } = await this.sb.auth.getUser();
      const { data, error } = await this.sb.from("registros").select("*")
        .eq("perfil_id", u.user.id).order("registrado_em", { ascending: false }).limit(limite);
      if (error) throw erro(error);
      return data;
    }
    async config() {
      const { data, error } = await this.sb.from("config").select("*").eq("id", 1).single();
      if (error) throw erro(error);
      return data;
    }
    async salvarConfig(c) {
      return this.rpc("salvar_config", { p_nome: c.campus_nome, p_lat: c.campus_lat, p_lng: c.campus_lng,
        p_raio: c.raio_m, p_precisao_max: c.precisao_max_m });
    }
    async perfis() {
      const { data, error } = await this.sb.from("perfis").select(COLS).order("nome");
      if (error) throw erro(error);
      return data;
    }
    async registrosPeriodo(ini, fim) {
      const { data, error } = await this.sb.from("registros").select("*")
        .gte("dia", ini).lte("dia", fim).order("registrado_em");
      if (error) throw erro(error);
      return data;
    }
    async analisar(id, aprovar) { return this.rpc("analisar_registro", { p_id: id, p_aprovar: aprovar }); }
    async resetarFace(id) { return this.rpc("resetar_face", { p_perfil: id }); }
    async trocarSenha(nova) {
      const { error } = await this.sb.auth.updateUser({ password: nova });
      if (error) throw erro(error);
      await this.rpc("marcar_senha_trocada", {});
      return { ok: true };
    }
    assinar(cb) {
      const ch = this.sb.channel("registros-painel")
        .on("postgres_changes", { event: "*", schema: "public", table: "registros" }, (p) => cb(p.new || p.old))
        .subscribe();
      return () => this.sb.removeChannel(ch);
    }
  }

  // ---------------------------------------------------------- Demonstração
  const CHAVE = "fd_demo_v4";
  const SESSAO = "fd_demo_sessao";

  function semente() {
    const p = (id, matricula, nome, papel) => ({ id, matricula, nome, papel, senha: "123456",
      face_descritor: null, face_cadastrada_em: null, consentimento_em: null, senha_trocada_em: null, ativo: true,
      criado_em: new Date().toISOString() });
    return {
      seq: 1,
      config: { id: 1, campus_nome: "UNIFACID Wyden · Horto", campus_lat: -5.0692048, campus_lng: -42.7788554,
        raio_m: 150, precisao_max_m: 100, limiar_face: 0.45 },
      perfis: [
        p("demo-1001", "1001", "Professor 1", "professor"),
        p("demo-1002", "1002", "Professor 2", "professor"),
        p("demo-1003", "1003", "Professor 3", "professor"),
        p("demo-5001", "5001", "Coordenador", "coordenador"),
        p("demo-9001", "9001", "Reitora", "reitora")
      ],
      registros: []
    };
  }

  function haversine(lat1, lng1, lat2, lng2) {
    const r = (x) => (x * Math.PI) / 180;
    const a = Math.sin(r(lat2 - lat1) / 2) ** 2 +
      Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(a));
  }
  function distFace(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
    return Math.sqrt(s);
  }

  class DemoApi {
    constructor(cfg) {
      this.modo = "demo";
      this.cfg = cfg;
      this.ouvintes = new Set();
      try {
        this.canal = new BroadcastChannel("fd_demo");
        this.canal.onmessage = (e) => this.ouvintes.forEach((f) => f(e.data));
      } catch { this.canal = null; }
    }
    ler() {
      try { const d = JSON.parse(localStorage.getItem(CHAVE)); if (d && d.perfis) return d; } catch {}
      const d = semente(); this.gravar(d); return d;
    }
    gravar(d) { try { localStorage.setItem(CHAVE, JSON.stringify(d)); } catch {} }
    restaurar() { this.gravar(semente()); try { localStorage.removeItem(SESSAO); } catch {} }
    eu(d) {
      let id = null; try { id = localStorage.getItem(SESSAO); } catch {}
      const p = (d || this.ler()).perfis.find((x) => x.id === id);
      if (!p) throw new Error("Sessão expirada.");
      return p;
    }
    publico(p) { const { senha, face_descritor, ...r } = p; return r; }
    admin() { const p = this.eu(); if (!["coordenador", "reitora"].includes(p.papel)) throw new Error("Sem permissão."); return p; }
    avisar(r) { this.ouvintes.forEach((f) => f(r)); if (this.canal) this.canal.postMessage(r); }
    diaHoje() { return new Intl.DateTimeFormat("en-CA", { timeZone: this.cfg.FUSO }).format(new Date()); }

    async login(matricula, senha) {
      const d = this.ler();
      const p = d.perfis.find((x) => x.matricula === String(matricula).trim());
      if (!p || p.senha !== senha) throw new Error("Matrícula ou senha incorretos.");
      localStorage.setItem(SESSAO, p.id);
      return this.publico(p);
    }
    async sessao() { try { return this.publico(this.eu()); } catch { return null; } }
    async meuPerfil() { return this.publico(this.eu()); }
    async sair() { try { localStorage.removeItem(SESSAO); } catch {} }
    async agora() { return new Date(); }
    async salvarFace(descritor) {
      const d = this.ler(); const p = this.eu(d);
      if (p.face_descritor) throw new Error("O rosto já está cadastrado. Peça à coordenação para refazer o cadastro.");
      if (!descritor || descritor.length !== 128) throw new Error("Leitura facial inválida.");
      p.face_descritor = Array.from(descritor);
      p.face_cadastrada_em = new Date().toISOString();
      p.consentimento_em = p.consentimento_em || p.face_cadastrada_em;
      this.gravar(d);
      return { ok: true };
    }
    async registrar({ lat, lng, precisao, descritor, justificativa }) {
      const d = this.ler(); const p = this.eu(d); const c = d.config;
      if (!p.face_descritor) throw new Error("Faça o cadastro facial primeiro.");
      if (c.campus_lat == null) throw new Error("A localização do campus ainda não foi configurada pela coordenação.");
      let dist = null, face = null, localOk = false, rostoOk = false;
      if (lat != null && lng != null) {
        dist = haversine(c.campus_lat, c.campus_lng, lat, lng);
        localOk = dist <= c.raio_m && (precisao ?? 9999) <= c.precisao_max_m;
      }
      if (descritor && descritor.length === 128) {
        face = distFace(p.face_descritor, descritor);
        rostoOk = face <= (this.cfg.FACE_LIMIAR || c.limiar_face);
      }
      const just = (justificativa || "").trim();
      let status;
      if (localOk && rostoOk) status = "valido";
      else if (just) status = "pendente";
      else return { ok: false, local_ok: localOk, face_ok: rostoOk,
        distancia_m: dist == null ? null : Math.round(dist), precisao_m: precisao == null ? null : Math.round(precisao),
        raio_m: c.raio_m, precisao_max_m: c.precisao_max_m };
      const dia = this.diaHoje();
      const ult = d.registros.filter((r) => r.perfil_id === p.id && r.dia === dia && r.status !== "recusado").pop();
      const reg = { id: d.seq++, perfil_id: p.id, tipo: ult && ult.tipo === "entrada" ? "saida" : "entrada",
        registrado_em: new Date().toISOString(), dia, lat, lng, precisao_m: precisao, distancia_m: dist,
        face_distancia: face, local_ok: localOk, face_ok: rostoOk, status, justificativa: just || null,
        analisado_por: null, analisado_em: null };
      d.registros.push(reg); this.gravar(d); this.avisar(reg);
      return { ok: true, registro: reg };
    }
    async meusRegistros(limite = 12) {
      const d = this.ler(); const p = this.eu(d);
      return d.registros.filter((r) => r.perfil_id === p.id).reverse().slice(0, limite);
    }
    async config() { return { ...this.ler().config }; }
    async salvarConfig(c) {
      this.admin(); const d = this.ler();
      if (c.raio_m < 30 || c.raio_m > 2000) throw new Error("Raio deve ficar entre 30 e 2000 m.");
      Object.assign(d.config, { campus_nome: c.campus_nome || d.config.campus_nome, campus_lat: c.campus_lat,
        campus_lng: c.campus_lng, raio_m: c.raio_m, precisao_max_m: Math.max(20, c.precisao_max_m) });
      this.gravar(d); return { ok: true };
    }
    async perfis() {
      this.admin();
      return this.ler().perfis.map((p) => this.publico(p)).sort((a, b) => a.nome.localeCompare(b.nome));
    }
    async registrosPeriodo(ini, fim) {
      this.admin();
      return this.ler().registros.filter((r) => r.dia >= ini && r.dia <= fim);
    }
    async analisar(id, aprovar) {
      const a = this.admin(); const d = this.ler();
      const r = d.registros.find((x) => x.id === id && x.status === "pendente");
      if (!r) throw new Error("Registro não está pendente.");
      r.status = aprovar ? "aprovado" : "recusado"; r.analisado_por = a.id; r.analisado_em = new Date().toISOString();
      this.gravar(d); this.avisar(r); return { ok: true };
    }
    async trocarSenha(nova) {
      const d = this.ler(); const p = this.eu(d);
      if (nova === p.senha) throw new Error("A nova senha precisa ser diferente da atual.");
      p.senha = nova; p.senha_trocada_em = new Date().toISOString();
      this.gravar(d); return { ok: true };
    }
    async resetarFace(id) {
      this.admin(); const d = this.ler();
      const p = d.perfis.find((x) => x.id === id);
      if (p) { p.face_descritor = null; p.face_cadastrada_em = null; }
      this.gravar(d); return { ok: true };
    }
    assinar(cb) { this.ouvintes.add(cb); return () => this.ouvintes.delete(cb); }
  }

  window.criarApi = function (cfg) {
    if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) return new SupaApi(cfg);
    return new DemoApi(cfg);
  };
  window.Geo = { haversine };
})();
