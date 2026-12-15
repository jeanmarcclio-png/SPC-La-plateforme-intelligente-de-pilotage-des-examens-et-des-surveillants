-- SPC Opérations — §31 Module « Session terrain »
--
-- Pilotage d'une session d'examens chez un client (ex. ICP Reims, 07→18/12/2026)
-- à partir du planning fourni par le client, tel qu'il est réellement vécu :
--   • versions successives du planning (V4, V15_V2, V17_V3…) — toute modification
--     passe par une version PROVISOIRE, validée explicitement par le coordinateur ;
--   • épreuves (jour, horaires, formation, salle, étudiants, besoin) et postes
--     (surveillant 1 / 2, renfort, remplacement, à pourvoir) ;
--   • présence le jour J (présent / retard / absent / remplacé, durée réelle) ;
--   • heures du surveillant volant (seules ses heures « volant » comptent) ;
--   • équipe de la session (nouveaux, covoiturages, indisponibilités) ;
--   • messages : convocations SMS, comptes rendus SPC / client — jamais envoyés
--     sans validation humaine.
--
-- Fusion avec le modèle existant (aucune donnée dupliquée) :
--   • les personnes restent dans `surveillants` (nom, prénom, e-mail, téléphone) ;
--   • une session terrain peut être rattachée à une `missions` (mission_id) ;
--   • les modifications sont tracées dans `journal_sessions` (§10).
--
-- Idempotent. À exécuter après §30.

-- ─── Sessions ────────────────────────────────────────────────────────────────
create table if not exists public.terrain_sessions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid references public.organizations(id) on delete cascade,
  mission_id      integer references public.missions(id) on delete set null,
  client          text not null,
  site            text,
  adresse         text,
  date_debut      date not null,
  date_fin        date not null,
  coordinateur_id integer references public.surveillants(id) on delete set null,
  statut          text not null default 'en_preparation',
  created_at      timestamptz not null default now(),
  constraint terrain_sessions_statut_chk
    check (statut in ('en_preparation', 'en_cours', 'terminee', 'archivee')),
  constraint terrain_sessions_dates_chk check (date_fin >= date_debut)
);
comment on column public.terrain_sessions.coordinateur_id is
  'Surveillant volant / coordinateur sur place. Ses renforts et remplacements ne sont pas comptés : seules ses heures volant et ses salles en titre le sont.';

-- ─── Versions du planning ────────────────────────────────────────────────────
create table if not exists public.terrain_versions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid references public.organizations(id) on delete cascade,
  session_id      uuid not null references public.terrain_sessions(id) on delete cascade,
  code            text not null,                      -- ex. « V17_V3 »
  statut          text not null default 'provisoire',
  base_version_id uuid references public.terrain_versions(id) on delete set null,
  source_fichier  text,
  note            text,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  validee_par     uuid,
  validee_le      timestamptz,
  constraint terrain_versions_statut_chk check (statut in ('provisoire', 'validee', 'remplacee')),
  unique (session_id, code)
);
-- Une seule version de référence (validée) par session.
create unique index if not exists terrain_versions_une_validee
  on public.terrain_versions(session_id) where statut = 'validee';

-- ─── Épreuves (lignes du planning client) ────────────────────────────────────
create table if not exists public.terrain_epreuves (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  version_id      uuid not null references public.terrain_versions(id) on delete cascade,
  cle             text not null,                      -- « 2026-12-09|08:30|A04 » : stable d'une version à l'autre
  jour            date not null,
  debut           text not null,                      -- « HH:MM »
  fin             text not null,
  formation       text,
  salle           text,
  etudiants       text,
  nb_surveillants integer,
  infos           text,
  ordre           integer not null default 0,
  unique (version_id, cle)
);
create index if not exists terrain_epreuves_version_idx on public.terrain_epreuves(version_id, jour, debut);

-- ─── Postes (surveillant 1 / surveillant 2) ──────────────────────────────────
create table if not exists public.terrain_postes (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  epreuve_id      bigint not null references public.terrain_epreuves(id) on delete cascade,
  rang            smallint not null check (rang in (1, 2)),
  surveillant_id  integer references public.surveillants(id) on delete set null,
  libelle         text,                               -- texte d'origine (« JMC en renfort », « À POURVOIR »…)
  nature          text not null default 'titulaire',
  modifie         boolean not null default false,     -- surligné en jaune dans une version provisoire
  constraint terrain_postes_nature_chk
    check (nature in ('titulaire', 'renfort', 'remplacement', 'a_pourvoir', 'secretariat')),
  unique (epreuve_id, rang)
);
create index if not exists terrain_postes_surveillant_idx on public.terrain_postes(surveillant_id);

