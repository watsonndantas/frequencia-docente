// =====================================================================
// Reconhecimento facial com prova de vida (no próprio celular).
// Gera uma "assinatura" de 128 números do rosto. A foto nunca é salva.
// Prova de vida: o professor vira o rosto para um lado e para o outro,
// o que uma foto parada não consegue fazer.
// =====================================================================
(function () {
  const cfg = window.APP_CONFIG;
  let stream = null;

  function carregarScript(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = ok; s.onerror = () => falha(new Error("Não foi possível baixar o reconhecimento facial. Verifique a internet."));
      document.head.appendChild(s);
    });
  }

  function distancia(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
    return Math.sqrt(s);
  }
  function media(lista) {
    const m = new Float32Array(128);
    lista.forEach((d) => { for (let i = 0; i < 128; i++) m[i] += d[i] / lista.length; });
    return m;
  }
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

  const FaceKit = {
    pronto: false,

    async carregar() {
      if (this.pronto) return;
      if (!window.faceapi) await carregarScript(cfg.FACE_API_URL);
      // Escolhe o motor de cálculo: placa de vídeo (webgl) e, se não houver, processador (cpu).
      const tf = window.faceapi.tf;
      let ok = false;
      try { ok = await tf.setBackend("webgl"); } catch { ok = false; }
      if (!ok) { try { await tf.setBackend("cpu"); } catch {} }
      await tf.ready();
      const n = window.faceapi.nets;
      await Promise.all([
        n.tinyFaceDetector.loadFromUri(cfg.FACE_MODELOS_URL),
        n.faceLandmark68Net.loadFromUri(cfg.FACE_MODELOS_URL),
        n.faceRecognitionNet.loadFromUri(cfg.FACE_MODELOS_URL)
      ]);
      this.pronto = true;
    },

    async abrirCamera(video) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Este navegador não permite usar a câmera. Abra pelo Chrome ou Safari atualizado.");
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
        });
      } catch (e) {
        if (e && e.name === "NotAllowedError") throw new Error("Permissão da câmera negada. Libere a câmera para este site nas configurações do navegador.");
        throw new Error("Não foi possível abrir a câmera frontal.");
      }
      video.srcObject = stream;
      video.setAttribute("playsinline", "");
      video.muted = true;
      await video.play();
      for (let i = 0; i < 50 && !video.videoWidth; i++) await esperar(100);
    },

    fecharCamera() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
    },

    async detectar(video) {
      return window.faceapi
        .detectSingleFace(video, new window.faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
        .withFaceLandmarks()
        .withFaceDescriptor();
    },

    // 0.5 = de frente; menor/maior = rosto virado para um dos lados
    giro(det) {
      const p = det.landmarks.positions;
      const larg = p[16].x - p[0].x;
      return larg > 0 ? (p[30].x - p[0].x) / larg : 0.5;
    },

    /**
     * Conduz a captura com prova de vida.
     * opcoes.modo: "cadastro" (mais amostras) ou "verificacao"
     * opcoes.aoPasso(texto, progresso0a1)
     * opcoes.cancelado(): true para interromper
     * Retorna Float32Array(128).
     */
    async capturar(video, opcoes = {}) {
      const aoPasso = opcoes.aoPasso || (() => {});
      const cancelado = opcoes.cancelado || (() => false);
      const amostras = opcoes.modo === "cadastro" ? 3 : 1;
      const limite = Date.now() + (opcoes.tempoMs || 45000);
      let etapa = "centro", lado = 0, coletas = [], inicio = [], fim = [];

      aoPasso("Olhe para a câmera, com o rosto dentro do círculo", 0.05);
      while (true) {
        if (cancelado()) throw new Error("cancelado");
        if (Date.now() > limite) throw new Error("Não consegui confirmar o rosto a tempo. Procure um lugar mais iluminado.");
        const det = await this.detectar(video).catch(() => null);
        if (!det) { aoPasso(etapa === "centro" || etapa === "final" ? "Não encontrei seu rosto. Centralize e aproxime o celular" : msgEtapa(etapa), progresso(etapa)); await esperar(60); continue; }

        const box = det.detection.box;
        if (box.width < video.videoWidth * 0.22) { aoPasso("Aproxime um pouco o rosto da câmera", progresso(etapa)); await esperar(60); continue; }
        const g = this.giro(det);
        const deFrente = g > 0.37 && g < 0.63 && det.detection.score > 0.6;

        if (etapa === "centro") {
          if (deFrente) {
            inicio.push(det.descriptor);
            aoPasso("Ótimo, fique parado…", 0.15 + 0.1 * (inicio.length / amostras));
            if (inicio.length >= amostras) { etapa = "lado1"; aoPasso(msgEtapa(etapa), 0.3); }
          } else aoPasso("Olhe de frente para a câmera", 0.1);
        } else if (etapa === "lado1") {
          if (g < 0.33 || g > 0.67) { lado = g < 0.5 ? -1 : 1; etapa = "lado2"; aoPasso(msgEtapa(etapa), 0.55); }
        } else if (etapa === "lado2") {
          if ((lado === -1 && g > 0.67) || (lado === 1 && g < 0.33)) { etapa = "final"; aoPasso(msgEtapa(etapa), 0.8); }
        } else if (etapa === "final") {
          if (deFrente) {
            fim.push(det.descriptor);
            if (fim.length >= amostras) {
              // Mesma pessoa do começo ao fim?
              if (distancia(media(inicio), media(fim)) > 0.55) {
                inicio = []; fim = []; etapa = "centro";
                aoPasso("Detectei rostos diferentes. Vamos recomeçar: olhe para a câmera", 0.05);
                continue;
              }
              coletas = inicio.concat(fim);
              aoPasso("Rosto confirmado", 1);
              return media(coletas);
            }
          } else aoPasso("Volte a olhar de frente", 0.85);
        }
        await esperar(40);
      }

      function msgEtapa(e) {
        return { lado1: "Agora vire o rosto devagar para um lado", lado2: "Agora vire para o outro lado",
          final: "Volte a olhar de frente", centro: "Olhe para a câmera" }[e];
      }
      function progresso(e) { return { centro: 0.1, lado1: 0.35, lado2: 0.6, final: 0.85 }[e]; }
    }
  };

  window.FaceKit = FaceKit;
})();
