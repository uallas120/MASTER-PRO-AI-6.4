# Relatório de testes — MASTER-PRO-AI v6.0

## Escopo executado

- Verificação sintática de `assets/js/app.js`, `assets/js/analysis.js` e `sw.js` com `node --check`.
- Testes unitários do motor em `tests/analysis.test.js`.
- Teste estrutural do pipeline e da migração em `tests/pipeline.test.js`.
- Verificação de que a estratégia combinada é selecionada quando não há 100 avaliações qualificadas, e que as sugestões são recalculadas quando entram novos giros.
- Conferência de que a migração SQL permanece aditiva e preserva histórico e avaliações antigas.

## Resultado

- **20 testes do motor aprovados.**
- **1 teste estrutural do pipeline aprovado.**
- **3 verificações sintáticas aprovadas.**
- Nenhum teste acessou o Supabase real.

## Correção principal

Na v5.2, `chooseBestStrategy()` voltava obrigatoriamente para `frequencia` enquanto nenhuma estratégia/categoria tinha 100 avaliações. Isso fazia a nova estratégia combinada existir no código, mas não ser usada nas sugestões principais. Na v6.0, esse fallback passa a ser `combinada`: os sete métodos-base votam com pesos iguais enquanto a amostra é insuficiente para ranqueamento confiável. Ao alcançar o limiar de 100 avaliações vinculadas, o motor pode selecionar a estratégia validada de melhor desempenho.

Os cartões exibem agora estratégia ativa, tamanho do histórico usado e último resultado. Uma sugestão pode continuar igual legitimamente se os novos dados não mudarem o consenso; a informação de base permite diferenciar estabilidade do palpite de ausência de recálculo.


## Alterações específicas da v6.0

- A consulta de aprendizado deixou de filtrar pela sessão ativa. Ela carrega, com paginação, avaliações concluídas e com vínculo verificável de todas as sessões.
- A consulta de giros continua filtrada pelo `session_id` ativo. Portanto, sequências não são concatenadas entre sessões.
- O consenso combinado agora agrega votos em quatro famílias e limita a contribuição de cada família para reduzir contagem duplicada de métodos correlacionados.
- O diálogo de nova sessão informa que as sequências permanecem separadas, mas as avaliações antigas vinculadas podem servir como referência.
- Nenhuma alteração foi executada no Supabase real. Não há migração nova para a v6.0.

## Limites e segurança

- A barra de consistência não é uma barra de processamento nem probabilidade calibrada.
- Roleta justa tem giros independentes; nenhuma estratégia altera a probabilidade física nem garante acerto/lucro.
- O motor combina e seleciona estratégias já implementadas. Não cria nem publica código novo sozinho.
- Não houve conexão, consulta, gravação ou migração no Supabase real.
- Não houve publicação no GitHub/Pages nem alteração de dados de produção.

## Publicação manual

1. Mantenha backup do banco e da versão anterior do site.
2. Publique os arquivos do ZIP na raiz do repositório.
3. Se a migração v5.2 ainda não foi executada, revise e execute `supabase/setup-aprendizado.sql` no SQL Editor do projeto Supabase correto. Não é necessária uma nova migração SQL apenas para a correção v6.0.
4. Atualize o site. Se o navegador continuar exibindo arquivos antigos, feche e reabra o site para permitir a atualização do service worker v6.0.
5. Confira nos cartões a estratégia ativa, a quantidade de giros da sessão atual e o último número registrado. O desempenho histórico pode considerar outras sessões, mas a sequência atual não.

## Resultado esperado

Antes de 100 avaliações qualificadas por categoria/estratégia: `Combinada adaptativa · amostra em observação`.

Depois de haver estratégias qualificadas: o motor seleciona a melhor pelo desempenho validado, mantendo visível o nome da estratégia e as avaliações usadas.
