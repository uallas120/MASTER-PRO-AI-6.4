const assert = require("node:assert/strict");
const A = require("../assets/js/analysis.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("ok -", name);
}

test("categorias da roleta europeia", () => {
  assert.equal(A.colorOf(0), "green");
  assert.equal(A.colorOf(1), "red");
  assert.equal(A.colorOf(2), "black");
  assert.equal(A.parityOf(7), "Impar");
  assert.equal(A.parityOf(0), "Zero");
  assert.equal(A.rangeOf(18), "Baixo");
  assert.equal(A.rangeOf(19), "Alto");
  assert.equal(A.columnOf(1), "Coluna 1");
  assert.equal(A.columnOf(35), "Coluna 2");
  assert.equal(A.columnOf(36), "Coluna 3");
  assert.equal(A.dozenOf(12), "Dúzia 1");
  assert.equal(A.dozenOf(13), "Dúzia 2");
  assert.equal(A.dozenOf(36), "Dúzia 3");
  assert.equal(A.streetOf(3), "Rua 1");
  assert.equal(A.streetOf(4), "Rua 2");
  assert.equal(A.streetOf(36), "Rua 12");
  assert.equal(A.streetOf(0), "Zero");
});

test("categoria antiga linha não entra no novo aprendizado", () => {
  assert.equal(A.categoryOf(5, "linha"), null);
  assert.equal(A.categoryOf(5, "rua"), "Rua 2");
});

test("categoryOf rejeita valores inválidos", () => {
  assert.equal(A.categoryOf(37, "cor"), null);
  assert.equal(A.categoryOf(-1, "cor"), null);
  assert.equal(A.categoryOf(5, "duzia-invalida"), null);
});

test("não gera palpites com menos de 10 giros", () => {
  assert.equal(A.makeSuggestions([1, 2, 3], []), null);
  assert.equal(A.makeForecast([1, 2, 3]), null);
  assert.deepEqual(A.makeStrategyCandidates([1, 2, 3]), []);
});

test("gera 3 categorias × 8 estratégias de candidatos (inclui combinada)", () => {
  const h = Array.from({ length: 40 }, (_, i) => (i * 7) % 37);
  assert.equal(A.makeStrategyCandidates(h).length, 24);
  assert.deepEqual(A.CATEGORIES, ["cor", "paridade", "faixa"]);
  assert.ok(A.STRATEGIES.includes("combinada"));
});

test("resumo usa todo o histórico por padrão e aceita recorte explícito", () => {
  const old = Array(200).fill(5);
  const recent = Array(100).fill(8);
  const all = [...old, ...recent];
  const summary = A.summarize(all);
  assert.equal(summary.size, 300);
  assert.equal(summary.hot[0].n, 5);
  assert.equal(summary.hot[0].count, 200);
  assert.equal(A.summarize(all, 100).size, 100);
});

test("motor escolhe sozinho com 20 avaliações; 'comprovada' só com 100+ e z alto", () => {
  const mk = n => Array.from({ length: n }, (_, i) => ({
    categoria: "cor", estrategia: "atraso", sugestao: "red", acertou: true,
    criado_em: new Date(i * 1000).toISOString()
  }));
  assert.equal(A.MIN_SELECT, 20);
  assert.equal(A.MIN_EVALUATIONS, 100);
  assert.equal(A.chooseBestStrategy(mk(19), "cor").learning, false);
  const early = A.chooseBestStrategy(mk(20), "cor");
  assert.equal(early.learning, true);
  assert.equal(early.strategy, "atraso");
  assert.equal(early.proven, false);           // 20 acertos de 20, ainda "em teste"
  assert.equal(early.selectionMode, "autonomo_em_teste");
  const proven = A.chooseBestStrategy(mk(100), "cor");
  assert.equal(proven.proven, true);
  assert.equal(proven.selectionMode, "estrategia_validada");
});

