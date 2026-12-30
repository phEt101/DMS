-- Store the single active LINE identity directly on the DMS user.
SET @line_account_column_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'users'
     AND column_name = 'line_account_id'
);
SET @add_line_account_column_sql = IF(
  @line_account_column_exists > 0,
  'SELECT 1',
  'ALTER TABLE users ADD COLUMN line_account_id VARCHAR(64) NULL AFTER avatar_path'
);
PREPARE add_line_account_column FROM @add_line_account_column_sql;
EXECUTE add_line_account_column;
DEALLOCATE PREPARE add_line_account_column;

SET @line_account_index_exists = (
  SELECT COUNT(*)
    FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'users'
     AND index_name = 'users_line_account_id_unique'
);
SET @add_line_account_index_sql = IF(
  @line_account_index_exists > 0,
  'SELECT 1',
  'ALTER TABLE users ADD UNIQUE KEY users_line_account_id_unique (line_account_id)'
);
PREPARE add_line_account_index FROM @add_line_account_index_sql;
EXECUTE add_line_account_index;
DEALLOCATE PREPARE add_line_account_index;