-- ─── Présence (indépendante des versions : clé d'épreuve + rang) ─────────────
create table if not exists public.terrain_presences (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  session_id      uuid not null references public.terrain_sessions(id) on delete cascade,
  cle_epreuve     text not null,
  rang            smallint not null check (rang in (1, 2)),
  statut          text not null,
  remplace_par_id integer references public.surveillants(id) on delete set null,
  duree_reelle_min integer check (duree_reelle_min is null or duree_reelle_min >= 0),
  observation     text,
  saisi_par       uuid,
  saisi_le        timestamptz not null default now(),
  constraint terrain_presences_statut_chk check (statut in ('present', 'retard', 'absent', 'remplace')),
  unique (session_id, cle_epreuve, rang)
);

-- ─── Surveillant volant (fait partie du planning : rattaché à la version) ─────
create table if not exists public.terrain_volant (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  version_id      uuid not null references public.terrain_versions(id) on delete cascade,
  surveillant_id  integer references public.surveillants(id) on delete set null,
  jour            date not null,
  debut           text not null,
  fin             text not null,
  note            text,
  unique (version_id, jour, debut)
);

-- ─── Équipe de la session ────────────────────────────────────────────────────
create table if not exists public.terrain_equipe (
  id                 bigint generated always as identity primary key,
  org_id             uuid references public.organizations(id) on delete cascade,
  session_id         uuid not null references public.terrain_sessions(id) on delete cascade,
  surveillant_id     integer not null references public.surveillants(id) on delete cascade,
  nouveau            boolean not null default false,  -- affiché en bleu gras dans le planning
  covoiturage        text,                            -- même valeur = même voiture (mêmes jours, salles différentes)
  indisponibilites   date[] not null default '{}',
  note               text,
  unique (session_id, surveillant_id)
);

-- ─── Exceptions accordées à la règle « 1h entre deux créneaux » ──────────────
create table if not exists public.terrain_exceptions_pause (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  session_id      uuid not null references public.terrain_sessions(id) on delete cascade,
  surveillant_id  integer not null references public.surveillants(id) on delete cascade,
  jour            date not null,
  motif           text,
  accordee_par    uuid,
  created_at      timestamptz not null default now(),
  unique (session_id, surveillant_id, jour)
);

-- ─── Messages : convocations, SMS de modification, comptes rendus ────────────
create table if not exists public.terrain_messages (
  id              bigint generated always as identity primary key,
  org_id          uuid references public.organizations(id) on delete cascade,
  session_id      uuid not null references public.terrain_sessions(id) on delete cascade,
  type            text not null,
  canal           text not null default 'email',
  destinataires   text,
  objet           text,
  corps           text not null,
  statut          text not null default 'brouillon',
  surveillant_id  integer references public.surveillants(id) on delete set null,
  version_id      uuid references public.terrain_versions(id) on delete set null,
  jour            date,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  valide_le       timestamptz,
  envoye_le       timestamptz,
  constraint terrain_messages_type_chk check (type in (
    'convocation', 'modification', 'cr_matin', 'cr_journee', 'cr_semaine', 'autre')),
  constraint terrain_messages_canal_chk check (canal in ('sms', 'email')),
  constraint terrain_messages_statut_chk check (statut in ('brouillon', 'valide', 'envoye'))
);
create index if not exists terrain_messages_session_idx on public.terrain_messages(session_id, created_at desc);

-- ─── org_id par défaut (mono-tenant §27/§28) + RLS ───────────────────────────
do $$
declare
  v_org uuid;
  t text;
  tables text[] := array[
    'terrain_sessions', 'terrain_versions', 'terrain_epreuves', 'terrain_postes',
    'terrain_presences', 'terrain_volant', 'terrain_equipe',
    'terrain_exceptions_pause', 'terrain_messages'
  ];
begin
  select o.id into v_org
  from public.organizations o
  order by (o.nom ilike '%demo%' or o.nom ilike '%démo%'),
           (select count(*) from public.organization_members m where m.org_id = o.id) desc,
           o.created_at desc
  limit 1;

  foreach t in array tables loop
    if v_org is not null then
      execute format('alter table public.%I alter column org_id set default %L', t, v_org);
    end if;
    execute format('create index if not exists %I on public.%I(org_id)', t || '_org_idx', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "spc select %1$s" on public.%1$s', t);
    execute format('drop policy if exists "spc insert %1$s" on public.%1$s', t);
    execute format('drop policy if exists "spc update %1$s" on public.%1$s', t);
    execute format('drop policy if exists "spc delete %1$s" on public.%1$s', t);
    -- Lecture : membres de l'organisation, hors comptes surveillant (portail).
    execute format('create policy "spc select %1$s" on public.%1$s for select to authenticated using (spc_member_of(org_id) and not spc_is_surveillant())', t);
    execute format('create policy "spc insert %1$s" on public.%1$s for insert to authenticated with check (spc_has_role(org_id, 1))', t);
    execute format('create policy "spc update %1$s" on public.%1$s for update to authenticated using (spc_has_role(org_id, 1)) with check (spc_has_role(org_id, 1))', t);
    execute format('create policy "spc delete %1$s" on public.%1$s for delete to authenticated using (spc_has_role(org_id, 3))', t);
  end loop;
end $$;

-- Valider une version (coordinateur) : la précédente passe « remplacee ».
-- Atomique : l'index partiel garantit une seule version validée.
create or replace function public.terrain_valider_version(p_version uuid)
returns void
language plpgsql
security invoker
as $$
declare
  v_session uuid;
  v_org uuid;
begin
  select session_id, org_id into v_session, v_org from public.terrain_versions where id = p_version;
  if v_session is null then
    raise exception 'Version introuvable';
  end if;
  if not spc_has_role(v_org, 2) then
    raise exception 'Validation réservée au coordinateur';
  end if;
  update public.terrain_versions set statut = 'remplacee'
   where session_id = v_session and statut = 'validee' and id <> p_version;
  update public.terrain_versions
     set statut = 'validee', validee_par = auth.uid(), validee_le = now()
   where id = p_version;
  update public.terrain_postes p set modifie = false
    from public.terrain_epreuves e
   where p.epreuve_id = e.id and e.version_id = p_version;
end $$;

select 'terrain_sessions' as t, count(*) from public.terrain_sessions;