test("sem 100 avaliações qualificadas, seleciona consenso combinado em vez de frequência", () => {
  const h = Array.from({ length: 45 }, (_, i) => [1, 2, 3, 4, 5, 6, 7, 8][i % 8]);
  const suggestions = A.makeSuggestions(h, []);
  for (const category of A.CATEGORIES) {
    assert.equal(suggestions[category].strategy, "combinada");
    assert.equal(suggestions[category].learning, false);
    assert.equal(suggestions[category].selectionMode, "consenso_sem_amostra_qualificada");
    assert.equal(suggestions[category].sampleSize, h.length);
    assert.equal(suggestions[category].lastResult, h[h.length - 1]);
  }
});

test("consenso combinado recalcula sugestões quando a janela móvel recebe novos giros", () => {
  const first = Array.from({ length: 50 }, (_, i) => ((i * 7 + 13 + i * i * 3 + 2 * i * 2) % 37));
  const next = first.concat(Array.from({ length: 8 }, (_, i) => ((11 + i * 5 + 2 * i * i) % 37)));
  const before = A.makeSuggestions(first, []);
  const after = A.makeSuggestions(next, []);
  assert.equal(before.cor.strategy, "combinada");
  assert.equal(after.cor.strategy, "combinada");
  assert.equal(after.cor.sampleSize, next.length);
  assert.equal(after.cor.lastResult, next[next.length - 1]);
  assert.ok(A.CATEGORIES.some(c => before[c].value !== after[c].value));
});

test("desempenho conta histórico total, mas limita pontuação às 30 avaliações recentes", () => {
  const rows = Array.from({ length: 110 }, (_, i) => ({
    categoria: "cor", estrategia: "frequencia", acertou: i < 80,
    criado_em: new Date(i * 1000).toISOString()
  }));
  const result = A.strategyPerformance(rows, "cor", "frequencia");
  assert.equal(result.total, 110);
  assert.equal(result.evaluatedRecent, 30);
  assert.equal(result.hits, 80);
});

test("hipótese numérica oferece até cinco candidatos e combina janelas", () => {
  const history = Array.from({ length: 120 }, (_, i) => i % 2 === 0 ? 17 : 8);
  const forecast = A.makeForecast(history);
  assert.ok(forecast);
  assert.equal(forecast.candidates.length, 5);
  assert.match(forecast.method.toLowerCase(), /histórico completo \+ janelas recentes/);
  assert.ok([8, 17].includes(forecast.number));
  assert.ok(forecast.confidence >= 5 && forecast.confidence <= 65);
  assert.equal(forecast.candidateDetails.length, 5);
  assert.ok(forecast.candidateDetails.every(item => item.confidence >= 5 && item.confidence <= 65));
});

test("todas as categorias recebem índice de consistência individual", () => {
  const history = Array.from({ length: 120 }, (_, i) => (i * 11) % 37);
  const suggestions = A.makeSuggestions(history, []);
  for (const category of A.CATEGORIES) {
    assert.ok(Number.isInteger(suggestions[category].confidence));
    assert.ok(suggestions[category].confidence >= 5);
    assert.ok(suggestions[category].confidence <= 90);
  }
});

test("quartis dividem corretamente 1 a 36 e excluem o zero", () => {
  assert.equal(A.quartileOf(0), "Zero");
  assert.equal(A.quartileOf(1), "Q1");
  assert.equal(A.quartileOf(9), "Q1");
  assert.equal(A.quartileOf(10), "Q2");
  assert.equal(A.quartileOf(18), "Q2");
  assert.equal(A.quartileOf(19), "Q3");
  assert.equal(A.quartileOf(27), "Q3");
  assert.equal(A.quartileOf(28), "Q4");
  assert.equal(A.quartileOf(36), "Q4");
});

test("análise ULTRA PRO retorna quartil, transição e atraso de cor", () => {
  const h = [1, 20, 2, 21, 3, 22, 4, 23, 5, 24, 6, 25, 7, 26, 8, 27, 9, 28, 10, 29];
  const q = A.quartileAnalysis(h);
  const m = A.conditionalRangeAnalysis(h);
  const c = A.colorDelayAnalysis(h);
  assert.ok(/^Q[1-4]/.test(q.target));
  assert.ok(q.delay >= 0);
  assert.ok(m.support >= 4);
  assert.ok(["Baixo", "Alto"].includes(m.target));
  assert.ok(["Vermelho", "Preto", "Equilibrado"].includes(c.label));
});

