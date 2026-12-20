-- SPC Opérations — §33 Note interne SPC sur une épreuve du planning terrain
--
-- Jusqu'ici `terrain_epreuves.infos` portait à la fois l'information CLIENT
-- (tiers-temps, secrétaire, noms des candidats TT…) et des notes internes que
-- le coordinateur y ajoutait au fil de l'eau (absence d'un surveillant,
-- remplacement, relais, heures comptées sur telle ligne…). Comme `infos` part
-- tel quel dans l'export « Planning client », ces notes internes risquaient
-- de fuiter chez le client.
--
-- `note_interne` isole ces notes : jamais lue par classeurPlanning (export
-- client), seulement par classeurPresence / classeurHeures (documents internes
-- SPC) et par l'écran de planning (badge « Interne – non exportée »).
--
-- Idempotent. À exécuter après §32. Aucune donnée existante modifiée : les
-- notes déjà présentes dans `infos` restent où elles sont (reclassement manuel
-- au cas par cas par le coordinateur, pas de migration automatique de texte).
--
-- RLS : déjà activée sur `terrain_epreuves` par §31 (policies par table, pas
-- par colonne) — aucune policy supplémentaire n'est nécessaire pour cette
-- nouvelle colonne.

alter table public.terrain_epreuves add column if not exists note_interne text;

comment on column public.terrain_epreuves.note_interne is
  'Note interne SPC (absence, remplacement, relais, heures comptées ailleurs…). Jamais exportée au client : à ne jamais copier dans la colonne infos.';
