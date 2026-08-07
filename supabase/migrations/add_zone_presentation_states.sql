alter table public.zones
  add column if not exists exibicao_programada_ativa boolean not null default false,
  add column if not exists inicio_exibicao_segundos integer,
  add column if not exists duracao_exibicao_segundos integer,
  add column if not exists ciclo_exibicao_segundos integer,
  add column if not exists reorganiza_outras_zonas boolean not null default false,
  add column if not exists pos_x_alternativo double precision,
  add column if not exists pos_y_alternativo double precision,
  add column if not exists width_alternativo double precision,
  add column if not exists height_alternativo double precision;
