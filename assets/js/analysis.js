(function (root) {
  "use strict";

  // Mínimo de avaliações para uma estratégia ser considerada "qualificada".
  // Com poucas amostras, o desempenho é praticamente sorte.
  const MIN_EVALUATIONS = 100;
  // v6.4 — autonomia: o motor já escolhe a melhor estratégia com 20 avaliações
  // (resultado "em teste"). As 100 avaliações + z >= Z_MIN só definem quando a
  // vantagem pode ser chamada de "comprovada".
  const MIN_SELECT = 20;
  const SHRINK_K = 20; // peso do "acaso" como crença inicial ao ranquear
  const MAX_RECENT_EVALUATIONS = 30;
  const SUMMARY_WINDOW = 100;

  // v6.3: foco nas três apostas simples (≈48,6% de acaso cada). Coluna, dúzia e
  // rua continuam sendo reconhecidas por categoryOf (dados antigos), mas não
  // geram mais palpites.
  const CATEGORIES = ["cor", "paridade", "faixa"];

  const BINARY = {
    cor: ["red", "black"],
    paridade: ["Par", "Impar"],
    faixa: ["Baixo", "Alto"]
  };

  const STRATEGIES = [
    "frequencia",
    "alternancia",
    "tendencia",
    "atraso",
    "ciclo",
    "quebra",
    "markov",
    "combinada"
  ];

  const STRATEGY_LABELS = {
    frequencia: "Frequência",
    alternancia: "Alternância",
    tendencia: "Tendência recente",
    atraso: "Atraso",
    ciclo: "Ciclo",
    quebra: "Quebra de sequência",
    markov: "Transição condicional (Markov)",
    combinada: "Combinada adaptativa"
  };

  const RED = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18,
    19, 21, 23, 25, 27, 30, 32, 34, 36
  ]);

  const VALID_VALUES = {
    cor: ["red", "black", "green"],
    paridade: ["Par", "Impar", "Zero"],
    faixa: ["Baixo", "Alto", "Zero"],
    coluna: ["Coluna 1", "Coluna 2", "Coluna 3", "Zero"],
    duzia: ["Dúzia 1", "Dúzia 2", "Dúzia 3", "Zero"],
    rua: Array.from({ length: 12 }, (_, i) => `Rua ${i + 1}`).concat("Zero")
  };

  // Rigor estatístico (v6.2) --------------------------------------------
  // Para ser tratada como vantagem real, uma estratégia precisa superar o acaso
  // com z >= Z_MIN. Como há 6 categorias × 8 estratégias (48 comparações),
  // usa-se um corte conservador (~Bonferroni) para não premiar sorte.
  const Z_MIN = 3;
  const CHANCE_FALLBACK = {
    cor: 18 / 37, paridade: 18 / 37, faixa: 18 / 37,
    coluna: 12 / 37, duzia: 12 / 37, rua: 3 / 37
  };
  let chanceTable = null;

  // Probabilidade, em roleta europeia justa, de um valor da categoria sair
  // no próximo giro (ex.: vermelho = 18/37, Rua 3 = 3/37).
  function chanceOf(category, value) {
    if (!chanceTable) {
      chanceTable = {};
      for (const cat of Object.keys(VALID_VALUES)) {
        chanceTable[cat] = {};
        for (let n = 0; n <= 36; n++) {
          const v = categoryOf(n, cat);
          chanceTable[cat][v] = (chanceTable[cat][v] || 0) + 1 / 37;
        }
      }
    }
    const byValue = chanceTable[category];
    if (byValue && byValue[value] !== undefined) return byValue[value];
    return CHANCE_FALLBACK[category] ?? 0.5;
  }

  function normalizeHistory(history) {
    return (Array.isArray(history) ? history : [])
      .map(Number)
      .filter(n => Number.isInteger(n) && n >= 0 && n <= 36);
  }

  function colorOf(number) {
    const n = Number(number);
    if (n === 0) return "green";
    return RED.has(n) ? "red" : "black";
  }

  function colorLabel(color) {
    return { red: "Vermelho", black: "Preto", green: "Zero" }[color] || "—";
  }

  function parityOf(number) {
    const n = Number(number);
    if (n === 0) return "Zero";
    return n % 2 === 0 ? "Par" : "Impar";
  }

  function rangeOf(number) {
    const n = Number(number);
    if (n === 0) return "Zero";
    return n <= 18 ? "Baixo" : "Alto";
  }

  function columnOf(number) {
    const n = Number(number);
    if (n === 0) return "Zero";
    return `Coluna ${((n - 1) % 3) + 1}`;
  }

  function dozenOf(number) {
    const n = Number(number);
    if (n === 0) return "Zero";
    return `Dúzia ${Math.ceil(n / 12)}`;
  }

  function streetOf(number) {
    const n = Number(number);
    if (n === 0) return "Zero";
    return `Rua ${Math.ceil(n / 3)}`;
  }

  function lineOf(number) {
    const n = Number(number);
    if (n === 0) return "Zero";
    return `Linha ${Math.ceil(n / 9)}`;
  }

  function categoryOf(number, category) {
    const n = Number(number);

    if (!Number.isInteger(n) || n < 0 || n > 36) return null;

    switch (category) {
      case "cor": return colorOf(n);
      case "paridade": return parityOf(n);
      case "faixa": return rangeOf(n);
      case "coluna": return columnOf(n);
      case "duzia": return dozenOf(n);
      case "rua": return streetOf(n);
      case "linha": return null; // legado, não participa do novo aprendizado
      default: return null;
    }
  }

  function labelOf(category, value) {
    if (category === "cor") return colorLabel(value);
    if (category === "paridade") return value === "Impar" ? "Ímpar" : value;
    return value || "—";
  }

  function valuesFor(history, category) {
    return normalizeHistory(history)
      .map(n => categoryOf(n, category))
      .filter(Boolean);
  }

  function countValues(values) {
    const counts = {};
    for (const value of values) counts[value] = (counts[value] || 0) + 1;
    return counts;
  }

  // `pool` limita os candidatos (usado na quebra de sequência).
  function mostFrequent(values, category, pool) {
    const allowed = pool || VALID_VALUES[category] || [];
    const counts = countValues(values);

    const lastSeen = {};
    values.forEach((value, index) => { lastSeen[value] = index; });
    return allowed
      .map((value, index) => ({ value, count: counts[value] || 0, lastSeen: lastSeen[value] ?? -1, index }))
      .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen || a.index - b.index)[0]?.value ||
      allowed[0] || null;
  }

  function leastRecent(values, category) {
    // Zero fica fora: por ser raro, sempre seria o "mais atrasado".
    const allowed = (VALID_VALUES[category] || []).filter(
      v => v !== "Zero" && v !== "green"
    );

    if (!values.length) return allowed[0] || null;

    const lastPositions = {};
    values.forEach((value, index) => { lastPositions[value] = index; });

    return allowed
      .map((value, index) => ({
        value,
        position: lastPositions[value] ?? -1,
        index
      }))
      .sort((a, b) => a.position - b.position || a.index - b.index)[0]?.value ||
      allowed[0] || null;
  }

  function streakInfo(values) {
    if (!values.length) return { value: null, count: 0 };

    const last = values[values.length - 1];
    let count = 0;

    for (let i = values.length - 1; i >= 0; i--) {
      if (values[i] !== last) break;
      count++;
    }

    return { value: last, count };
  }

  // Só faz sentido quando a janela alterna entre exatamente DOIS valores.
  function alternatingPrediction(values) {
    const last = values.slice(-6);

    if (last.length < 4) return null;

    for (let i = 1; i < last.length; i++) {
      if (last[i] === last[i - 1]) return null;
    }

    if (new Set(last).size !== 2) return null;

    return last[last.length - 2];
  }

  function markovPrediction(values) {
    if (!Array.isArray(values) || values.length < 7) return null;
    const last = values[values.length - 1];
    const transitions = {};
    let support = 0;
    for (let i = 0; i < values.length - 1; i++) {
      if (values[i] !== last) continue;
      const next = values[i + 1];
      transitions[next] = (transitions[next] || 0) + 1;
      support++;
    }
    if (support < 4) return null;
    const ranked = Object.entries(transitions).sort((a, b) => b[1] - a[1]);
    if (!ranked.length || ranked[0][1] / support < 0.35) return null;
    return ranked[0][0];
  }

  // ---------------------------------------------------------------------
  // Teste de viés da roleta (v6.3)
  // Única situação em que olhar o histórico poderia dar vantagem real: se a
  // roleta (ou o registro) fosse enviesada. Em roleta justa, vermelho/preto,
  // par/ímpar e baixo/alto saem 50/50 entre os números diferentes de zero.
  // ---------------------------------------------------------------------
  function normalCdf(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989423 * Math.exp(-z * z / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? 1 - p : p;
  }

  function twoSidedP(z) {
    return Math.min(1, 2 * (1 - normalCdf(Math.abs(z))));
  }

  function biasStatus(z) {
    const a = Math.abs(z);
    if (a >= Z_MIN) return "vies_significativo";
    if (a >= 2) return "indicio";
    return "sem_vies";
  }

  // Teste de sequências (Wald–Wolfowitz): detecta se os giros alternam ou
  // repetem mais do que o esperado. Usa só a sessão ativa.
  function runsTest(values, category) {
    const [a, b] = BINARY[category];
    const seq = values.filter(v => v === a || v === b);
    const n1 = seq.filter(v => v === a).length;
    const n2 = seq.length - n1;
    const n = seq.length;
    if (n < 20 || n1 === 0 || n2 === 0) {
      return { n, runs: 0, expected: null, z: 0, p: 1, status: "amostra_insuficiente" };
    }
    let runs = 1;
    for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) runs++;
    const expected = (2 * n1 * n2) / n + 1;
    const variance = (2 * n1 * n2 * (2 * n1 * n2 - n)) / (n * n * (n - 1));
    const z = variance > 0 ? (runs - expected) / Math.sqrt(variance) : 0;
    return { n, runs, expected, z, p: twoSidedP(z), status: biasStatus(z) };
  }

  function biasTest(history, category, sequenceHistory = history) {
    const pair = BINARY[category];
    if (!pair) return null;
    const [a, b] = pair;
    const values = valuesFor(history, category);
    const countA = values.filter(v => v === a).length;
    const countB = values.filter(v => v === b).length;
    const zeros = values.length - countA - countB;
    const n = countA + countB;
    const z = n ? (countA - n / 2) / Math.sqrt(n / 4) : 0;
    const leader = countA >= countB ? a : b;

    const zeroExpected = values.length / 37;
    const zeroSd = Math.sqrt(values.length * (1 / 37) * (36 / 37));
    const zeroZ = zeroSd > 0 ? (zeros - zeroExpected) / zeroSd : 0;

    const seqValues = valuesFor(sequenceHistory, category);
    const streak = streakInfo(seqValues);

    return {
      category, a, b, countA, countB, n, leader,
      share: n ? Math.max(countA, countB) / n : 0,
      z, p: twoSidedP(z),
      status: n >= 30 ? biasStatus(z) : "amostra_insuficiente",
      zero: { count: zeros, expected: zeroExpected, z: zeroZ, status: values.length >= 100 ? biasStatus(zeroZ) : "amostra_insuficiente" },
      runs: runsTest(seqValues, category),
      streak
    };
  }

  function quartileOf(number) {
    const n = Number(number);
    if (!Number.isInteger(n) || n < 0 || n > 36) return null;
    if (n === 0) return "Zero";
    return `Q${Math.ceil(n / 9)}`;
  }

  function quartileAnalysis(history) {
    const numbers = normalizeHistory(history);
    const labels = ["Q1 (1–9)", "Q2 (10–18)", "Q3 (19–27)", "Q4 (28–36)"];
    const counts = [0, 0, 0, 0];
    const lastSeen = [-1, -1, -1, -1];
    numbers.forEach((n, index) => {
      if (n === 0) return;
      const q = Math.ceil(n / 9) - 1;
      counts[q]++;
      lastSeen[q] = index;
    });
    const ranked = counts.map((count, index) => ({
      index, count, delay: lastSeen[index] < 0 ? numbers.length : numbers.length - 1 - lastSeen[index]
    })).sort((a, b) => b.delay - a.delay || a.count - b.count || a.index - b.index);
    const target = ranked[0];
    return {
      target: labels[target.index],
      targetIndex: target.index + 1,
      count: target.count,
      delay: target.delay,
      counts: counts.map((count, index) => ({ quartile: labels[index], count }))
    };
  }

  function conditionalRangeAnalysis(history) {
    const states = normalizeHistory(history).filter(n => n > 0).map(n => n <= 18 ? "Baixo" : "Alto");
    const transitions = { Baixo: { Baixo: 0, Alto: 0 }, Alto: { Baixo: 0, Alto: 0 } };
    for (let i = 1; i < states.length; i++) transitions[states[i - 1]][states[i]]++;
    const last = states[states.length - 1] || null;
    if (!last) return { label: "Aguardando giros", support: 0, target: null, counts: transitions };
    const row = transitions[last];
    const support = row.Baixo + row.Alto;
    const target = ((row.Baixo + 1) >= (row.Alto + 1)) ? "Baixo" : "Alto";
    let label = "Amostra insuficiente";
    if (support >= 4) label = target === last ? `Continuidade em ${target}` : `Reversão para ${target}`;
    return { label, support, target: support >= 4 ? target : null, last, counts: transitions };
  }

  function colorDelayAnalysis(history) {
    const colors = normalizeHistory(history).filter(n => n > 0).map(colorOf);
    const lastRed = colors.lastIndexOf("red");
    const lastBlack = colors.lastIndexOf("black");
    const delayRed = lastRed < 0 ? colors.length : colors.length - 1 - lastRed;
    const delayBlack = lastBlack < 0 ? colors.length : colors.length - 1 - lastBlack;
    const target = delayRed === delayBlack ? null : (delayRed > delayBlack ? "red" : "black");
    return {
      target,
      label: target ? colorLabel(target) : "Equilibrado",
      delayRed,
      delayBlack,
      sample: colors.length
    };
  }

  function cyclePrediction(values) {
    if (values.length < 8) return null;

    for (let period = 2; period <= 6; period++) {
      if (values.length < period * 2 + 2) continue;

      let matches = 0;
      let comparisons = 0;

      const start = Math.max(0, values.length - Math.min(18, period * 3));

      for (let i = start + period; i < values.length; i++) {
        comparisons++;
        if (values[i] === values[i - period]) matches++;
      }

      if (comparisons >= 4 && matches / comparisons >= 0.75) {
        return values[values.length - period];
      }
    }

    return null;
  }

  function strategyPrediction(values, category, strategy, evaluations = [], sequenceValues = values) {
    const allowed = VALID_VALUES[category] || [];

    if (!allowed.length) return null;

    // Frequência/atraso usam o histórico global; padrões temporais usam
    // exclusivamente a sequência da sessão ativa.
    const recent = sequenceValues.slice(-30);
    const frequency = mostFrequent(values, category);

    if (!values.length) return allowed[0];

    switch (strategy) {
      case "frequencia":
        return frequency;

      case "alternancia":
        return (recent.length ? alternatingPrediction(recent) : null) || frequency;

      case "tendencia":
        return sequenceValues.length ? mostFrequent(sequenceValues.slice(-8), category) : frequency;

      case "atraso":
        return leastRecent(values, category);

      case "ciclo":
        return (recent.length ? cyclePrediction(recent) : null) || frequency;

      case "markov":
        return (recent.length ? markovPrediction(recent) : null) || frequency;

      case "combinada": {
        // Consenso por famílias de evidência: métodos parecidos não contam
        // como votos independentes. Sinais sem suporte suficiente não votam.
        const groups = {
          distribuicao: [
            ["frequencia", frequency],
            ["tendencia", sequenceValues.length
              ? mostFrequent(sequenceValues.slice(-8), category)
              : frequency]
          ],
          sequencia: [
            ["alternancia", alternatingPrediction(recent)],
            ["ciclo", cyclePrediction(recent)],
            ["markov", markovPrediction(recent)]
          ],
          atraso: [["atraso", leastRecent(values, category)]],
          ruptura: [["quebra", (() => {
            const streak = streakInfo(recent);
            if (streak.count < 4) return null;
            const alternatives = allowed.filter(v => v !== streak.value && v !== "Zero" && v !== "green");
            return alternatives.length ? mostFrequent(recent.filter(v => v !== streak.value), category, alternatives) : null;
          })()]]
        };
        const votes = new Map();
        for (const [group, methods] of Object.entries(groups)) {
          const groupVotes = new Map();
          for (const [name, prediction] of methods) {
            if (!prediction) continue;
            const perf = strategyPerformance(evaluations, category, name);
            // Peso relativo ao acaso (lift): 1 = igual ao acaso, comparável entre categorias.
            const weight = perf.total >= MIN_EVALUATIONS
              ? Math.max(0.05, Math.min(1.25, perf.score / perf.chance) - (perf.declining ? 0.06 : 0)) : 1;
            groupVotes.set(prediction, (groupVotes.get(prediction) || 0) + weight);
          }
          if (!groupVotes.size) continue;
          const [prediction, weight] = [...groupVotes.entries()].sort((a, b) => b[1] - a[1])[0];
          const current = votes.get(prediction) || { weight: 0, groups: 0 };
          current.weight += Math.min(weight, 1.25); // teto por família
          current.groups += 1;
          votes.set(prediction, current);
        }
        return [...votes.entries()]
          .sort((a, b) => b[1].weight - a[1].weight || b[1].groups - a[1].groups ||
            (values.lastIndexOf(b[0]) - values.lastIndexOf(a[0])))[0]?.[0] || frequency;
      }

      case "quebra": {
        const streak = streakInfo(recent);

        if (streak.count >= 4) {
          const alternatives = allowed.filter(
            v => v !== streak.value && v !== "Zero" && v !== "green"
          );

          if (alternatives.length) {
            return mostFrequent(
              recent.filter(v => v !== streak.value),
              category,
              alternatives
            );
          }
        }

        return frequency;
      }

      default:
        return frequency;
    }
  }

  function makeStrategyCandidates(history, evaluations = [], sequenceHistory = history) {
    const numbers = normalizeHistory(history);
    const sequenceNumbers = normalizeHistory(sequenceHistory);

    if (numbers.length < 10) return [];

    const candidates = [];

    for (const category of CATEGORIES) {
      const values = valuesFor(numbers, category);
      const sequenceValues = valuesFor(sequenceNumbers, category);

      for (const strategy of STRATEGIES) {
        const suggestion = strategyPrediction(values, category, strategy, evaluations, sequenceValues);

        if (!suggestion) continue;

        candidates.push({
          categoria: category,
          estrategia: strategy,
          sugestao: suggestion,
          janela: numbers.length,
          sampleSize: numbers.length,
          sequenceSampleSize: sequenceNumbers.length
        });
      }
    }

    return candidates;
  }

  function getStrategyEvaluations(evaluations, category, strategy) {
    return (Array.isArray(evaluations) ? evaluations : [])
      .filter(item =>
        item &&
        item.categoria === category &&
        item.estrategia === strategy &&
        typeof item.acertou === "boolean"
      )
      .sort((a, b) =>
        new Date(a.criado_em || 0).getTime() -
        new Date(b.criado_em || 0).getTime()
      );
  }

  function weightedPerformance(rows, category) {
    const recent = rows.slice(-MAX_RECENT_EVALUATIONS);

    // Linha de base do acaso para cada palpite avaliado (depende do valor
    // sugerido: Rua = 3/37, Dúzia = 12/37, Cor = 18/37...).
    const chances = rows.map(row => chanceOf(category, row.sugestao));
    const sumChance = chances.reduce((s, p) => s + p, 0);
    const sumVariance = chances.reduce((s, p) => s + p * (1 - p), 0);
    const chance = rows.length ? sumChance / rows.length : (CHANCE_FALLBACK[category] ?? 0.5);
    const recentChances = chances.slice(-MAX_RECENT_EVALUATIONS);
    const recentChance = recentChances.length
      ? recentChances.reduce((s, p) => s + p, 0) / recentChances.length
      : chance;

    let weightedHits = 0;
    let weightedTotal = 0;
    let totalHits = 0;

    recent.forEach((row, index) => {
      // Resultados recentes recebem peso maior.
      const weight = 0.35 + 0.65 * ((index + 1) / recent.length);

      weightedTotal += weight;

      if (row.acertou) {
        weightedHits += weight;
        totalHits++;
      }
    });

    const rawRate = weightedTotal ? weightedHits / weightedTotal : 0;

    // Suavização em direção ao ACASO da categoria (antes era fixo em 50%, o que
    // distorcia coluna/dúzia/rua, cujo acaso é 32%/32%/8%).
    const score = (rawRate * weightedTotal + recentChance) / (weightedTotal + 1);

    const totalHitsAll = rows.filter(row => row.acertou).length;
    const z = sumVariance > 0 ? (totalHitsAll - sumChance) / Math.sqrt(sumVariance) : 0;

    const recentBlock = recent.slice(-8);
    const previousBlock = recent.slice(-16, -8);

    const recentRate = recentBlock.length
      ? recentBlock.filter(r => r.acertou).length / recentBlock.length
      : 0;

    const previousRate = previousBlock.length
      ? previousBlock.filter(r => r.acertou).length / previousBlock.length
      : recentRate;

    const declining =
      recentBlock.length >= 6 &&
      previousBlock.length >= 6 &&
      recentRate < previousRate - 0.15;

    return {
      total: rows.length,
      evaluatedRecent: recent.length,
      hits: totalHitsAll,
      recentHits: totalHits,
      score,
      chance,
      hitRate: rows.length ? totalHitsAll / rows.length : 0,
      edge: rows.length ? totalHitsAll / rows.length - chance : 0,
      z,
      significant: rows.length >= MIN_EVALUATIONS && z >= Z_MIN,
      percentage: Math.round(score * 100),
      recentRate,
      previousRate,
      declining
    };
  }

  function strategyPerformance(evaluations, category, strategy) {
    return weightedPerformance(
      getStrategyEvaluations(evaluations, category, strategy),
      category
    );
  }

  function chooseBestStrategy(evaluations, category) {
    const ranking = STRATEGIES.map(strategy => {
      const performance = strategyPerformance(evaluations, category, strategy);
      const declinePenalty = performance.declining ? 0.06 : 0;

      // Ganho sobre o acaso, "encolhido" para o acaso quando há poucos dados
      // (evita eleger uma estratégia só porque acertou 3 de 3), misturado com
      // o desempenho recente para o motor acompanhar mudanças.
      const shrunkEdge =
        (performance.hits + SHRINK_K * performance.chance) / (performance.total + SHRINK_K) - performance.chance;
      const recentEdge = performance.score - performance.chance;

      return {
        strategy,
        ...performance,
        selectionScore: 0.6 * shrunkEdge + 0.4 * recentEdge - declinePenalty
      };
    });

    // v6.4 — escolha AUTÔNOMA: entre as estratégias com amostra mínima, o
    // motor sempre adota a de melhor ganho sobre o acaso, sem esperar prova
    // estatística. Se a vantagem ainda não é estatisticamente comprovada,
    // isso fica explícito em `proven: false` ("em teste").
    const eligible = ranking.filter(item => item.total >= MIN_SELECT);

    if (!eligible.length) {
      return {
        strategy: "combinada",
        learning: false,
        total: 0,
        hits: 0,
        percentage: 0,
        declining: false,
        proven: false,
        selectionMode: "consenso_sem_amostra_qualificada"
      };
    }

    eligible.sort((a, b) =>
      b.selectionScore - a.selectionScore || b.total - a.total
    );

    const best = eligible[0];
    return {
      ...best,
      learning: true,
      proven: Boolean(best.significant),
      selectionMode: best.significant ? "estrategia_validada" : "autonomo_em_teste",
      alternatives: eligible.slice(1, 3).map(item => ({
        strategy: item.strategy, total: item.total, hits: item.hits, edge: item.edge
      }))
    };
  }


  // Índice de consistência da análise (não é probabilidade de acerto).
  // Considera tamanho da amostra, concordância entre janelas e volume de backtest.
  function confidenceIndex(values, chosen) {
    const sample = values.length;
    const windows = [10, 30, 50, 100]
      .filter(size => sample >= size)
      .map(size => {
        const counts = countValues(values.slice(-size));
        return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      });
    const agreement = windows.length
      ? windows.filter(value => value === windows[windows.length - 1]).length / windows.length
      : 0;
    const sampleScore = Math.min(sample / 200, 1);
    const evaluationScore = Math.min((chosen?.total || 0) / 100, 1);
    const score = 5 + sampleScore * 20 + agreement * 20 + evaluationScore * 35;
    return Math.max(5, Math.min(80, Math.round(score)));
  }

  function numericConfidence(numbers, number) {
    const windows = [10, 30, 50, 100].filter(size => numbers.length >= size);
    if (!windows.length) return 5;
    const appearances = windows.filter(size =>
      numbers.slice(-size).includes(number)
    ).length;
    const frequencyConsistency = appearances / windows.length;
    const sampleScore = Math.min(numbers.length / 200, 1);
    const counts = windows.map(size =>
      numbers.slice(-size).filter(n => n === number).length / size
    );
    const mean = counts.reduce((sum, value) => sum + value, 0) / counts.length;
    const variance = counts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / counts.length;
    const stability = Math.max(0, 1 - Math.sqrt(variance) * 8);
    return Math.max(5, Math.min(85, Math.round(
      8 + sampleScore * 20 + frequencyConsistency * 20 + stability * 17
    )));
  }

  function makeSuggestions(history, evaluations, sequenceHistory = history) {
    const numbers = normalizeHistory(history);
    const sequenceNumbers = normalizeHistory(sequenceHistory);

    if (numbers.length < 10) return null;

    const result = {};

    for (const category of CATEGORIES) {
      const values = valuesFor(numbers, category);
      const chosen = chooseBestStrategy(evaluations, category);
      const sequenceValues = valuesFor(sequenceNumbers, category);
      const suggestion = strategyPrediction(values, category, chosen.strategy, evaluations, sequenceValues);

      // Desempenho real da estratégia ativa frente ao acaso (v6.2).
      const perf = strategyPerformance(evaluations, category, chosen.strategy);
      const chance = perf.total ? perf.chance : chanceOf(category, suggestion);
      const significant = Boolean(chosen.learning && perf.significant);
      const rawConfidence = confidenceIndex(values, chosen);
      // Ganho encolhido: base da recomendação "melhor caminho" entre categorias.
      const shrunkEdge = perf.total
        ? (perf.hits + SHRINK_K * chance) / (perf.total + SHRINK_K) - chance
        : 0;

      result[category] = {
        value: suggestion,
        label: labelOf(category, suggestion),
        strategy: chosen.strategy,
        strategyLabel: STRATEGY_LABELS[chosen.strategy],
        count: perf.hits,
        total: perf.total,
        pct: `${Math.round(perf.hitRate * 100)}%`,
        hitRate: perf.hitRate,
        chance,
        edge: perf.edge,
        z: perf.z,
        significant,
        shrunkEdge,
        alternatives: chosen.alternatives || [],
        bias: biasTest(numbers, category, sequenceNumbers),
        verdict: significant ? "vantagem_estatistica" : (chosen.learning ? "em_teste" : "sem_vantagem_comprovada"),
        learning: chosen.learning,
        declining: chosen.declining || false,
        // Sem vantagem comprovada, o índice de consistência é limitado (não é probabilidade).
        confidence: significant ? rawConfidence : Math.min(rawConfidence, 45),
        confidenceMeaning: "Índice de consistência histórica; não é probabilidade de acerto.",
        evidenceStatus: chosen.learning
          ? "backtest_qualificado"
          : (chosen.selectionMode === "sem_vantagem_comprovada" ? "sem_vantagem_comprovada" : "amostra_em_observacao"),
        sampleSize: numbers.length,
        sequenceSampleSize: sequenceNumbers.length,
        lastResult: sequenceNumbers[sequenceNumbers.length - 1] ?? numbers[numbers.length - 1],
        selectionMode: chosen.selectionMode || "estrategia_validada",
        learningScope: "historico_de_sessoes_com_avaliacao_vinculada"
      };
    }

    return result;
  }

  // "Melhor caminho agora": escolhe sozinho a categoria cuja estratégia ativa
  // tem o maior ganho (encolhido) sobre o acaso. Se nenhuma estiver acima do
  // acaso, diz isso em vez de inventar uma preferência.
  function makeRecommendation(suggestions) {
    if (!suggestions) return null;
    const list = CATEGORIES
      .map(category => ({ category, ...suggestions[category] }))
      .filter(item => item && item.value !== undefined && item.value !== null);
    if (!list.length) return null;
    list.sort((a, b) => b.shrunkEdge - a.shrunkEdge);
    const top = list[0];
    const aboveChance = top.shrunkEdge > 0 && top.total >= MIN_SELECT;
    return {
      category: top.category,
      value: top.value,
      label: top.label,
      strategyLabel: top.strategyLabel,
      hitRate: top.hitRate,
      chance: top.chance,
      total: top.total,
      edge: top.shrunkEdge,
      proven: Boolean(top.significant),
      status: top.significant ? "comprovada" : (aboveChance ? "em_teste" : "sem_vantagem")
    };
  }

  // Hipótese exata descritiva: histórico completo combinado com janelas recentes de 10/30/50/100.
  // Isso não significa que o número tenha probabilidade maior no próximo giro.
  function makeForecast(history, sequenceHistory = history) {
    const numbers = normalizeHistory(history);
    const sequenceNumbers = normalizeHistory(sequenceHistory);
    if (numbers.length < 10) return null;
    const windows = [
      { size: numbers.length, weight: 0.35, label: "histórico completo" },
      { size: 10, weight: 0.10 }, { size: 30, weight: 0.15 },
      { size: 50, weight: 0.18 }, { size: 100, weight: 0.22 }
    ].filter((w, index) => index === 0 || numbers.length >= w.size);
    const scores = Array.from({ length: 37 }, (_, number) => ({ number, score: 0, lastSeen: -1 }));
    const weightTotal = windows.reduce((sum, window) => sum + window.weight, 0);
    numbers.forEach((n, index) => { scores[n].lastSeen = index; });
    for (const window of windows) {
      const sample = numbers.slice(-window.size);
      const counts = countValues(sample.map(String));
      for (const item of scores) {
        item.score += ((counts[String(item.number)] || 0) / sample.length) * (window.weight / weightTotal);
      }
    }
    scores.sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen || a.number - b.number);
    const number = scores[0]?.number;
    if (number === undefined) return null;
    return {
      base: numbers[numbers.length - 1],
      number,
      candidates: scores.slice(0, 5).map(item => item.number),
      candidateDetails: scores.slice(0, 5).map(item => ({
        number: item.number,
        confidence: numericConfidence(numbers, item.number)
      })),
      confidence: numericConfidence(numbers, number),
      chance: 1 / 37,
      method: `Histórico completo + janelas recentes (${numbers.length} giros)`,
      color: colorOf(number),
      range: rangeOf(number),
      parity: parityOf(number),
      intelligence: {
        quartile: quartileAnalysis(numbers),
        conditional: conditionalRangeAnalysis(sequenceNumbers),
        colorDelay: colorDelayAnalysis(numbers),
        globalSample: numbers.length,
        sequenceSample: sequenceNumbers.length
      }
    };
  }

  // Resumo do histórico completo por padrão. Passe windowSize para um recorte.
  function summarize(history, windowSize = null) {
    const allNumbers = normalizeHistory(history);
    const numbers = Number.isInteger(windowSize) && windowSize > 0
      ? allNumbers.slice(-windowSize)
      : allNumbers;

    const numberCounts = Array.from({ length: 37 }, (_, n) => ({
      n,
      count: 0,
      delay: 0
    }));

    const lastPositions = {};

    numbers.forEach((n, index) => {
      numberCounts[n].count++;
      lastPositions[n] = index;
    });

    numberCounts.forEach(item => {
      item.delay = lastPositions[item.n] === undefined
        ? numbers.length
        : numbers.length - 1 - lastPositions[item.n];
    });

    const hot = [...numberCounts]
      .sort((a, b) => b.count - a.count || a.n - b.n)
      .slice(0, 5);

    const cold = [...numberCounts]
      .sort((a, b) => b.delay - a.delay || a.n - b.n)
      .slice(0, 5);

    const colors = { Vermelho: 0, Preto: 0, Zero: 0 };
    const parity = { Par: 0, "Ímpar": 0, Zero: 0 };
    const ranges = { "1–18": 0, "19–36": 0, Zero: 0 };

    numbers.forEach(n => {
      const color = colorOf(n);

      if (color === "red") colors.Vermelho++;
      else if (color === "black") colors.Preto++;
      else colors.Zero++;

      if (n === 0) {
        parity.Zero++;
        ranges.Zero++;
      } else {
        if (n % 2 === 0) parity.Par++;
        else parity["Ímpar"]++;

        if (n <= 18) ranges["1–18"]++;
        else ranges["19–36"]++;
      }
    });

    return {
      size: numbers.length,
      maxCount: Math.max(1, ...hot.map(i => i.count)),
      maxDelay: Math.max(1, ...cold.map(i => i.delay)),
      hot,
      cold,
      colors,
      parity,
      ranges
    };
  }

  const api = {
    CATEGORIES,
    STRATEGIES,
    STRATEGY_LABELS,
    MIN_EVALUATIONS,
    Z_MIN,
    BINARY,
    chanceOf,
    biasTest,
    runsTest,
    MIN_SELECT,
    makeRecommendation,
    SUMMARY_WINDOW,
    normalizeHistory,
    colorOf,
    colorLabel,
    parityOf,
    rangeOf,
    columnOf,
    lineOf,
    dozenOf,
    streetOf,
    quartileOf,
    quartileAnalysis,
    conditionalRangeAnalysis,
    colorDelayAnalysis,
    categoryOf,
    labelOf,
    valuesFor,
    makeStrategyCandidates,
    strategyPerformance,
    chooseBestStrategy,
    makeSuggestions,
    makeForecast,
    summarize
  };

  root.Analysis = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
