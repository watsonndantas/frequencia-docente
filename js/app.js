// =====================================================================
// Frequência Docente — telas (versão simplificada, com Bootstrap 5)
// =====================================================================
(function () {
  "use strict";
  const cfg = window.APP_CONFIG;
  const SUPA_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js";
  const LOGO = "icons/logo.png";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const app = $("#app");

  const S = { api: null, perfil: null, conf: null, offset: 0, vista: "presenca", aba: "hoje", dia: null, mes: null,
    timer: null, desassinar: null, cancelar: false };

  // ------------------------------------------------------------ textos simples
  const SITUACAO = { valido: ["Confirmada", "success"], pendente: ["Aguardando aprovação", "warning"],
    aprovado: ["Aprovada", "success"], recusado: ["Recusada", "danger"] };
  const TIPO = { entrada: "Entrada", saida: "Saída" };
  const selo = (st) => `<span class="badge rounded-pill text-bg-${SITUACAO[st][1]}">${SITUACAO[st][0]}</span>`;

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
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const ehAdmin = () => S.perfil && ["coordenador", "reitora"].includes(S.perfil.papel);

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
    const passos = ehAdmin() && S.vista === "painel"
      ? [["bi-people", "Na aba <b>Hoje</b> você vê quem já chegou e quem ainda não registrou."],
         ["bi-hand-thumbs-up", "Quando um professor não consegue registrar, o pedido aparece em <b>Para aprovar</b>. Você aprova ou recusa."],
         ["bi-printer", "No fim do mês, a aba <b>Relatório</b> baixa a planilha ou imprime a folha."]]
      : [["bi-geo-alt", "Ao chegar na faculdade, toque em <b>Registrar entrada</b>."],
         ["bi-camera", "Permita a localização e a câmera. Olhe para a câmera e vire o rosto quando o app pedir."],
         ["bi-box-arrow-right", "Ao sair, faça o mesmo em <b>Registrar saída</b>. Se der errado, escreva o motivo: a coordenação aprova."]];
    janela(`<h5 class="mb-3">Como funciona</h5><ol class="list-unstyled mb-0 d-grid gap-3">${passos.map(([ic, t], i) =>
      `<li class="d-flex gap-3"><span class="badge rounded-circle text-bg-primary fs-6" style="width:2rem;height:2rem;display:grid;place-items:center">${i + 1}</span><span><i class="bi ${ic} me-1"></i>${t}</span></li>`).join("")}</ol>`,
      `<button class="btn btn-primary" data-r="ok">Entendi</button>`);
  }

  function carregarScript(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = () => falha(new Error("Falha ao carregar " + src));
      document.head.appendChild(s);
    });
  }

  function faixaDemo() {
    return S.api && S.api.modo === "demo" ? `<div class="alert alert-warning rounded-0 py-1 mb-0 text-center small">Modo demonstração: os dados ficam só neste aparelho</div>` : "";
  }

  function topo() {
    const admin = ehAdmin();
    return `${faixaDemo()}<nav class="navbar bg-white border-bottom sticky-top barra-marca">
      <div class="container-fluid gap-2">
        <span class="navbar-brand d-flex align-items-center gap-2 me-auto"><img src="${LOGO}" alt="" class="app-logo">
          <span class="fw-semibold d-none d-sm-inline border-start ps-2" style="color:var(--marca)">${esc(cfg.NOME_APP)}</span></span>
        ${admin ? `<div class="btn-group" role="group">
          <button class="btn btn-sm ${S.vista === "painel" ? "btn-primary" : "btn-outline-primary"}" data-vista="painel"><i class="bi bi-grid"></i><span class="d-none d-sm-inline"> Painel</span></button>
          <button class="btn btn-sm ${S.vista === "presenca" ? "btn-primary" : "btn-outline-primary"}" data-vista="presenca"><i class="bi bi-person-check"></i><span class="d-none d-sm-inline"> Minha presença</span></button></div>` : ""}
        <button class="btn btn-sm btn-outline-secondary" id="ajuda" title="Como funciona"><i class="bi bi-question-lg"></i></button>
        <button class="btn btn-sm btn-outline-secondary" id="sair" title="Sair"><i class="bi bi-box-arrow-right"></i></button>
      </div></nav>`;
  }

  function ligarTopo() {
    $("#sair").onclick = async () => {
      if (!(await confirmar("Sair do aplicativo?", "Para entrar de novo, use sua matrícula e senha.", "Sair"))) return;
      await S.api.sair(); S.perfil = null; rota();
    };
    $("#ajuda").onclick = comoFunciona;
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
      if (ehAdmin()) S.vista = "painel";
    } catch (e) {
      app.innerHTML = `<div class="container estreito py-5"><div class="alert alert-danger">${esc(e.message)}</div>
        <button class="btn btn-primary w-100" onclick="location.reload()">Tentar de novo</button></div>`;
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
    if (!S.dia) S.dia = hoje();
    if (!S.mes) S.mes = hoje().slice(0, 7);
    if (ehAdmin() && S.vista === "painel") return telaPainel();
    if (!S.perfil.face_cadastrada_em) return telaPrimeiroAcesso();
    return telaPresenca();
  }

  // ------------------------------------------------------------ login
  function telaLogin() {
    const demo = S.api.modo === "demo";
    app.innerHTML = `${faixaDemo()}<main class="container estreito py-5">
      <div class="text-center mb-4"><img src="${LOGO}" alt="" class="login-logo mb-3">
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
      ${demo ? `<p class="small text-body-secondary text-center mt-3">Teste: professores 1001, 1002, 1003 · coordenação 9001 · reitoria 9002 · senha 1234</p>` : ""}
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
        S.vista = ehAdmin() ? "painel" : "presenca"; S.aba = "hoje";
        rota();
      } catch (er) {
        $("#err").innerHTML = `<div class="alert alert-danger py-2">${esc(er.message)}</div>`;
        b.disabled = false; b.innerHTML = `<i class="bi bi-box-arrow-in-right me-1"></i> Entrar`;
      }
    };
    $("#mat").focus();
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

  // Câmera com instruções; devolve o código do rosto.
  async function capturarRosto(el, modo) {
    el.innerHTML = `<div class="instrucao mb-2" id="instr">Preparando a câmera…</div>
      <div class="camera" id="cam"><video autoplay muted playsinline></video><div class="oval"></div>
      <div class="progress"><div class="progress-bar bg-success" id="bar" style="width:0%"></div></div></div>`;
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

  // GPS: acompanha alguns segundos e fica com a leitura mais precisa.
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

  // ------------------------------------------------------------ tela do professor
  async function telaPresenca() {
    let regs = [];
    try { regs = await S.api.meusRegistros(40); } catch (e) { toast(e.message, "danger"); }
    const dHoje = hoje();
    const deHoje = regs.filter((r) => r.dia === dHoje).sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const validos = deHoje.filter((r) => r.status !== "recusado");
    const proximo = validos.length && validos[validos.length - 1].tipo === "entrada" ? "saida" : "entrada";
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
      <span class="fw-bold horas">${fHora(r.registrado_em)}</span>
      <span class="flex-grow-1">${TIPO[r.tipo]}${comDia ? ` <small class="text-body-secondary">· ${fDia(r.dia)}</small>` : ""}</span>
      ${selo(r.status)}</li>`).join("")}</ul>`;
  }

  // ------------------------------------------------------------ registro (uma tela só)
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
    const fechar = () => { S.cancelar = true; window.FaceKit.fecharCamera(); f.remove(); rota(); };
    $("#cancelar", f).onclick = fechar;
    const area = $("#area", f), local = $("#local", f);
    const dados = { lat: null, lng: null, precisao: null, descritor: null };

    // 1) localização
    area.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary" style="width:3rem;height:3rem"></div>
      <p class="mt-3 fs-5">Verificando se você está na faculdade…</p></div>`;
    try {
      const c = await obterPosicao();
      if (S.cancelar) return;
      Object.assign(dados, { lat: c.latitude, lng: c.longitude, precisao: c.accuracy });
      const dist = S.conf && S.conf.campus_lat != null ? window.Geo.haversine(S.conf.campus_lat, S.conf.campus_lng, c.latitude, c.longitude) : null;
      const dentro = dist != null && dist <= S.conf.raio_m && c.accuracy <= S.conf.precisao_max_m;
      local.innerHTML = dentro
        ? `<div class="alert alert-success py-2 mb-0"><i class="bi bi-geo-alt-fill me-1"></i> Você está na faculdade</div>`
        : `<div class="alert alert-warning py-2 mb-0"><i class="bi bi-geo-alt me-1"></i> Não confirmamos que você está na faculdade</div>`;
    } catch (e) {
      if (S.cancelar) return;
      local.innerHTML = `<div class="alert alert-warning py-2 mb-0"><i class="bi bi-geo-alt me-1"></i> ${esc(e.message)}</div>`;
    }

    // 2) rosto
    try {
      dados.descritor = await capturarRosto(area, "verificacao");
      if (S.cancelar) return;
    } catch (e) {
      if (S.cancelar || e.message === "cancelado") return;
    }

    // 3) envio
    await enviar(null);

    async function enviar(justificativa) {
      area.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary" style="width:3rem;height:3rem"></div><p class="mt-3 fs-5">Salvando…</p></div>`;
      try {
        const res = await S.api.registrar({ ...dados, justificativa });
        if (res.ok) return resultado(res.registro);
        pedirMotivo(res);
      } catch (e) {
        area.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>
          <button class="btn btn-primary btn-lg w-100" id="de-novo"><i class="bi bi-arrow-repeat me-1"></i> Tentar de novo</button>`;
        $("#de-novo", f).onclick = () => { f.remove(); fluxoRegistro(tipo); };
      }
    }

    function pedirMotivo(res) {
      const motivos = [];
      if (!res.local_ok) motivos.push("Você parece estar fora da faculdade.");
      if (!res.face_ok) motivos.push(dados.descritor ? "Não reconhecemos o seu rosto." : "Não conseguimos ver o seu rosto.");
      local.innerHTML = "";
      area.innerHTML = `<div class="card border-0 shadow-sm"><div class="card-body">
        <h2 class="h5 fw-bold"><i class="bi bi-exclamation-triangle text-warning me-1"></i> Não deu para confirmar</h2>
        <p class="mb-3">${motivos.map(esc).join(" ")}</p>
        <label for="just" class="form-label fw-semibold">Explique o motivo</label>
        <textarea id="just" class="form-control mb-1" rows="3" maxlength="400" placeholder="Ex.: estou na sala 12 e o sinal não pegou"></textarea>
        <div class="form-text mb-3">A coordenação vai ver e aprovar.</div>
        <button class="btn btn-primary btn-lg w-100 mb-2" id="enviar-just"><i class="bi bi-send me-1"></i> Enviar</button>
        <button class="btn btn-outline-secondary w-100" id="de-novo"><i class="bi bi-arrow-repeat me-1"></i> Tentar de novo</button>
      </div></div>`;
      $("#enviar-just", f).onclick = async () => {
        const j = $("#just", f).value.trim();
        if (j.length < 5) { toast("Escreva o motivo em poucas palavras.", "danger"); return; }
        await enviar(j);
      };
      $("#de-novo", f).onclick = () => { f.remove(); fluxoRegistro(tipo); };
    }

    function resultado(r) {
      const ok = r.status === "valido";
      local.innerHTML = "";
      $("#cancelar", f).hidden = true;
      area.innerHTML = `<div class="text-center py-4">
        <div class="icone-grande ${ok ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning"}"><i class="bi ${ok ? "bi-check-lg" : "bi-hourglass-split"}"></i></div>
        <h2 class="h3 fw-bold">${ok ? `${TIPO[r.tipo]} registrada!` : "Enviado para aprovação"}</h2>
        <div class="display-5 fw-bold horas">${fHora(r.registrado_em)}</div>
        <p class="text-body-secondary">${fDataLonga(new Date(r.registrado_em))}</p>
        ${ok ? "" : `<p>A coordenação vai analisar o seu pedido.</p>`}
        <button class="btn btn-primary btn-lg w-100 mt-2" id="concluir">OK</button></div>`;
      $("#concluir", f).onclick = () => { f.remove(); rota(); };
    }
  }

  // ------------------------------------------------------------ painel (coordenação / reitoria)
  const ABAS = [["hoje", "bi-calendar-check", "Hoje"], ["relatorio", "bi-file-earmark-text", "Relatório"], ["ajustes", "bi-gear", "Ajustes"]];
  let nomes = {};

  async function telaPainel() {
    app.innerHTML = `${topo()}<div class="bg-white border-bottom"><div class="container-lg">
      <ul class="nav nav-underline">${ABAS.map(([k, ic, t]) => `<li class="nav-item"><button class="nav-link py-3 ${S.aba === k ? "active" : ""}" data-aba="${k}">
        <i class="bi ${ic} me-1"></i>${t}${k === "hoje" ? ` <span class="badge text-bg-warning d-none" id="cont-pend"></span>` : ""}</button></li>`).join("")}</ul></div></div>
      <main class="container-lg py-4" id="painel"><div class="text-center py-5"><div class="spinner-border text-primary"></div></div></main>`;
    ligarTopo();
    $$("[data-aba]").forEach((b) => (b.onclick = () => { S.aba = b.dataset.aba; telaPainel(); }));
    if (S.desassinar) { S.desassinar(); S.desassinar = null; }
    S.desassinar = S.api.assinar((r) => aoNovoRegistro(r));
    try {
      if (S.aba === "hoje") await abaHoje();
      else if (S.aba === "relatorio") await abaRelatorio();
      else await abaAjustes();
    } catch (e) {
      $("#painel").innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`;
    }
  }

  async function aoNovoRegistro(r) {
    if (!r || S.vista !== "painel" || S.aba !== "hoje" || r.dia !== S.dia) return;
    await abaHoje(r.perfil_id).catch(() => {});
    if (r.status === "valido" || r.status === "pendente") {
      toast(`${nomes[r.perfil_id] || "Professor"}: ${TIPO[r.tipo].toLowerCase()} às ${fHora(r.registrado_em)}`, "primary");
    }
  }

  function resumoDia(regs) {
    const ativos = regs.filter((r) => r.status !== "recusado");
    const ent = ativos.filter((r) => r.tipo === "entrada").map((r) => fHora(r.registrado_em));
    const sai = ativos.filter((r) => r.tipo === "saida").map((r) => fHora(r.registrado_em));
    const ult = ativos[ativos.length - 1];
    const situacao = !ult ? `<span class="badge rounded-pill text-bg-light border">Sem registro</span>`
      : ult.tipo === "entrada" ? `<span class="badge rounded-pill text-bg-success">Presente</span>`
        : `<span class="badge rounded-pill text-bg-secondary">Saiu</span>`;
    return { ent, sai, situacao, presente: !!ult, emSala: !!ult && ult.tipo === "entrada",
      aguardando: regs.some((r) => r.status === "pendente") };
  }

  function problema(r) {
    const p = [];
    if (!r.local_ok) p.push("fora da faculdade");
    if (!r.face_ok) p.push("rosto não reconhecido");
    return p.join(" e ");
  }

  function itemAprovar(r, comData) {
    return `<div class="list-group-item py-3"><div class="d-flex flex-wrap gap-2 align-items-center">
      <div class="me-auto"><b>${esc(nomes[r.perfil_id] || "Professor")}</b> · ${TIPO[r.tipo]} às ${fHora(r.registrado_em)}${comData ? ` de ${fDia(r.dia)}` : ""}
        <div class="small text-body-secondary">${esc(maiuscula(problema(r)))}. Motivo: “${esc(r.justificativa || "")}”</div></div>
      <button class="btn btn-sm btn-outline-danger" data-rec="${r.id}"><i class="bi bi-x-lg"></i> Recusar</button>
      <button class="btn btn-sm btn-success" data-apr="${r.id}"><i class="bi bi-check-lg"></i> Aprovar</button></div></div>`;
  }

  function ligarAprovacao(recarregar) {
    $$("[data-apr],[data-rec]").forEach((b) => (b.onclick = async () => {
      const aprovar = !!b.dataset.apr;
      if (!aprovar && !(await confirmar("Recusar este registro?", "O professor ficará sem presença nesse horário.", "Recusar", "danger"))) return;
      b.disabled = true;
      try { await S.api.analisar(Number(b.dataset.apr || b.dataset.rec), aprovar); toast(aprovar ? "Aprovado" : "Recusado", aprovar ? "success" : "secondary"); recarregar(); }
      catch (e) { toast(e.message, "danger"); b.disabled = false; }
    }));
  }

  async function abaHoje(destacar) {
    const [perfis, regs] = await Promise.all([S.api.perfis(), S.api.registrosPeriodo(S.dia, S.dia)]);
    perfis.forEach((p) => (nomes[p.id] = p.nome));
    const profs = perfis.filter((p) => p.ativo && p.papel !== "reitora");
    regs.sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const linhas = profs.map((p) => ({ p, l: resumoDia(regs.filter((r) => r.perfil_id === p.id)) }))
      .sort((a, b) => (b.l.presente - a.l.presente) || a.p.nome.localeCompare(b.p.nome));
    const pend = regs.filter((r) => r.status === "pendente");
    const presentes = linhas.filter((x) => x.l.presente).length;
    const ehHoje = S.dia === hoje();
    const cont = $("#cont-pend");
    if (cont) { cont.classList.toggle("d-none", !pend.length); cont.textContent = pend.length; }

    let dica = "";
    try { if (!localStorage.getItem("fd_dica_painel")) dica = `<div class="alert alert-info alert-dismissible" id="dica">
      <b>Como usar:</b> aqui aparece quem já registrou presença. Pedidos de quem não conseguiu registrar ficam em <b>Para aprovar</b>. No fim do mês, use <b>Relatório</b>.
      <button type="button" class="btn-close" id="fechar-dica" aria-label="Fechar"></button></div>`; } catch {}

    $("#painel").innerHTML = `${dica}
      <div class="d-flex flex-wrap align-items-end gap-3 mb-3">
        <div class="me-auto"><h1 class="h3 fw-bold mb-0">${ehHoje ? "Hoje" : fDia(S.dia)}</h1>
          <div class="text-body-secondary">${fDataLonga(dataDoDia(S.dia))}</div></div>
        <div><label for="dia" class="form-label small mb-1">Ver outro dia</label>
          <input type="date" id="dia" class="form-control" value="${S.dia}" max="${hoje()}"></div>
      </div>
      <div class="row g-3 mb-4">
        <div class="col-4"><div class="card border-0 shadow-sm h-100"><div class="card-body"><div class="numero text-success">${presentes}</div><div class="text-body-secondary small">presentes</div></div></div></div>
        <div class="col-4"><div class="card border-0 shadow-sm h-100"><div class="card-body"><div class="numero">${profs.length - presentes}</div><div class="text-body-secondary small">sem registro</div></div></div></div>
        <div class="col-4"><div class="card border-0 shadow-sm h-100 ${pend.length ? "border border-warning" : ""}"><div class="card-body"><div class="numero ${pend.length ? "text-warning" : ""}">${pend.length}</div><div class="text-body-secondary small">para aprovar</div></div></div></div>
      </div>
      ${pend.length ? `<div class="card border-warning shadow-sm mb-4"><div class="card-header bg-warning-subtle fw-semibold"><i class="bi bi-hand-index me-1"></i> Para aprovar</div>
        <div class="list-group list-group-flush">${pend.map((r) => itemAprovar(r)).join("")}</div></div>` : ""}
      <div class="card border-0 shadow-sm"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead class="table-light"><tr><th>Professor</th><th>Entrada</th><th>Saída</th><th>Situação</th></tr></thead>
        <tbody>${linhas.map(({ p, l }) => `<tr class="${destacar === p.id ? "novo" : ""}">
          <td><b>${esc(p.nome)}</b><div class="small text-body-secondary">Matrícula ${esc(p.matricula)}</div></td>
          <td class="horas">${l.ent.join(", ") || "—"}</td><td class="horas">${l.sai.join(", ") || "—"}</td>
          <td>${l.situacao}${l.aguardando ? ` <span class="badge rounded-pill text-bg-warning">Para aprovar</span>` : ""}</td></tr>`).join("")
          || `<tr><td colspan="4" class="text-body-secondary">Nenhum professor cadastrado.</td></tr>`}</tbody></table></div></div>`;
    $("#dia").onchange = (e) => { if (e.target.value) { S.dia = e.target.value; abaHoje(); } };
    const fd = $("#fechar-dica");
    if (fd) fd.onclick = () => { try { localStorage.setItem("fd_dica_painel", "1"); } catch {} $("#dica").remove(); };
    ligarAprovacao(() => abaHoje());
  }

  // ---------- relatório do mês
  async function abaRelatorio() {
    const [a, m] = S.mes.split("-").map(Number);
    const ini = `${S.mes}-01`;
    const fim = `${S.mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const [perfis, regs] = await Promise.all([S.api.perfis(), S.api.registrosPeriodo(ini, fim)]);
    perfis.forEach((p) => (nomes[p.id] = p.nome));
    regs.sort((x, y) => x.registrado_em.localeCompare(y.registrado_em));
    const profs = perfis.filter((p) => p.ativo && p.papel !== "reitora");
    const titulo = `${maiuscula(MESES[m - 1])} de ${a}`;
    const resumo = profs.map((p) => {
      const meus = regs.filter((r) => r.perfil_id === p.id);
      const dias = new Set(meus.filter((r) => r.tipo === "entrada" && ["valido", "aprovado"].includes(r.status)).map((r) => r.dia));
      return { p, dias: dias.size, pend: meus.filter((r) => r.status === "pendente").length, rec: meus.filter((r) => r.status === "recusado").length };
    });
    const chaves = [...new Set(regs.map((r) => r.dia + "|" + r.perfil_id))];
    const detalhe = chaves.map((k) => {
      const [dia, id] = k.split("|");
      return { dia, p: perfis.find((x) => x.id === id) || { nome: "?", matricula: "" }, l: resumoDia(regs.filter((r) => r.dia === dia && r.perfil_id === id)) };
    });
    const pend = regs.filter((r) => r.status === "pendente");

    $("#painel").innerHTML = `
      <div class="so-impressao mb-3"><h2>${esc(cfg.INSTITUICAO)} · Folha de frequência docente</h2><p>${titulo}</p></div>
      <div class="d-flex flex-wrap align-items-end gap-3 mb-3 nao-imprimir">
        <div class="me-auto"><h1 class="h3 fw-bold mb-0">Relatório</h1><div class="text-body-secondary">${titulo}</div></div>
        <div><label for="mes" class="form-label small mb-1">Mês</label><input type="month" id="mes" class="form-control" value="${S.mes}" max="${hoje().slice(0, 7)}"></div>
        <button class="btn btn-success" id="csv"><i class="bi bi-file-earmark-spreadsheet me-1"></i> Baixar planilha</button>
        <button class="btn btn-outline-primary" id="imprimir"><i class="bi bi-printer me-1"></i> Imprimir</button>
      </div>
      ${pend.length ? `<div class="card border-warning shadow-sm mb-4 nao-imprimir"><div class="card-header bg-warning-subtle fw-semibold">Para aprovar neste mês</div>
        <div class="list-group list-group-flush">${pend.map((r) => itemAprovar(r, true)).join("")}</div></div>` : ""}
      <div class="card border-0 shadow-sm mb-3"><div class="table-responsive"><table class="table align-middle mb-0">
        <thead class="table-light"><tr><th>Professor</th><th class="text-end">Dias com presença</th><th class="text-end">Para aprovar</th><th class="text-end">Recusados</th></tr></thead>
        <tbody>${resumo.map((x) => `<tr><td><b>${esc(x.p.nome)}</b> <span class="small text-body-secondary">${esc(x.p.matricula)}</span></td>
          <td class="text-end fw-bold">${x.dias}</td><td class="text-end">${x.pend}</td><td class="text-end">${x.rec}</td></tr>`).join("")}</tbody></table></div></div>
      <details ${detalhe.length ? "" : "hidden"}><summary class="mb-2">Ver todos os registros do mês</summary>
        <div class="card border-0 shadow-sm"><div class="table-responsive"><table class="table table-sm align-middle mb-0">
          <thead class="table-light"><tr><th>Data</th><th>Professor</th><th>Entrada</th><th>Saída</th></tr></thead>
          <tbody>${detalhe.map((x) => `<tr><td class="horas">${fDia(x.dia)}</td><td>${esc(x.p.nome)}</td>
            <td class="horas">${x.l.ent.join(", ") || "—"}</td><td class="horas">${x.l.sai.join(", ") || "—"}</td></tr>`).join("")}</tbody></table></div></div></details>
      ${detalhe.length ? "" : `<p class="text-body-secondary">Nenhum registro neste mês.</p>`}
      <div class="so-impressao assinaturas"><div>Coordenação</div><div>Reitoria</div></div>`;
    $("#mes").onchange = (e) => { if (e.target.value) { S.mes = e.target.value; abaRelatorio(); } };
    $("#imprimir").onclick = () => window.print();
    $("#csv").onclick = () => baixarCsv(regs, perfis, `frequencia-${S.mes}.csv`);
    ligarAprovacao(() => abaRelatorio());
  }

  function baixarCsv(regs, perfis, nome) {
    const c = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const linhas = [["Data", "Professor", "Matrícula", "Tipo", "Hora", "Situação", "Na faculdade", "Rosto reconhecido", "Motivo"]];
    regs.forEach((r) => {
      const p = perfis.find((x) => x.id === r.perfil_id) || {};
      linhas.push([fDia(r.dia), p.nome, p.matricula, TIPO[r.tipo], fHora(r.registrado_em), SITUACAO[r.status][0],
        r.local_ok ? "Sim" : "Não", r.face_ok ? "Sim" : "Não", r.justificativa || ""]);
    });
    const blob = new Blob(["﻿" + linhas.map((l) => l.map(c).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- ajustes: local da faculdade + professores
  async function abaAjustes() {
    const [c, perfis] = await Promise.all([S.api.config(), S.api.perfis()]);
    S.conf = c;
    const temLocal = c.campus_lat != null;
    const RAIOS = [100, 150, 200, 300, 500];
    const mapa = (lat, lng) => `<a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener">ver no mapa</a>`;

    $("#painel").innerHTML = `<h1 class="h3 fw-bold mb-3">Ajustes</h1>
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
        <ul class="list-group">${perfis.map((p) => `<li class="list-group-item d-flex align-items-center gap-2">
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
        toast("Salvo!", "success"); abaAjustes();
      } catch (e) { toast(e.message, "danger"); }
    };
    $$("[data-reset]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmar("Refazer o rosto?", `${b.dataset.nome} vai cadastrar o rosto de novo no próximo acesso.`, "Refazer"))) return;
      try { await S.api.resetarFace(b.dataset.reset); toast("Pronto. O cadastro do rosto foi liberado.", "success"); abaAjustes(); }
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
