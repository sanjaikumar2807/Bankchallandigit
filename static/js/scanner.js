let lookupVersion = 0;
let privacyTimer, lookupPending = false;
const passbookResult = document.getElementById('passbook-result');
const passbookFields = ['account-number', 'confirm-account-number', 'account-holder-name'];
const usbStatus = document.getElementById('usb-scan-status');
const usbHint = usbStatus?.dataset.i18n || usbStatus?.textContent;
const welcomeStatus = document.getElementById('welcome-usb-status');
const welcomeHint = welcomeStatus?.dataset.i18n || welcomeStatus?.textContent;
const welcomeResult = document.getElementById('welcome-passbook');
function activeUsbStatus() {
    if (document.hidden) return null;
    if (window.challanApp?.currentScreen === 'welcome-screen') return welcomeStatus;
    if (window.challanApp?.currentScreen === 'account-screen') return usbStatus;
    return null;
}
let usbBuffer = '', usbTimer, usbOrigin;

function scanMessage(element, text, error = false) {
    if (!element) return;
    element.dataset.error = String(error);
    setChallanText(element, text);
}

const cameraPanel = document.getElementById('scanner-section');
cameraPanel?.addEventListener?.('cancel', event => {
    event.preventDefault();
    stopScanner();
});
cameraPanel?.addEventListener?.('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
});

function setScannerStatus(message, error = true) {
    const status = document.getElementById('scanner-status');
    scanMessage(status, message, error);
}

function releaseScannerCamera(video) {
    video?.srcObject?.getTracks().forEach((track) => track.stop());
    if (video) video.srcObject = null;
}

let autoScanTimer;
let lastPassbook = '';
let retryAfter = 0;

async function startBarcodeScanner() {
    const section = document.getElementById('scanner-section');
    const video = document.getElementById('scanner-video');
    if (!section || !video || !section.hidden) return;

    stopScanner();
    section.hidden = false;
    section.showModal();
    if (!navigator.mediaDevices?.getUserMedia || !window.ZXingBrowser?.BrowserMultiFormatReader) {
        setScannerStatus('Camera scanning is unavailable. Enter the code in the lookup field below.');
        return;
    }

    const request = ++lookupVersion;
    setScannerStatus('Allow camera access to scan a code.', false);
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { width: { ideal: 1280 }, facingMode: { ideal: 'environment' } }
        });
        if (request !== lookupVersion) {
            stream.getTracks().forEach((track) => track.stop());
            return;
        }

        video.srcObject = stream;
        await video.play();
        if (request === lookupVersion) {
            setScannerStatus('Hold your account barcode steady. For a receipt, press Capture.', false);
            autoScanTimer = setInterval(() => {
                if (request === lookupVersion && section.open && !document.hidden) {
                    captureScan(true);
                }
            }, 350);
        }
    } catch (error) {
        if (request !== lookupVersion) return;

        releaseScannerCamera(video);
        setScannerStatus(error.name === 'NotAllowedError'
            ? 'Camera access was denied. Allow camera access or use the lookup field below.'
            : 'Could not open the camera. Use the lookup field below.');
    }
}

