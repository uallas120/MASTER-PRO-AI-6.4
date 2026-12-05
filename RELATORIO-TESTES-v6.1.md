# Relatório de testes — MASTER-PRO-AI v6.1

## Escopo
- Paginação completa do histórico principal, sem limite artificial de 500 registros.
- Separação entre estatísticas globais e sequências da sessão ativa.
- Testes de fronteira para impedir transições Markov/temporais artificiais entre sessões.
- Verificações sintáticas dos arquivos JavaScript.
- Testes unitários do motor e testes estruturais do pipeline.

## Integridade dos dados
- A versão 6.1 altera somente o código frontend, os testes e a documentação.
- Não contém instruções SQL novas.
- Não apaga, atualiza, regrava ou retroavalia registros no Supabase.
- Não cria resultados simulados nem altera as 700 entradas reais previamente verificadas.

## Resultado
- **22 testes unitários do motor aprovados.**
- **2 verificações estruturais do pipeline aprovadas.**
- **3 verificações sintáticas aprovadas** (`app.js`, `analysis.js`, `sw.js`).
- Nenhum teste acessou o Supabase real.

## Publicação manual
1. Faça backup da versão atual do repositório.
2. Envie o conteúdo da pasta do projeto para a raiz do repositório `MASTER-PRO-AI6`.
3. Não execute SQL para esta atualização.
4. Abra o aplicativo e confira o total do banco, o total da sessão e a quantidade de giros usada nos cartões.
5. Feche e reabra o site para o service worker atualizar o cache v6.1.

## Limite estatístico
Roleta justa tem giros independentes. O histórico completo melhora a abrangência descritiva do painel, mas não torna o próximo giro previsível nem altera as probabilidades matemáticas.
