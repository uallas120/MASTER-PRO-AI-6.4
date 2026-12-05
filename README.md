## Atualização v6.4 — autonomia do motor

- O motor **escolhe sozinho** a melhor estratégia de cada categoria a partir de **20 avaliações** (antes: 100 + prova estatística). Ranking pelo ganho sobre o acaso, "encolhido" para o acaso quando a amostra é pequena (65% em 20 giros não ganha de 66% em 500) e misturado com o desempenho recente.
- Novo cartão **"Melhor caminho agora"**: o app escolhe a categoria com maior ganho sobre o acaso e diz qual palpite seguir.
- Rótulos honestos: **Em teste** (melhor disponível, ainda pode ser sorte) e **Comprovada** (100+ avaliações e z ≥ 3). Se nada está acima do acaso, o app diz isso.
- Nas avaliações reais atuais a melhor estratégia tem z = 1,6 entre 24 candidatas — esperado só por sorte; por isso hoje aparece "Em teste".

## Atualização v6.3 — foco em cor, paridade e alto/baixo

- Palpites somente para **cor**, **paridade** e **alto/baixo**. Coluna, dúzia, rua e números exatos saíram da tela e do motor (24 previsões por giro em vez de 48; o app carrega do banco só essas 3 categorias, ficando mais leve). Os dados antigos continuam no banco.
- **Novo: Teste de viés da roleta.** Compara vermelho×preto, par×ímpar e baixo×alto (sem contar o zero) com o 50/50 esperado (teste binomial, z), checa a frequência do zero e faz um teste de sequências (alternância/repetição na sessão ativa). Só um desvio com |z| ≥ 3 justificaria confiar no histórico.
- Cada cartão também traz o resultado do teste de viés da categoria (`bias` em `makeSuggestions`).
- Nos 791 giros reais verificados: vermelho 403 × preto 367 (z 1,3), par 391 × ímpar 379 (z 0,4), baixo 400 × alto 370 (z 1,1), zero 21 (esperado 21,4). Nenhum viés.
- Cache PWA atualizado para `master-pro-ai-v6-3`. Nenhum SQL novo (a migração v6.2 já cobre o banco).

## Atualização v6.2 — rigor estatístico, sem login

- **Acaso sempre visível.** Cada cartão mostra `Acerto X% · acaso Y%` (cor/paridade/faixa 48,6%, coluna/dúzia 32,4%, rua 8,1%, número exato 2,7%).
- **Estratégia só é "vencedora" se superar o acaso** com significância (z ≥ 3, corte conservador para 48 comparações) além das 100 avaliações. Sem isso, o cartão diz "Sem vantagem" e a consistência fica limitada a "Baixa".
- **Corrigido:** a suavização do desempenho usava 50% fixo para todas as categorias; agora usa o acaso da própria categoria.
- **Corrigido (banco):** o banco só aceitava `janela` = 15/30/50/100, mas o app grava o tamanho do histórico, então os INSERTs de aprendizado falhavam e pararam em 29/11. Execute `supabase/migracao-v6.2-seguranca-sem-login.sql` (já aplicada no projeto Dados rlt).
- **Segurança sem login:** removidas as políticas abertas (`ALL`/`true`) que anulavam as restritivas. Chave anon continua lendo, inserindo previsões pendentes e avaliando linhas pendentes; DELETE/TRUNCATE bloqueados e linhas avaliadas não podem ser reescritas.
- Nenhuma previsão fica mais certeira: em roleta justa os giros são independentes. A versão só deixa de fingir que ficam.

## Atualização v6.1 — histórico global completo com fronteiras de sessão

