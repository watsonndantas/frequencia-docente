// =====================================================================
// Frequência Docente — telas
//  Professor:   registra entrada e saída (localização + rosto)
//  Coordenador: registra a própria presença + relatório + ajustes
//  Reitora:     somente relatório
// =====================================================================
(function () {
  "use strict";
  const cfg = window.APP_CONFIG;
  const SUPA_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js";
  const JSPDF_JS = "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js";
  const AUTOTABLE_JS = "https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.8/dist/jspdf.plugin.autotable.min.js";
  const LOGO = "icons/logo.png";
  const ROXO = [127, 32, 102], LARANJA = [255, 70, 36];
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const app = $("#app");

  const S = { api: null, perfil: null, conf: null, offset: 0, vista: "presenca",
    rel: { modo: "dia", dia: null, ini: null, fim: null }, timer: null, desassinar: null, cancelar: false };

  const TIPO = { entrada: "Entrada", saida: "Saída" };
  const CONFIRMADO = ["valido", "aprovado"];

  // ------------------------------------------------------------ tempo
  const agoraServ = () => new Date(Date.now() + S.offset);
  const fmt = (o) => new Intl.DateTimeFormat("pt-BR", { timeZone: cfg.FUSO, ...o });
  const fHora = (d) => fmt({ hour: "2-digit", minute: "2-digit" }).format(new Date(d));
  const fHoraSeg = (d) => fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(d));
  const maiuscula = (t) => t.replace(/^./, (c) => c.toUpperCase());
  const fDataLonga = (d) => maiuscula(fmt({ weekday: "long", day: "numeric", month: "long" }).format(d));
  const diaDe = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: cfg.FUSO }).format(new Date(d));
  const hoje = () => diaDe(agoraServ());
  const fDia = (dia) => dia.split("-").reverse().join("/");
  const dataDoDia = (dia) => new Date(dia + "T12:00:00Z");

  const papel = () => S.perfil && S.perfil.papel;
  const ehReitora = () => papel() === "reitora";
  const ehCoord = () => papel() === "coordenador";

  // ------------------------------------------------------------ avisos e janelas
  function toast(msg, cor = "dark") {
    const t = document.createElement("div");
    t.className = `toast show align-items-center text-bg-${cor} border-0 mb-2`;
    t.setAttribute("role", "status");
    t.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(msg)}</div></div>`;
    $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), 4000);
  }

  function janela(corpoHtml, botoes) {
    const m = $("#modal");
    m.innerHTML = `<div class="modal-fundo"><div class="card shadow" role="dialog" aria-modal="true">
      <div class="card-body">${corpoHtml}</div>
      <div class="card-footer bg-transparent border-0 d-flex gap-2 justify-content-end pb-3">${botoes}</div></div></div>`;
    return new Promise((res) => {
      m.onclick = (e) => {
        const b = e.target.closest("[data-r]");
        if (b || e.target.classList.contains("modal-fundo")) { m.innerHTML = ""; res(b ? b.dataset.r : null); }
      };
    });
  }
  async function confirmar(titulo, texto, ok = "Confirmar", cor = "primary") {
    const r = await janela(`<h5 class="mb-2">${esc(titulo)}</h5><p class="mb-0 text-body-secondary">${esc(texto)}</p>`,
      `<button class="btn btn-outline-secondary" data-r="nao">Cancelar</button><button class="btn btn-${cor}" data-r="sim">${esc(ok)}</button>`);
    return r === "sim";
  }

  function comoFunciona() {
    let passos;
    if (S.vista === "relatorio") passos = [
      ["bi-calendar", "Escolha <b>um dia</b> ou um <b>período</b>."],
      ["bi-table", "A lista mostra a hora de entrada e de saída de cada professor."],
      ["bi-file-earmark-pdf", "Toque em <b>Baixar PDF</b> para salvar ou imprimir o relatório."]].concat(ehCoord() ? [["bi-hand-index", "Quando um professor envia uma <b>justificativa</b>, ela aparece no topo do relatório para você aprovar ou recusar."]] : []);
    else if (S.vista === "ajustes") passos = [
      ["bi-geo-alt", "O registro só vale perto do <b>local da faculdade</b>."],
      ["bi-crosshair", "Para mudar o local, vá até a faculdade e toque em <b>Usar minha localização atual</b> e depois em <b>Salvar</b>."],
      ["bi-person-bounding-box", "Se um professor não for mais reconhecido, use <b>Refazer rosto</b>."]];
    else passos = [
      ["bi-box-arrow-in-right", "Ao chegar na faculdade, toque em <b>Registrar entrada</b>."],
      ["bi-camera", "Permita a localização e a câmera. Olhe para a câmera e vire o rosto quando o app pedir."],
      ["bi-box-arrow-right", "Ao sair, toque em <b>Registrar saída</b> e faça o mesmo."],
      ["bi-chat-left-text", "Se não funcionar, toque em <b>Enviar justificativa</b>. A coordenação aprova."]];
    janela(`<h5 class="mb-3">Como funciona</h5><ol class="list-unstyled mb-0 d-grid gap-3">${passos.map(([ic, t], i) =>
      `<li class="d-flex gap-3"><span class="badge rounded-circle text-bg-primary fs-6" style="width:2rem;height:2rem;display:grid;place-items:center">${i + 1}</span><span><i class="bi ${ic} me-1"></i>${t}</span></li>`).join("")}</ol>`,
      `<button class="btn btn-primary" data-r="ok">Entendi</button>`);
  }

  function carregarScript(src) {
    return new Promise((ok, falha) => {
      if ($$(`script[src="${src}"]`).length && src !== SUPA_JS) return ok();
      const s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = () => falha(new Error("Não foi possível carregar um componente. Verifique a internet."));
      document.head.appendChild(s);
    });
  }

  function faixaDemo() {
    return S.api && S.api.modo === "demo" ? `<div class="alert alert-warning rounded-0 py-1 mb-0 text-center small">Modo demonstração: os dados ficam só neste aparelho</div>` : "";
  }

  // Menu: coordenador tem 3 telas; reitora só relatório; professor só presença
  function topo() {
    const itens = ehCoord() ? [["presenca", "bi-person-check", "Presença"], ["relatorio", "bi-file-earmark-text", "Relatório"], ["ajustes", "bi-gear", "Ajustes"]] : [];
    return `${faixaDemo()}<nav class="navbar bg-white border-bottom sticky-top barra-marca">
      <div class="container-fluid gap-2">
        <span class="navbar-brand d-flex align-items-center gap-2 me-auto"><img src="${LOGO}" alt="UNIFACID Wyden" class="app-logo">
          <span class="fw-semibold d-none d-md-inline border-start ps-2" style="color:var(--marca)">${esc(cfg.NOME_APP)}</span></span>
        <button class="btn btn-sm btn-outline-secondary" id="ajuda" title="Como funciona"><i class="bi bi-question-lg"></i></button>
        <button class="btn btn-sm btn-outline-secondary" id="trocar-senha" title="Trocar senha"><i class="bi bi-key"></i></button>
        <button class="btn btn-sm btn-outline-secondary" id="sair" title="Sair"><i class="bi bi-box-arrow-right"></i></button>
      </div></nav>
      ${itens.length ? `<div class="bg-white border-bottom"><div class="container-lg"><ul class="nav nav-underline nav-fill">${itens.map(([k, ic, t]) =>
        `<li class="nav-item"><button class="nav-link py-3 ${S.vista === k ? "active" : ""}" data-vista="${k}"><i class="bi ${ic} me-1"></i>${t}</button></li>`).join("")}</ul></div></div>` : ""}`;
  }

  function ligarTopo() {
    $("#sair").onclick = async () => {
      if (!(await confirmar("Sair do aplicativo?", "Para entrar de novo, use sua matrícula e senha.", "Sair"))) return;
      await S.api.sair(); S.perfil = null; rota();
    };
    $("#ajuda").onclick = comoFunciona;
    $("#trocar-senha").onclick = () => telaTrocarSenha(true);
    $$("[data-vista]").forEach((b) => (b.onclick = () => { S.vista = b.dataset.vista; rota(); }));
  }

  function pararTudo() {
    if (S.timer) clearInterval(S.timer);
    S.timer = null;
    if (S.desassinar) { try { S.desassinar(); } catch {} S.desassinar = null; }
  }

  // ------------------------------------------------------------ início
  async function iniciar() {
    try {
      if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !window.supabase) await carregarScript(SUPA_JS);
      S.api = window.criarApi(cfg);
      S.perfil = await S.api.sessao();
    } catch (e) {
      app.innerHTML = `<div class="container estreito py-5"><div class="alert alert-danger">${esc(e.message)}</div>
        <button class="btn btn-primary w-100" id="recarregar">Tentar de novo</button></div>`;
      $("#recarregar").onclick = () => location.reload();
      return;
    }
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
    rota();
  }

  async function rota() {
    pararTudo();
    if (!S.perfil) return telaLogin();
    app.innerHTML = `<div class="d-flex justify-content-center align-items-center vh-100"><div class="spinner-border text-primary"></div></div>`;
    try { S.offset = (await S.api.agora()).getTime() - Date.now(); } catch { S.offset = 0; }
    try { S.conf = await S.api.config(); } catch { S.conf = null; }
    if (!S.rel.dia) { S.rel.dia = hoje(); S.rel.ini = hoje().slice(0, 8) + "01"; S.rel.fim = hoje(); }

    if (!S.perfil.senha_trocada_em) return telaTrocarSenha(false);
    if (ehReitora()) { S.vista = "relatorio"; return telaRelatorio(); }
    if (!ehCoord()) S.vista = "presenca";
    if (S.vista === "relatorio") return telaRelatorio();
    if (S.vista === "ajustes") return telaAjustes();
    if (!S.perfil.face_cadastrada_em) return telaPrimeiroAcesso();
    return telaPresenca();
  }

  // ------------------------------------------------------------ login
  function telaLogin() {
    const demo = S.api.modo === "demo";
    app.innerHTML = `${faixaDemo()}<main class="container estreito py-5">
      <div class="text-center mb-4"><img src="${LOGO}" alt="UNIFACID Wyden" class="login-logo mb-3">
        <h1 class="h4 fw-bold mb-0" style="color:var(--marca)">${esc(cfg.NOME_APP)}</h1><p class="text-body-secondary">Registro de presença dos professores</p></div>
      <div class="card shadow-sm border-0"><div class="card-body p-4">
        <form id="f" novalidate>
          <div id="err"></div>
          <div class="mb-3"><label for="mat" class="form-label fw-semibold">Matrícula</label>
            <input id="mat" class="form-control form-control-lg" inputmode="numeric" autocomplete="username" autocapitalize="off" required></div>
          <div class="mb-4"><label for="sen" class="form-label fw-semibold">Senha</label>
            <div class="input-group input-group-lg"><input id="sen" type="password" class="form-control" autocomplete="current-password" required>
            <button type="button" class="btn btn-outline-secondary" id="ver" aria-label="Mostrar senha"><i class="bi bi-eye"></i></button></div></div>
          <button class="btn btn-primary btn-lg w-100" id="entrar" type="submit"><i class="bi bi-box-arrow-in-right me-1"></i> Entrar</button>
        </form></div></div>
      ${demo ? `<p class="small text-body-secondary text-center mt-3">Teste: professores 1001, 1002, 1003 · coordenador 5001 · reitora 9001 · senha 123456</p>` : ""}
    </main>`;
    $("#ver").onclick = () => {
      const s = $("#sen"); const mostra = s.type === "password";
      s.type = mostra ? "text" : "password"; $("#ver").innerHTML = `<i class="bi bi-eye${mostra ? "-slash" : ""}"></i>`;
    };
    $("#f").onsubmit = async (e) => {
      e.preventDefault();
      const mat = $("#mat").value.trim(), sen = $("#sen").value;
      if (!mat || !sen) { $("#err").innerHTML = `<div class="alert alert-danger py-2">Digite sua matrícula e sua senha.</div>`; return; }
      const b = $("#entrar"); b.disabled = true; b.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Entrando…`;
      try {
        S.perfil = await S.api.login(mat, sen);
        S.vista = ehReitora() ? "relatorio" : "presenca";
        rota();
      } catch (er) {
        $("#err").innerHTML = `<div class="alert alert-danger py-2">${esc(er.message)}</div>`;
        b.disabled = false; b.innerHTML = `<i class="bi bi-box-arrow-in-right me-1"></i> Entrar`;
      }
    };
    $("#mat").focus();
  }

  // ------------------------------------------------------------ troca de senha (obrigatória no primeiro acesso)
  function telaTrocarSenha(voluntaria) {
    pararTudo();
    const campo = (id, rotulo, ac) => `<div class="mb-3"><label for="${id}" class="form-label fw-semibold">${rotulo}</label>
      <div class="input-group input-group-lg"><input id="${id}" type="password" class="form-control" autocomplete="${ac}" minlength="8" required>
      <button type="button" class="btn btn-outline-secondary" data-ver="${id}" aria-label="Mostrar senha"><i class="bi bi-eye"></i></button></div></div>`;
    app.innerHTML = `${voluntaria ? topo() : faixaDemo()}<main class="container estreito py-4">
      ${voluntaria ? "" : `<div class="text-center mb-3"><img src="${LOGO}" alt="UNIFACID Wyden" class="login-logo"></div>`}
      <div class="card border-0 shadow-sm"><div class="card-body p-4">
        <div class="d-flex align-items-center gap-3 mb-3"><span class="icone-grande bg-primary-subtle text-primary m-0" style="width:56px;height:56px;font-size:1.6rem"><i class="bi bi-key"></i></span>
          <div><h1 class="h4 fw-bold mb-0">${voluntaria ? "Trocar senha" : "Crie a sua senha"}</h1>
          <div class="text-body-secondary">${voluntaria ? esc(S.perfil.nome) : `Olá, ${esc(S.perfil.nome)}! Este é o seu primeiro acesso.`}</div></div></div>
        ${voluntaria ? "" : `<p>Por segurança, troque a senha provisória por uma que só você saiba.</p>`}
        <form id="fs" novalidate>
          <div id="err"></div>
          ${campo("nova", "Nova senha", "new-password")}
          ${campo("repete", "Repita a nova senha", "new-password")}
          <ul class="small text-body-secondary mb-4 ps-3">
            <li>Pelo menos 8 caracteres, com letras e números</li><li>Diferente de 123456 e da sua matrícula</li></ul>
          <button class="btn btn-primary btn-lg w-100" id="salvar-senha" type="submit"><i class="bi bi-check-lg me-1"></i> Salvar nova senha</button>
          ${voluntaria ? `<button type="button" class="btn btn-link text-body-secondary w-100 mt-2" id="cancelar-senha">Cancelar</button>`
            : `<button type="button" class="btn btn-link text-body-secondary w-100 mt-2" id="sair-senha">Sair</button>`}
        </form></div></div></main>`;
    if (voluntaria) ligarTopo();
    $$("[data-ver]").forEach((b) => (b.onclick = () => {
      const i = $("#" + b.dataset.ver); const mostra = i.type === "password";
      i.type = mostra ? "text" : "password"; b.innerHTML = `<i class="bi bi-eye${mostra ? "-slash" : ""}"></i>`;
    }));
    const c = $("#cancelar-senha"); if (c) c.onclick = () => rota();
    const s = $("#sair-senha"); if (s) s.onclick = async () => { await S.api.sair(); S.perfil = null; rota(); };
    $("#fs").onsubmit = async (e) => {
      e.preventDefault();
      const nova = $("#nova").value, rep = $("#repete").value;
      const erro = (t) => { $("#err").innerHTML = `<div class="alert alert-danger py-2">${esc(t)}</div>`; };
      if (nova.length < 8 || !/[A-Za-zÀ-ÿ]/.test(nova) || !/[0-9]/.test(nova)) return erro("A senha precisa ter pelo menos 8 caracteres, com letras e números.");
      if (/^(.)\1+$/.test(nova) || /^(12345678|123456789|abcd1234|senha123|unifacid1)/i.test(nova)) return erro("Essa senha é muito fácil de adivinhar. Escolha outra.");
      if (nova === "123456" || nova === S.perfil.matricula) return erro("Escolha uma senha diferente de 123456 e da sua matrícula.");
      if (nova !== rep) return erro("As duas senhas não são iguais.");
      const b = $("#salvar-senha"); b.disabled = true; b.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Salvando…`;
      try {
        await S.api.trocarSenha(nova);
        S.perfil = await S.api.meuPerfil();
        toast("Senha alterada!", "success");
        rota();
      } catch (er) {
        erro(er.message);
        b.disabled = false; b.innerHTML = `<i class="bi bi-check-lg me-1"></i> Salvar nova senha`;
      }
    };
    $("#nova").focus();
  }

  // ------------------------------------------------------------ primeiro acesso: termo + rosto
  function telaPrimeiroAcesso() {
    app.innerHTML = `${topo()}<main class="container estreito py-4">
      <h1 class="h4 fw-bold">Bem-vindo(a), ${esc(S.perfil.nome)}!</h1>
      <p class="text-body-secondary">Antes do primeiro registro, precisamos cadastrar o seu rosto. Leva uns 15 segundos.</p>
      <div class="card border-0 shadow-sm mb-3"><ul class="list-group list-group-flush">
        <li class="list-group-item d-flex gap-3"><i class="bi bi-person-bounding-box fs-4 text-primary"></i><span>Guardamos só um código do seu rosto, <b>não a foto</b>.</span></li>
        <li class="list-group-item d-flex gap-3"><i class="bi bi-geo-alt fs-4 text-primary"></i><span>A localização é usada só na hora do registro.</span></li>
        <li class="list-group-item d-flex gap-3"><i class="bi bi-eye fs-4 text-primary"></i><span>Quem vê os registros: coordenação e reitoria.</span></li>
      </ul></div>
      <div class="form-check mb-3"><input class="form-check-input" type="checkbox" id="aceito">
        <label class="form-check-label" for="aceito">Autorizo o uso do meu rosto e da minha localização para o controle de frequência (LGPD).</label></div>
      <button class="btn btn-primary btn-lg w-100" id="seguir" disabled><i class="bi bi-camera me-1"></i> Cadastrar meu rosto</button>
    </main>`;
    ligarTopo();
    $("#aceito").onchange = (e) => { $("#seguir").disabled = !e.target.checked; };
    $("#seguir").onclick = telaCadastroRosto;
  }

  function telaCadastroRosto() {
    S.cancelar = false;
    app.innerHTML = `${topo()}<main class="container estreito py-4">
      <h1 class="h4 fw-bold mb-1">Cadastro do rosto</h1>
      <p class="text-body-secondary">Fique num lugar iluminado, sem boné ou óculos escuros.</p>
      <div id="area" class="mb-3"></div>
      <button class="btn btn-primary btn-lg w-100" id="comecar"><i class="bi bi-play-fill me-1"></i> Começar</button>
    </main>`;
    ligarTopo();
    $("#comecar").onclick = async () => {
      $("#comecar").hidden = true;
      try {
        const d = await capturarRosto($("#area"), "cadastro");
        $("#area").innerHTML = `<div class="text-center py-4"><div class="spinner-border text-primary"></div><p class="mt-2">Salvando…</p></div>`;
        await S.api.salvarFace(d);
        S.perfil = await S.api.meuPerfil();
        toast("Rosto cadastrado!", "success");
        S.vista = "presenca"; rota();
      } catch (e) {
        if (e.message === "cancelado") return;
        $("#area").innerHTML = `<div class="alert alert-warning">${esc(e.message)}</div>`;
        $("#comecar").hidden = false; $("#comecar").innerHTML = `<i class="bi bi-arrow-repeat me-1"></i> Tentar de novo`;
      }
    };
  }

  async function capturarRosto(el, modo) {
    el.innerHTML = `<div class="instrucao mb-2" id="instr">Preparando a câmera…</div>
      <div class="camera" id="cam"><video autoplay muted playsinline></video><div class="oval"></div>
      <div class="progress"><div class="progress-bar" id="bar" style="width:0%"></div></div></div>`;
    const video = $("video", el);
    try {
      await window.FaceKit.carregar();
      if (S.cancelar) throw new Error("cancelado");
      await window.FaceKit.abrirCamera(video);
      return await window.FaceKit.capturar(video, {
        modo, cancelado: () => S.cancelar,
        aoPasso: (txt, p) => {
          const i = $("#instr", el), b = $("#bar", el), c = $("#cam", el);
          if (i) i.textContent = txt;
          if (b) b.style.width = Math.round(p * 100) + "%";
          if (c) c.classList.toggle("ok", p >= 1);
        }
      });
    } finally { window.FaceKit.fecharCamera(); }
  }

  function obterPosicao(maxMs = 9000) {
    return new Promise((ok, falha) => {
      if (!navigator.geolocation) return falha(new Error("Este celular não informa a localização."));
      let melhor = null, fim = false;
      const terminar = () => {
        if (fim) return; fim = true; navigator.geolocation.clearWatch(id); clearTimeout(t);
        melhor ? ok(melhor) : falha(new Error("Não conseguimos sua localização. Ligue a localização do celular."));
      };
      const id = navigator.geolocation.watchPosition((p) => {
        if (!melhor || p.coords.accuracy < melhor.accuracy) melhor = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy };
        if (melhor.accuracy <= 25) terminar();
      }, (e) => {
        if (fim) return; fim = true; navigator.geolocation.clearWatch(id); clearTimeout(t);
        if (melhor) return ok(melhor);
        falha(new Error(e.code === 1 ? "A localização foi bloqueada. Libere a localização para este site." : "Não conseguimos sua localização. Ligue a localização do celular."));
      }, { enableHighAccuracy: true, timeout: maxMs, maximumAge: 0 });
      const t = setTimeout(terminar, maxMs);
    });
  }

  // ------------------------------------------------------------ presença (professor e coordenador)
  async function telaPresenca() {
    let regs = [];
    try { regs = await S.api.meusRegistros(40); } catch (e) { toast(e.message, "danger"); }
    regs = regs.filter((r) => r.status !== "recusado" || r.dia === hoje());
    const dHoje = hoje();
    const deHoje = regs.filter((r) => r.dia === dHoje).sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const ativos = deHoje.filter((r) => r.status !== "recusado");
    const proximo = ativos.length && ativos[ativos.length - 1].tipo === "entrada" ? "saida" : "entrada";
    const semCampus = !S.conf || S.conf.campus_lat == null;
    const anteriores = regs.filter((r) => r.dia !== dHoje).slice(0, 10);

    app.innerHTML = `${topo()}<main class="container estreito py-4">
      <p class="text-body-secondary mb-0">Olá, <b class="text-body">${esc(S.perfil.nome)}</b></p>
      <div class="text-center my-4"><div class="relogio" id="hora">--:--</div><div class="text-body-secondary mt-1" id="data"></div></div>
      ${semCampus ? `<div class="alert alert-warning">A coordenação ainda não definiu o local da faculdade.</div>` : ""}
      <button class="btn ${proximo === "saida" ? "btn-destaque" : "btn-primary"} btn-registrar w-100 shadow" id="registrar" ${semCampus ? "disabled" : ""}>
        <i class="bi ${proximo === "saida" ? "bi-box-arrow-right" : "bi-box-arrow-in-right"} me-2"></i>Registrar ${proximo === "saida" ? "saída" : "entrada"}</button>
      <div class="card border-0 shadow-sm mt-4"><div class="card-header bg-white fw-semibold">Hoje</div>
        ${listaRegistros(deHoje, "Você ainda não registrou hoje.")}</div>
      ${anteriores.length ? `<details class="mt-3"><summary class="text-body-secondary">Ver dias anteriores</summary>
        <div class="card border-0 shadow-sm mt-2">${listaRegistros(anteriores, "", true)}</div></details>` : ""}
    </main>`;
    ligarTopo();
    const tique = () => {
      const h = $("#hora"); if (!h) return;
      const d = agoraServ(); const p = fHoraSeg(d).split(":");
      h.innerHTML = `${p[0]}:${p[1]}<small>:${p[2]}</small>`;
      $("#data").textContent = fDataLonga(d);
    };
    tique(); S.timer = setInterval(tique, 1000);
    $("#registrar").onclick = () => fluxoRegistro(proximo);
  }

  function listaRegistros(lista, vazio, comDia) {
    if (!lista.length) return `<div class="card-body text-body-secondary">${vazio}</div>`;
    return `<ul class="list-group list-group-flush">${lista.map((r) => `<li class="list-group-item d-flex align-items-center gap-3">
      <i class="bi ${r.tipo === "entrada" ? "bi-box-arrow-in-right text-primary" : "bi-box-arrow-right"} fs-5" ${r.tipo === "saida" ? 'style="color:var(--destaque)"' : ""}></i>
      <span class="flex-grow-1">${TIPO[r.tipo]}${comDia ? ` <small class="text-body-secondary">· ${fDia(r.dia)}</small>` : ""}</span>
      ${r.status === "pendente" ? `<span class="badge rounded-pill text-bg-warning">Aguardando aprovação</span>` : r.status === "recusado" ? `<span class="badge rounded-pill text-bg-danger">Recusada</span>` : ""}
      <span class="fw-bold horas">${fHora(r.registrado_em)}</span></li>`).join("")}</ul>`;
  }

  // Registro: localização + rosto. Se algo falhar, o professor pode justificar e a coordenação aprova.
  async function fluxoRegistro(tipo) {
    pararTudo();
    S.cancelar = false;
    const rotulo = tipo === "saida" ? "saída" : "entrada";
    const f = document.createElement("div");
    f.className = "tela-cheia";
    f.innerHTML = `<main class="container estreito py-3">
      <div class="d-flex align-items-center mb-3"><h1 class="h4 fw-bold mb-0 me-auto">Registrar ${rotulo}</h1>
        <button class="btn btn-outline-secondary btn-sm" id="cancelar">Cancelar</button></div>
      <div id="local" class="mb-3"></div><div id="area"></div></main>`;
    document.body.appendChild(f);
    const voltar = () => { S.cancelar = true; window.FaceKit.fecharCamera(); f.remove(); rota(); };
    $("#cancelar", f).onclick = voltar;
    const area = $("#area", f), local = $("#local", f);
    const dados = { lat: null, lng: null, precisao: null, descritor: null };
    const carregando = (txt) => `<div class="text-center py-5"><div class="spinner-border text-primary" style="width:3rem;height:3rem"></div><p class="mt-3 fs-5">${txt}</p></div>`;

    // 1) localização — se não estiver na faculdade, nem abre a câmera
    area.innerHTML = carregando("Verificando se você está na faculdade…");
    try {
      const c = await obterPosicao();
      if (S.cancelar) return;
      Object.assign(dados, { lat: c.latitude, lng: c.longitude, precisao: c.accuracy });
      const dist = window.Geo.haversine(S.conf.campus_lat, S.conf.campus_lng, c.latitude, c.longitude);
      if (dist > S.conf.raio_m || c.accuracy > S.conf.precisao_max_m) {
        return falhou(c.accuracy > S.conf.precisao_max_m
          ? "O sinal de localização está fraco. Vá para perto de uma janela ou área aberta e tente de novo."
          : "Você não está na faculdade. O registro só pode ser feito no campus.", "bi-geo-alt");
      }
      local.innerHTML = `<div class="alert alert-success py-2 mb-0"><i class="bi bi-geo-alt-fill me-1"></i> Você está na faculdade</div>`;
    } catch (e) {
      if (S.cancelar) return;
      return falhou(e.message, "bi-geo-alt");
    }

    // 2) rosto
    try {
      dados.descritor = await capturarRosto(area, "verificacao");
      if (S.cancelar) return;
    } catch (e) {
      if (S.cancelar || e.message === "cancelado") return;
      return falhou(e.message, "bi-person-x");
    }

    // 3) servidor confere de novo (local + rosto) e grava com a hora dele
    area.innerHTML = carregando("Salvando…");
    try {
      const res = await S.api.registrar({ ...dados });
      if (res.ok) return resultado(res.registro);
      dados.problema = !res.face_ok ? "rosto" : "local";
      if (!res.face_ok) return falhou("Não reconhecemos o seu rosto. Tente de novo, de frente para a câmera e num lugar iluminado.", "bi-person-x");
      return falhou("Você não está na faculdade. O registro só pode ser feito no campus.", "bi-geo-alt");
    } catch (e) {
      return falhou(e.message, "bi-wifi-off");
    }

    function falhou(msg, icone) {
      local.innerHTML = "";
      area.innerHTML = `<div class="text-center py-4">
        <div class="icone-grande bg-danger-subtle text-danger"><i class="bi ${icone}"></i></div>
        <h2 class="h4 fw-bold">Presença não confirmada</h2>
        <p class="fs-5">${esc(msg)}</p>
        <button class="btn btn-primary btn-lg w-100 mb-2" id="de-novo"><i class="bi bi-arrow-repeat me-1"></i> Tentar de novo</button>
        <button class="btn btn-outline-primary btn-lg w-100 mb-2" id="justificar"><i class="bi bi-chat-left-text me-1"></i> Enviar justificativa</button>
        <button class="btn btn-link text-body-secondary w-100" id="voltar">Voltar</button></div>`;
      $("#de-novo", f).onclick = () => { f.remove(); fluxoRegistro(tipo); };
      $("#justificar", f).onclick = () => justificar(msg);
      $("#voltar", f).onclick = voltar;
    }

    function justificar(msg) {
      area.innerHTML = `<div class="card border-0 shadow-sm"><div class="card-body">
        <h2 class="h5 fw-bold mb-1">Justificativa</h2>
        <p class="text-body-secondary small mb-3">${esc(msg)}</p>
        <label for="just" class="form-label fw-semibold">Explique o que aconteceu</label>
        <textarea id="just" class="form-control mb-1" rows="4" maxlength="400" placeholder="Ex.: estou na sala 12 do bloco B e a localização não funcionou"></textarea>
        <div class="form-text mb-3">Sua ${rotulo} fica registrada com o horário de agora e a coordenação aprova ou recusa.</div>
        <button class="btn btn-primary btn-lg w-100 mb-2" id="enviar-just"><i class="bi bi-send me-1"></i> Enviar</button>
        <button class="btn btn-link text-body-secondary w-100" id="voltar2">Voltar</button></div></div>`;
      $("#voltar2", f).onclick = voltar;
      $("#enviar-just", f).onclick = async () => {
        const j = $("#just", f).value.trim();
        if (j.length < 5) { toast("Escreva o motivo em poucas palavras.", "danger"); return; }
        area.innerHTML = carregando("Enviando…");
        try {
          const res = await S.api.registrar({ ...dados, justificativa: j });
          if (res.ok) return resultado(res.registro);
          throw new Error("Não foi possível enviar. Tente de novo.");
        } catch (e) { falhou(e.message, "bi-wifi-off"); }
      };
    }

    function resultado(r) {
      local.innerHTML = "";
      $("#cancelar", f).hidden = true;
      const ok = r.status === "valido";
      area.innerHTML = `<div class="text-center py-4">
        <div class="icone-grande ${ok ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning"}"><i class="bi ${ok ? "bi-check-lg" : "bi-hourglass-split"}"></i></div>
        <h2 class="h3 fw-bold">${ok ? `${TIPO[r.tipo]} registrada!` : "Justificativa enviada"}</h2>
        ${ok ? "" : `<p class="mb-1">A coordenação vai aprovar ou recusar.</p>`}
        <div class="display-5 fw-bold horas">${fHora(r.registrado_em)}</div>
        <p class="text-body-secondary">${fDataLonga(new Date(r.registrado_em))}</p>
        <button class="btn btn-primary btn-lg w-100 mt-2" id="concluir">OK</button></div>`;
      $("#concluir", f).onclick = () => { f.remove(); rota(); };
    }
  }

  // ------------------------------------------------------------ relatório (coordenador e reitora)
  function intervalo() {
    return S.rel.modo === "dia" ? [S.rel.dia, S.rel.dia] : [S.rel.ini, S.rel.fim];
  }

  // Monta as linhas do relatório: uma por professor por dia
  function montarRelatorio(perfis, regs, ini, fim) {
    const profs = perfis.filter((p) => p.ativo && p.papel !== "reitora").sort((a, b) => a.nome.localeCompare(b.nome));
    const validos = regs.filter((r) => CONFIRMADO.includes(r.status)).sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const pendentes = regs.filter((r) => r.status === "pendente");
    const dias = [];
    for (let d = new Date(ini + "T12:00:00Z"); diaDe(d) <= fim && dias.length < 92; d.setUTCDate(d.getUTCDate() + 1)) dias.push(d.toISOString().slice(0, 10));
    const linhas = [];
    for (const dia of dias) for (const p of profs) {
      const meus = validos.filter((r) => r.dia === dia && r.perfil_id === p.id);
      const ent = meus.filter((r) => r.tipo === "entrada").map((r) => fHora(r.registrado_em));
      const sai = meus.filter((r) => r.tipo === "saida").map((r) => fHora(r.registrado_em));
      const ult = meus[meus.length - 1];
      const aguardando = pendentes.some((r) => r.dia === dia && r.perfil_id === p.id);
      let situacao = !ult ? "Ausente" : ult.tipo === "entrada" ? (dia === hoje() ? "Na faculdade" : "Sem saída") : "Presente";
      if (aguardando && !ent.length) situacao = "Aguardando aprovação";
      if (dias.length === 1 || meus.length || aguardando) linhas.push({ dia, p, ent, sai, situacao, aguardando });
    }
    const resumo = profs.map((p) => ({ p, dias: new Set(linhas.filter((l) => l.p.id === p.id && l.ent.length).map((l) => l.dia)).size }));
    return { profs, dias, linhas, resumo, pendentes: pendentes.sort((a, b) => a.registrado_em.localeCompare(b.registrado_em)) };
  }

  async function telaRelatorio(destacar) {
    const [ini, fim] = intervalo();
    if (!destacar) app.innerHTML = `${topo()}<main class="container-lg py-4" id="rel"><div class="text-center py-5"><div class="spinner-border text-primary"></div></div></main>`;
    if (!destacar) ligarTopo();
    let perfis, regs;
    try { [perfis, regs] = await Promise.all([S.api.perfis(), S.api.registrosPeriodo(ini, fim)]); }
    catch (e) { $("#rel").innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; return; }
    const R = montarRelatorio(perfis, regs, ini, fim);
    S.ultimoRel = { R, ini, fim };
    const umDia = S.rel.modo === "dia";
    const presentes = umDia ? R.linhas.filter((l) => l.ent.length).length : null;
    const titulo = umDia ? (ini === hoje() ? "Hoje · " : "") + fDataLonga(dataDoDia(ini)) : `De ${fDia(ini)} a ${fDia(fim)}`;
    const cor = (s) => s === "Ausente" ? "text-bg-light border" : s === "Na faculdade" ? "text-bg-success" : s === "Sem saída" || s === "Aguardando aprovação" ? "text-bg-warning" : "text-bg-secondary";
    const nomes = Object.fromEntries(perfis.map((p) => [p.id, p.nome]));
    const motivo = (r) => [!r.local_ok ? "fora da faculdade" : "", !r.face_ok ? "rosto não reconhecido" : ""].filter(Boolean).join(" e ");
    const blocoAprovar = ehCoord() && R.pendentes.length ? `<div class="card border-warning shadow-sm mb-3"><div class="card-header bg-warning-subtle fw-semibold">
        <i class="bi bi-hand-index me-1"></i> Justificativas para aprovar (${R.pendentes.length})</div>
      <div class="list-group list-group-flush">${R.pendentes.map((r) => `<div class="list-group-item py-3"><div class="d-flex flex-wrap gap-2 align-items-center">
        <div class="me-auto"><b>${esc(nomes[r.perfil_id] || "Professor")}</b> · ${TIPO[r.tipo]} às ${fHora(r.registrado_em)}${umDia ? "" : ` de ${fDia(r.dia)}`}
          <div class="small text-body-secondary">${esc(maiuscula(motivo(r) || "verificação não concluída"))}. Motivo: “${esc(r.justificativa || "")}”</div></div>
        <button class="btn btn-sm btn-outline-danger" data-rec="${r.id}"><i class="bi bi-x-lg"></i> Recusar</button>
        <button class="btn btn-sm btn-success" data-apr="${r.id}"><i class="bi bi-check-lg"></i> Aprovar</button></div></div>`).join("")}</div></div>` : "";

    $("#rel").innerHTML = `
      <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
        <h1 class="h3 fw-bold mb-0 me-auto">Relatório de presença</h1>
        <button class="btn btn-primary btn-lg" id="pdf"><i class="bi bi-file-earmark-pdf me-1"></i> Baixar PDF</button>
      </div>
      <div class="card border-0 shadow-sm mb-3"><div class="card-body">
        <div class="btn-group mb-3" role="group">
          <button class="btn ${umDia ? "btn-primary" : "btn-outline-primary"}" data-modo="dia">Um dia</button>
          <button class="btn ${umDia ? "btn-outline-primary" : "btn-primary"}" data-modo="periodo">Período</button></div>
        <div class="row g-2">${umDia
          ? `<div class="col-sm-6"><label for="r-dia" class="form-label small mb-1">Dia</label><input type="date" id="r-dia" class="form-control" value="${S.rel.dia}" max="${hoje()}"></div>`
          : `<div class="col-6"><label for="r-ini" class="form-label small mb-1">De</label><input type="date" id="r-ini" class="form-control" value="${S.rel.ini}" max="${hoje()}"></div>
             <div class="col-6"><label for="r-fim" class="form-label small mb-1">Até</label><input type="date" id="r-fim" class="form-control" value="${S.rel.fim}" max="${hoje()}"></div>`}</div>
      </div></div>
      ${blocoAprovar}
      <div class="d-flex flex-wrap align-items-baseline gap-2 mb-2"><h2 class="h5 fw-bold mb-0 me-auto">${esc(titulo)}</h2>
        ${umDia ? `<span class="text-body-secondary"><b class="text-success">${presentes}</b> de ${R.profs.length} registraram presença</span>` : ""}</div>
      <div class="card border-0 shadow-sm"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead class="table-light"><tr>${umDia ? "" : "<th>Data</th>"}<th>Professor</th><th>Entrada</th><th>Saída</th><th>Situação</th></tr></thead>
        <tbody>${R.linhas.map((l) => `<tr class="${destacar === l.p.id ? "novo" : ""}">${umDia ? "" : `<td class="horas">${fDia(l.dia)}</td>`}
          <td><b>${esc(l.p.nome)}</b><div class="small text-body-secondary">Matrícula ${esc(l.p.matricula)}</div></td>
          <td class="horas">${l.ent.join(", ") || "—"}</td><td class="horas">${l.sai.join(", ") || "—"}</td>
          <td><span class="badge rounded-pill ${cor(l.situacao)}">${l.situacao}</span></td></tr>`).join("")
          || `<tr><td colspan="5" class="text-body-secondary">Nenhum registro neste período.</td></tr>`}</tbody></table></div></div>
      ${umDia && ini === hoje() ? `<p class="small text-body-secondary mt-2"><i class="bi bi-broadcast me-1"></i>Atualiza sozinho quando alguém registra.</p>` : ""}`;

    $$("[data-modo]").forEach((b) => (b.onclick = () => { S.rel.modo = b.dataset.modo; telaRelatorio(); }));
    const muda = () => {
      if (umDia) S.rel.dia = $("#r-dia").value || S.rel.dia;
      else { S.rel.ini = $("#r-ini").value || S.rel.ini; S.rel.fim = $("#r-fim").value || S.rel.fim;
        if (S.rel.ini > S.rel.fim) [S.rel.ini, S.rel.fim] = [S.rel.fim, S.rel.ini]; }
      telaRelatorio();
    };
    $$("#r-dia,#r-ini,#r-fim").forEach((i) => (i.onchange = muda));
    $("#pdf").onclick = () => gerarPdf();
    $$("[data-apr],[data-rec]").forEach((b) => (b.onclick = async () => {
      const aprovar = !!b.dataset.apr;
      if (!aprovar && !(await confirmar("Recusar esta justificativa?", "O professor ficará sem presença nesse horário.", "Recusar", "danger"))) return;
      b.disabled = true;
      try { await S.api.analisar(Number(b.dataset.apr || b.dataset.rec), aprovar); toast(aprovar ? "Aprovado" : "Recusado", aprovar ? "success" : "secondary"); telaRelatorio(); }
      catch (e) { toast(e.message, "danger"); b.disabled = false; }
    }));

    if (!S.desassinar && umDia && ini === hoje()) {
      S.desassinar = S.api.assinar((r) => {
        if (r && S.vista === "relatorio" && S.rel.modo === "dia" && r.dia === S.rel.dia && r.status !== "recusado") {
          telaRelatorio(r.perfil_id).catch(() => {});
        }
      });
    }
  }

  async function imagemComoDataUrl(src) {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return { url: c.toDataURL("image/png"), w: img.naturalWidth, h: img.naturalHeight };
  }

  async function gerarPdf() {
    const b = $("#pdf"); b.disabled = true; b.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Gerando…`;
    try {
      await carregarScript(JSPDF_JS); await carregarScript(AUTOTABLE_JS);
      const { R, ini, fim } = S.ultimoRel;
      const umDia = ini === fim;
      const doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
      const W = doc.internal.pageSize.getWidth();
      const logo = await imagemComoDataUrl(LOGO).catch(() => null);
      if (logo) doc.addImage(logo.url, "PNG", 14, 10, 28, 28 * logo.h / logo.w);
      doc.setTextColor(...ROXO); doc.setFont("helvetica", "bold"); doc.setFontSize(15);
      doc.text("Relatório de presença docente", W - 14, 17, { align: "right" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(60);
      doc.text(umDia ? fDataLonga(dataDoDia(ini)) + ` de ${ini.slice(0, 4)}` : `Período: ${fDia(ini)} a ${fDia(fim)}`, W - 14, 23, { align: "right" });
      doc.text(S.conf ? S.conf.campus_nome : cfg.INSTITUICAO, W - 14, 28, { align: "right" });
      doc.setDrawColor(...LARANJA); doc.setLineWidth(0.8); doc.line(14, 33, W - 14, 33);

      let y = 39;
      if (umDia) {
        const pres = R.linhas.filter((l) => l.ent.length).length;
        doc.setTextColor(30); doc.setFontSize(11);
        doc.text(`Registraram presença: ${pres} de ${R.profs.length} professores`, 14, y); y += 4;
      }
      const cab = umDia ? ["Professor", "Matrícula", "Entrada", "Saída", "Situação"] : ["Data", "Professor", "Matrícula", "Entrada", "Saída", "Situação"];
      const corpo = R.linhas.map((l) => (umDia ? [] : [fDia(l.dia)]).concat([l.p.nome, l.p.matricula, l.ent.join(", ") || "—", l.sai.join(", ") || "—", l.situacao]));
      window.autoTable(doc, {
        startY: y + 2, head: [cab], body: corpo.length ? corpo : [[{ content: "Nenhum registro neste período.", colSpan: cab.length }]],
        styles: { font: "helvetica", fontSize: 10, cellPadding: 2.5 }, headStyles: { fillColor: ROXO, textColor: 255 },
        alternateRowStyles: { fillColor: [248, 243, 247] }, margin: { left: 14, right: 14, bottom: 22 },
        didParseCell: (d) => { if (d.section === "body" && d.column.index === cab.length - 1 && d.cell.raw === "Ausente") d.cell.styles.textColor = [180, 40, 40]; }
      });
      if (!umDia && R.resumo.length) {
        window.autoTable(doc, {
          startY: doc.lastAutoTable.finalY + 8, head: [["Professor", "Matrícula", "Dias com presença"]],
          body: R.resumo.map((x) => [x.p.nome, x.p.matricula, String(x.dias)]),
          styles: { fontSize: 10, cellPadding: 2.5 }, headStyles: { fillColor: LARANJA, textColor: 255 }, margin: { left: 14, right: 14, bottom: 22 }
        });
      }
      const geradoEm = `${fDia(hoje())} às ${fHora(agoraServ())}`;
      const n = doc.getNumberOfPages();
      for (let i = 1; i <= n; i++) {
        doc.setPage(i); doc.setFontSize(8); doc.setTextColor(110);
        doc.text(`Gerado em ${geradoEm} por ${S.perfil.nome}.`, 14, 286);
        doc.text("Horários do servidor. Presença confirmada por localização e reconhecimento facial.", 14, 290);
        doc.text(`Página ${i} de ${n}`, W - 14, 286, { align: "right" });
      }
      const nome = umDia ? `presenca-${ini}.pdf` : `presenca-${ini}-a-${fim}.pdf`;
      doc.save(nome);
      toast("PDF baixado: " + nome, "success");
    } catch (e) {
      toast("Não foi possível gerar o PDF. " + e.message, "danger");
    }
    b.disabled = false; b.innerHTML = `<i class="bi bi-file-earmark-pdf me-1"></i> Baixar PDF`;
  }

  // ------------------------------------------------------------ ajustes (coordenador)
  async function telaAjustes() {
    app.innerHTML = `${topo()}<main class="container-lg py-4" id="aj"><div class="text-center py-5"><div class="spinner-border text-primary"></div></div></main>`;
    ligarTopo();
    const [c, perfis] = await Promise.all([S.api.config(), S.api.perfis()]);
    S.conf = c;
    const temLocal = c.campus_lat != null;
    const RAIOS = [100, 150, 200, 300, 500];
    const mapa = (lat, lng) => `<a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener">ver no mapa</a>`;

    $("#aj").innerHTML = `<h1 class="h3 fw-bold mb-3">Ajustes</h1>
      <div class="row g-4">
      <div class="col-lg-6"><div class="card border-0 shadow-sm h-100"><div class="card-body">
        <h2 class="h5 fw-bold"><i class="bi bi-geo-alt me-1"></i> Local da faculdade</h2>
        <p class="text-body-secondary">O registro só é aceito perto deste ponto.</p>
        <div class="alert alert-light border" id="c-pos">${temLocal ? `<b>${esc(c.campus_nome)}</b> · ${mapa(c.campus_lat, c.campus_lng)}` : "Ainda não definido."}</div>
        <button class="btn btn-outline-primary w-100 mb-3" id="c-usar"><i class="bi bi-crosshair me-1"></i> Usar minha localização atual</button>
        <label for="c-raio" class="form-label fw-semibold">Distância aceita</label>
        <select id="c-raio" class="form-select mb-3">${RAIOS.concat(RAIOS.includes(c.raio_m) ? [] : [c.raio_m]).map((r) =>
          `<option value="${r}" ${r === c.raio_m ? "selected" : ""}>até ${r} metros</option>`).join("")}</select>
        <button class="btn btn-primary w-100" id="c-salvar"><i class="bi bi-check-lg me-1"></i> Salvar</button>
      </div></div></div>
      <div class="col-lg-6"><div class="card border-0 shadow-sm h-100"><div class="card-body">
        <h2 class="h5 fw-bold"><i class="bi bi-people me-1"></i> Professores</h2>
        <p class="text-body-secondary">Se alguém trocou de celular ou não é reconhecido, use “Refazer rosto”.</p>
        <ul class="list-group">${perfis.filter((p) => p.papel !== "reitora").map((p) => `<li class="list-group-item d-flex align-items-center gap-2">
          <div class="me-auto"><b>${esc(p.nome)}</b><div class="small text-body-secondary">Matrícula ${esc(p.matricula)}</div></div>
          ${p.face_cadastrada_em ? `<span class="badge text-bg-success">Rosto ok</span>
            <button class="btn btn-sm btn-outline-secondary" data-reset="${esc(p.id)}" data-nome="${esc(p.nome)}">Refazer rosto</button>`
            : `<span class="badge text-bg-light border">Rosto pendente</span>`}</li>`).join("")}</ul>
      </div></div></div></div>
      ${S.api.modo === "demo" ? `<button class="btn btn-link text-danger mt-3" id="c-limpar">Apagar dados da demonstração</button>` : ""}`;

    let pos = temLocal ? { lat: c.campus_lat, lng: c.campus_lng } : null;
    $("#c-usar").onclick = async () => {
      const b = $("#c-usar"); b.disabled = true; b.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Buscando…`;
      try {
        const p = await obterPosicao(12000);
        pos = { lat: p.latitude, lng: p.longitude };
        $("#c-pos").innerHTML = `Novo ponto marcado · ${mapa(p.latitude, p.longitude)}${p.accuracy > 40 ? `<br><span class="text-warning">Sinal fraco. Se puder, tente ao ar livre.</span>` : ""}<br>Agora toque em <b>Salvar</b>.`;
      } catch (e) { toast(e.message, "danger"); }
      b.disabled = false; b.innerHTML = `<i class="bi bi-crosshair me-1"></i> Usar minha localização atual`;
    };
    $("#c-salvar").onclick = async () => {
      if (!pos) { toast("Primeiro marque o local da faculdade.", "danger"); return; }
      try {
        await S.api.salvarConfig({ campus_nome: c.campus_nome, campus_lat: pos.lat, campus_lng: pos.lng,
          raio_m: Number($("#c-raio").value), precisao_max_m: c.precisao_max_m });
        toast("Salvo!", "success"); telaAjustes();
      } catch (e) { toast(e.message, "danger"); }
    };
    $$("[data-reset]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmar("Refazer o rosto?", `${b.dataset.nome} vai cadastrar o rosto de novo no próximo acesso.`, "Refazer"))) return;
      try { await S.api.resetarFace(b.dataset.reset); toast("Pronto. O cadastro do rosto foi liberado.", "success"); telaAjustes(); }
      catch (e) { toast(e.message, "danger"); }
    }));
    const l = $("#c-limpar");
    if (l) l.onclick = async () => {
      if (!(await confirmar("Apagar a demonstração?", "Todos os registros deste aparelho serão apagados.", "Apagar", "danger"))) return;
      S.api.restaurar(); S.perfil = null; rota();
    };
  }

  iniciar();
})();
