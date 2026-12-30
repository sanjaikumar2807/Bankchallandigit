const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('USB scans show matching details on welcome and account screens only', async () => {
    const elements = {}, listeners = {}, requests = [];
    class Input {
        constructor(id) {
            Object.assign(this, {id, value: '', hidden: true, style: {}, dataset: {},
                classList: {add() {}, remove() {}}});
        }
        scrollIntoView() {}
    }
    const field = id => elements[id] ??= new Input(id);
    const app = {currentScreen: 'amount-screen'};
    const valid = 'IOB012345678901234';
    const env = {
        setChallanText(el, text) { el.textContent = text; },
        window: {challanApp: app, addEventListener() {}},
        document: {getElementById: field, querySelector: () => ({value: 'csrf'}),
            addEventListener(key, handler) { listeners[key] = handler; }},
        HTMLInputElement: Input, setTimeout, clearTimeout, clearInterval, URLSearchParams, AbortSignal,
        async fetch(url, options) {
            assert.equal(url, '/api/passbook/scan/');
            const code = options.body.get('code');
            requests.push(code);
            if (code !== valid) return {status: 404};
            return {ok: true, json: async () => ({
                account_number: code.slice(3), account_holder_name: 'Sample'
            })};
        }
    };
    vm.runInNewContext(fs.readFileSync('static/js/scanner.js', 'utf8'), env);
    const number = field('account-number'), name = field('account-holder-name');
    function type(text, suffix, target = number) {
        for (const key of [...text, ...(suffix ? [suffix] : [])]) {
            let blocked = false;
            listeners.keydown({key, target, preventDefault() { blocked = true; }, stopImmediatePropagation() {}});
            if (!blocked && key.length === 1 && !target.readOnly) target.value += key;
        }
    }
    type(valid, 'Enter');
    assert.equal(requests.length, 0);
    app.currentScreen = 'welcome-screen';
    number.value = '';
    type(valid, 'Enter');
    await new Promise(setImmediate);
    assert.equal(field('welcome-passbook-number').textContent, valid.slice(3));
    assert.equal(field('welcome-passbook-name').textContent, 'Sample');
    assert.equal(field('welcome-passbook').hidden, false);
    type('IOB012345678901235', 'Enter');
    await new Promise(setImmediate);
    assert.equal(field('welcome-passbook').hidden, true);
    assert.equal(field('welcome-passbook-name').textContent, '');
    listeners.paste({clipboardData: {getData: () => valid}, preventDefault() {}});
    await new Promise(setImmediate);
    assert.equal(field('welcome-passbook').hidden, false);
    env.stopScanner();
    requests.length = 0;
    app.currentScreen = 'account-screen';
    number.value = '';
    type('123456789012');
    assert.equal(number.value, '123456789012');
    type('Indira', null, name);
    assert.equal(name.value, 'Indira');
    type(valid, 'Enter', name);
    await new Promise(setImmediate);
    assert.equal(number.value, valid.slice(3));
    assert.equal(name.value, 'Sample');
    type('IOB012345678901235', 'Tab');
    await new Promise(setImmediate);
    assert.equal(name.value, '');
    assert.equal(number.value, '');
    type(valid + '0', 'Enter');
    assert.equal(requests.length, 2);
    type(valid.toLowerCase());
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(name.value, 'Sample');
    env.stopScanner();
    assert.equal(number.readOnly, false);
    assert.equal(name.value, '');
});
