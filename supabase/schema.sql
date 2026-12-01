-- =====================================================================
-- Frequência Docente — banco de dados (Supabase / PostgreSQL)
-- Cole este arquivo inteiro no Supabase: SQL Editor > New query > Run.
-- Pode rodar de novo sem problema (é idempotente).
-- =====================================================================

-- ---------- Tabelas ----------

create table if not exists public.config (
  id              int primary key default 1 check (id = 1),
  campus_nome     text not null default 'Campus',
  campus_lat      double precision,
  campus_lng      double precision,
  raio_m          int not null default 150,      -- distância máxima do campus
  precisao_max_m  int not null default 100,      -- GPS mais impreciso que isso é recusado
  limiar_face     double precision not null default 0.45, -- quanto menor, mais rígido
  atualizado_em   timestamptz not null default now()
);
insert into public.config (id) values (1) on conflict (id) do nothing;
-- Campus UNIFACID Wyden — Rua Lilizinha Castelo Branco de Carvalho, 1256, Horto, Teresina-PI
-- (só preenche se ainda não houver localização; a coordenação pode ajustar no app)
update public.config
   set campus_nome = 'UNIFACID Wyden · Horto', campus_lat = -5.0692048, campus_lng = -42.7788554
 where id = 1 and campus_lat is null;

create table if not exists public.perfis (
  id                  uuid primary key references auth.users(id) on delete cascade,
  matricula           text not null unique,
  nome                text not null,
  papel               text not null default 'professor'
                      check (papel in ('professor','coordenador','reitora')),
  face_descritor      double precision[],   -- 128 números; NÃO é a foto
  face_cadastrada_em  timestamptz,
  consentimento_em    timestamptz,
  senha_trocada_em    timestamptz,          -- vazio = precisa trocar a senha no próximo acesso
  ativo               boolean not null default true,
  criado_em           timestamptz not null default now()
);

alter table public.perfis add column if not exists senha_trocada_em timestamptz;

create table if not exists public.registros (
  id              bigint generated always as identity primary key,
  perfil_id       uuid not null references public.perfis(id) on delete cascade,
  tipo            text not null check (tipo in ('entrada','saida')),
  registrado_em   timestamptz not null default now(),          -- hora do SERVIDOR
  dia             date not null default (now() at time zone 'America/Fortaleza')::date,
  lat             double precision,
  lng             double precision,
  precisao_m      double precision,
  distancia_m     double precision,
  face_distancia  double precision,
  local_ok        boolean not null default false,
  face_ok         boolean not null default false,
  status          text not null check (status in ('valido','pendente','aprovado','recusado')),
  justificativa   text,
  analisado_por   uuid references public.perfis(id),
  analisado_em    timestamptz
);
create index if not exists registros_dia_idx    on public.registros (dia);
create index if not exists registros_perfil_idx on public.registros (perfil_id, registrado_em desc);

-- ---------- Funções auxiliares ----------

create or replace function public.eh_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and papel in ('coordenador','reitora') and ativo);
$$;

create or replace function public.eh_coordenador()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and papel = 'coordenador' and ativo);
$$;

create or replace function public.distancia_m(lat1 double precision, lng1 double precision,
                                              lat2 double precision, lng2 double precision)
returns double precision language sql immutable set search_path = public as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

create or replace function public.distancia_face(a double precision[], b double precision[])
returns double precision language sql immutable set search_path = public as $$
  select sqrt(sum(power(x - y, 2))) from unnest(a, b) as t(x, y);
$$;

-- Cria o perfil automaticamente quando um usuário é criado no Auth.
-- A matrícula é a parte do e-mail antes do @ (ex.: 1001@frequencia.local).
-- IMPORTANTE: desative o cadastro público em Authentication > Sign In / Providers.
create or replace function public.criar_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into perfis (id, matricula, nome, papel)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'matricula', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    'professor'  -- o papel NUNCA vem do cadastro; só o script/coordenação muda (segurança)
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.criar_perfil();

-- ---------- Segurança (RLS) ----------

alter table public.config    enable row level security;
alter table public.perfis    enable row level security;
alter table public.registros enable row level security;

drop policy if exists config_ler on public.config;
create policy config_ler on public.config for select to authenticated using (true);

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select to authenticated
  using (id = auth.uid() or public.eh_admin());

