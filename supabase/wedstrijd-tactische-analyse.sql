-- Nieuwe tabel: uitvoeren vóór featuredeploy, eerst in geïsoleerde staging.
begin;
create table if not exists public.wedstrijd_tactische_analyses (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  event_id uuid not null unique references public.events(id) on delete cascade,
  aanvallen text check (char_length(aanvallen) <= 4000),
  verdedigen text check (char_length(verdedigen) <= 4000),
  omschakelen_av text check (char_length(omschakelen_av) <= 4000),
  omschakelen_va text check (char_length(omschakelen_va) <= 4000),
  tegenstander_formatie text check (char_length(tegenstander_formatie) <= 4000),
  tegenstander_sterk text check (char_length(tegenstander_sterk) <= 4000),
  tegenstander_zwak text check (char_length(tegenstander_zwak) <= 4000),
  leerpunten text check (char_length(leerpunten) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision_token uuid not null default gen_random_uuid()
);
create index if not exists idx_wta_team on public.wedstrijd_tactische_analyses(team_id);
alter table public.wedstrijd_tactische_analyses enable row level security;
revoke all on public.wedstrijd_tactische_analyses from public, anon, authenticated;
grant select, delete on public.wedstrijd_tactische_analyses to authenticated;
drop policy if exists "leden lezen tactische analyse" on public.wedstrijd_tactische_analyses;
create policy "leden lezen tactische analyse" on public.wedstrijd_tactische_analyses for select to authenticated using (
  public.is_team_member(team_id) and exists (
    select 1 from public.events e where e.id = wedstrijd_tactische_analyses.event_id and e.team_id = wedstrijd_tactische_analyses.team_id and e.type = 'match'
  )
);
drop policy if exists "owner ruimt tactische analyse op" on public.wedstrijd_tactische_analyses;
create policy "owner ruimt tactische analyse op" on public.wedstrijd_tactische_analyses for delete to authenticated
  using (public.is_team_owner(team_id));

-- Eén atomaire compare-and-swap; gewone clients hebben geen directe schrijfrechten.
create or replace function public.save_wedstrijd_tactische_analyse(
  p_team_id uuid, p_event_id uuid, p_expected_revision uuid,
  p_aanvallen text,
  p_verdedigen text,
  p_omschakelen_av text,
  p_omschakelen_va text,
  p_tegenstander_formatie text,
  p_tegenstander_sterk text,
  p_tegenstander_zwak text,
  p_leerpunten text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_date date;
  v_revision uuid;
begin
  if auth.uid() is null or not coalesce(public.can_edit(p_team_id, 'wedstrijd'), false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select e.date into v_date from public.events e
  where e.id = p_event_id and e.team_id = p_team_id and e.type = 'match'
  for share;
  if not found then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_date > (now() at time zone 'Europe/Amsterdam')::date then
    return jsonb_build_object('ok', false, 'reason', 'future');
  end if;
  if char_length(p_aanvallen) > 4000 or char_length(p_verdedigen) > 4000 or char_length(p_omschakelen_av) > 4000 or char_length(p_omschakelen_va) > 4000 or char_length(p_tegenstander_formatie) > 4000 or char_length(p_tegenstander_sterk) > 4000 or char_length(p_tegenstander_zwak) > 4000 or char_length(p_leerpunten) > 4000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if p_aanvallen ~ '^[[:space:]]*$' then p_aanvallen := null; end if;
  if p_verdedigen ~ '^[[:space:]]*$' then p_verdedigen := null; end if;
  if p_omschakelen_av ~ '^[[:space:]]*$' then p_omschakelen_av := null; end if;
  if p_omschakelen_va ~ '^[[:space:]]*$' then p_omschakelen_va := null; end if;
  if p_tegenstander_formatie ~ '^[[:space:]]*$' then p_tegenstander_formatie := null; end if;
  if p_tegenstander_sterk ~ '^[[:space:]]*$' then p_tegenstander_sterk := null; end if;
  if p_tegenstander_zwak ~ '^[[:space:]]*$' then p_tegenstander_zwak := null; end if;
  if p_leerpunten ~ '^[[:space:]]*$' then p_leerpunten := null; end if;
  if p_expected_revision is null then
    if p_aanvallen is null and p_verdedigen is null and p_omschakelen_av is null and p_omschakelen_va is null and p_tegenstander_formatie is null and p_tegenstander_sterk is null and p_tegenstander_zwak is null and p_leerpunten is null then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    insert into public.wedstrijd_tactische_analyses (team_id,event_id,aanvallen, verdedigen, omschakelen_av, omschakelen_va, tegenstander_formatie, tegenstander_sterk, tegenstander_zwak, leerpunten)
    values (p_team_id,p_event_id,p_aanvallen,p_verdedigen,p_omschakelen_av,p_omschakelen_va,p_tegenstander_formatie,p_tegenstander_sterk,p_tegenstander_zwak,p_leerpunten)
    on conflict(event_id) do nothing returning revision_token into v_revision;
  else
    update public.wedstrijd_tactische_analyses
      set aanvallen = p_aanvallen,
          verdedigen = p_verdedigen,
          omschakelen_av = p_omschakelen_av,
          omschakelen_va = p_omschakelen_va,
          tegenstander_formatie = p_tegenstander_formatie,
          tegenstander_sterk = p_tegenstander_sterk,
          tegenstander_zwak = p_tegenstander_zwak,
          leerpunten = p_leerpunten,
          revision_token = gen_random_uuid(), updated_at = now()
      where team_id = p_team_id and event_id = p_event_id and revision_token = p_expected_revision
      returning revision_token into v_revision;
  end if;
  if v_revision is null then return jsonb_build_object('ok', false, 'reason', 'conflict'); end if;
  return jsonb_build_object('ok', true, 'revision', v_revision);
end;
$$;
revoke execute on function public.save_wedstrijd_tactische_analyse(uuid, uuid, uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_wedstrijd_tactische_analyse(uuid, uuid, uuid, text, text, text, text, text, text, text, text) to authenticated;
commit;
notify pgrst, 'reload schema';
