(() => {
    const rows = document.getElementById('history-rows');
    const refresh = document.getElementById('history-refresh');
    const status = document.getElementById('history-sync-status');
    const description = document.getElementById('history-description');
    const i18n = window.challanI18n;
    const translate = (source, params) => i18n?.t(source, params) ?? source;

    if (i18n) {
        i18n.addTamil({
            'Transaction History | Bank Challan Machine': 'பரிவர்த்தனை வரலாறு | வங்கி சலான் இயந்திரம்',
            '← Back to website': '← இணையதளத்திற்குத் திரும்பு',
            'Latest {limit} saved demo challans. Time is shown in IST.': 'சமீபத்தில் சேமிக்கப்பட்ட {limit} மாதிரி சலான்கள். நேரம் இந்திய நேரப்படி (IST) காட்டப்படுகிறது.',
            'Refresh': 'புதுப்பி',
            'Refreshes automatically every 3 seconds.': 'ஒவ்வொரு 3 வினாடிக்கும் தானாகப் புதுப்பிக்கப்படும்.',
            'Saved transaction details': 'சேமிக்கப்பட்ட பரிவர்த்தனை விவரங்கள்',
            'Date and time': 'தேதியும் நேரமும்',
            'Type': 'வகை',
            'Amount': 'தொகை',
            'Demo account': 'மாதிரி கணக்கு',
            'Status': 'நிலை',
            'Challan No.': 'சலான் எண்',
            'Transaction ID': 'பரிவர்த்தனை அடையாள எண்',
            'Transfer': 'பணப் பரிமாற்றம்',
            'Completed': 'நிறைவடைந்தது',
            'Pending': 'நிலுவையில் உள்ளது',
            'Failed': 'தோல்வியடைந்தது',
            'Cancelled': 'ரத்து செய்யப்பட்டது',
            'A challan appears here after the transaction is saved. Rejected withdrawals do not create challans.': 'பரிவர்த்தனை சேமிக்கப்பட்டதும் அதன் சலான் இங்கே தோன்றும். நிராகரிக்கப்பட்ட பணம் எடுத்தல் கோரிக்கைகளுக்கு சலான் உருவாகாது.',
            'No saved challans yet. Generate a demo challan to see it here.': 'சேமிக்கப்பட்ட சலான்கள் இன்னும் இல்லை. இங்கே பார்க்க மாதிரி சலான் ஒன்றை உருவாக்கவும்.',
            'Could not refresh. Last loaded records are still shown.': 'புதுப்பிக்க முடியவில்லை. கடைசியாக ஏற்றப்பட்ட பதிவுகள் காட்டப்படுகின்றன.'
        });
        i18n.setLanguage(i18n.language);
        description.textContent = translate('Latest {limit} saved demo challans. Time is shown in IST.', {
            limit: description.dataset.limit
        });
    }

    const defaultStatus = translate('Refreshes automatically every 3 seconds.');
    const dateFormatter = i18n && i18n.language !== 'en' ? new Intl.DateTimeFormat(i18n.language + '-IN', {
        timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }) : null;
    let previousRows = null;
    let loading = false;

    function localizeDates() {
        if (!dateFormatter) return;
        for (const time of rows.querySelectorAll('time[datetime]')) {
            time.textContent = dateFormatter.format(new Date(time.dateTime));
        }
    }

    localizeDates();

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
                i18n?.apply(rows);
                localizeDates();
            }
            if (status.textContent !== defaultStatus) status.textContent = defaultStatus;
        } catch {
            const message = translate('Could not refresh. Last loaded records are still shown.');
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