- O carregamento de `historico_analise` agora pagina todos os registros, sem limite artificial de 500 linhas. A ordenação usa `criado_em` e `id` para manter uma ordem estável entre páginas.
- As estatísticas descritivas (frequências, distribuição por cor/paridade/faixa, números mais frequentes/atrasados, quartis e atraso de cor) usam o histórico completo de todas as sessões.
- As previsões de número combinam uma contribuição do histórico completo com janelas recentes de 10, 30, 50 e 100 giros.
- Análises temporais (alternância, ciclos, sequência, Markov e transição baixo/alto) usam apenas a sessão ativa. Giros de sessões diferentes nunca são concatenados para criar transições artificiais.
- Cada cartão de categoria mostra separadamente o tamanho do histórico global e o tamanho da sequência da sessão ativa.
- O histórico recente exibido na faixa de giros permanece limitado à sessão ativa; o total geral e o resumo estatístico usam todos os registros.
- Nenhum SQL novo é necessário. A atualização não grava, apaga, reclassifica ou retroavalia registros no Supabase.
- O cache PWA foi atualizado para `master-pro-ai-v6-1`.

# MASTER PRO AI (v6.1)

App web mobile-first para registrar resultados de roleta europeia (0–36), consultar o histórico no Supabase e acompanhar análises estatísticas retrospectivas.

Na tela principal mobile, o registro rápido vem primeiro, seguido dos palpites por categoria com barras individuais de consistência e dos cinco números exatos observados. O resumo estatístico, backtest e linha do tempo ficam abaixo. Layout ajustado para telas de celulares como o Samsung Galaxy A54.

Também funciona com o teclado do computador: dígitos, `Backspace`, `Enter` (inserir) e `Esc` (limpar).

## Arquivos

- `index.html` — interface.
- `assets/css/style.css` — visual responsivo.
- `assets/js/config.js` — URL e chave publicável do Supabase.
- `assets/js/supabase.js` — inicialização do cliente.
- `assets/js/analysis.js` — cálculos estatísticos.
- `assets/js/app.js` — eventos, gravação, histórico e avaliação de previsões.
- `manifest.json` e `sw.js` — suporte PWA.
- `supabase/setup-aprendizado.sql` — cria as tabelas de aprendizado e contém a migração aditiva v5.2.
- `tests/analysis.test.js` — testes (`node tests/analysis.test.js`).

## Publicação no GitHub

Envie o conteúdo desta pasta para a raiz do repositório, mantendo os caminhos. Ative GitHub Pages em Settings → Pages → Deploy from a branch → `main` → `/ (root)`.


## Atualização v6.0 — memória entre sessões e consenso por evidências

- O histórico de giros continua isolado por sessão: uma sessão nova começa com sua própria sequência, sem concatenar giros antigos.
- O motor agora consulta avaliações concluídas e vinculadas de todas as sessões como memória estatística de desempenho. Só entram linhas com `base_giro_id` e `resultado_giro_id`; registros antigos sem vínculo continuam preservados e fora do treinamento.
- A combinação adaptativa agrupa métodos por famílias de evidência (distribuição, sequência, atraso e ruptura). Métodos correlacionados deixam de valer como vários votos independentes, e cada família tem contribuição limitada.
- O desempenho é recalculado a partir de acertos/erros observados; a coluna `peso` gravada no banco não é tratada como peso aprendido.
- Nenhuma tabela, coluna ou política nova é exigida nesta atualização. Não execute SQL para instalar a v6.0. A estrutura aditiva de vínculo da v5.2 continua sendo pré-requisito para que as avaliações entrem na memória.
- A versão não altera o banco automaticamente, não apaga dados e não publica nada no GitHub.

**Limite estatístico:** a memória entre sessões pode melhorar a seleção retrospectiva dos métodos, mas não cria previsibilidade em giros independentes nem garante vantagem ou lucro. O índice de consistência continua não sendo probabilidade de acerto.

## Atualização v5.3 — instruções de publicação