test("hipótese numérica inclui leituras ULTRA PRO", () => {
  const h = Array.from({ length: 120 }, (_, i) => (i * 11) % 37);
  const forecast = A.makeForecast(h);
  assert.ok(forecast.intelligence);
  assert.ok(forecast.intelligence.quartile);
  assert.ok(forecast.intelligence.conditional);
  assert.ok(forecast.intelligence.colorDelay);
});

test("Markov é incluído nas estratégias; foco em cor, paridade e alto/baixo", () => {
  assert.ok(A.STRATEGIES.includes("markov"));
  assert.equal(A.CATEGORIES.length, 3);
});


test("estratégia combinada sempre produz candidato sem depender de histórico de aprendizado", () => {
  const h = Array.from({ length: 80 }, (_, i) => [1, 2, 3, 4, 5, 6][i % 6]);
  const candidates = A.makeStrategyCandidates(h, []);
  const combined = candidates.filter(item => item.estrategia === "combinada");
  assert.equal(combined.length, A.CATEGORIES.length);
  assert.ok(combined.every(item => item.sugestao !== null && item.sugestao !== undefined));
});

test("sugestões distinguem consistência de probabilidade e sinalizam amostra não qualificada", () => {
  const h = Array.from({ length: 40 }, (_, i) => (i * 7) % 37);
  const suggestions = A.makeSuggestions(h, []);
  assert.equal(suggestions.paridade.evidenceStatus, "amostra_em_observacao");
  assert.match(suggestions.paridade.confidenceMeaning, /não é probabilidade/);
});

test("estratégia combinada aceita avaliações históricas sem recursão", () => {
  const h = Array.from({ length: 120 }, (_, i) => (i * 11) % 37);
  const evaluations = [];
  for (const strategy of A.STRATEGIES.filter(name => name !== "combinada")) {
    for (let i = 0; i < 100; i++) evaluations.push({
      categoria: "paridade", estrategia: strategy, acertou: i % 2 === 0,
      criado_em: new Date(i * 1000).toISOString()
    });
  }
  const candidates = A.makeStrategyCandidates(h, evaluations);
  assert.ok(candidates.some(item => item.categoria === "paridade" && item.estrategia === "combinada"));
  const suggestions = A.makeSuggestions(h, evaluations);
  assert.ok(["frequencia", "alternancia", "tendencia", "atraso", "ciclo", "quebra", "markov", "combinada"].includes(suggestions.paridade.strategy));
});


test("sessão nova sem giros não injeta categoria padrão na tendência combinada", () => {
  const globalHistory = Array(30).fill(1);
  const candidates = A.makeStrategyCandidates(globalHistory, [], []);
  const frequency = candidates.find(item => item.categoria === "paridade" && item.estrategia === "frequencia");
  const trend = candidates.find(item => item.categoria === "paridade" && item.estrategia === "tendencia");
  assert.equal(trend.sugestao, frequency.sugestao);
});

test("base global comporta os 700 resultados reais sem truncamento estatístico", () => {
  const all = Array.from({ length: 700 }, (_, i) => (i * 17) % 37);
  const summary = A.summarize(all);
  const suggestions = A.makeSuggestions(all, [], all.slice(-465));
  const forecast = A.makeForecast(all, all.slice(-465));
  assert.equal(summary.size, 700);
  assert.equal(suggestions.cor.sampleSize, 700);
  assert.equal(suggestions.cor.sequenceSampleSize, 465);
  assert.equal(forecast.intelligence.globalSample, 700);
  assert.equal(forecast.intelligence.sequenceSample, 465);
});

test("frequência considera o histórico global e tendência considera a sessão recente", () => {
  const thirtyOdds = Array.from({ length: 30 }, (_, i) => i % 2 === 0 ? 1 : 3);
  const fifteenEvens = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
  const allHistory = thirtyOdds.concat(fifteenEvens);
  const candidates = A.makeStrategyCandidates(allHistory, [], fifteenEvens);
  const frequency = candidates.find(item => item.categoria === "paridade" && item.estrategia === "frequencia");
  const trend = candidates.find(item => item.categoria === "paridade" && item.estrategia === "tendencia");
  assert.equal(frequency.sugestao, "Impar");
  assert.equal(trend.sugestao, "Par");
});

