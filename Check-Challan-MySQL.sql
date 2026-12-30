USE bank_challan_mirror;
SELECT 'accounts' AS table_name, COUNT(*) AS total FROM accounts
UNION ALL SELECT 'transactions', COUNT(*) FROM transactions
UNION ALL SELECT 'challans', COUNT(*) FROM challans
UNION ALL SELECT 'sessions', COUNT(*) FROM sessions
UNION ALL SELECT 'system_logs', COUNT(*) FROM system_logs
UNION ALL SELECT 'printer_status', COUNT(*) FROM printer_status
UNION ALL SELECT 'configurations', COUNT(*) FROM configurations;
