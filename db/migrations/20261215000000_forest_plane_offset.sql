-- Horizontal distance from a tree's approved WGS84 site in local east/north meters.
-- Old trees and devices without a compass have no portable offset.
alter table forest_entry
  add column ar_east_m double precision,
  add column ar_north_m double precision,
  add constraint forest_tree_plane_offset check (
    (ar_east_m is null and ar_north_m is null)
    or (kind = 'tree' and ar_east_m is not null and ar_north_m is not null
      and ar_east_m * ar_east_m + ar_north_m * ar_north_m <= 10000)
  );