test("linha de base do acaso por categoria (roleta europeia)", () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(A.chanceOf("cor", "red"), 18 / 37));
  assert.ok(near(A.chanceOf("paridade", "Par"), 18 / 37));
  assert.ok(near(A.chanceOf("coluna", "Coluna 2"), 12 / 37));
  assert.ok(near(A.chanceOf("duzia", "Dúzia 3"), 12 / 37));
  assert.ok(near(A.chanceOf("rua", "Rua 5"), 3 / 37));
  assert.ok(near(A.chanceOf("cor", "green"), 1 / 37));
});

test("acerto igual ao acaso NÃO é vantagem, mesmo com 100+ avaliações", () => {
  // Rua: acaso ~8,1%. 8 acertos em 100 = exatamente o esperado.
  const rows = Array.from({ length: 100 }, (_, i) => ({
    categoria: "rua", estrategia: "frequencia", sugestao: "Rua 3",
    acertou: i < 8, criado_em: new Date(i * 1000).toISOString()
  }));
  const perf = A.strategyPerformance(rows, "rua", "frequencia");
  assert.equal(perf.significant, false);
  assert.ok(Math.abs(perf.chance - 3 / 37) < 1e-9);
  const best = A.chooseBestStrategy(rows, "rua");
  assert.equal(best.learning, true);          // escolhe sozinho...
  assert.equal(best.proven, false);           // ...mas não chama de comprovada
  assert.equal(best.selectionMode, "autonomo_em_teste");
});

test("50% em rua é vantagem real (muito acima do acaso) e é selecionada", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    categoria: "rua", estrategia: "atraso", sugestao: "Rua 3",
    acertou: i < 50, criado_em: new Date(i * 1000).toISOString()
  }));
  const perf = A.strategyPerformance(rows, "rua", "atraso");
  assert.equal(perf.significant, true);
  assert.ok(perf.z > A.Z_MIN);
  assert.equal(A.chooseBestStrategy(rows, "rua").strategy, "atraso");
});

test("suavização usa o acaso da categoria, não 50% fixo", () => {
  const rows = [{ categoria: "rua", estrategia: "atraso", sugestao: "Rua 1", acertou: false, criado_em: new Date(0).toISOString() }];
  const perf = A.strategyPerformance(rows, "rua", "atraso");
  assert.ok(perf.score < 0.1, `score ${perf.score} deveria ficar perto do acaso (8%)`);
});

test("sem vantagem comprovada, consistência nunca passa de 'Baixa' e expõe acaso", () => {
  const h = Array.from({ length: 150 }, (_, i) => (i * 11) % 37);
  const evals = [];
  for (let i = 0; i < 100; i++) evals.push({
    categoria: "cor", estrategia: "combinada", sugestao: "red",
    acertou: i % 2 === 0, criado_em: new Date(i * 1000).toISOString()
  });
  const s = A.makeSuggestions(h, evals).cor;
  assert.equal(s.significant, false);
  assert.equal(s.verdict, "em_teste");
  assert.ok(s.confidence <= 45);
  assert.ok(Math.abs(s.chance - 18 / 37) < 1e-9);
  assert.equal(s.total, 100);
});

test("teste de viés: roleta equilibrada não acusa viés", () => {
  // 100 vermelhos e 100 pretos alternados + zeros esperados
  const h = [];
  for (let i = 0; i < 100; i++) h.push(1, 2);
  const b = A.biasTest(h, "cor");
  assert.equal(b.countA, 100);
  assert.equal(b.countB, 100);
  assert.equal(b.status, "sem_vies");
  assert.ok(Math.abs(b.z) < 1e-9);
  assert.ok(Math.abs(b.p - 1) < 1e-6);
});