drop policy if exists registros_ler on public.registros;
create policy registros_ler on public.registros for select to authenticated
  using (perfil_id = auth.uid() or public.eh_admin());

-- Ninguém grava direto nas tabelas: tudo passa pelas funções abaixo.
-- E a assinatura facial nunca sai do banco (coluna sem permissão de leitura).
revoke all on public.perfis, public.registros, public.config from anon, authenticated;
grant select on public.config to authenticated;
grant select (id, matricula, nome, papel, face_cadastrada_em, consentimento_em, senha_trocada_em, ativo, criado_em)
  on public.perfis to authenticated;
grant select on public.registros to authenticated;
grant all on public.perfis, public.registros, public.config to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------- Funções chamadas pelo app ----------

create or replace function public.agora()
returns timestamptz language sql stable set search_path = public as $$ select now(); $$;

-- Cadastro facial (só uma vez; para refazer, a coordenação reseta).
create or replace function public.salvar_face(p_descritor double precision[])
returns json language plpgsql security definer set search_path = public as $$
declare v perfis;
begin
  select * into v from perfis where id = auth.uid() and ativo;
  if not found then raise exception 'Perfil não encontrado.'; end if;
  if v.face_descritor is not null then
    raise exception 'O rosto já está cadastrado. Peça à coordenação para refazer o cadastro.';
  end if;
  if coalesce(array_length(p_descritor, 1), 0) <> 128 then
    raise exception 'Leitura facial inválida.';
  end if;
  update perfis set face_descritor = p_descritor, face_cadastrada_em = now(),
                    consentimento_em = coalesce(consentimento_em, now())
   where id = v.id;
  return json_build_object('ok', true);
end $$;

-- Registro de presença. Distância e comparação facial são calculadas AQUI,
-- no servidor, e a hora é a do servidor — o celular não decide nada disso.
create or replace function public.registrar_presenca(
  p_lat double precision, p_lng double precision, p_precisao double precision,
  p_descritor double precision[], p_justificativa text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v perfis; c config; r registros;
  v_dist double precision; v_face double precision;
  v_local boolean := false; v_rosto boolean := false;
  v_tipo text; v_status text; v_dia date := (now() at time zone 'America/Fortaleza')::date;
begin
  select * into v from perfis where id = auth.uid() and ativo;
  if not found then raise exception 'Perfil não encontrado.'; end if;
  if v.face_descritor is null then raise exception 'Faça o cadastro facial primeiro.'; end if;
  select * into c from config where id = 1;
  if c.campus_lat is null then
    raise exception 'A localização do campus ainda não foi configurada pela coordenação.';
  end if;
  -- Validação dos dados recebidos (nunca confiar no aparelho)
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng is null or p_lng not between -180 and 180) then
    raise exception 'Localização inválida.';
  end if;
  if p_precisao is not null and p_precisao < 0 then raise exception 'Localização inválida.'; end if;
  if length(coalesce(p_justificativa, '')) > 400 then
    raise exception 'A justificativa pode ter no máximo 400 caracteres.';
  end if;

  if p_lat is not null and p_lng is not null then
    v_dist  := distancia_m(c.campus_lat, c.campus_lng, p_lat, p_lng);
    v_local := v_dist <= c.raio_m and coalesce(p_precisao, 9999) <= c.precisao_max_m;
  end if;
  if coalesce(array_length(p_descritor, 1), 0) = 128 then
    v_face  := distancia_face(v.face_descritor, p_descritor);
    v_rosto := v_face <= c.limiar_face;
  end if;

  if v_local and v_rosto then
    v_status := 'valido';
  elsif nullif(trim(coalesce(p_justificativa, '')), '') is not null then
    v_status := 'pendente';
  else
    -- Não grava: devolve o motivo para o app pedir uma justificativa.
    return json_build_object('ok', false, 'local_ok', v_local, 'face_ok', v_rosto,
      'distancia_m', round(v_dist::numeric), 'precisao_m', round(p_precisao::numeric),
      'raio_m', c.raio_m, 'precisao_max_m', c.precisao_max_m);
  end if;

  -- Contra repetição automática (robôs): no máximo um registro a cada 20 segundos
  if exists (select 1 from registros where perfil_id = v.id and registrado_em > now() - interval '20 seconds') then
    raise exception 'Aguarde alguns segundos antes de registrar de novo.';
  end if;

  select case when tipo = 'entrada' then 'saida' else 'entrada' end into v_tipo
    from registros where perfil_id = v.id and dia = v_dia and status <> 'recusado'
   order by registrado_em desc limit 1;
  v_tipo := coalesce(v_tipo, 'entrada');

  insert into registros (perfil_id, tipo, dia, lat, lng, precisao_m, distancia_m, face_distancia,
                         local_ok, face_ok, status, justificativa)
  values (v.id, v_tipo, v_dia, p_lat, p_lng, p_precisao, v_dist, v_face,
          v_local, v_rosto, v_status, nullif(trim(coalesce(p_justificativa, '')), ''))
  returning * into r;

  return json_build_object('ok', true, 'registro', row_to_json(r));