async function captureScan(automatic = false) {
    if (lookupPending) return;
    const video = document.getElementById('scanner-video');
    if (!video?.srcObject || !video.videoWidth || video.readyState < 2) {
        if (!automatic) setScannerStatus('Wait for the camera preview or use the lookup field below.');
        return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const reader = new window.ZXingBrowser.BrowserMultiFormatReader();
    let reference;
    for (const rotate of [false, true]) {
        if (rotate) {
            canvas.width = video.videoHeight;
            canvas.height = video.videoWidth;
        }
        const ctx = canvas.getContext('2d');
        if (rotate) {
            ctx.translate(canvas.width, 0);
            ctx.rotate(Math.PI / 2);
        }
        ctx.drawImage(video, 0, 0);
        try {
            reference = reader.decodeFromCanvas(canvas).getText().trim();
            break;
        } catch { /* Retry a sideways passbook. */ }
    }
    if (!reference) {
        if (!automatic) setScannerStatus('No readable code found. Hold it steady and press Capture again.');
        return;
    }
    if (fillScannedAccount(reference)) return;
    if (automatic && !/^IOB[0-9]{15}$/i.test(reference)) return;
    if (/^IOB/i.test(reference)) {
        if (!usbStatus) {
            setScannerStatus('Open the local website for passbook lookup.');
            return;
        }
        if (automatic && lastPassbook === reference && Date.now() < retryAfter) return;
        lastPassbook = reference;
        retryAfter = Date.now() + 5000;
        setScannerStatus('Reading passbook…', false);
        return lookupPassbook(reference.toUpperCase());
    }

    if (!/^[a-z0-9_-]{1,30}$/i.test(reference)) {
        setScannerStatus('Use a sample account barcode or a challan QR code.');
        return;
    }

    stopScanner();
    await window.challanApp.scanBarcode(reference);
}

function resetUsb() {
    clearTimeout(usbTimer);
    usbBuffer = '';
    usbOrigin = null;
}

function finishUsb() {
    const code = usbBuffer;
    resetUsb();
    if (!code.startsWith('IOB')) return;
    if (/^IOB[0-9]{15}$/.test(code)) return lookupPassbook(code);
    const status = activeUsbStatus();
    scanMessage(status, 'Barcode not recognised. Scan the full passbook barcode.', true);
}

// USB HID readers type a burst of keys, optionally followed by Enter or Tab.
function readUsb(event) {
    if (!activeUsbStatus() ||
        event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (event.key === 'Shift') return;
    const key = event.key.toUpperCase();
    if (!usbBuffer.startsWith('IOB')) {
        if (key !== 'IOB'[usbBuffer.length]) resetUsb();
        if (!usbBuffer && key !== 'I') return;
        if (!usbBuffer && event.target instanceof HTMLInputElement) {
            usbOrigin = {field: event.target, value: event.target.value};
        }
        usbBuffer += key;
        clearTimeout(usbTimer);
        if (usbBuffer !== 'IOB') {
            // Let ordinary typing through until the scanner prefix is complete.
            usbTimer = setTimeout(resetUsb, 150);
            return;
        }
        if (usbOrigin) usbOrigin.field.value = usbOrigin.value;
        stopScanner();
        usbBuffer = 'IOB';
        scanMessage(activeUsbStatus(), 'Reading passbook…');
    } else if (key.length === 1) {
        usbBuffer += key;
    } else if (key !== 'ENTER' && key !== 'TAB') {
        resetUsb();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    clearTimeout(usbTimer);
    if (key === 'ENTER' || key === 'TAB') return finishUsb();
    usbTimer = setTimeout(finishUsb, 200);
}

if (usbStatus) {
    document.addEventListener('keydown', readUsb, true);
    document.addEventListener('paste', event => {
        const status = activeUsbStatus();
        const code = event.clipboardData?.getData('text')?.trim().toUpperCase();
        if (!status || !/^IOB[0-9]{15}$/.test(code)) return;
        event.preventDefault();
        stopScanner();
        scanMessage(status, 'Reading passbook…');
        lookupPassbook(code);
    });
    document.addEventListener('input', event => {
        if (lookupPending && passbookFields.includes(event.target.id)) stopScanner();
    });
    window.addEventListener('blur', resetUsb);
}
function clearPassbook() {
    clearTimeout(privacyTimer);
    if (welcomeResult) {
        welcomeResult.hidden = true;
        document.getElementById('welcome-passbook-name').textContent = '';
        document.getElementById('welcome-passbook-number').textContent = '';
    }
    if (!passbookResult || passbookResult.hidden) return;
    passbookResult.hidden = true;
    document.getElementById('account-screen').classList.remove('passbook-visible');
    for (const id of passbookFields) {
        const field = document.getElementById(id);
        field.value = '';
        field.dataset.actualValue = '';
        field.readOnly = false;
    }
}

function showPassbook(data) {
    if (welcomeResult && window.challanApp.currentScreen === 'welcome-screen') {
        document.getElementById('welcome-passbook-name').textContent = data.account_holder_name;
        document.getElementById('welcome-passbook-number').textContent = data.account_number;
        welcomeResult.hidden = false;
        welcomeResult.scrollIntoView({block: 'nearest'});
        privacyTimer = setTimeout(stopScanner, 20000);
        return;
    }
    const screen = document.getElementById('account-screen');
    window.challanApp._lastFetchedAccount = null;
    document.getElementById('account-lookup-badge').style.display = 'none';
    for (const id of passbookFields) {
        const field = document.getElementById(id);
        field.readOnly = true;
        field.value = id === 'account-holder-name' ? data.account_holder_name : data.account_number;
        field.dataset.actualValue = field.value;
    }
    screen.classList.add('passbook-visible');
    passbookResult.hidden = false;
    document.getElementById('account-number').scrollIntoView({block: 'center'});
    privacyTimer = setTimeout(stopScanner, 20000);
}

function stopScanner() {
    clearInterval(autoScanTimer);
    lastPassbook = '';
    retryAfter = 0;
    releaseScannerCamera(document.getElementById('scanner-video'));
    const section = document.getElementById('scanner-section');
    if (section?.open) section.close();
    if (section) section.hidden = true;
    resetUsb();
    scanMessage(usbStatus, usbHint);
    scanMessage(welcomeStatus, welcomeHint);
    lookupVersion++;
    lookupPending = false;
    clearPassbook();
}

async function lookupPassbook(code) {
    const status = activeUsbStatus();
    if (!status) return;
    const request = lookupVersion;
    lookupPending = true;
    const report = message => {
        if (cameraPanel?.open) setScannerStatus(message);
        else scanMessage(status, message, true);
    };
    try {
        const response = await fetch('/api/passbook/scan/', {
            method: 'POST',
            headers: {'X-CSRFToken': document.querySelector('[name=csrfmiddlewaretoken]').value},
            body: new URLSearchParams({code}),
            signal: AbortSignal.timeout(6000)
        });
        if (request !== lookupVersion) return;
        if (response.status === 404) {
            report('Passbook not registered. Scan the registered passbook.');
            return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (request !== lookupVersion) return;
        stopScanner();
        showPassbook(data);
        scanMessage(status, 'Passbook matched');
    } catch {
        if (request === lookupVersion) report('Passbook lookup unavailable. Check the local server.');
    } finally {
        if (request === lookupVersion) lookupPending = false;
    }
}

function fillScannedAccount(reference) {
    const match = /^(?:IOB)?([0-9]{15})$/i.exec(reference);
    if (!match) return false;
    // Keep the private local passbook directory for non-demo passbooks.
    if (usbStatus && /^IOB/i.test(reference) && match[1] !== DEMO_ACCOUNT_NUMBER) return false;
    stopScanner();
    const input = document.getElementById('account-number');
    document.getElementById('confirm-account-number').value = '';
    document.getElementById('account-holder-name').value = '';
    window.challanApp._lastFetchedAccount = null;
    input.value = match[1];
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.scrollIntoView({ block: 'center' });
    return true;
}

async function manualBarcodeLookup() {
    const reference = document.getElementById('manual-barcode-input')?.value.trim();
    if (!reference) {
        window.challanApp.showNotification('Please enter a barcode or account number', 'warning');
        return;
    }
    if (fillScannedAccount(reference)) return;
    stopScanner();
    if (usbStatus && /^IOB/i.test(reference)) return lookupPassbook(reference.toUpperCase());
    await window.challanApp.scanBarcode(reference);
}

window.addEventListener('pagehide', stopScanner);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopScanner();
});
