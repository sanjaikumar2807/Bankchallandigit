(() => {
    const rows = document.getElementById('history-rows');
    const refresh = document.getElementById('history-refresh');
    const status = document.getElementById('history-sync-status');
    const defaultStatus = 'Refreshes automatically every 3 seconds.';
    let previousRows = null;
    let loading = false;

    async function refreshHistory() {
        if (loading) return;
        loading = true;
        try {
            const response = await fetch(rows.dataset.source, { cache: 'no-store', redirect: 'error' });
            if (!response.ok) throw new Error('History unavailable');
            const updatedRows = await response.text();
            if (updatedRows !== previousRows) {
                rows.innerHTML = updatedRows;
                previousRows = updatedRows;
            }
            if (status.textContent !== defaultStatus) status.textContent = defaultStatus;
        } catch {
            const message = 'Could not refresh. Last loaded records are still shown.';
            if (status.textContent !== message) status.textContent = message;
        } finally {
            loading = false;
        }
    }

    refresh.addEventListener('click', (event) => {
        event.preventDefault();
        refreshHistory();
    });
    window.setInterval(refreshHistory, 3000);
})();