end $$;

-- Marca que o usuário já trocou a senha provisória (a troca em si é feita pelo Supabase Auth).
create or replace function public.marcar_senha_trocada()
returns json language plpgsql security definer set search_path = public as $$
begin
  update perfis set senha_trocada_em = now() where id = auth.uid();
  if not found then raise exception 'Perfil não encontrado.'; end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.analisar_registro(p_id bigint, p_aprovar boolean)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not eh_coordenador() then raise exception 'Apenas a coordenação pode fazer isso.'; end if;
  update registros set status = case when p_aprovar then 'aprovado' else 'recusado' end,
                       analisado_por = auth.uid(), analisado_em = now()
   where id = p_id and status = 'pendente';
  if not found then raise exception 'Registro não está pendente.'; end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.resetar_face(p_perfil uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not eh_coordenador() then raise exception 'Apenas a coordenação pode fazer isso.'; end if;
  update perfis set face_descritor = null, face_cadastrada_em = null where id = p_perfil;
  return json_build_object('ok', true);
end $$;

create or replace function public.salvar_config(p_nome text, p_lat double precision, p_lng double precision,
                                                p_raio int, p_precisao_max int)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not eh_coordenador() then raise exception 'Apenas a coordenação pode fazer isso.'; end if;
  if p_raio < 30 or p_raio > 2000 then raise exception 'Raio deve ficar entre 30 e 2000 m.'; end if;
  update config set campus_nome = coalesce(nullif(trim(p_nome), ''), campus_nome),
                    campus_lat = p_lat, campus_lng = p_lng, raio_m = p_raio,
                    precisao_max_m = greatest(20, p_precisao_max), atualizado_em = now()
   where id = 1;
  return json_build_object('ok', true);
end $$;

revoke execute on function public.salvar_face(double precision[]) from anon, public;
revoke execute on function public.registrar_presenca(double precision, double precision, double precision, double precision[], text) from anon, public;
revoke execute on function public.analisar_registro(bigint, boolean) from anon, public;
revoke execute on function public.resetar_face(uuid) from anon, public;
revoke execute on function public.salvar_config(text, double precision, double precision, int, int) from anon, public;
-- Funções internas: ninguém de fora chama diretamente
revoke execute on function public.criar_perfil() from public, anon, authenticated;
revoke execute on function public.distancia_m(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function public.distancia_face(double precision[], double precision[]) from public, anon, authenticated;
revoke execute on function public.eh_admin() from public, anon;
revoke execute on function public.eh_coordenador() from public, anon;
grant execute on function public.eh_admin(), public.eh_coordenador() to authenticated;
revoke execute on function public.agora() from anon;
revoke execute on function public.marcar_senha_trocada() from anon, public;
grant execute on function public.marcar_senha_trocada() to authenticated;
grant execute on function public.agora(),
  public.salvar_face(double precision[]),
  public.registrar_presenca(double precision, double precision, double precision, double precision[], text),
  public.analisar_registro(bigint, boolean), public.resetar_face(uuid),
  public.salvar_config(text, double precision, double precision, int, int)
  to authenticated;

-- ---------- Tempo real (o painel da reitora atualiza sozinho) ----------
do $$ begin
  alter publication supabase_realtime add table public.registros;
exception when duplicate_object then null; when undefined_object then null;
end $$;
