let cameraRequest = 0;

function setScannerStatus(message) {
    const status = document.getElementById('scanner-status');
    if (status) setChallanText(status, message);
}

function releaseScannerCamera(video) {
    video?.srcObject?.getTracks().forEach((track) => track.stop());
    if (video) video.srcObject = null;
}

async function startBarcodeScanner() {
    const section = document.getElementById('scanner-section');
    const video = document.getElementById('scanner-video');
    if (!section || !video || !section.hidden) return;

    section.hidden = false;
    if (!navigator.mediaDevices?.getUserMedia || !window.ZXingBrowser?.BrowserMultiFormatReader) {
        setScannerStatus('Camera scanning is unavailable. Enter the code in the lookup field below.');
        return;
    }

    const request = ++cameraRequest;
    setScannerStatus('Allow camera access to scan a code.');
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: 'environment' } }
        });
        if (request !== cameraRequest) {
            stream.getTracks().forEach((track) => track.stop());
            return;
        }

        video.srcObject = stream;
        await video.play();
        if (request === cameraRequest) {
            setScannerStatus('Hold the QR code or barcode inside the frame and press Capture.');
        }
    } catch (error) {
        if (request !== cameraRequest) return;

        releaseScannerCamera(video);
        setScannerStatus(error.name === 'NotAllowedError'
            ? 'Camera access was denied. Allow camera access or use the lookup field below.'
            : 'Could not open the camera. Use the lookup field below.');
    }
}

function stopScanner() {
    cameraRequest++;
    releaseScannerCamera(document.getElementById('scanner-video'));
    const section = document.getElementById('scanner-section');
    if (section) section.hidden = true;
}

async function captureScan() {
    const video = document.getElementById('scanner-video');
    if (!video?.srcObject || !video.videoWidth || video.readyState < 2) {
        setScannerStatus('Wait for the camera preview or use the lookup field below.');
        return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    let reference;
    try {
        const reader = new window.ZXingBrowser.BrowserMultiFormatReader();
        reference = reader.decodeFromCanvas(canvas).getText().trim();
    } catch {
        setScannerStatus('No readable code found. Hold it steady and press Capture again.');
        return;
    }

    if (!/^[a-z0-9_-]{1,30}$/i.test(reference)) {
        setScannerStatus('Use a sample account barcode or a challan QR code.');
        return;
    }

    stopScanner();
    await window.challanApp.scanBarcode(reference);
}

async function manualBarcodeLookup() {
    const reference = document.getElementById('manual-barcode-input')?.value.trim();
    if (!reference) {
        window.challanApp.showNotification('Please enter a barcode or account number', 'warning');
        return;
    }
    stopScanner();
    await window.challanApp.scanBarcode(reference);
}

window.addEventListener('pagehide', stopScanner);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopScanner();
});
