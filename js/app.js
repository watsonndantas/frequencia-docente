// =====================================================================
// Frequência Docente — telas e fluxo
// =====================================================================
(function () {
  "use strict";
  const cfg = window.APP_CONFIG;
  const SUPA_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const app = $("#app");

  const S = {
    api: null, perfil: null, conf: null, offset: 0,
    vista: "presenca", aba: "hoje", dia: null, mes: null,
    timer: null, desassinar: null, cancelar: false
  };

  const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#1748C2"/><circle cx="32" cy="32" r="19" fill="none" stroke="#fff" stroke-width="4"/><path d="M32 20v12l7 5" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="47" cy="47" r="10" fill="#22C07A" stroke="#1748C2" stroke-width="3"/><path d="M42.5 47l3 3 6-6.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const IC_OK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  const IC_RELOGIO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;

  // ------------------------------------------------------------ tempo
  const agoraServ = () => new Date(Date.now() + S.offset);
  const fmt = (o) => new Intl.DateTimeFormat("pt-BR", { timeZone: cfg.FUSO, ...o });
  const fHora = (d) => fmt({ hour: "2-digit", minute: "2-digit" }).format(new Date(d));
  const fHoraSeg = (d) => fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(d));
  const fDataLonga = (d) => fmt({ weekday: "long", day: "numeric", month: "long" }).format(d);
  const diaDe = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: cfg.FUSO }).format(new Date(d));
  const hoje = () => diaDe(agoraServ());
  const fDia = (dia) => dia.split("-").reverse().join("/");
  const fDiaSemana = (dia) => new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" })
    .format(new Date(dia + "T12:00:00Z")).replace(".", "");
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

  const ehAdmin = () => S.perfil && ["coordenador", "reitora"].includes(S.perfil.papel);
  const PAPEL = { professor: "Professor(a)", coordenador: "Coordenação", reitora: "Reitoria" };
  const STATUS = { valido: "Válido", pendente: "Em análise", aprovado: "Aprovado", recusado: "Recusado" };
  const TIPO = { entrada: "Entrada", saida: "Saída" };

  // ------------------------------------------------------------ utilidades de interface
  function toast(msg, tipo = "") {
    const t = document.createElement("div");
    t.className = "toast " + tipo; t.textContent = msg;
    $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  function dialogo({ titulo, texto, ok = "Confirmar", cancelar = "Cancelar", perigo = false }) {
    const m = $("#modal");
    m.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="dlg-t">
      <h2 id="dlg-t">${esc(titulo)}</h2><p class="sub">${esc(texto)}</p>
      <div class="acoes"><button class="btn sec" data-r="0">${esc(cancelar)}</button>
      <button class="btn ${perigo ? "bad" : ""}" data-r="1">${esc(ok)}</button></div></div>`;
    m.hidden = false;
    return new Promise((res) => {
      m.onclick = (e) => {
        const b = e.target.closest("[data-r]");
        if (b || e.target === m) { m.hidden = true; m.innerHTML = ""; res(!!(b && b.dataset.r === "1")); }
      };
      $("[data-r='1']", m).focus();
    });
  }

  function carregarScript(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src; s.onload = ok;
      s.onerror = () => falha(new Error("Falha ao carregar " + src));
      document.head.appendChild(s);
    });
  }

  function faixaDemo() {
    return S.api && S.api.modo === "demo"
      ? `<div class="demo-faixa">Modo demonstração: os dados ficam salvos só neste navegador</div>` : "";
  }

  function topo() {
    const admin = ehAdmin();
    return `${faixaDemo()}<header class="topo">
      <div class="marca">${LOGO}<div>${esc(cfg.NOME_APP)}<small>${esc(cfg.INSTITUICAO)}</small></div></div>
      <span class="espaco"></span>
      ${admin ? `<button class="btn sec peq" id="trocar-vista">${S.vista === "painel" ? "Minha presença" : "Painel"}</button>` : ""}
      <button class="btn txt peq" id="sair">Sair</button>
    </header>`;
  }

  function ligarTopo() {
    $("#sair").onclick = async () => {
      if (!(await dialogo({ titulo: "Sair da conta?", texto: "Você vai precisar da matrícula e senha para entrar de novo.", ok: "Sair" }))) return;
      await S.api.sair(); S.perfil = null; rota();
    };
    const t = $("#trocar-vista");
    if (t) t.onclick = () => { S.vista = S.vista === "painel" ? "presenca" : "painel"; rota(); };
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
      app.innerHTML = `<main class="login"><div class="card"><div class="erro">${esc(e.message)}</div>
        <button class="btn cheio" onclick="location.reload()">Tentar de novo</button></div></main>`;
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
    app.innerHTML = `<div class="carregando"><div class="giro"></div></div>`;
    try { S.offset = (await S.api.agora()).getTime() - Date.now(); } catch { S.offset = 0; }
    try { S.conf = await S.api.config(); } catch { S.conf = null; }
    if (!S.dia) S.dia = hoje();
    if (!S.mes) S.mes = hoje().slice(0, 7);
    if (ehAdmin() && S.vista === "painel") return telaPainel();
    if (!S.perfil.face_cadastrada_em) return telaConsentimento();
    return telaPresenca();
  }

  // ------------------------------------------------------------ login
  function telaLogin() {
    const demo = S.api.modo === "demo";
    app.innerHTML = `${faixaDemo()}<main class="login"><div class="card">
      <div class="marca">${LOGO}<div><h1>${esc(cfg.NOME_APP)}</h1><small>${esc(cfg.INSTITUICAO)}</small></div></div>
      <form id="f" novalidate>
        <div id="err"></div>
        <div class="campo"><label for="mat">Matrícula</label>
          <input id="mat" name="matricula" inputmode="numeric" autocomplete="username" autocapitalize="off" required></div>
        <div class="campo"><label for="sen">Senha</label>
          <div class="senha"><input id="sen" name="senha" type="password" autocomplete="current-password" required>
          <button type="button" class="btn txt peq" id="ver" aria-label="Mostrar senha">Mostrar</button></div></div>
        <button class="btn cheio" id="entrar" type="submit">Entrar</button>
      </form>
      ${demo ? `<p class="info" style="margin:16px 0 0">Para testar: professores <b>1001</b>, <b>1002</b> e <b>1003</b>, coordenação <b>9001</b>, reitoria <b>9002</b>. Senha <b>1234</b>.</p>` : ""}
    </div></main>`;
    $("#ver").onclick = () => {
      const s = $("#sen"); const mostra = s.type === "password";
      s.type = mostra ? "text" : "password"; $("#ver").textContent = mostra ? "Ocultar" : "Mostrar";
    };
    $("#f").onsubmit = async (e) => {
      e.preventDefault();
      const mat = $("#mat").value.trim(), sen = $("#sen").value;
      if (!mat || !sen) { $("#err").innerHTML = `<div class="erro">Informe matrícula e senha.</div>`; return; }
      const b = $("#entrar"); b.disabled = true; b.textContent = "Entrando…";
      try {
        S.perfil = await S.api.login(mat, sen);
        S.vista = ehAdmin() ? "painel" : "presenca";
        S.aba = "hoje";
        rota();
      } catch (er) {
        $("#err").innerHTML = `<div class="erro">${esc(er.message)}</div>`;
        b.disabled = false; b.textContent = "Entrar";
      }
    };
    $("#mat").focus();
  }

  // ------------------------------------------------------------ consentimento + cadastro facial
  function telaConsentimento() {
    app.innerHTML = `${topo()}<main class="conteudo">
      <div class="card">
        <h2>Antes do primeiro registro</h2>
        <p>Para confirmar sua presença, o app usa:</p>
        <ul class="linha-tempo">
          <li><div class="q"><b>Seu rosto</b><small>Criamos uma assinatura numérica do rosto para conferir que é você. A foto não é guardada.</small></div></li>
          <li><div class="q"><b>Sua localização</b><small>Só no momento do registro, para confirmar que você está no campus.</small></div></li>
          <li><div class="q"><b>Data e hora</b><small>Do servidor, não do celular.</small></div></li>
        </ul>
        <p class="sub">Quem vê os registros: coordenação e reitoria. Finalidade: controle de frequência docente. Para excluir seus dados, procure a coordenação.</p>
        <label class="check" style="margin:16px 0"><input type="checkbox" id="aceito">
          <span>Li e autorizo o uso do meu rosto (dado biométrico) e da minha localização para o controle de frequência, conforme a LGPD.</span></label>
        <button class="btn cheio" id="seguir" disabled>Cadastrar meu rosto</button>
      </div></main>`;
    ligarTopo();
    $("#aceito").onchange = (e) => { $("#seguir").disabled = !e.target.checked; };
    $("#seguir").onclick = telaCadastroFacial;
  }

  function telaCadastroFacial() {
    S.cancelar = false;
    app.innerHTML = `${topo()}<main class="conteudo">
      <h1 style="font-size:24px;margin-bottom:6px">Cadastro do rosto</h1>
      <p class="sub" style="margin:0 0 16px">Faça em um lugar iluminado, sem boné nem óculos escuros. Leva uns 15 segundos.</p>
      <div id="area"></div>
      <button class="btn cheio" id="comecar">Começar</button>
    </main>`;
    ligarTopo();
    $("#comecar").onclick = async () => {
      $("#comecar").hidden = true;
      try {
        const d = await capturarRosto($("#area"), "cadastro");
        $("#area").innerHTML = `<div class="info">Salvando…</div>`;
        await S.api.salvarFace(d);
        S.perfil = await S.api.meuPerfil();
        toast("Rosto cadastrado com sucesso", "ok");
        S.vista = "presenca";
        rota();
      } catch (e) {
        if (e.message === "cancelado") return;
        $("#area").innerHTML = `<div class="erro">${esc(e.message)}</div>`;
        $("#comecar").hidden = false; $("#comecar").textContent = "Tentar de novo";
      }
    };
  }

  // Monta a câmera dentro de "el" e devolve a assinatura do rosto.
  async function capturarRosto(el, modo) {
    el.innerHTML = `<div class="instrucao" id="instr">Preparando o reconhecimento facial…</div>
      <div class="camera" id="cam"><video autoplay muted playsinline></video><div class="oval"></div><div class="barra"><i id="bar"></i></div></div>`;
    const video = $("video", el);
    try {
      await window.FaceKit.carregar();
      if (S.cancelar) throw new Error("cancelado");
      $("#instr", el).textContent = "Abrindo a câmera…";
      await window.FaceKit.abrirCamera(video);
      const d = await window.FaceKit.capturar(video, {
        modo,
        cancelado: () => S.cancelar,
        aoPasso: (txt, p) => {
          const i = $("#instr", el), b = $("#bar", el);
          if (i) i.textContent = txt;
          if (b) b.style.width = Math.round(p * 100) + "%";
          const c = $("#cam", el); if (c) c.classList.toggle("ok", p >= 1);
        }
      });
      return d;
    } finally {
      window.FaceKit.fecharCamera();
    }
  }

  // ------------------------------------------------------------ localização
  // Acompanha o GPS por alguns segundos e fica com a leitura mais precisa.
  function obterPosicao(maxMs = 9000) {
    return new Promise((ok, falha) => {
      if (!navigator.geolocation) return falha(new Error("Este aparelho não informa a localização."));
      let melhor = null, fim = false;
      const terminar = () => {
        if (fim) return; fim = true; navigator.geolocation.clearWatch(id); clearTimeout(t);
        melhor ? ok(melhor) : falha(new Error("O GPS não respondeu. Ligue a localização do celular."));
      };
      const id = navigator.geolocation.watchPosition(
        (p) => {
          if (!melhor || p.coords.accuracy < melhor.accuracy) {
            melhor = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy };
          }
          if (melhor.accuracy <= 25) terminar();
        },
        (e) => {
          if (fim) return; fim = true; navigator.geolocation.clearWatch(id); clearTimeout(t);
          if (melhor) return ok(melhor);
          falha(new Error(e.code === 1 ? "Permissão de localização negada. Libere a localização para este site."
            : e.code === 3 ? "O GPS demorou demais para responder." : "Localização indisponível. Ligue o GPS do celular."));
        },
        { enableHighAccuracy: true, timeout: maxMs, maximumAge: 0 }
      );
      const t = setTimeout(terminar, maxMs);
    });
  }

  // ------------------------------------------------------------ tela do professor
  async function telaPresenca() {
    let regs = [];
    try { regs = await S.api.meusRegistros(40); } catch (e) { toast(e.message, "bad"); }
    const dHoje = hoje();
    const deHoje = regs.filter((r) => r.dia === dHoje).sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const validos = deHoje.filter((r) => r.status !== "recusado");
    const proximo = validos.length && validos[validos.length - 1].tipo === "entrada" ? "saida" : "entrada";
    const semCampus = !S.conf || S.conf.campus_lat == null;
    const anteriores = regs.filter((r) => r.dia !== dHoje).slice(0, 8);

    app.innerHTML = `${topo()}<main class="conteudo">
      <p class="ola">Olá, <b>${esc(S.perfil.nome)}</b></p>
      <div class="relogio"><div class="hora" id="hora">--:--</div><div class="data" id="data"></div></div>
      ${semCampus ? `<div class="aviso" style="margin-bottom:12px">A coordenação ainda não configurou a localização do campus. ${S.api.modo === "demo" ? "Entre com 9001 e abra Configurações." : ""}</div>` : ""}
      <button class="btn btn-presenca ${proximo === "saida" ? "saida" : ""}" id="registrar" ${semCampus ? "disabled" : ""}>
        ${IC_RELOGIO.replace("<svg", '<svg width="26" height="26"')} Registrar ${proximo === "saida" ? "saída" : "entrada"}</button>
      <p class="sub" style="text-align:center;margin:10px 0 22px">Confere seu rosto e se você está no ${esc(S.conf ? S.conf.campus_nome : "campus")}.</p>
      <section class="card"><h2>Hoje</h2>${listaRegistros(deHoje, "Nenhum registro hoje.")}</section>
      <section class="card"><h2>Dias anteriores</h2>${listaRegistros(anteriores, "Ainda não há registros anteriores.", true)}</section>
    </main>`;
    ligarTopo();
    const tique = () => {
      const d = agoraServ();
      const h = $("#hora"); if (!h) return;
      const p = fHoraSeg(d).split(":");
      h.innerHTML = `${p[0]}:${p[1]}<span class="seg">:${p[2]}</span>`;
      $("#data").textContent = fDataLonga(d).replace(/^./, (c) => c.toUpperCase());
    };
    tique(); S.timer = setInterval(tique, 1000);
    $("#registrar").onclick = () => fluxoRegistro(proximo);
  }

  function listaRegistros(lista, vazio, comDia) {
    if (!lista.length) return `<p class="vazio">${vazio}</p>`;
    return `<ul class="linha-tempo">${lista.map((r) => `<li>
      <span class="t">${fHora(r.registrado_em)}</span>
      <div class="q">${TIPO[r.tipo]}${comDia ? ` <small>${fDiaSemana(r.dia)}, ${fDia(r.dia)}</small>` : ""}</div>
      <span class="selo ${r.status}">${STATUS[r.status]}</span></li>`).join("")}</ul>`;
  }

  // ------------------------------------------------------------ fluxo de registro
  async function fluxoRegistro(tipo) {
    pararTudo();
    S.cancelar = false;
    const rotulo = tipo === "saida" ? "saída" : "entrada";
    const f = document.createElement("div");
    f.className = "fluxo";
    f.innerHTML = `<main class="conteudo">
      <div class="cab"><h1>Registrar ${rotulo}</h1><span class="espaco"></span>
      <button class="btn sec peq" id="cancelar">Cancelar</button></div>
      <ol class="passos">
        <li id="p-loc"><span class="ic">1</span><div class="q">Localização<small>Aguardando</small></div></li>
        <li id="p-face"><span class="ic">2</span><div class="q">Reconhecimento facial<small>Aguardando</small></div></li>
        <li id="p-env"><span class="ic">3</span><div class="q">Registro no servidor<small>Aguardando</small></div></li>
      </ol>
      <div id="area"></div></main>`;
    document.body.appendChild(f);
    const fechar = () => { S.cancelar = true; window.FaceKit.fecharCamera(); f.remove(); rota(); };
    $("#cancelar", f).onclick = fechar;
    const passo = (id, estado, txt) => {
      const li = $("#" + id, f); if (!li) return;
      li.className = estado;
      const ic = $(".ic", li);
      ic.innerHTML = estado === "feito" ? "✓" : estado === "falha" ? "!" : estado === "ativo" ? "" : ic.textContent;
      $("small", li).textContent = txt;
    };
    const area = $("#area", f);
    const dados = { lat: null, lng: null, precisao: null, descritor: null };

    // 1) localização
    passo("p-loc", "ativo", "Buscando sua localização…");
    try {
      const c = await obterPosicao();
      if (S.cancelar) return;
      Object.assign(dados, { lat: c.latitude, lng: c.longitude, precisao: c.accuracy });
      const dist = S.conf && S.conf.campus_lat != null
        ? Math.round(window.Geo.haversine(S.conf.campus_lat, S.conf.campus_lng, c.latitude, c.longitude)) : null;
      const dentro = dist != null && dist <= S.conf.raio_m && c.accuracy <= S.conf.precisao_max_m;
      passo("p-loc", dentro ? "feito" : "falha",
        dist == null ? `Precisão de ${Math.round(c.accuracy)} m`
          : dentro ? `No campus (${dist} m do ponto central)`
            : c.accuracy > S.conf.precisao_max_m ? `GPS impreciso (${Math.round(c.accuracy)} m)` : `Fora do campus (${dist} m)`);
    } catch (e) {
      if (S.cancelar) return;
      passo("p-loc", "falha", e.message);
    }

    // 2) rosto
    passo("p-face", "ativo", "Siga as instruções na tela");
    try {
      dados.descritor = await capturarRosto(area, "verificacao");
      if (S.cancelar) return;
      passo("p-face", "feito", "Rosto capturado");
    } catch (e) {
      if (S.cancelar || e.message === "cancelado") return;
      passo("p-face", "falha", e.message);
    }
    area.innerHTML = "";

    // 3) envio
    await enviar(null);

    async function enviar(justificativa) {
      passo("p-env", "ativo", "Enviando…");
      try {
        const res = await S.api.registrar({ ...dados, justificativa });
        if (res.ok) {
          passo("p-env", "feito", "Registrado");
          return resultado(res.registro);
        }
        if (dados.descritor && !res.face_ok) passo("p-face", "falha", "O rosto não conferiu com o cadastro");
        passo("p-env", "falha", "Precisa de justificativa");
        pedirJustificativa(res);
      } catch (e) {
        passo("p-env", "falha", "Não registrado");
        area.innerHTML = `<div class="erro">${esc(e.message)}</div>
          <button class="btn cheio" id="de-novo">Tentar de novo</button>`;
        $("#de-novo", f).onclick = () => { f.remove(); fluxoRegistro(tipo); };
      }
    }

    function pedirJustificativa(res) {
      const motivos = [];
      if (!res.local_ok) {
        if (dados.lat == null) motivos.push("Não foi possível obter sua localização.");
        else if (res.precisao_m > res.precisao_max_m) motivos.push(`O GPS está impreciso (${res.precisao_m} m; o limite é ${res.precisao_max_m} m).`);
        else motivos.push(`Você parece estar fora do campus (${res.distancia_m} m; o limite é ${res.raio_m} m).`);
      }
      if (!res.face_ok) motivos.push(dados.descritor ? "O rosto não conferiu com o seu cadastro." : "Não foi possível ler o seu rosto.");
      area.innerHTML = `<div class="card">
        <h2>Não deu para confirmar automaticamente</h2>
        <ul style="margin:0 0 14px;padding-left:20px">${motivos.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>
        <div class="campo"><label for="just">Justificativa para a coordenação</label>
          <textarea id="just" maxlength="400" placeholder="Ex.: estou na sala 12, bloco B, e o GPS não pegou"></textarea></div>
        <button class="btn cheio" id="enviar-just">Enviar para análise</button>
        <button class="btn sec cheio" id="de-novo" style="margin-top:8px">Tentar de novo</button>
      </div>`;
      $("#enviar-just", f).onclick = async () => {
        const j = $("#just", f).value.trim();
        if (j.length < 5) { toast("Escreva uma justificativa curta.", "bad"); return; }
        $("#enviar-just", f).disabled = true;
        area.innerHTML = "";
        await enviar(j);
      };
      $("#de-novo", f).onclick = () => { f.remove(); fluxoRegistro(tipo); };
    }

    function resultado(r) {
      const ok = r.status === "valido";
      area.innerHTML = `<div class="card resultado">
        <div class="icone ${ok ? "ok" : "pend"}">${ok ? IC_OK : IC_RELOGIO}</div>
        <h2>${ok ? `${TIPO[r.tipo]} registrada` : "Enviado para análise"}</h2>
        <div class="hora">${fHoraSeg(r.registrado_em)}</div>
        <p class="sub">${fDataLonga(new Date(r.registrado_em))}</p>
        ${ok ? `<p><span class="selo valido">Localização ✓</span> <span class="selo valido">Rosto ✓</span></p>`
          : `<p class="sub">A coordenação vai analisar sua justificativa. O registro aparece como “Em análise”.</p>`}
        <button class="btn cheio" id="concluir" style="margin-top:8px">Concluir</button></div>`;
      $("#concluir", f).onclick = () => { f.remove(); rota(); };
      $("#cancelar", f).hidden = true;
    }
  }

  // ------------------------------------------------------------ painel (coordenação / reitoria)
  const ABAS = [["hoje", "Frequência do dia"], ["relatorio", "Relatório"], ["professores", "Professores"], ["config", "Configurações"]];

  async function telaPainel() {
    app.innerHTML = `${topo()}
      <nav class="abas" role="tablist">${ABAS.map(([k, t]) =>
        `<button role="tab" data-aba="${k}" aria-selected="${S.aba === k}">${t}${k === "hoje" ? `<span class="cont" id="cont-pend" hidden></span>` : ""}</button>`).join("")}</nav>
      <main class="conteudo largo" id="painel"><div class="carregando" style="min-height:40vh"><div class="giro"></div></div></main>`;
    ligarTopo();
    $$(".abas button").forEach((b) => (b.onclick = () => { S.aba = b.dataset.aba; telaPainel(); }));
    if (S.desassinar) { S.desassinar(); S.desassinar = null; }
    S.desassinar = S.api.assinar((r) => aoNovoRegistro(r));
    try {
      if (S.aba === "hoje") await abaHoje();
      else if (S.aba === "relatorio") await abaRelatorio();
      else if (S.aba === "professores") await abaProfessores();
      else await abaConfig();
    } catch (e) {
      $("#painel").innerHTML = `<div class="erro">${esc(e.message)}</div>`;
    }
  }

  let cacheNomes = {};
  async function aoNovoRegistro(r) {
    if (!r || S.vista !== "painel") return;
    if (S.aba === "hoje" && r.dia === S.dia) {
      await abaHoje(r.perfil_id).catch(() => {});
      if (r.status !== "recusado" && r.status !== "aprovado") {
        toast(`${cacheNomes[r.perfil_id] || "Professor"}: ${TIPO[r.tipo].toLowerCase()} às ${fHora(r.registrado_em)}${r.status === "pendente" ? " (em análise)" : ""}`);
      }
    }
  }

  function linhaProfessor(p, regs) {
    const ativos = regs.filter((r) => r.status !== "recusado");
    const ent = ativos.filter((r) => r.tipo === "entrada").map((r) => fHora(r.registrado_em));
    const sai = ativos.filter((r) => r.tipo === "saida").map((r) => fHora(r.registrado_em));
    const ult = ativos[ativos.length - 1];
    const pend = regs.filter((r) => r.status === "pendente").length;
    const situacao = !ult ? `<span class="selo ausente">Sem registro</span>`
      : ult.tipo === "entrada" ? `<span class="selo presente">Em sala</span>` : `<span class="selo neutro">Saiu</span>`;
    const localOk = ativos.length && ativos.every((r) => r.local_ok);
    const rostoOk = ativos.length && ativos.every((r) => r.face_ok);
    const verif = ativos.length ? `<span class="verif"><span class="${localOk ? "s" : "n"}">${localOk ? "✓" : "!"} Local</span><span class="${rostoOk ? "s" : "n"}">${rostoOk ? "✓" : "!"} Rosto</span></span>` : "";
    return { ent, sai, situacao, verif, pend, presente: !!ult };
  }

  async function abaHoje(destacar) {
    const [perfis, regs] = await Promise.all([S.api.perfis(), S.api.registrosPeriodo(S.dia, S.dia)]);
    perfis.forEach((p) => (cacheNomes[p.id] = p.nome));
    const profs = perfis.filter((p) => p.ativo && p.papel !== "reitora");
    regs.sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const porProf = (id) => regs.filter((r) => r.perfil_id === id);
    const linhas = profs.map((p) => ({ p, l: linhaProfessor(p, porProf(p.id)) }));
    linhas.sort((a, b) => (b.l.presente - a.l.presente) || a.p.nome.localeCompare(b.p.nome));
    const pend = regs.filter((r) => r.status === "pendente");
    const emSala = linhas.filter((x) => x.l.situacao.includes("Em sala")).length;
    const registraram = linhas.filter((x) => x.l.presente).length;
    const ehHoje = S.dia === hoje();

    const cont = $("#cont-pend");
    if (cont) { cont.hidden = !pend.length; cont.textContent = pend.length; }

    $("#painel").innerHTML = `
      <div class="cab">
        <div><h1>${ehHoje ? "Frequência de hoje" : "Frequência de " + fDia(S.dia)}</h1>
        <p class="sub" style="margin:4px 0 0">${fDataLonga(new Date(S.dia + "T12:00:00Z")).replace(/^./, (c) => c.toUpperCase())}${ehHoje ? " · atualiza sozinho" : ""}</p></div>
        <span class="espaco"></span>
        <div class="campo"><label for="dia">Dia</label><input type="date" id="dia" value="${S.dia}" max="${hoje()}"></div>
      </div>
      <div class="numeros">
        <div class="numero"><b>${registraram}<small style="font-size:.5em;color:var(--muted)">/${profs.length}</small></b><span>registraram presença</span></div>
        <div class="numero"><b>${emSala}</b><span>${ehHoje ? "em sala agora" : "sem saída registrada"}</span></div>
        <div class="numero"><b>${profs.length - registraram}</b><span>sem registro</span></div>
        <div class="numero ${pend.length ? "destaque" : ""}"><b>${pend.length}</b><span>aguardando análise</span></div>
      </div>
      ${pend.length ? `<section class="card bloco"><h2>Aguardando análise</h2>${pend.map((r) => itemPendente(r)).join("")}</section>` : ""}
      <section class="card bloco"><div class="tabela-wrap"><table class="stack">
        <thead><tr><th>Professor</th><th>Entrada</th><th>Saída</th><th>Verificação</th><th>Situação</th></tr></thead>
        <tbody>${linhas.map(({ p, l }) => `<tr data-id="${esc(p.id)}" class="${destacar === p.id ? "novo" : ""}">
          <td data-l="Professor"><span class="nome">${esc(p.nome)}</span><br><small>Matrícula ${esc(p.matricula)}</small></td>
          <td data-l="Entrada" class="horas">${l.ent.join(" · ") || "—"}</td>
          <td data-l="Saída" class="horas">${l.sai.join(" · ") || "—"}</td>
          <td data-l="Verificação">${l.verif}</td>
          <td data-l="Situação">${l.situacao}${l.pend ? ` <span class="selo pendente">${l.pend} em análise</span>` : ""}</td>
        </tr>`).join("") || `<tr><td colspan="5" class="vazio">Nenhum professor cadastrado.</td></tr>`}</tbody>
      </table></div></section>`;
    $("#dia").onchange = (e) => { if (e.target.value) { S.dia = e.target.value; abaHoje(); } };
    ligarPendentes(() => abaHoje());
  }

  function itemPendente(r) {
    const prob = [];
    if (!r.local_ok) prob.push(r.distancia_m == null ? "sem localização" : `${Math.round(r.distancia_m)} m do campus` + (r.precisao_m > 0 ? ` (GPS ±${Math.round(r.precisao_m)} m)` : ""));
    if (!r.face_ok) prob.push(r.face_distancia == null ? "rosto não lido" : "rosto não conferiu");
    return `<div class="pendente-item">
      <div><b>${esc(cacheNomes[r.perfil_id] || "Professor")}</b> · ${TIPO[r.tipo]} às ${fHora(r.registrado_em)}${S.aba !== "hoje" ? ` de ${fDia(r.dia)}` : ""}
        <br><small class="sub">${esc(prob.join(" · "))}</small>
        <q>${esc(r.justificativa || "")}</q></div>
      <div class="acoes"><button class="btn bad peq" data-rec="${r.id}">Recusar</button><button class="btn ok peq" data-apr="${r.id}">Aprovar</button></div>
    </div>`;
  }

  function ligarPendentes(recarregar) {
    $$("[data-apr],[data-rec]").forEach((b) => (b.onclick = async () => {
      const aprovar = !!b.dataset.apr;
      const id = Number(b.dataset.apr || b.dataset.rec);
      if (!aprovar && !(await dialogo({ titulo: "Recusar registro?", texto: "O professor ficará sem presença nesse horário.", ok: "Recusar", perigo: true }))) return;
      b.disabled = true;
      try { await S.api.analisar(id, aprovar); toast(aprovar ? "Registro aprovado" : "Registro recusado", aprovar ? "ok" : ""); recarregar(); }
      catch (e) { toast(e.message, "bad"); b.disabled = false; }
    }));
  }

  // ---------- relatório mensal
  async function abaRelatorio() {
    const [a, m] = S.mes.split("-").map(Number);
    const ini = `${S.mes}-01`;
    const fim = `${S.mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const [perfis, regs] = await Promise.all([S.api.perfis(), S.api.registrosPeriodo(ini, fim)]);
    perfis.forEach((p) => (cacheNomes[p.id] = p.nome));
    regs.sort((x, y) => x.registrado_em.localeCompare(y.registrado_em));
    const profs = perfis.filter((p) => p.ativo && p.papel !== "reitora");
    const resumo = profs.map((p) => {
      const meus = regs.filter((r) => r.perfil_id === p.id);
      const dias = new Set(meus.filter((r) => r.tipo === "entrada" && ["valido", "aprovado"].includes(r.status)).map((r) => r.dia));
      return { p, dias: dias.size, total: meus.length,
        pend: meus.filter((r) => r.status === "pendente").length,
        rec: meus.filter((r) => r.status === "recusado").length };
    });
    const chaves = [...new Set(regs.map((r) => r.dia + "|" + r.perfil_id))];
    const detalhe = chaves.map((k) => {
      const [dia, id] = k.split("|");
      const p = perfis.find((x) => x.id === id) || { nome: "?", matricula: "" };
      const meus = regs.filter((r) => r.dia === dia && r.perfil_id === id);
      const l = linhaProfessor(p, meus);
      return { dia, p, l, meus };
    });
    const pendMes = regs.filter((r) => r.status === "pendente");
    const titulo = `${MESES[m - 1].replace(/^./, (c) => c.toUpperCase())} de ${a}`;

    $("#painel").innerHTML = `
      <div class="so-impressao"><h2>${esc(cfg.INSTITUICAO)} · ${esc(cfg.NOME_APP)}</h2><p>${titulo}</p></div>
      <div class="cab nao-imprimir">
        <div><h1>Relatório de ${titulo}</h1><p class="sub" style="margin:4px 0 0">${regs.length} registros no mês</p></div>
        <span class="espaco"></span>
        <div class="campo"><label for="mes">Mês</label><input type="month" id="mes" value="${S.mes}" max="${hoje().slice(0, 7)}"></div>
        <button class="btn sec" id="csv">Baixar planilha</button>
        <button class="btn sec" id="imprimir">Imprimir ou PDF</button>
      </div>
      ${pendMes.length ? `<section class="card bloco nao-imprimir"><h2>Aguardando análise no mês</h2>${pendMes.map((r) => itemPendente(r)).join("")}</section>` : ""}
      <section class="card bloco"><h2>Resumo por professor</h2><div class="tabela-wrap"><table class="stack">
        <thead><tr><th>Professor</th><th>Matrícula</th><th class="num">Dias com presença</th><th class="num">Registros</th><th class="num">Em análise</th><th class="num">Recusados</th></tr></thead>
        <tbody>${resumo.map((x) => `<tr><td data-l="Professor"><span class="nome">${esc(x.p.nome)}</span></td>
          <td data-l="Matrícula">${esc(x.p.matricula)}</td><td data-l="Dias" class="num">${x.dias}</td>
          <td data-l="Registros" class="num">${x.total}</td><td data-l="Em análise" class="num">${x.pend}</td>
          <td data-l="Recusados" class="num">${x.rec}</td></tr>`).join("")}</tbody></table></div></section>
      <section class="card bloco"><h2>Folha de frequência</h2><div class="tabela-wrap"><table class="stack">
        <thead><tr><th>Data</th><th>Professor</th><th>Entrada</th><th>Saída</th><th>Verificação</th></tr></thead>
        <tbody>${detalhe.map((x) => `<tr><td data-l="Data" class="horas">${fDiaSemana(x.dia)}, ${fDia(x.dia)}</td>
          <td data-l="Professor"><span class="nome">${esc(x.p.nome)}</span><br><small>${esc(x.p.matricula)}</small></td>
          <td data-l="Entrada" class="horas">${x.l.ent.join(" · ") || "—"}</td>
          <td data-l="Saída" class="horas">${x.l.sai.join(" · ") || "—"}</td>
          <td data-l="Verificação">${x.l.verif}${x.l.pend ? ` <span class="selo pendente">em análise</span>` : ""}</td></tr>`).join("")
          || `<tr><td colspan="5" class="vazio">Nenhum registro neste mês.</td></tr>`}</tbody></table></div></section>
      <div class="so-impressao assinaturas"><div>Coordenação</div><div>Reitoria</div></div>`;
    $("#mes").onchange = (e) => { if (e.target.value) { S.mes = e.target.value; abaRelatorio(); } };
    $("#imprimir").onclick = () => window.print();
    $("#csv").onclick = () => baixarCsv(regs, perfis, `frequencia-${S.mes}.csv`);
    ligarPendentes(() => abaRelatorio());
  }

  function baixarCsv(regs, perfis, nome) {
    const c = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const linhas = [["Data", "Professor", "Matrícula", "Tipo", "Hora", "Situação", "Distância do campus (m)", "Precisão GPS (m)", "Local confere", "Rosto confere", "Justificativa"]];
    regs.forEach((r) => {
      const p = perfis.find((x) => x.id === r.perfil_id) || {};
      linhas.push([fDia(r.dia), p.nome, p.matricula, TIPO[r.tipo], fHoraSeg(r.registrado_em), STATUS[r.status],
        r.distancia_m == null ? "" : Math.round(r.distancia_m), r.precisao_m == null ? "" : Math.round(r.precisao_m),
        r.local_ok ? "Sim" : "Não", r.face_ok ? "Sim" : "Não", r.justificativa || ""]);
    });
    const blob = new Blob(["﻿" + linhas.map((l) => l.map(c).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- professores
  async function abaProfessores() {
    const perfis = await S.api.perfis();
    $("#painel").innerHTML = `<div class="cab"><div><h1>Professores</h1>
      <p class="sub" style="margin:4px 0 0">${perfis.length} pessoas cadastradas</p></div></div>
      <section class="card bloco"><div class="tabela-wrap"><table class="stack">
        <thead><tr><th>Nome</th><th>Matrícula</th><th>Perfil</th><th>Cadastro do rosto</th><th></th></tr></thead>
        <tbody>${perfis.map((p) => `<tr><td data-l="Nome"><span class="nome">${esc(p.nome)}</span></td>
          <td data-l="Matrícula">${esc(p.matricula)}</td><td data-l="Perfil">${PAPEL[p.papel] || esc(p.papel)}</td>
          <td data-l="Rosto">${p.face_cadastrada_em ? `<span class="selo valido">Feito em ${fDia(diaDe(p.face_cadastrada_em))}</span>` : `<span class="selo pendente">Pendente</span>`}</td>
          <td>${p.face_cadastrada_em ? `<button class="btn sec peq" data-reset="${esc(p.id)}" data-nome="${esc(p.nome)}">Refazer rosto</button>` : ""}</td></tr>`).join("")}</tbody>
      </table></div></section>
      <p class="info bloco">${S.api.modo === "demo" ? "No modo demonstração a lista é fixa." : "Para incluir professores, use a planilha e o script de importação descritos no guia (README)."}</p>`;
    $$("[data-reset]").forEach((b) => (b.onclick = async () => {
      if (!(await dialogo({ titulo: "Refazer cadastro do rosto?", texto: `${b.dataset.nome} vai cadastrar o rosto de novo no próximo acesso.`, ok: "Refazer", perigo: true }))) return;
      try { await S.api.resetarFace(b.dataset.reset); toast("Cadastro do rosto liberado", "ok"); abaProfessores(); }
      catch (e) { toast(e.message, "bad"); }
    }));
  }

  // ---------- configurações
  async function abaConfig() {
    const c = await S.api.config();
    S.conf = c;
    const temLocal = c.campus_lat != null;
    $("#painel").innerHTML = `<div class="cab"><div><h1>Configurações</h1>
      <p class="sub" style="margin:4px 0 0">Onde o registro é aceito</p></div></div>
      <section class="card bloco" style="max-width:640px">
        <h2>Localização do campus</h2>
        <p class="sub">Vá até o centro do campus e toque em “Usar minha localização atual”. Depois salve.</p>
        <div class="campo"><label for="c-nome">Nome do campus</label><input id="c-nome" value="${esc(c.campus_nome)}" maxlength="60"></div>
        <div class="info" id="c-pos">${temLocal ? `Ponto central: ${c.campus_lat.toFixed(6)}, ${c.campus_lng.toFixed(6)} · <a href="https://www.google.com/maps?q=${c.campus_lat},${c.campus_lng}" target="_blank" rel="noopener">conferir no mapa</a>` : "Localização ainda não definida."}</div>
        <button class="btn sec cheio" id="c-usar" style="margin:12px 0 16px">Usar minha localização atual</button>
        <div class="grade2">
          <div class="campo"><label for="c-raio">Raio aceito (metros)</label><input id="c-raio" type="number" inputmode="numeric" min="30" max="2000" value="${c.raio_m}"></div>
          <div class="campo"><label for="c-prec">Precisão mínima do GPS (metros)</label><input id="c-prec" type="number" inputmode="numeric" min="20" max="500" value="${c.precisao_max_m}"></div>
        </div>
        <button class="btn cheio" id="c-salvar">Salvar configurações</button>
      </section>
      <section class="card bloco" style="max-width:640px"><h2>Conexão</h2>
        <p class="sub">${S.api.modo === "demo" ? "Modo demonstração: nada vai para o servidor." : "Conectado ao servidor (Supabase). Os registros aparecem em tempo real."}</p>
        ${S.api.modo === "demo" ? `<button class="btn bad" id="c-limpar">Apagar dados da demonstração</button>` : ""}
      </section>`;
    let pos = temLocal ? { lat: c.campus_lat, lng: c.campus_lng } : null;
    $("#c-usar").onclick = async () => {
      const b = $("#c-usar"); b.disabled = true; b.textContent = "Buscando localização…";
      try {
        const p = await obterPosicao(12000);
        pos = { lat: p.latitude, lng: p.longitude };
        $("#c-pos").innerHTML = `Novo ponto central: ${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)} (precisão ${Math.round(p.accuracy)} m) · <a href="https://www.google.com/maps?q=${p.latitude},${p.longitude}" target="_blank" rel="noopener">conferir no mapa</a>
          ${p.accuracy > 40 ? `<br><b>Precisão baixa.</b> Tente ao ar livre e toque de novo.` : ""}<br>Toque em “Salvar configurações”.`;
      } catch (e) { toast(e.message, "bad"); }
      b.disabled = false; b.textContent = "Usar minha localização atual";
    };
    $("#c-salvar").onclick = async () => {
      if (!pos) { toast("Defina a localização do campus primeiro.", "bad"); return; }
      try {
        await S.api.salvarConfig({ campus_nome: $("#c-nome").value.trim(), campus_lat: pos.lat, campus_lng: pos.lng,
          raio_m: Number($("#c-raio").value), precisao_max_m: Number($("#c-prec").value) });
        toast("Configurações salvas", "ok"); abaConfig();
      } catch (e) { toast(e.message, "bad"); }
    };
    const l = $("#c-limpar");
    if (l) l.onclick = async () => {
      if (!(await dialogo({ titulo: "Apagar a demonstração?", texto: "Todos os registros e cadastros de rosto deste navegador serão apagados.", ok: "Apagar", perigo: true }))) return;
      S.api.restaurar(); S.perfil = null; rota();
    };
  }

  iniciar();
})();
