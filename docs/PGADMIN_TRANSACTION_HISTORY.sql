SELECT
    t.created_at AT TIME ZONE 'Asia/Kolkata' AS time_ist,
    INITCAP(t.transaction_type) AS transaction_type,
    t.amount,
    a.account_holder_name,
    '•••• ' || RIGHT(a.account_number, 4) AS account,
    INITCAP(t.status) AS status,
    c.challan_number,
    t.transaction_id
FROM public.transactions AS t
JOIN public.accounts AS a ON a.id = t.account_id
JOIN public.challans AS c ON c.transaction_id = t.id
WHERE t.status = 'completed'
ORDER BY t.created_at DESC, t.transaction_id DESC
LIMIT 50;
