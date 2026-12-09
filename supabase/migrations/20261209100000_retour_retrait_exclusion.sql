-- « Ne plus exclure » (plan 4) : nouveau type de retour `retrait_exclusion`.
-- La contrainte d'origine est écrite en ligne dans 20261202100100_schema.sql : Postgres l'a nommée
-- retour_type_check. On la remplace par la même liste élargie, dans une seule instruction.
-- Sans effet sur la fonction en place, qui n'envoie jamais ce type.

alter table public.retour
  drop constraint retour_type_check,
  add constraint retour_type_check
    check (type in ('like','dislike','autre_chose','favori','retrait_favori','exclusion','retrait_exclusion'));