test("teste de viés: 70/30 em 200 giros é viés significativo", () => {
  const h = [];
  for (let i = 0; i < 140; i++) h.push(1);   // vermelho
  for (let i = 0; i < 60; i++) h.push(2);    // preto
  const b = A.biasTest(h, "cor");
  assert.equal(b.status, "vies_significativo");
  assert.equal(b.leader, "red");
  assert.ok(b.z > A.Z_MIN);
});

test("teste de viés ignora zero na comparação e confere frequência do zero", () => {
  const h = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...Array(30).fill(1), ...Array(30).fill(2)];
  const b = A.biasTest(h, "paridade");
  assert.equal(b.zero.count, 10);
  assert.equal(b.n, 60);
  assert.equal(b.countA + b.countB, 60);
});

test("teste de sequências detecta alternância perfeita", () => {
  const h = Array.from({ length: 60 }, (_, i) => (i % 2 ? 2 : 1)); // vermelho/preto alternando
  const r = A.runsTest(h.map(n => A.colorOf(n)), "cor");
  assert.equal(r.runs, 60);
  assert.equal(r.status, "vies_significativo");
  assert.equal(A.runsTest(["red", "black"], "cor").status, "amostra_insuficiente");
});

test("makeSuggestions expõe o teste de viés por categoria", () => {
  const h = Array.from({ length: 150 }, (_, i) => (i * 11) % 37);
  const s = A.makeSuggestions(h, []);
  for (const c of A.CATEGORIES) {
    assert.ok(s[c].bias && s[c].bias.category === c);
    assert.ok(["sem_vies", "indicio", "vies_significativo"].includes(s[c].bias.status));
  }
  assert.equal(s.coluna, undefined);
  assert.equal(s.rua, undefined);
});

test("autonomia: escolhe a estratégia de melhor ganho, não a primeira da lista", () => {
  const rows = [];
  const add = (estrategia, hits, total) => {
    for (let i = 0; i < total; i++) rows.push({
      categoria: "paridade", estrategia, sugestao: "Par", acertou: i < hits,
      criado_em: new Date(rows.length * 1000).toISOString()
    });
  };
  add("frequencia", 20, 40);   // 50%
  add("markov", 28, 40);       // 70% -> melhor
  add("atraso", 14, 40);       // 35%
  assert.equal(A.chooseBestStrategy(rows, "paridade").strategy, "markov");
});

test("amostra pequena é encolhida para o acaso: 65% em 20 não vence 66% em 500", () => {
  const rows = [];
  // acertos espalhados ao longo do tempo (sem concentrar no começo ou no fim)
  const add = (estrategia, hits, total) => {
    for (let i = 0; i < total; i++) rows.push({
      categoria: "cor", estrategia, sugestao: "red",
      acertou: Math.floor(((i + 1) * hits) / total) > Math.floor((i * hits) / total),
      criado_em: new Date(rows.length * 1000).toISOString()
    });
  };
  add("ciclo", 13, 20);
  add("tendencia", 330, 500);
  assert.equal(A.chooseBestStrategy(rows, "cor").strategy, "tendencia");
});

test("recomendação 'melhor caminho' escolhe a categoria de maior ganho e é honesta sem ganho", () => {
  const h = Array.from({ length: 120 }, (_, i) => (i * 11) % 37);
  const evals = [];
  for (let i = 0; i < 60; i++) evals.push({
    categoria: "faixa", estrategia: "combinada", sugestao: "Alto",
    acertou: i < 45, criado_em: new Date(i * 1000).toISOString()
  });
  for (let i = 0; i < 60; i++) evals.push({
    categoria: "cor", estrategia: "combinada", sugestao: "red",
    acertou: i < 20, criado_em: new Date((100 + i) * 1000).toISOString()
  });
  const rec = A.makeRecommendation(A.makeSuggestions(h, evals));
  assert.equal(rec.category, "faixa");
  assert.ok(["em_teste", "comprovada"].includes(rec.status));
  const none = A.makeRecommendation(A.makeSuggestions(h, []));
  assert.equal(none.status, "sem_vantagem");
  assert.equal(A.makeRecommendation(null), null);
});

console.log(`\n${passed} testes passaram.`);
