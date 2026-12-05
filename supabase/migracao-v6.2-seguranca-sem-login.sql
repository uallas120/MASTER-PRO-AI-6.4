-- MASTER PRO AI v6.2 — segurança SEM login + correção do aprendizado parado.
-- Idempotente: pode ser executado mais de uma vez. Não apaga nenhum dado.

-- 1) Correção: o app grava em "janela" o tamanho do histórico (ex.: 791), mas o
--    banco só aceitava 15/30/50/100, então os INSERTs falhavam silenciosamente
--    e o aprendizado parou. A coluna é apenas informativa.
alter table public.aprendizado_estrategias
  drop constraint if exists aprendizado_estrategias_janela_check;

-- 2) Segurança: remove políticas abertas ("ALL"/true) que anulavam as políticas
--    restritivas. Postgres soma políticas permissivas, então qualquer uma delas
--    liberava DELETE/UPDATE irrestrito para a chave anon.
drop policy if exists "Acesso anon aprendizado estrategias" on public.aprendizado_estrategias;
drop policy if exists "Acesso anon aprendizado modelo" on public.aprendizado_modelo;
drop policy if exists "Inserir aprendizado" on public.aprendizado_modelo;
drop policy if exists "Leitura aprendizado" on public.aprendizado_modelo;
drop policy if exists "Atualizar aprendizado" on public.aprendizado_modelo;

-- Permanecem (sem login): SELECT livre; INSERT só de previsões pendentes;
-- UPDATE só de linhas ainda não avaliadas; nenhum DELETE.

-- 3) Defesa em profundidade: sem DELETE/TRUNCATE para quem usa a chave pública.
revoke delete, truncate on public.aprendizado_estrategias from anon, authenticated;
revoke delete, truncate on public.aprendizado_modelo from anon, authenticated;
