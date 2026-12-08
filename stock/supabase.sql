-- =====================================================================
-- Stock franchise - schéma Supabase
-- À coller dans Supabase > SQL Editor > New query > Run (une seule fois)
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.categories (
  id   text primary key,
  name text not null,
  grp  text not null default 'Machines',
  ord  int  not null default 0,
  photo text not null default ''
);
alter table public.categories add column if not exists photo text not null default '';
alter table public.categories add column if not exists brand text not null default '';
alter table public.categories add column if not exists model text not null default '';

create table if not exists public.items (
  id         text primary key,
  cat        text not null references public.categories(id) on delete restrict,
  name       text not null,
  ref        text not null default '',
  loc        text not null default '',
  price      numeric(10,2) not null default 0,
  qty        int not null default 0 check (qty >= 0),
  min        int not null default 0 check (min >= 0),
  photo      text not null default '',
  sub        text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.items add column if not exists sub text not null default '';
alter table public.items add column if not exists also text not null default '';

-- Trace minimale des mouvements (qui / combien / quel resto). Non affichée dans l'appli.
create table if not exists public.movements (
  id      bigserial primary key,
  item_id text not null,
  delta   int  not null,
  who     text not null,
  resto   text not null default '',
  at      timestamptz not null default now()
);

create table if not exists public.settings (
  k text primary key,
  v text not null
);
-- PIN initial : 1234 (à changer depuis l'appli : Mode gestion > Changer PIN)
insert into public.settings (k, v)
values ('pin_hash', extensions.crypt('1234', extensions.gen_salt('bf')))
on conflict (k) do nothing;

-- ---------- Sécurité : lecture publique, écriture uniquement via fonctions ----------
alter table public.categories enable row level security;
alter table public.items      enable row level security;
alter table public.movements  enable row level security;
alter table public.settings   enable row level security;

drop policy if exists "lecture categories" on public.categories;
drop policy if exists "lecture items" on public.items;
create policy "lecture categories" on public.categories for select to anon, authenticated using (true);
create policy "lecture items"      on public.items      for select to anon, authenticated using (true);
-- aucune policy sur movements / settings : invisibles depuis l'appli

-- ---------- Fonctions ----------
create or replace function public._pin_ok(p_pin text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select v = extensions.crypt(p_pin, v) from public.settings where k = 'pin_hash'), false);
$$;

create or replace function public._assert_pin(p_pin text) returns void
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then raise exception 'PIN incorrect'; end if;
end $$;

-- Sortie / entrée de stock (accessible à tous)
create or replace function public.adjust_stock(p_id text, p_delta int, p_who text, p_resto text default '')
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if p_delta = 0 or abs(p_delta) > 1000 then raise exception 'Quantité invalide'; end if;
  if coalesce(length(trim(p_who)), 0) < 2 then raise exception 'Nom obligatoire'; end if;
  if p_delta < 0 and coalesce(p_resto, '') not in ('Nyon Drive', 'Nyon Centre', 'Gland') then
    raise exception 'Restaurant obligatoire';
  end if;
  update public.items set qty = qty + p_delta, updated_at = now()
   where id = p_id and qty + p_delta >= 0
  returning qty into v;
  if v is null then
    if exists (select 1 from public.items where id = p_id) then raise exception 'Stock insuffisant';
    else raise exception 'Article introuvable'; end if;
  end if;
  insert into public.movements (item_id, delta, who, resto) values (p_id, p_delta, left(trim(p_who), 60), coalesce(p_resto, ''));
  return v;
end $$;

-- Mode gestion
create or replace function public.admin_check(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pg_sleep(0.4); -- ralentit les essais en série
  return public._pin_ok(p_pin);
end $$;

create or replace function public.admin_set_pin(p_pin text, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  if p_new !~ '^\d{4,8}$' then raise exception 'PIN : 4 à 8 chiffres'; end if;
  update public.settings set v = extensions.crypt(p_new, extensions.gen_salt('bf')) where k = 'pin_hash';
end $$;

create or replace function public.admin_save_item(p_pin text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  insert into public.items (id, cat, sub, also, name, ref, loc, price, qty, min, photo, updated_at)
  values (p->>'id', p->>'cat', coalesce(p->>'sub',''), coalesce(p->>'also',''), p->>'name', coalesce(p->>'ref',''), coalesce(p->>'loc',''),
          coalesce((p->>'price')::numeric, 0), greatest(coalesce((p->>'qty')::int, 0), 0),
          greatest(coalesce((p->>'min')::int, 0), 0), coalesce(p->>'photo',''), now())
  on conflict (id) do update set
    cat = excluded.cat, sub = excluded.sub, also = excluded.also, name = excluded.name, ref = excluded.ref, loc = excluded.loc,
    price = excluded.price, qty = excluded.qty, min = excluded.min, photo = excluded.photo, updated_at = now();
end $$;

create or replace function public.admin_delete_item(p_pin text, p_id text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  delete from public.items where id = p_id;
end $$;

create or replace function public.admin_save_cat(p_pin text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  insert into public.categories (id, name, grp, ord, photo, brand, model)
  values (p->>'id', p->>'name', coalesce(p->>'grp','Machines'), coalesce((p->>'ord')::int, 0), coalesce(p->>'photo',''),
          coalesce(p->>'brand',''), coalesce(p->>'model',''))
  on conflict (id) do update set name = excluded.name, grp = excluded.grp, ord = excluded.ord, photo = excluded.photo,
    brand = excluded.brand, model = excluded.model;
end $$;

create or replace function public.admin_delete_cat(p_pin text, p_id text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  if exists (select 1 from public.items where cat = p_id) then
    raise exception 'Catégorie non vide : déplace ou supprime d''abord ses articles';
  end if;
  update public.items set also = trim(both ',' from replace(','||also||',', ','||p_id||',', ',')) where ','||also||',' like '%,'||p_id||',%';
  if false then
    raise exception 'Catégorie non vide : déplace ou supprime d''abord ses articles';
  end if;
  delete from public.categories where id = p_id;
end $$;

create or replace function public.admin_set_locs(p_pin text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  update public.items i set loc = coalesce(e->>'loc',''), updated_at = now()
    from jsonb_array_elements(p) e where i.id = e->>'id';
end $$;

create or replace function public.admin_movements(p_pin text) returns setof json
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  return query
    select json_build_object('name', coalesce(i.name, m.item_id), 'delta', m.delta, 'who', m.who, 'resto', m.resto)
      from public.movements m left join public.items i on i.id = m.item_id
     order by m.id desc limit 300;
end $$;

-- Droits : les fonctions internes ne sont pas appelables depuis l'appli
revoke execute on function public._pin_ok(text), public._assert_pin(text) from public, anon, authenticated;
grant execute on function public.adjust_stock(text,int,text,text), public.admin_check(text),
  public.admin_set_pin(text,text), public.admin_save_item(text,jsonb), public.admin_delete_item(text,text),
  public.admin_save_cat(text,jsonb), public.admin_delete_cat(text,text),
  public.admin_set_locs(text,jsonb), public.admin_movements(text) to anon, authenticated;
-- Couper / coller : ordre des articles + rangement en un appel
alter table public.items add column if not exists ord int not null default 0;

create or replace function public.admin_save_item(p_pin text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  insert into public.items (id, cat, sub, also, name, ref, loc, price, qty, min, photo, ord, updated_at)
  values (p->>'id', p->>'cat', coalesce(p->>'sub',''), coalesce(p->>'also',''), p->>'name', coalesce(p->>'ref',''), coalesce(p->>'loc',''),
          coalesce((p->>'price')::numeric, 0), greatest(coalesce((p->>'qty')::int, 0), 0),
          greatest(coalesce((p->>'min')::int, 0), 0), coalesce(p->>'photo',''), coalesce((p->>'ord')::int, 0), now())
  on conflict (id) do update set
    cat = excluded.cat, sub = excluded.sub, also = excluded.also, name = excluded.name, ref = excluded.ref, loc = excluded.loc,
    price = excluded.price, qty = excluded.qty, min = excluded.min, photo = excluded.photo, ord = excluded.ord, updated_at = now();
end $$;

create or replace function public.admin_set_order(p_pin text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb;
begin
  perform public._assert_pin(p_pin);
  for r in select * from jsonb_array_elements(coalesce(p->'cats', '[]'::jsonb)) loop
    update public.categories set ord = coalesce((r->>'ord')::int, ord), grp = coalesce(nullif(r->>'grp',''), grp) where id = r->>'id';
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    if not exists (select 1 from public.categories where id = r->>'cat') then
      raise exception 'Catégorie inconnue';
    end if;
    update public.items set ord = coalesce((r->>'ord')::int, ord), cat = r->>'cat', sub = coalesce(r->>'sub',''),
      also = coalesce(r->>'also',''), updated_at = now() where id = r->>'id';
  end loop;
end $$;

revoke execute on function public.admin_set_order(text, jsonb) from public;
grant execute on function public.admin_set_order(text, jsonb) to anon, authenticated;
-- Demandes de commande faites par les collaborateurs depuis la borne
create table if not exists public.order_requests (
  id bigserial primary key,
  item_id text not null references public.items(id) on delete cascade,
  qty int not null check (qty between 1 and 999),
  who text not null,
  resto text not null default '',
  note text not null default '',
  at timestamptz not null default now(),
  done boolean not null default false
);
alter table public.order_requests enable row level security;
revoke all on public.order_requests from anon, authenticated;

create or replace function public.request_order(p_id text, p_qty int, p_who text, p_resto text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_qty is null or p_qty < 1 or p_qty > 999 then raise exception 'Quantité invalide'; end if;
  if length(trim(coalesce(p_who,''))) < 2 then raise exception 'Nom obligatoire'; end if;
  if not exists (select 1 from public.items where id = p_id) then raise exception 'Article introuvable'; end if;
  if (select count(*) from public.order_requests where not done) >= 500 then raise exception 'Trop de demandes en attente'; end if;
  insert into public.order_requests (item_id, qty, who, resto, note)
  values (p_id, p_qty, left(trim(p_who), 60), left(coalesce(p_resto,''), 40), left(coalesce(p_note,''), 200));
end $$;

create or replace function public.admin_requests(p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'item_id', r.item_id, 'qty', r.qty, 'who', r.who,
    'resto', r.resto, 'note', r.note, 'at', r.at) order by r.at desc)
    from public.order_requests r where not r.done), '[]'::jsonb);
end $$;

create or replace function public.admin_request_done(p_pin text, p_id bigint) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  update public.order_requests set done = true where id = p_id;
end $$;

revoke execute on function public.request_order(text, int, text, text, text) from public;
revoke execute on function public.admin_requests(text) from public;
revoke execute on function public.admin_request_done(text, bigint) from public;
grant execute on function public.request_order(text, int, text, text, text) to anon, authenticated;
grant execute on function public.admin_requests(text) to anon, authenticated;
grant execute on function public.admin_request_done(text, bigint) to anon, authenticated;
-- Neuf / occasion : un deuxième stock par article
alter table public.items add column if not exists qty_occ int not null default 0;
alter table public.items drop constraint if exists items_qty_occ_pos;
alter table public.items add constraint items_qty_occ_pos check (qty_occ >= 0);
alter table public.movements add column if not exists occ boolean not null default false;
alter table public.order_requests add column if not exists occ boolean not null default false;

-- Borne : retrait / ajout neuf ou occasion
create or replace function public.adjust_stock2(p_id text, p_delta int, p_who text, p_resto text, p_occ boolean) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if p_delta = 0 or abs(p_delta) > 1000 then raise exception 'Quantité invalide'; end if;
  if coalesce(length(trim(p_who)), 0) < 2 then raise exception 'Nom obligatoire'; end if;
  if p_delta < 0 and coalesce(p_resto, '') not in ('Nyon Drive', 'Nyon Centre', 'Gland') then raise exception 'Restaurant obligatoire'; end if;
  if coalesce(p_occ, false) then
    update public.items set qty_occ = qty_occ + p_delta, updated_at = now() where id = p_id and qty_occ + p_delta >= 0 returning qty_occ into v;
  else
    update public.items set qty = qty + p_delta, updated_at = now() where id = p_id and qty + p_delta >= 0 returning qty into v;
  end if;
  if v is null then
    if exists (select 1 from public.items where id = p_id) then raise exception 'Stock insuffisant'; else raise exception 'Article introuvable'; end if;
  end if;
  insert into public.movements (item_id, delta, who, resto, occ) values (p_id, p_delta, left(trim(p_who), 60), coalesce(p_resto, ''), coalesce(p_occ, false));
  return v;
end $$;

-- Mode gestion : + / − sans nom ni restaurant (PIN requis)
create or replace function public.admin_adjust(p_pin text, p_id text, p_delta int, p_occ boolean) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare v int;
begin
  perform public._assert_pin(p_pin);
  if p_delta = 0 or abs(p_delta) > 10000 then raise exception 'Quantité invalide'; end if;
  if coalesce(p_occ, false) then
    update public.items set qty_occ = qty_occ + p_delta, updated_at = now() where id = p_id and qty_occ + p_delta >= 0 returning qty_occ into v;
  else
    update public.items set qty = qty + p_delta, updated_at = now() where id = p_id and qty + p_delta >= 0 returning qty into v;
  end if;
  if v is null then raise exception 'Stock insuffisant'; end if;
  insert into public.movements (item_id, delta, who, resto, occ) values (p_id, p_delta, 'Gestion', '', coalesce(p_occ, false));
  return v;
end $$;

create or replace function public.request_order2(p_id text, p_qty int, p_who text, p_resto text, p_note text, p_occ boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_qty is null or p_qty < 1 or p_qty > 999 then raise exception 'Quantité invalide'; end if;
  if length(trim(coalesce(p_who,''))) < 2 then raise exception 'Nom obligatoire'; end if;
  if not exists (select 1 from public.items where id = p_id) then raise exception 'Article introuvable'; end if;
  if (select count(*) from public.order_requests where not done) >= 500 then raise exception 'Trop de demandes en attente'; end if;
  insert into public.order_requests (item_id, qty, who, resto, note, occ)
  values (p_id, p_qty, left(trim(p_who), 60), left(coalesce(p_resto,''), 40), left(coalesce(p_note,''), 200), coalesce(p_occ, false));
end $$;

create or replace function public.admin_requests(p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'item_id', r.item_id, 'qty', r.qty, 'who', r.who,
    'resto', r.resto, 'note', r.note, 'at', r.at, 'occ', r.occ) order by r.at desc)
    from public.order_requests r where not r.done), '[]'::jsonb);
end $$;

create or replace function public.admin_movements(p_pin text) returns setof json
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  return query
    select json_build_object('name', coalesce(i.name, m.item_id), 'delta', m.delta, 'who', m.who, 'resto', m.resto, 'occ', m.occ)
      from public.movements m left join public.items i on i.id = m.item_id
     order by m.id desc limit 300;
end $$;

create or replace function public.admin_save_item(p_pin text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_pin(p_pin);
  insert into public.items (id, cat, sub, also, name, ref, loc, price, qty, qty_occ, min, photo, ord, updated_at)
  values (p->>'id', p->>'cat', coalesce(p->>'sub',''), coalesce(p->>'also',''), p->>'name', coalesce(p->>'ref',''), coalesce(p->>'loc',''),
          coalesce((p->>'price')::numeric, 0), greatest(coalesce((p->>'qty')::int, 0), 0), greatest(coalesce((p->>'qty_occ')::int, 0), 0),
          greatest(coalesce((p->>'min')::int, 0), 0), coalesce(p->>'photo',''), coalesce((p->>'ord')::int, 0), now())
  on conflict (id) do update set
    cat = excluded.cat, sub = excluded.sub, also = excluded.also, name = excluded.name, ref = excluded.ref, loc = excluded.loc,
    price = excluded.price, qty = excluded.qty, qty_occ = excluded.qty_occ, min = excluded.min, photo = excluded.photo, ord = excluded.ord, updated_at = now();
end $$;

revoke execute on function public.adjust_stock2(text,int,text,text,boolean) from public;
revoke execute on function public.admin_adjust(text,text,int,boolean) from public;
revoke execute on function public.request_order2(text,int,text,text,text,boolean) from public;
grant execute on function public.adjust_stock2(text,int,text,text,boolean), public.admin_adjust(text,text,int,boolean),
  public.request_order2(text,int,text,text,text,boolean) to anon, authenticated;
