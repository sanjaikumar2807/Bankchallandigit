const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadChallanApp(scriptPath, { elements = {}, inputs = [], fetch } = {}) {
    const source = fs.readFileSync(scriptPath, 'utf8');
    const document = {
        addEventListener() {},
        getElementById(id) {
            return elements[id] || null;
        },
        querySelectorAll(selector) {
            return selector === '.screen input' ? inputs : [];
        }
    };
    const context = {
        console: { error() {} },
        document,
        fetch,
        localStorage: {
            getItem() { return null; },
            setItem() {}
        },
        setInterval() { return 1; },
        clearInterval() {},
        setTimeout(callback) { callback(); },
        window: { location: { origin: 'https://example.test' } }
    };
    context.window.window = context.window;
    context.window.document = document;
    vm.createContext(context);
    vm.runInContext(`${source}\nthis.TestChallanApp = ChallanApp;`, context);
    return context.TestChallanApp;
}

for (const relativeScriptPath of ['js/app.js', 'static/js/app.js']) {
    const scriptPath = path.join(projectRoot, relativeScriptPath);

    test(`${relativeScriptPath} keeps typed amount and transaction state in sync`, () => {
        let inputHandler;
        const amountInput = {
            value: '',
            addEventListener(eventName, handler) {
                if (eventName === 'input') inputHandler = handler;
            }
        };
        const amountDisplay = { textContent: '' };
        const confirmedAmount = { textContent: '' };
        const ChallanApp = loadChallanApp(scriptPath, {
            elements: {
                'amount-text-input': amountInput,
                'text-input': { classList: { contains: (className) => className === 'active' } },
                'amount-display': amountDisplay,
                'confirm-amount': confirmedAmount
            }
        });
        const app = Object.create(ChallanApp.prototype);
        app.transactionData = { amount: 0 };
        let activeScreen = 'amount-screen';
        app.showScreen = (screen) => { activeScreen = screen; };
        app.speakText = () => {};
        app.shakeElement = () => {};
        app.showNotification = () => {};

        app.setupAmountInput();
        assert.equal(typeof inputHandler, 'function');

        amountInput.value = '101.';
        inputHandler({ target: amountInput });
        assert.equal(amountInput.value, '101.');
        assert.equal(app.transactionData.amount, 101);

        amountInput.value = '101.20';
        inputHandler({ target: amountInput });
        assert.equal(amountInput.value, '101.20');
        assert.equal(app.transactionData.amount, 101.2);
        assert.equal(amountDisplay.textContent, '101.2');
        app.proceedToConfirmation();
        assert.equal(activeScreen, 'confirmation-screen');
        app.populateConfirmationDetails();
        assert.equal(confirmedAmount.textContent, '₹101.20');
        app.addDigit('5');
        assert.equal(app.transactionData.amount, 101.2);

        for (const invalidAmount of ['101.234', '101..20', '12x3', '-101.25', '']) {
            activeScreen = 'amount-screen';
            amountInput.value = invalidAmount;
            inputHandler({ target: amountInput });
            assert.equal(app.transactionData.amount, 0);
            app.proceedToConfirmation();
            assert.equal(activeScreen, 'amount-screen');
        }
    });

    test(`${relativeScriptPath} clears the prior receipt and confirmation on restart`, () => {
        const accountInput = { value: '123456789012', dataset: { actualValue: '123456789012' } };
        const confirmation = { type: 'checkbox', checked: true };
        const badge = { textContent: 'Account verified', style: { display: 'inline-flex' } };
        const ChallanApp = loadChallanApp(scriptPath, {
            elements: { 'account-number': accountInput, 'account-lookup-badge': badge },
            inputs: [accountInput, confirmation]
        });
        const app = Object.create(ChallanApp.prototype);
        app.transactionData = { amount: 123 };
        app.lastApiResponse = { success: true };
        app._lastFetchedAccount = accountInput.value;
        app.startSessionTimer = () => {};
        app.showScreen = () => {};

        app.restartSession();

        assert.equal(app.lastApiResponse, null);
        assert.equal(app._lastFetchedAccount, null);
        assert.equal(accountInput.value, '');
        assert.equal(accountInput.dataset.actualValue, undefined);
        assert.equal(confirmation.checked, false);
        assert.equal(badge.textContent, '');
        assert.equal(badge.style.display, 'none');
    });

    test(`${relativeScriptPath} never shows a receipt when challan creation cannot be verified`, async () => {
        const ChallanApp = loadChallanApp(scriptPath, {
            async fetch() { throw new Error('Connection interrupted'); }
        });
        const app = Object.create(ChallanApp.prototype);
        app.transactionData = { type: 'deposit', amount: 123 };
        app.currentScreen = 'confirmation-screen';
        app.lastApiResponse = null;
        app.showLoadingSpinner = () => {};
        app.hideLoadingSpinner = () => {};
        app.showScreen = (screen) => { app.currentScreen = screen; };
        app.speakText = () => {};
        let notification;
        app.showNotification = (message, type) => { notification = { message, type }; };

        await app.submitChallanToAPI();

        assert.equal(app.currentScreen, 'confirmation-screen');
        assert.equal(app.lastApiResponse, null);
        assert.equal(notification.type, 'error');
        assert.match(notification.message, /Could not verify challan creation/);
    });

    test(`${relativeScriptPath} uses the same-origin API and keeps the selected type after lookup`, () => {
        const app = Object.create(loadChallanApp(scriptPath).prototype);
        app.transactionData = { type: 'withdrawal', amount: 500 };
        app.fillAccountInputs = () => {};

        assert.equal(app.detectApiBaseUrl(), '/api');
        app.populateFromScanResult({
            source: 'challan',
            data: {
                account: { account_number: '900000000001', account_holder_name: 'Demo Savings' },
                transaction: { type: 'Deposit', amount: 100 }
            }
        });

        assert.equal(app.transactionData.accountNumber, '900000000001');
        assert.equal(app.transactionData.type, 'withdrawal');
        assert.equal(app.transactionData.amount, 500);
    });

    test(`${relativeScriptPath} shows the server receipt reference and prints only a saved receipt`, () => {
        const preview = { innerHTML: '' };
        const app = Object.create(loadChallanApp(scriptPath, {
            elements: { 'challan-document': preview }
        }).prototype);
        const response = {
            challan_number: 'CH-DEMO-001',
            account: { account_number: '900000000001', account_holder_name: 'Demo Savings' },
            transaction: { type: 'Deposit', amount: 500.25, transaction_id: 'TXN-DEMO-001' }
        };
        app.transactionData = {};
        app.generateChallanContentFromApi(response);
        assert.match(preview.innerHTML, /Challan No: CH-DEMO-001/);
        assert.match(preview.innerHTML, /Lookup reference: CH-DEMO-001/);
        assert.match(preview.innerHTML, /500\.25/);

        let printCount = 0;
        const context = { window: { challanApp: app, print() { printCount++; } } };
        const printerPath = path.join(path.dirname(scriptPath), 'printer.js');
        vm.runInNewContext(fs.readFileSync(printerPath, 'utf8'), context);
        app.currentScreen = 'challan-screen';
        context.printChallan();
        assert.equal(printCount, 0);

        app.lastApiResponse = { data: response };
        context.printChallan();
        assert.equal(printCount, 1);
    });

    test(`${relativeScriptPath} reopens a saved challan from the homepage without submitting anything`, async () => {
        const preview = { innerHTML: '' };
        const result = {
            success: true,
            source: 'challan',
            data: {
                challan_number: 'CH-DEMO-001',
                account: { account_number: '900000000001', account_holder_name: 'Demo Savings' },
                transaction: { type: 'Deposit', amount: 500, transaction_id: 'TXN-DEMO-001' }
            }
        };
        const app = Object.create(loadChallanApp(scriptPath, {
            elements: { 'challan-document': preview },
            async fetch(url, options) {
                assert.equal(url, '/api/challan/scan/CH-DEMO-001/');
                assert.equal(options.method ?? 'GET', 'GET');
                return { ok: true, json: async () => result };
            }
        }).prototype);
        app.API_BASE_URL = '/api';
        app.transactionData = {};
        app.currentScreen = 'welcome-screen';
        app.showLoadingSpinner = () => {};
        app.hideLoadingSpinner = () => {};
        app.showNotification = () => {};
        app.showScreen = (screen) => { app.currentScreen = screen; };

        await app.findSavedChallan('  CH-DEMO-001  ');

        assert.equal(app.currentScreen, 'challan-screen');
        assert.equal(app.lastApiResponse, result);
        assert.match(preview.innerHTML, /Challan No: CH-DEMO-001/);
        assert.match(preview.innerHTML, /500\.00/);
    });

    test(`${relativeScriptPath} requires the exact challan reference to display a saved receipt`, async () => {
        let requested = 0;
        let serverResponse;
        const app = Object.create(loadChallanApp(scriptPath, {
            async fetch() {
                requested++;
                return serverResponse;
            }
        }).prototype);
        app.currentScreen = 'welcome-screen';
        app.transactionData = {};
        app.showLoadingSpinner = () => {};
        app.hideLoadingSpinner = () => {};
        app.showSavedReceipt = () => { throw new Error('No receipt should be shown'); };
        let message;
        app.showNotification = (text) => { message = text; };

        await app.findSavedChallan('900000000001');
        assert.equal(requested, 0);
        assert.match(message, /number shown on your receipt/);

        serverResponse = { ok: false, status: 404 };
        await app.findSavedChallan('CH-DEMO-001');
        assert.match(message, /Saved challan not found/);

        serverResponse = { ok: true, json: async () => ({ success: true, source: 'account' }) };
        await app.findSavedChallan('CH-DEMO-001');
        assert.match(message, /Saved challan not found/);

        serverResponse = {
            ok: true,
            json: async () => ({ success: true, source: 'challan', data: { challan_number: 'CH-DEMO-002' } })
        };
        await app.findSavedChallan('CH-DEMO-001');
        assert.match(message, /Saved challan not found/);
        assert.equal(app.currentScreen, 'welcome-screen');
    });
}
