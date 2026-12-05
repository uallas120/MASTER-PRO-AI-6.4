const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "../assets/js/app.js"), "utf8");
const sql = fs.readFileSync(path.join(__dirname, "../supabase/setup-aprendizado.sql"), "utf8");

assert.match(app, /HISTORY_PAGE_SIZE\s*=\s*1000/);
assert.match(app, /LEARNING_PAGE_SIZE\s*=\s*1000/);
assert.match(app, /globalHistoryRows\s*=\s*allRows/);
assert.match(app, /sessionHistory\s*=\s*historyRows/);
assert.match(app, /\.range\(offset, offset \+ HISTORY_PAGE_SIZE - 1\)/);
assert.ok(!app.includes("HISTORY_LIMIT"));
assert.match(app, /offset\s*\+=\s*LEARNING_PAGE_SIZE/);
assert.match(app, /base_giro_id/);
assert.match(app, /resultado_giro_id/);
assert.match(app, /historySnapshot:\s*history\.slice\(\)/);
assert.match(app, /sessionHistorySnapshot:\s*sessionHistory\.slice\(\)/);
assert.match(app, /makeSuggestions\(history, learningEvaluations, sessionHistory\)/);
assert.match(app, /makeStrategyCandidates\(historySnapshot, learningEvaluations, sequenceSnapshot\)/);
assert.match(app, /evaluateAdaptivePending\(job\.baseGiroId,\s*job\.number,\s*job\.resultGiroId\)/);
assert.match(app, /learningEvaluations\s*=\s*allRows\.filter/);
const learningLoader = app.slice(app.indexOf("async function loadLearningEvaluations"), app.indexOf("// O aprendizado é opcional"));
assert.ok(!/\.eq\("session_id",\s*sessionId\)/.test(learningLoader), "memória de avaliações deve abranger todas as sessões");
assert.match(learningLoader, /base_giro_id !== null/);
assert.match(learningLoader, /resultado_giro_id !== null/);
assert.match(sql, /add column if not exists base_giro_id text/i);
assert.match(sql, /add column if not exists resultado_giro_id text/i);
assert.match(sql, /create unique index if not exists aprendizado_estrategias_base_unica_idx/i);
assert.match(sql, /create unique index if not exists aprendizado_modelo_base_unica_idx/i);

console.log("ok - pipeline: paginação, snapshots, vínculo por giro e migração aditiva");

assert.ok(app.includes("item.strategyLabel") && app.includes("item.sampleSize") && app.includes("item.lastResult"));
console.log("ok - UI mostra estratégia ativa, tamanho da base e último resultado usado");