1. Faça backup/exportação do projeto e do banco antes de publicar qualquer atualização.
2. Publique os arquivos deste ZIP no repositório, mantendo a estrutura de pastas.
3. No Supabase, revise `supabase/setup-aprendizado.sql` e execute-o manualmente no SQL Editor do projeto correto.
4. O script usa `CREATE ... IF NOT EXISTS` e `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. Ele não apaga tabelas, não remove registros e não reavalia dados antigos.
5. Depois da migração, abra o app e confira a conexão e a sessão. Não é necessário apagar cache ou histórico; o service worker usa uma nova versão de cache.

**Atenção:** a versão v5.3 mantém a dependência das colunas aditivas `base_giro_id` e `resultado_giro_id`. Publique o código e aplique a migração antes de usar o novo aprendizado. Se a tabela não existir ou a migração ainda não tiver sido aplicada, o app mantém a análise básica e informa que o aprendizado está indisponível.

A tabela existente `historico_analise` não é alterada nem recriada. Os registros de aprendizado anteriores são mantidos; por não terem vínculo verificável com o giro que os originou, não entram no novo treinamento. O aprendizado confiável começa a acumular avaliações vinculadas na v5.2 e continua na v5.3.


### Mudanças da v5.0

- Tela principal reorganizada para celular: entrada do resultado, teclado grande, palpites e números exatos na mesma área inicial.
- Cada categoria (cor, paridade, alto/baixo, coluna, dúzia e rua) recebe uma barra individual de **consistência da análise**.
- O número exato principal e cada candidato adicional têm seu próprio índice visual de consistência.
- O índice representa estabilidade da amostra, volume de histórico e avaliações disponíveis; **não representa probabilidade de acerto**.
- Histórico, tabelas, IDs, consultas e gravações do Supabase foram mantidos. Nenhuma migração SQL é necessária para esta atualização.
- Cache do PWA atualizado para carregar os arquivos da v5.0.

### Mudanças da v4.0

- Roleta europeia: categorias de cor, paridade, faixa, coluna, dúzia e rua (12 grupos de 3 números).
- A antiga categoria "linha" fica como legado e não é misturada com as novas ruas; os registros antigos permanecem no banco.
- Seleção de estratégia só é liberada após 100 avaliações históricas. A pontuação usa as 30 avaliações mais recentes, mas o mínimo é contado sobre todo o histórico carregado.
- Desempate de frequência usa a ocorrência mais recente, evitando favorecer sempre a primeira opção da lista.
- Hipótese de número exato combina frequências normalizadas das janelas disponíveis entre 10, 30, 50 e 100 giros; mostra até cinco candidatos. É análise descritiva, não vantagem probabilística.
- Não há migração destrutiva nem alteração no histórico de giros. O SQL atual não precisa ser executado novamente para aceitar as categorias novas, pois `categoria` é texto sem restrição de valores.

### Mudanças da v3.0

- Corrigido: tabela `aprendizado_estrategias` ausente derrubava o carregamento do histórico.
- O histórico agora carrega só os 500 giros mais recentes + contagem exata, em vez de baixar a tabela inteira (e sem paginação instável).
- "Mais frequentes / atrasados" agora usam de fato os **últimos 100** giros, e as barras são proporcionais.
- A versão anterior documentava Dúzia, enquanto o código entregue ainda usava Linha. A v4.0 padroniza Dúzia e Rua separadamente.
- Estratégia "alternância" só vale para sequências com exatamente dois valores; "quebra" nunca sugere zero.
- Mínimo de avaliações para uma estratégia ser considerada subiu de 8 para 20.
- Só existe uma hipótese numérica pendente por sessão (sem linhas duplicadas).
- Policies mais restritas nas tabelas de aprendizado: sem DELETE e linhas já avaliadas não podem ser reescritas.
- Versão do `supabase-js` fixada no CDN; cache do PWA inclui os ícones.

### Segurança

Sem login, o navegador usa a chave anon, então as tabelas ainda são acessíveis por quem tiver essa chave. Antes de abrir o app ao público, adicione autenticação e policies RLS por usuário, e confira as policies de `historico_analise` (este projeto não as modifica).

## Limite estatístico

Em uma roleta justa, cada giro é independente. Frequências e atrasos descrevem o histórico, não preveem o próximo giro nem prometem lucro; a casa tem vantagem de ~2,7% por causa do zero. O painel de aprendizado mede só o desempenho passado de métodos simples.


### Mudanças da v5.3 — seleção adaptativa visível

- Corrigido o fallback que mantinha obrigatoriamente a estratégia Frequência enquanto nenhuma estratégia atingia 100 avaliações: agora o motor usa a estratégia Combinada adaptativa, que reúne os votos dos sete métodos-base sem declarar um vencedor prematuramente.
- Quando uma estratégia/categoria atingir 100 avaliações vinculadas, o ranking passa a poder selecionar a estratégia validada com melhor desempenho recente, com penalidade por queda.
- Os cartões agora exibem a estratégia ativa, o tamanho da base usada e o último resultado registrado. Isso permite verificar se a análise recalculou mesmo quando o rótulo do palpite permanece igual.
- A barra continua sendo consistência retrospectiva; não é uma barra de carregamento nem uma probabilidade de acerto.
- Cache do PWA atualizado para v5.3.

### Mudanças da v5.2 — autonomia adaptativa e integridade de avaliação

- Corrigido o limite fixo de 1.000 avaliações: o app agora pagina os registros concluídos da sessão até carregar o histórico disponível. Isso permite alcançar o mínimo de 100 avaliações por estratégia/categoria, sem truncar o aprendizado por causa do limite padrão da API.
- Incluída a estratégia **Combinada adaptativa**. Ela combina os votos das sete estratégias-base e, quando há evidência suficiente, pondera cada voto pelo desempenho histórico recente. Sem amostra qualificada, usa votação neutra; não inventa uma vantagem estatística.
- A avaliação de previsões agora usa `base_giro_id` e `resultado_giro_id`. Cada lote é criado a partir de um snapshot imutável do histórico e só pode ser avaliado pelo giro imediatamente posterior àquele snapshot.
- O mesmo vínculo foi aplicado à hipótese numérica auxiliar, evitando que uma previsão pendente seja comparada com um resultado posterior incorreto.
- Registros antigos sem vínculo são preservados, mas excluídos do novo treinamento. Nenhuma avaliação antiga é sobrescrita ou associada retroativamente a um giro por suposição.
- Adicionadas colunas e índices de forma aditiva e idempotente no SQL. O histórico principal `historico_analise` não é alterado.
- A barra continua sendo um índice de consistência retrospectiva, nunca uma probabilidade calibrada de acerto. Em roleta justa, cada giro é independente; o motor não força reversão após sequências.
- Cache do PWA atualizado para v5.2.

**Limite da autonomia:** o motor pode selecionar, ponderar e combinar as estratégias implementadas conforme o backtest. Ele não reescreve seu próprio código nem publica estratégias novas automaticamente. Uma estratégia inédita precisa ser implementada e validada em testes antes de entrar na versão estável.

### Mudanças da v5.1 — motor ULTRA PRO e sessões

- Incluída a estratégia de transição condicional (Markov) no aprendizado comparativo de cada categoria. Ela só pode ser selecionada pelo aprendizado após pelo menos 100 avaliações daquela estratégia/categoria na sessão ativa.
- A hipótese numérica passa a apresentar três leituras inspiradas no ULTRA PRO: transições condicionais entre baixo/alto, cor mais atrasada e quartil em déficit (1–9, 10–18, 19–27, 28–36).
- Na primeira abertura da v5.1, a chave de sessão é renovada uma única vez para começar em branco; a sessão anterior permanece arquivada no Supabase. O botão **Nova sessão** cria novos `session_id` nas próximas vezes, zera apenas a memória de análise ativa e mantém todos os registros anteriores.
- Corrigido o isolamento: a consulta que alimenta os palpites agora filtra `historico_analise` pelo `session_id` ativo. O total geral no banco continua sendo exibido apenas como informação e nunca entra no motor.
- Avaliações e previsões também continuam filtradas pela sessão ativa. A nova sessão começa sem avaliações antigas; o aprendizado adaptativo é construído com os giros e avaliações novos.
- Não foi necessária alteração de esquema ou migração SQL: a tabela existente já armazena `session_id`.

**Nota estatística:** quartis, atrasos e transições são descritores exploratórios. Em uma roleta justa, eles não alteram a probabilidade matemática do próximo giro. As pontuações são índices de consistência, não probabilidades de acerto.

## Testes e validação

Execute localmente:

```bash
node --check assets/js/app.js
node --check assets/js/analysis.js
node --check sw.js
node tests/analysis.test.js
node tests/pipeline.test.js
```

Consulte `RELATORIO-TESTES-v6.1.md` para resultados, limites e checklist pós-publicação. Os testes entregues não acessam o Supabase real.
