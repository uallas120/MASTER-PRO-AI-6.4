(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  // Paginação explícita: carrega todo o histórico real, sem limite artificial.
  const HISTORY_PAGE_SIZE = 1000;
  const LEARNING_PAGE_SIZE = 1000;
  // Chave de sessão introduzida na v5.1; sessões antigas permanecem arquivadas.
  const SESSION_STORAGE_KEY = "masterProSessionActive";

  let history = []; // todos os giros reais, de todas as sessões
  let historyRows = []; // linhas da sessão ativa, usadas para vínculos de avaliação
  let sessionHistory = []; // sequência numérica da sessão ativa
  let globalHistoryRows = [];
  let totalInDb = null;
  let sessionCount = 0;
  let selected = null;
  let typedNumber = "";
  let loading = false;
  let saving = false;
  let learningEvaluations = [];
  let learningAvailable = true;

  // Fila para processar o aprendizado sem bloquear a tela.
  let backgroundQueue = Promise.resolve();

  function createSessionId() {
    return (window.crypto && typeof window.crypto.randomUUID === "function")
      ? window.crypto.randomUUID()
      : `master-pro-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function getSessionId() {
    let id = null;
    try { id = localStorage.getItem(SESSION_STORAGE_KEY); }
    catch (_) { /* armazenamento bloqueado */ }
    if (!id) {
      id = createSessionId();
      try { localStorage.setItem(SESSION_STORAGE_KEY, id); }
      catch (_) { /* segue só com o id em memória */ }
    }
    return id;
  }

  let sessionId = getSessionId();

  function setStatus(text, state = "") {
    const el = $("connectionStatus");
    if (!el) return;

    el.innerHTML = `<i></i> ${text}`;
    el.className = `connection ${state}`;
  }

  function showMessage(message, error = false) {
    const el = $("entryMessage");
    if (!el) return;

    el.textContent = message;
    el.className = error ? "msg error" : "msg";
  }

  function normalize(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .trim()
      .toLowerCase();
  }

  function ball(number) {
    return `<span class="ball ${Analysis.colorOf(number)}">${number}</span>`;
  }

  // =====================================
  // TECLADO
  // =====================================

  function updateNumberDisplay() {
    const display = $("numberDisplay");
    const saveButton = $("saveNumber");

    if (display) display.textContent = typedNumber || "—";

    selected =
      typedNumber !== "" && Number(typedNumber) >= 0 && Number(typedNumber) <= 36
        ? Number(typedNumber)
        : null;

    if (saveButton) saveButton.disabled = selected === null || saving;

    if (selected !== null) {
      showMessage(`Número ${selected} pronto. Toque em ✓ para inserir.`);
    }
  }

  function renderPad() {
    const pad = $("numberPad");
    if (!pad) return;

    pad.querySelectorAll("[data-digit]").forEach(button => {
      button.classList.toggle(
        "selected",
        typedNumber !== "" && Number(typedNumber) === Number(button.dataset.digit)
      );
    });
  }

  function addDigit(digit) {
    if (saving || !/^\d$/.test(String(digit))) return;
    if (typedNumber.length >= 2) typedNumber = "";

    const next = String(Number(typedNumber + digit));

    if (Number(next) > 36) {
      showMessage("Número inválido. Use de 0 a 36.", true);
      return;
    }

    typedNumber = next;
    updateNumberDisplay();
    renderPad();
  }

  function removeDigit() {
    if (saving) return;

    typedNumber = typedNumber.slice(0, -1);
    updateNumberDisplay();
    renderPad();

    if (typedNumber === "") showMessage("Digite o número que saiu.");
  }

  function clearNumber(message = "Digite o número que saiu.") {
    typedNumber = "";
    selected = null;

    if ($("numberDisplay")) $("numberDisplay").textContent = "—";
    if ($("saveNumber")) $("saveNumber").disabled = true;

    showMessage(message);
    renderPad();
  }

  function setupKeypad() {
    const pad = $("numberPad");
    if (!pad) return;

    pad.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;

      if (button.id === "backspaceNumber") {
        removeDigit();
        return;
      }

      if (button.dataset.digit !== undefined) addDigit(button.dataset.digit);
    });

    if ($("clearSelection")) {
      $("clearSelection").addEventListener("click", () => clearNumber());
    }

    if ($("saveNumber")) {
      $("saveNumber").addEventListener("click", saveNumber);
    }

    // Teclado físico (desktop / teclado Bluetooth).
    document.addEventListener("keydown", event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const tag = (event.target && event.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (/^\d$/.test(event.key)) {
        addDigit(event.key);
      } else if (event.key === "Backspace") {
        removeDigit();
      } else if (event.key === "Escape") {
        clearNumber();
      } else if (event.key === "Enter") {
        saveNumber();
      }
    });

    updateNumberDisplay();
  }

  // =====================================
  // CONSULTAS SUPABASE
  // =====================================

  async function loadRecentHistory() {
    // Todas as sessões alimentam estatísticas descritivas. A sequência ativa
    // permanece separada para evitar transições artificiais entre sessões.
    const allRows = [];
    let offset = 0;
    let exactCount = null;

    while (true) {
      const { data, error, count } = await db
        .from("historico_analise")
        .select("id,numero,session_id,criado_em", { count: "exact" })
        .order("criado_em", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + HISTORY_PAGE_SIZE - 1);

      if (error) throw error;
      if (typeof count === "number") exactCount = count;

      const page = data || [];
      allRows.push(...page);
      if (page.length < HISTORY_PAGE_SIZE) break;
      offset += HISTORY_PAGE_SIZE;
    }

    globalHistoryRows = allRows;
    history = globalHistoryRows
      .map(row => Number(row.numero))
      .filter(n => Number.isInteger(n) && n >= 0 && n <= 36);

    historyRows = globalHistoryRows.filter(row => row.session_id === sessionId);
    sessionHistory = historyRows
      .map(row => Number(row.numero))
      .filter(n => Number.isInteger(n) && n >= 0 && n <= 36);

    sessionCount = historyRows.length;
    totalInDb = exactCount ?? globalHistoryRows.length;
  }

  async function loadLearningEvaluations() {
    // Paginação completa: 42/48 previsões por giro tornavam o limite fixo
    // de 1.000 linhas insuficiente para atingir 100 avaliações por estratégia.
    const allRows = [];
    let offset = 0;
    while (true) {
      const { data, error } = await db
        .from("aprendizado_estrategias")
        .select("janela,categoria,estrategia,sugestao,resultado_real,acertou,peso,criado_em,base_giro_id,resultado_giro_id,session_id")
        .not("resultado_real", "is", null)
        .in("categoria", Analysis.CATEGORIES)
        .order("criado_em", { ascending: true })
        .range(offset, offset + LEARNING_PAGE_SIZE - 1);
      if (error) throw error;
      allRows.push(...(data || []));
      if (!data || data.length < LEARNING_PAGE_SIZE) break;
      offset += LEARNING_PAGE_SIZE;
    }
    // Memória global: usa avaliações de todas as sessões como referência de
    // desempenho, mas nunca mistura os giros delas com o histórico atual.
    // Só entram avaliações com vínculo explícito entre giro-base e giro-alvo.
    learningEvaluations = allRows.filter(row =>
      row.base_giro_id !== null && row.base_giro_id !== undefined &&
      row.resultado_giro_id !== null && row.resultado_giro_id !== undefined
    );
  }

  // O aprendizado é opcional: se a tabela não existir ainda, o app continua
  // funcionando com a estratégia padrão e avisa o que fazer.
  async function safeLoadLearning() {
    try {
      await loadLearningEvaluations();
      learningAvailable = true;
    } catch (error) {
      learningAvailable = false;
      learningEvaluations = [];
      console.warn("Aprendizado indisponível:", error);
    }
  }

  // =====================================
  // AVALIAÇÃO DAS ESTRATÉGIAS
  // =====================================

  async function evaluateAdaptivePending(baseGiroId, real, resultGiroId) {
    if (baseGiroId === null || baseGiroId === undefined) return;
    const { data, error } = await db
      .from("aprendizado_estrategias")
      .select("id,categoria,estrategia,sugestao")
      .eq("session_id", sessionId)
      .eq("base_giro_id", String(baseGiroId))
      .is("resultado_real", null);

    if (error) throw error;
    if (!data || !data.length) return;

    const hits = [];
    const misses = [];
    const evaluatedAt = new Date().toISOString();

    for (const prediction of data) {
      const actual = Analysis.categoryOf(real, prediction.categoria);

      // "linha" é legado. Fecha o registro sem acerto/erro para não contaminar métricas.
      if (actual === null) {
        const { error: legacyError } = await db
          .from("aprendizado_estrategias")
          .update({ resultado_real: real, resultado_giro_id: String(resultGiroId), avaliado_em: evaluatedAt })
          .eq("id", prediction.id)
          .is("resultado_real", null);
        if (legacyError) throw legacyError;
        continue;
      }

      if (normalize(prediction.sugestao) === normalize(actual)) {
        hits.push(prediction.id);
      } else {
        misses.push(prediction.id);
      }
    }

    for (const [ids, acertou] of [[hits, true], [misses, false]]) {
      if (!ids.length) continue;

      const { error: updateError } = await db
        .from("aprendizado_estrategias")
        .update({ resultado_real: real, resultado_giro_id: String(resultGiroId), acertou, avaliado_em: evaluatedAt })
        .in("id", ids)
        .is("resultado_real", null);

      if (updateError) throw updateError;
    }
  }

  async function createAdaptivePredictions(historySnapshot = history, baseGiroId = historyRows[historyRows.length - 1]?.id, sequenceSnapshot = sessionHistory) {
    if (!DB_READY || !learningAvailable || historySnapshot.length < 10 || baseGiroId === null || baseGiroId === undefined) return;

    const { data: pending, error: pendingError } = await db
      .from("aprendizado_estrategias")
      .select("id")
      .eq("session_id", sessionId)
      .eq("base_giro_id", String(baseGiroId))
      .is("resultado_real", null)
      .limit(1);

    if (pendingError) throw pendingError;
    if (pending && pending.length) return;

    const candidates = Analysis.makeStrategyCandidates(historySnapshot, learningEvaluations, sequenceSnapshot);
    if (!candidates.length) return;

    const records = candidates.map(item => ({
      session_id: sessionId,
      base_giro_id: String(baseGiroId),
      janela: item.janela,
      categoria: item.categoria,
      estrategia: item.estrategia,
      sugestao: String(item.sugestao),
      peso: 1
    }));

    const { error } = await db.from("aprendizado_estrategias").insert(records);
    if (error) throw error;
  }

  // =====================================
  // RENDERIZAÇÃO
  // =====================================

  function renderSuggestions() {
    const el = $("suggestionsGrid");
    if (!el) return;

    const suggestions = Analysis.makeSuggestions(history, learningEvaluations, sessionHistory);

    if (!suggestions) {
      el.innerHTML = `
        <article class="sug-card sug-empty">
          <small>PALPITES</small>
          <strong>—</strong>
          <span>Precisa de 10+ resultados no histórico.</span>
        </article>`;
      return;
    }

    const cards = [
      ["COR", suggestions.cor, suggestions.cor.value],
      ["PARIDADE", suggestions.paridade, null],
      ["ALTO/BAIXO", suggestions.faixa, null]
    ];

    const fmt = value => (value * 100).toFixed(1).replace(".", ",");
    // O motor escolhe sozinho a estratégia de cada categoria e, entre as
    // categorias, o "melhor caminho agora". Sem travas de amostra mínima alta;
    // o rótulo só informa se a vantagem já está comprovada ou ainda em teste.
    const rec = Analysis.makeRecommendation(suggestions);
    const summaryEl = $("edgeSummary");
    if (summaryEl && rec) {
      const recTitle = { cor: "Cor", paridade: "Paridade", faixa: "Alto/baixo" }[rec.category];
      summaryEl.className = "edge-summary " + rec.status;
      if (rec.status === "sem_vantagem") {
        summaryEl.innerHTML = `<b>Melhor caminho agora</b><span>Ainda não há leitura acima do acaso. Se jogar, ${recTitle}: <strong>${rec.label}</strong> (${rec.strategyLabel}) é só o melhor palpite disponível — não é melhor que um chute.</span>`;
      } else {
        const tag = rec.status === "comprovada" ? "vantagem comprovada" : "em teste, pode ser sorte";
        summaryEl.innerHTML = `<b>Melhor caminho agora</b><span>${recTitle}: <strong>${rec.label}</strong> · ${rec.strategyLabel} · acerto ${fmt(rec.hitRate)}% vs acaso ${fmt(rec.chance)}% em ${rec.total} avaliações (${tag}).</span>`;
      }
    }

    el.innerHTML = cards.map(([title, item, colorValue]) => {
      const tone = colorValue ? ` tone-${colorValue}` : "";
      const confidence = Number(item.confidence || 0);
      const verdict = item.significant ? "Comprovada" : (item.learning ? "Em teste" : "Observando");
      const evidence = item.total > 0
        ? `Acerto ${fmt(item.hitRate)}% · acaso ${fmt(item.chance)}% · ${item.count}/${item.total}`
        : `Acaso ${fmt(item.chance)}% · sem avaliações`;
      const meta = `${item.strategyLabel} · histórico ${item.sampleSize} · sequência ${item.sequenceSampleSize} · último ${item.lastResult}`;

      return `
        <article class="sug-card${tone}${item.significant ? "" : " no-edge"}" title="Estratégia: ${item.strategyLabel}">
          <small>${title}</small>
          <strong>${item.label}</strong>
          <div class="confidence-line">
            <span>Consistência ${confidence}%</span>
            <b>${verdict}</b>
          </div>
          <div class="confidence-track" role="meter" aria-label="Consistência da análise ${title}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${confidence}">
            <i style="width:${confidence}%"></i>
          </div>
          <span class="sug-evidence">${evidence}</span>
          <span class="sug-meta">${meta}${item.declining ? ' <b class="down">▼</b>' : ""}</span>
        </article>`;
    }).join("");
  }

  // Teste de viés: a única leitura do histórico que poderia indicar vantagem real.
  function renderBias() {
    const el = $("biasPanel");
    if (!el) return;

    const fmt1 = v => v.toFixed(1).replace(".", ",");
    const statusText = {
      sem_vies: "Sem viés",
      indicio: "Indício fraco",
      vies_significativo: "Viés significativo",
      amostra_insuficiente: "Amostra insuficiente"
    };
    const reports = Analysis.CATEGORIES.map(c => Analysis.biasTest(history, c, sessionHistory));
    const titles = { cor: "Cor", paridade: "Paridade", faixa: "Alto/baixo" };

    if (!history.length) {
      el.innerHTML = '<div class="bias-empty">Aguardando giros.</div>';
      return;
    }

    const anySignificant = reports.some(r => r.status === "vies_significativo");
    const rows = reports.map(r => {
      const la = Analysis.labelOf(r.category, r.a);
      const lb = Analysis.labelOf(r.category, r.b);
      const sharePct = r.n ? fmt1((r.countA / r.n) * 100) : "—";
      const sharePctB = r.n ? fmt1((r.countB / r.n) * 100) : "—";
      const runs = r.runs.status === "amostra_insuficiente"
        ? "Sequências: poucos giros na sessão"
        : `Sequências: ${r.runs.runs} (esperado ${fmt1(r.runs.expected)}) · ${statusText[r.runs.status].toLowerCase()}`;
      const streak = r.streak.count >= 2
        ? ` · repetição atual: ${Analysis.labelOf(r.category, r.streak.value)} ×${r.streak.count}`
        : "";
      return `
        <article class="bias-row ${r.status}">
          <div class="bias-head"><strong>${titles[r.category]}</strong><b>${statusText[r.status]} (z ${fmt1(r.z)})</b></div>
          <div class="bias-split">
            <span>${la} ${r.countA} (${sharePct}%)</span>
            <span>${lb} ${r.countB} (${sharePctB}%)</span>
          </div>
          <small>${runs}${streak}</small>
        </article>`;
    }).join("");

    const zero = reports[0].zero;
    const zeroLine = zero.status === "amostra_insuficiente"
      ? ""
      : `<p class="fineprint">Zero: ${zero.count} saídas (esperado ${fmt1(zero.expected)}) · ${statusText[zero.status].toLowerCase()}.</p>`;

    el.innerHTML = `
      <p class="bias-verdict ${anySignificant ? "alert" : ""}">${anySignificant
        ? "Há desvio estatisticamente significativo. Confira se o registro está correto antes de confiar nele."
        : "Nenhum desvio significativo: os resultados são compatíveis com uma roleta justa (50/50 entre os números diferentes de zero)."}</p>
      ${rows}${zeroLine}`;
  }

  function renderAll() {
    if ($("statTotal")) {
      $("statTotal").textContent = (totalInDb ?? history.length).toLocaleString("pt-BR");
    }

    if ($("statSession")) $("statSession").textContent = sessionCount;
    if ($("currentSessionLabel")) $("currentSessionLabel").textContent = `ID ${String(sessionId).slice(0, 8)}`;

    const last = sessionHistory.length ? sessionHistory[sessionHistory.length - 1] : undefined;

    if ($("statLast")) $("statLast").textContent = last ?? "—";

    if ($("statLastMeta")) {
      $("statLastMeta").textContent =
        last === undefined
          ? "Aguardando registro"
          : `${Analysis.colorLabel(Analysis.colorOf(last))} · ${Analysis.parityOf(last)}`;
    }

    const summary = Analysis.summarize(history);

    if ($("summaryWindow")) {
      $("summaryWindow").textContent = `histórico completo · ${summary.size} giros`;
    }

    if ($("hotNumbers")) {
      $("hotNumbers").innerHTML = summary.hot.map(item => `
        <div class="rank-item">
          ${ball(item.n)}
          <div class="bar"><i style="width:${Math.round((item.count / summary.maxCount) * 100)}%"></i></div>
          <b>${item.count}×</b>
        </div>`).join("");
    }

    if ($("coldNumbers")) {
      $("coldNumbers").innerHTML = summary.cold.map(item => `
        <div class="rank-item">
          ${ball(item.n)}
          <div class="bar"><i style="width:${Math.round((item.delay / summary.maxDelay) * 100)}%"></i></div>
          <b>${item.delay}</b>
        </div>`).join("");
    }

    if ($("colorStats")) {
      $("colorStats").innerHTML = Object.entries(summary.colors)
        .map(([key, value]) => `<div class="dist-line"><span>${key}</span><b>${value}</b></div>`)
        .join("");
    }

    if ($("rangeStats")) {
      $("rangeStats").innerHTML = `
        <div class="dist-line"><span>Par</span><b>${summary.parity.Par}</b></div>
        <div class="dist-line"><span>Ímpar</span><b>${summary.parity["Ímpar"]}</b></div>
        <div class="dist-line"><span>Baixo</span><b>${summary.ranges["1–18"]}</b></div>
        <div class="dist-line"><span>Alto</span><b>${summary.ranges["19–36"]}</b></div>`;
    }

    if ($("recentStrip")) {
      $("recentStrip").innerHTML = sessionHistory.length
        ? sessionHistory.slice(-14).reverse().map(ball).join("")
        : '<span class="empty">Sem resultados ainda</span>';
    }

    if ($("recentResults")) {
      $("recentResults").innerHTML = sessionHistory.length
        ? sessionHistory.slice(-40).reverse().map(ball).join("")
        : '<span class="empty">Nenhum resultado registrado.</span>';
    }

    renderSuggestions();
    renderBias();

    const banner = $("learningWarning");
    if (banner) banner.hidden = learningAvailable;
  }

  // =====================================
  // PROCESSAMENTO EM SEGUNDO PLANO
  // =====================================

  async function processAfterSave(job) {
    try {
      if (learningAvailable) {
        await evaluateAdaptivePending(job.baseGiroId, job.number, job.resultGiroId);
        await loadLearningEvaluations();
      }

      renderSuggestions();
      await createAdaptivePredictions(job.historySnapshot, job.resultGiroId, job.sessionHistorySnapshot);
      renderAll();
    } catch (error) {
      console.error("Erro no processamento em segundo plano:", error);
      showMessage(
        `Resultado salvo. Análise será refeita na próxima atualização (${error.message || error}).`,
        true
      );
    }
  }

  function queueBackgroundProcessing(job) {
    // Cada tarefa carrega snapshot e IDs imutáveis; não lê um history global
    // que pode já ter avançado para giros posteriores.
    backgroundQueue = backgroundQueue
      .then(() => processAfterSave(job))
      .catch(error => console.error("Falha na fila de aprendizado:", error));
  }

  // =====================================
  // CARREGAMENTO DO BANCO
  // =====================================

  async function loadHistory() {
    if (!DB_READY) {
      setStatus("Sem configuração", "error");
      showMessage(DB_ERROR || "Verifique a configuração do Supabase.", true);
      return;
    }

    if (loading) return;

    loading = true;
    setStatus("Carregando");

    try {
      // 1) O histórico principal sempre aparece primeiro.
      await loadRecentHistory();
      await safeLoadLearning();

      renderAll();
      setStatus("Banco conectado", "online");

      if ($("updatedAt")) {
        $("updatedAt").textContent = `Atualizado ${new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit"
        })}`;
      }

      // 2) Aprendizado em segundo plano; falhas aqui não derrubam o app.
      try {
        await createAdaptivePredictions();
      } catch (error) {
        console.warn("Aprendizado não pôde ser preparado:", error);
      }
    } catch (error) {
      console.error(error);
      setStatus("Falha no banco", "error");
      showMessage(`Erro ao carregar: ${error.message || error}`, true);
    } finally {
      loading = false;
    }
  }

  // =====================================
  // REGISTRO RÁPIDO
  // =====================================

  async function saveNumber() {
    if (selected === null || saving) return;

    if (!DB_READY) {
      showMessage("Supabase não está conectado.", true);
      return;
    }

    const number = selected;

    saving = true;

    if ($("saveNumber")) $("saveNumber").disabled = true;

    showMessage("Enviando…");

    try {
      const baseGiroId = historyRows.length ? historyRows[historyRows.length - 1].id : null;
      const { data: insertedRow, error } = await db
        .from("historico_analise")
        .insert({ numero: number, session_id: sessionId })
        .select("id,numero,session_id,criado_em")
        .single();

      if (error) throw error;
      if (!insertedRow || insertedRow.id === undefined || insertedRow.id === null) {
        throw new Error("O banco não retornou o identificador do giro salvo.");
      }

      historyRows.push(insertedRow);
      globalHistoryRows.push(insertedRow);
      history.push(number);
      sessionHistory.push(number);
      sessionCount++;
      if (totalInDb !== null) totalInDb++;

      saving = false;
      clearNumber(`Resultado ${number} registrado.`);
      renderAll();

      queueBackgroundProcessing({
        number,
        baseGiroId,
        resultGiroId: insertedRow.id,
        historySnapshot: history.slice(),
        sessionHistorySnapshot: sessionHistory.slice()
      });
    } catch (error) {
      console.error(error);
      showMessage(`Não foi possível registrar: ${error.message || error}`, true);
    } finally {
      saving = false;
      if ($("saveNumber")) $("saveNumber").disabled = selected === null;
    }
  }

  // =====================================
  // SESSÕES INDEPENDENTES
  // =====================================

  async function startNewSession() {
    if (saving || loading) return;
    const accepted = window.confirm(
      "Iniciar uma nova sessão? Os giros antigos continuarão separados. O motor poderá usar as avaliações antigas já vinculadas como referência estatística, sem misturar as sequências de giros."
    );
    if (!accepted) return;

    const button = $("newSession");
    if (button) button.disabled = true;
    try {
      // Aguarda a fila antiga terminar antes de trocar o identificador global.
      await backgroundQueue;
      sessionId = createSessionId();
      try { localStorage.setItem(SESSION_STORAGE_KEY, sessionId); }
      catch (_) { /* sessão segue ativa em memória */ }

      historyRows = [];
      sessionHistory = [];
      sessionCount = 0;
      learningEvaluations = [];
      renderAll();
      showMessage("Nova sessão iniciada. A análise começará somente com os próximos giros.");
      await loadHistory();
    } catch (error) {
      console.error("Não foi possível iniciar a sessão:", error);
      showMessage(`Falha ao iniciar nova sessão: ${error.message || error}`, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  if ($("newSession")) $("newSession").addEventListener("click", startNewSession);

  // Mantém outras abas deste mesmo navegador na sessão ativa.
  window.addEventListener("storage", async event => {
    if (event.key !== SESSION_STORAGE_KEY || !event.newValue || event.newValue === sessionId) return;
    // Não troca o contexto da sessão enquanto tarefas antigas ainda usam o ID atual.
    await backgroundQueue;
    sessionId = event.newValue;
    historyRows = [];
    sessionHistory = [];
    learningEvaluations = [];
    loadHistory();
  });

  // =====================================
  // INICIALIZAÇÃO
  // =====================================

  if ($("refreshData")) $("refreshData").addEventListener("click", loadHistory);

  setupKeypad();
  renderAll();
  loadHistory();

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(console.warn);
  }
})();
