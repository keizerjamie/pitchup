-- Uitsluitend geïsoleerde staging, na migratie. Alle testdata is fictief; rollback.
begin;
do $$
declare
  ta uuid := gen_random_uuid(); tb uuid := gen_random_uuid();
  owner_a uuid := gen_random_uuid(); owner_b uuid := gen_random_uuid();
  editor uuid := gen_random_uuid(); reader uuid := gen_random_uuid();
  ea uuid; eb uuid; future_id uuid; training_id uuid; token uuid; token2 uuid; r jsonb;
begin
  reset role;
  insert into public.teams(id) values (ta),(tb);
  insert into public.team_members(team_id,user_id,rol,mag_wedstrijd_bewerken) values
    (ta,owner_a,'owner',true),(tb,owner_b,'owner',true),(ta,editor,'assistent',true),(ta,reader,'assistent',false);
  insert into public.events(team_id,type,date) values (ta,'match',current_date-2) returning id into ea;
  insert into public.events(team_id,type,date) values (tb,'match',current_date-2) returning id into eb;
  insert into public.events(team_id,type,date) values (ta,'match',current_date+3) returning id into future_id;
  insert into public.events(team_id,type,date) values (ta,'training',current_date-2) returning id into training_id;
  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',owner_a,'role','authenticated')::text,true);
  r := public.save_wedstrijd_tactische_analyse(ta,ea,null,'',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'invalid' then raise exception 'Lege nieuwe analyse geaccepteerd'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,ea,null,'eerste',null,null,null,null,null,null,null);
  if r->>'ok' is distinct from 'true' then raise exception 'Owner kan niet opslaan'; end if;
  token := (r->>'revision')::uuid;
  r := public.save_wedstrijd_tactische_analyse(ta,ea,null,'dubbele',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'conflict' then raise exception 'Dubbele eerste opslag niet geblokkeerd'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,eb,null,'vreemd',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'forbidden' then raise exception 'Cross-team event mogelijk'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,future_id,null,'toekomst',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'future' then raise exception 'Toekomst kon schrijven'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,training_id,null,'training',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'forbidden' then raise exception 'Training kon schrijven'; end if;
  if has_function_privilege('anon','public.save_wedstrijd_tactische_analyse(uuid,uuid,uuid,text,text,text,text,text,text,text,text)','execute') then raise exception 'Anon kan RPC uitvoeren'; end if;
  if has_table_privilege('authenticated','public.wedstrijd_tactische_analyses','INSERT') or has_table_privilege('authenticated','public.wedstrijd_tactische_analyses','UPDATE') then raise exception 'Directe schrijfrechten'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,ea,token,repeat('😀',4001),null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'invalid' then raise exception '4001 codepunten geaccepteerd'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',reader,'role','authenticated')::text,true);
  if (select count(*) from public.wedstrijd_tactische_analyses where event_id=ea) <> 1 then raise exception 'Reader kan niet lezen'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,ea,token,'reader',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'forbidden' then raise exception 'Reader kon schrijven'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',editor,'role','authenticated')::text,true);
  r := public.save_wedstrijd_tactische_analyse(ta,ea,token,'gewijzigd',null,null,null,null,null,null,null);
  if r->>'ok' is distinct from 'true' then raise exception 'Editor kon niet schrijven'; end if;
  token2 := (r->>'revision')::uuid;
  if token2 = token then raise exception 'Token niet geroteerd'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,ea,token,'verouderd',null,null,null,null,null,null,null);
  if r->>'reason' is distinct from 'conflict' then raise exception 'Verouderde versie niet geblokkeerd'; end if;
  r := public.save_wedstrijd_tactische_analyse(ta,ea,token2,null,null,null,null,null,null,null,null);
  if r->>'ok' is distinct from 'true' then raise exception 'Wissen werkte niet'; end if;
  if (select count(*) from public.wedstrijd_tactische_analyses where event_id=ea and aanvallen is null) <> 1 then raise exception 'Wissen verwijderde rij of liet tekst staan'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',owner_b,'role','authenticated')::text,true);
  if (select count(*) from public.wedstrijd_tactische_analyses where event_id=ea) <> 0 then raise exception 'Cross-team read'; end if;
  reset role;
  delete from public.events where id=ea;
  if exists (select 1 from public.wedstrijd_tactische_analyses where event_id=ea) then raise exception 'Cascade faalt'; end if;
  raise notice 'Tactische analyse verificatie succesvol';
end $$;
rollback;
