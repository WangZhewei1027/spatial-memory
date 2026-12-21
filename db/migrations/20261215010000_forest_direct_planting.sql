-- A visitor may plant straight into the AR plane without creating a team site.
-- Only the resulting WGS84 tree location persists. Leaves inherit that location.
alter table forest_entry
  drop constraint forest_entry_check,
  add constraint forest_entry_location check (
    (kind = 'proposal' and status in ('pending','approved','rejected')
      and longitude is not null and latitude is not null)
    or (kind in ('tree','leaf') and status in ('visible','hidden')
      and (point_id is not null or kind = 'leaf'
        or (longitude is not null and longitude between -180 and 180
          and latitude is not null and latitude between -90 and 90
          and ar_east_m is null and ar_north_m is null)))
  );
