ALTER TABLE survey_locations
  ADD COLUMN google_maps_url VARCHAR(2048) NULL AFTER country_code;
