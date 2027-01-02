// Bank Challan Machine - Main Application JavaScript

const DEMO_ACCOUNT_NUMBER = '026001000034228';
const DEMO_ACCOUNT_NAME = 'MR.CHANDRU A E';
const WELCOME_MESSAGE = 'Welcome to Bank Challan Service. Please select a transaction type to begin.';
const MAX_TRANSACTION_AMOUNT = 1000000000;
const TRANSACTION_LABELS = { deposit: 'Deposit', withdrawal: 'Withdrawal', transfer: 'Transfer' };
const ACCOUNT_TYPE_LABELS = {
    savings: 'Savings', current: 'Current', fixed_deposit: 'Fixed Deposit', recurring_deposit: 'Recurring Deposit'
};

function translateChallanText(source, parameters) {
    if (window.challanI18n?.t) return window.challanI18n.t(source, parameters);
    if (!parameters) return source;
    return String(source).replace(/\{(\w+)\}/g, (_, key) => parameters[key] ?? `{${key}}`);
}

function setChallanText(element, source, parameters) {
    element.dataset.i18n = source;
    if (parameters) element.dataset.i18nParams = JSON.stringify(parameters);
    else delete element.dataset.i18nParams;
    element.textContent = translateChallanText(source, parameters);
}

function escapeChallanText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

class ChallanApp {
    constructor() {
        this.currentScreen = 'welcome-screen';
        this.transactionData = {
            type: null,
            accountNumber: '',
            accountHolderName: '',
            amount: 0,
            cashDetails: null,
            timestamp: null
        };
        this.sessionTimer = 300; // 5 minutes in seconds
        this.sessionInterval = null;
        this.voiceEnabled = true;
        this.currentLanguage = 'en';
        this.isLoading = false;
        this._voiceTarget = 'amount';
        this._textSpeechTimer = null;
        this._cashSpeechTimer = null;
        this._lastAnnouncedTextAmount = null;
        this._lastAnnouncedCashKey = null;
        
        // API Configuration — auto-detect Django backend
        this.API_BASE_URL = this.detectApiBaseUrl();
        
        // Store last API response for printing
        this.lastApiResponse = null;
        
        this.initializeApp();
    }
    
    detectApiBaseUrl() {
        // Only the standalone page needs to point to a separate Django server.
        return document.body?.dataset.apiBaseUrl || '/api';
    }

    get locale() {
        return this.currentLanguage + '-IN';
    }
    
    initializeApp() {
        console.log('Initializing Bank Challan Machine...');
        
        // Start session timer
        this.startSessionTimer();
        
        // Update datetime
        this.updateDateTime();
        setInterval(() => this.updateDateTime(), 1000);
        
        // Initialize voice system
        this.initializeVoice();
        
        // Setup event listeners
        this.setupEventListeners();
        
        // Check for camera support
        this.checkCameraSupport();
        
        // Load saved preferences
        this.loadUserPreferences();
        this.speakWelcome();
        
        console.log('Bank Challan Machine initialized successfully');
    }
    
    setupEventListeners() {
        // Prevent context menu
        document.addEventListener('contextmenu', (e) => e.preventDefault());
        
        // Prevent zoom on double tap
        document.addEventListener('touchstart', (e) => {
            if (e.touches.length > 1) {
                e.preventDefault();
            }
        });
        
        // Handle keyboard navigation
        document.addEventListener('keydown', (e) => {
            this.handleKeyPress(e);
        });
        
        // Handle visibility change
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.pauseSession();
            } else {
                this.resumeSession();
            }
        });
        
        // Handle input validation
        this.setupInputValidation();
        
        // Handle amount input
        this.setupAmountInput();
        document.querySelectorAll('[data-input-method]').forEach(button => {
            button.addEventListener('click', () => this.setInputMethod(button.dataset.inputMethod));
        });

        document.getElementById('welcome-voice-button')?.addEventListener('click', () => this.speakWelcome());

        const savedChallanLookup = document.getElementById('saved-challan-lookup');
        if (savedChallanLookup) {
            savedChallanLookup.addEventListener('submit', (event) => {
                event.preventDefault();
                const reference = document.getElementById('saved-challan-reference').value;
                this.findSavedChallan(reference);
            });
        }
    }
    
    handleKeyPress(event) {
        // Global keyboard shortcuts
        switch(event.key) {
            case 'Escape':
                this.goBack();
                break;
            case 'F1':
                event.preventDefault();
                this.showHelp();
                break;
            case 'F5':
                event.preventDefault();
                this.restartSession();
                break;
        }
    }
    
    setupInputValidation() {
        // Account number validation
        const accountInput = document.getElementById('account-number');
        const confirmAccountInput = document.getElementById('confirm-account-number');
        
        if (accountInput) {
            accountInput.addEventListener('input', (e) => {
                // Only allow numbers
                const rawVal = e.target.value.replace(/[^0-9]/g, '');
                e.target.value = rawVal;
                e.target.dataset.actualValue = rawVal;
                
                const badge = document.getElementById('account-lookup-badge');
                if (this._lastFetchedAccount && this._lastFetchedAccount !== rawVal) {
                    confirmAccountInput.value = '';
                    nameInput.value = '';
                    this.transactionData.accountNumber = '';
                    this.transactionData.accountHolderName = '';
                    this._lastFetchedAccount = null;
                }
                if (badge) badge.style.display = 'none';
                if (rawVal === DEMO_ACCOUNT_NUMBER ||
                    (rawVal.length === 12 && !DEMO_ACCOUNT_NUMBER.startsWith(rawVal))) {
                    this.fetchCustomerByAccountNumber(rawVal);
                }
            });

            accountInput.addEventListener('blur', (e) => {
                const rawVal = (e.target.dataset.actualValue || e.target.value).replace(/[^0-9]/g, '');
                if (rawVal.length === 12) {
                    this.fetchCustomerByAccountNumber(rawVal);
                }
            });

        }

        if (confirmAccountInput) {
            confirmAccountInput.addEventListener('input', (e) => {
                e.target.value = e.target.value.replace(/[^0-9]/g, '');
            });
        }
        
        // Account holder name validation
        const nameInput = document.getElementById('account-holder-name');
        if (nameInput) {
            nameInput.addEventListener('input', (e) => {
                // Only allow letters and spaces
                e.target.value = e.target.value.replace(/[^a-zA-Z\s]/g, '');
                
                // Capitalize first letter of each word
                const words = e.target.value.split(' ');
                const capitalized = words.map(word => 
                    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
                ).join(' ');
                e.target.value = capitalized;
            });
        }
    }
    
    setupAmountInput() {
        const amountTextInput = document.getElementById('amount-text-input');
        if (amountTextInput) {
            amountTextInput.addEventListener('input', (e) => {
                this.handleTextAmountChange(e.target.value);
            });
            amountTextInput.addEventListener('blur', () => {
                this.flushTextAmountSpeech();
            });
            amountTextInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    this.flushTextAmountSpeech();
                }
            });
        }
        this.setupCashDetailsInput();
    }

    cancelAmountSpeechTimers() {
        if (this._keypadSpeechTimer) {
            clearTimeout(this._keypadSpeechTimer);
            this._keypadSpeechTimer = null;
        }
        if (this._textSpeechTimer) {
            clearTimeout(this._textSpeechTimer);
            this._textSpeechTimer = null;
        }
        if (this._cashSpeechTimer) {
            clearTimeout(this._cashSpeechTimer);
            this._cashSpeechTimer = null;
        }
    }

    scheduleKeypadAmountSpeech(amount) {
        if (this._keypadSpeechTimer) {
            clearTimeout(this._keypadSpeechTimer);
            this._keypadSpeechTimer = null;
        }
        if (!this.voiceEnabled || !(amount > 0)) return;
        this._keypadSpeechTimer = setTimeout(() => {
            this._keypadSpeechTimer = null;
            this.announceKeypadAmount(amount);
        }, 700);
    }

    announceKeypadAmount(amount, { force = false } = {}) {
        if (!this.voiceEnabled || !(amount > 0)) return;
        if (!force && this._lastAnnouncedKeypadAmount === amount) return;
        this._lastAnnouncedKeypadAmount = amount;
        this.speakText('Amount entered: {amount} rupees', {
            amount: this.formatNumberForSpeech(amount)
        });
    }

    hearEnteredAmount() {
        this.cancelAmountSpeechTimers();
        const amount = Number(this.transactionData.amount || 0);
        if (amount > 0) {
            this.announceKeypadAmount(amount, { force: true });
        } else {
            this.showNotification('Please enter a valid amount', 'warning');
            this.speakText('Please enter a valid amount');
        }
    }

    scheduleTextAmountSpeech(amount) {
        if (this._textSpeechTimer) {
            clearTimeout(this._textSpeechTimer);
            this._textSpeechTimer = null;
        }
        if (!this.voiceEnabled || !(amount > 0)) return;
        this._textSpeechTimer = setTimeout(() => {
            this._textSpeechTimer = null;
            this.announceTextAmount(amount);
        }, 700);
    }

    flushTextAmountSpeech() {
        if (this._textSpeechTimer) {
            clearTimeout(this._textSpeechTimer);
            this._textSpeechTimer = null;
        }
        const textSection = document.getElementById('text-input');
        if (textSection?.classList.contains('active') && this.transactionData.amount > 0) {
            this.announceTextAmount(this.transactionData.amount);
        }
    }

    announceTextAmount(amount) {
        if (!this.voiceEnabled || !(amount > 0)) return;
        if (this._lastAnnouncedTextAmount === amount) return;
        this._lastAnnouncedTextAmount = amount;
        this.speakText('Amount entered: {amount} rupees', {
            amount: this.formatNumberForSpeech(amount)
        });
    }

    handleTextAmountChange(rawValue) {
        const value = (rawValue || '').trim();
        this.transactionData.cashDetails = null;

        if (!value) {
            if (this._textSpeechTimer) {
                clearTimeout(this._textSpeechTimer);
                this._textSpeechTimer = null;
            }
            this._lastAnnouncedTextAmount = null;
            this.transactionData.amount = 0;
            this.updateAmountDisplay(this.transactionData.amount, false);
            this.setTextAmountHint('default', 'Type amount in words (e.g. "five hundred") or numbers (e.g. 500)');
            return;
        }

        const parsed = this.extractAmountFromText(value, { strict: true });
        if (parsed === null) {
            if (this._textSpeechTimer) {
                clearTimeout(this._textSpeechTimer);
                this._textSpeechTimer = null;
            }
            this._lastAnnouncedTextAmount = null;
            this.transactionData.amount = 0;
            this.updateAmountDisplay(this.transactionData.amount, false);
            this.setTextAmountHint('error', 'Enter valid amount in words (e.g. "five hundred") or numbers (e.g. 500)');
            return;
        }

        const rounded = Number(parsed.toFixed(2));
        if (!(rounded > 0 && rounded <= MAX_TRANSACTION_AMOUNT)) {
            if (this._textSpeechTimer) {
                clearTimeout(this._textSpeechTimer);
                this._textSpeechTimer = null;
            }
            this._lastAnnouncedTextAmount = null;
            this.transactionData.amount = 0;
            this.updateAmountDisplay(this.transactionData.amount, false);
            this.setTextAmountHint('error', 'Enter ₹0.01 to ₹1,00,00,00,000 with up to two decimal places.');
            return;
        }

        this.transactionData.amount = rounded;
        this.updateAmountDisplay(this.transactionData.amount, false);
        const formatted = rounded.toLocaleString('en-IN', {
            minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
            maximumFractionDigits: 2
        });
        this.setTextAmountHint('valid', 'Amount: ₹{amount}', { amount: formatted });
        this.scheduleTextAmountSpeech(rounded);
    }

    setTextAmountHint(state, message, parameters) {
        const hint = document.getElementById('amount-text-hint');
        if (!hint) return;
        hint.className = 'text-amount-hint' + (state === 'valid' || state === 'error' ? ` ${state}` : '');
        setChallanText(hint, message, parameters);
    }

    setupCashDetailsInput() {
        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        const recalc = event => {
            const input = event.target;
            if (input.value !== '') {
                input.value = String(Math.min(Number(input.max), Math.max(0, Math.trunc(input.valueAsNumber))));
            }
            this.recalculateCashDetails();
        };

        denominations.forEach((denom) => {
            const input = document.getElementById(`denom-${denom}`);
            if (input) {
                input.addEventListener('input', recalc);
            }
        });

        const coinsRsInput = document.getElementById('coins-rs-input');
        const coinsPaiseInput = document.getElementById('coins-paise-input');
        if (coinsRsInput) coinsRsInput.addEventListener('input', recalc);
        if (coinsPaiseInput) coinsPaiseInput.addEventListener('input', recalc);
    }

    recalculateCashDetails({ announce = true } = {}) {
        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        const notes = {};
        let totalCount = 0;
        let notesRs = 0;

        denominations.forEach((denom) => {
            const input = document.getElementById(`denom-${denom}`);
            const rsCell = document.getElementById(`denom-rs-${denom}`);
            let count = parseInt(input?.value, 10);
            if (!Number.isFinite(count) || count < 0) count = 0;
            if (input && input.value !== '' && Number(input.value) !== count) {
                input.value = count;
            }
            const rowRs = denom * count;
            notes[String(denom)] = count;
            totalCount += count;
            notesRs += rowRs;
            if (rsCell) rsCell.textContent = rowRs.toLocaleString('en-IN');
            const row = input?.closest('tr');
            if (row) row.classList.toggle('has-notes', count > 0);
        });

        const coinsRsInput = document.getElementById('coins-rs-input');
        const coinsPaiseInput = document.getElementById('coins-paise-input');
        let coinsRs = parseInt(coinsRsInput?.value, 10);
        if (!Number.isFinite(coinsRs) || coinsRs < 0) coinsRs = 0;
        let coinsPaise = parseInt(coinsPaiseInput?.value, 10);
        if (!Number.isFinite(coinsPaise) || coinsPaise < 0) coinsPaise = 0;
        if (coinsPaise > 99) {
            coinsPaise = 99;
            if (coinsPaiseInput) coinsPaiseInput.value = '99';
        }
        const coinsRow = coinsRsInput?.closest('tr');
        if (coinsRow) coinsRow.classList.toggle('has-notes', coinsRs > 0 || coinsPaise > 0);

        const totalPaise = (notesRs * 100) + (coinsRs * 100) + coinsPaise;
        const totalRs = Math.floor(totalPaise / 100);
        const remPaise = totalPaise % 100;

        const notesValue = document.getElementById('cash-notes-value');
        const coinsValue = document.getElementById('cash-coins-value');
        if (notesValue) notesValue.textContent = notesRs.toLocaleString('en-IN');
        if (coinsValue) coinsValue.textContent = (coinsRs + coinsPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });
        const totalCountCell = document.getElementById('cash-total-count');
        const totalRsCell = document.getElementById('cash-total-rs');
        const totalPaiseCell = document.getElementById('cash-total-paise');
        if (totalCountCell) totalCountCell.textContent = totalCount.toLocaleString('en-IN');
        if (totalRsCell) totalRsCell.textContent = totalRs.toLocaleString('en-IN');
        if (totalPaiseCell) totalPaiseCell.textContent = String(remPaise).padStart(2, '0');

        const totalAmount = Number((totalPaise / 100).toFixed(2));
        this.transactionData.amount = totalAmount;
        this.transactionData.cashDetails = totalPaise > 0
            ? { ...notes, coins_rs: coinsRs, coins_paise: coinsPaise }
            : null;
        this.updateAmountDisplay(totalAmount, false);

        if (totalPaise <= 0) {
            if (this._cashSpeechTimer) {
                clearTimeout(this._cashSpeechTimer);
                this._cashSpeechTimer = null;
            }
            this._lastAnnouncedCashKey = null;
            return;
        }

        if (announce && this.voiceEnabled) {
            this.scheduleCashDetailsSpeech(this.transactionData.cashDetails, totalAmount);
        }
    }

    scheduleCashDetailsSpeech(cashDetails, totalAmount) {
        if (this._cashSpeechTimer) {
            clearTimeout(this._cashSpeechTimer);
            this._cashSpeechTimer = null;
        }
        if (!this.voiceEnabled || !cashDetails || !(totalAmount > 0)) return;
        this._cashSpeechTimer = setTimeout(() => {
            this._cashSpeechTimer = null;
            const key = JSON.stringify(cashDetails);
            if (this._lastAnnouncedCashKey === key) return;
            this._lastAnnouncedCashKey = key;
            this.speakCashDetailsSummary(cashDetails, totalAmount);
        }, 500);
    }

    buildCashDetailsSpeechText(cashDetails, totalAmount) {
        if (!cashDetails) return '';
        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        const parts = [];

        denominations.forEach((denom) => {
            const count = Number(cashDetails[String(denom)] || 0);
            if (count > 0) {
                const template = count === 1
                    ? '{count} note of {denom} rupees'
                    : '{count} notes of {denom} rupees';
                parts.push(translateChallanText(template, { count, denom }));
            }
        });

        const coinsRs = Number(cashDetails.coins_rs || 0);
        const coinsPaise = Number(cashDetails.coins_paise || 0);
        if (coinsRs > 0 && coinsPaise > 0) {
            parts.push(translateChallanText('{rs} rupees {paise} paise in coins', { rs: coinsRs, paise: coinsPaise }));
        } else if (coinsRs > 0) {
            parts.push(translateChallanText('{rs} rupees in coins', { rs: coinsRs }));
        } else if (coinsPaise > 0) {
            parts.push(translateChallanText('{paise} paise in coins', { paise: coinsPaise }));
        }

        if (parts.length === 0) return '';

        const joinerAnd = translateChallanText('and');
        let breakdown = parts[0];
        if (parts.length === 2) {
            breakdown = `${parts[0]} ${joinerAnd} ${parts[1]}`;
        } else if (parts.length > 2) {
            breakdown = `${parts.slice(0, -1).join(', ')} ${joinerAnd} ${parts[parts.length - 1]}`;
        }

        const totalSpoken = this.formatNumberForSpeech(totalAmount);
        return `${breakdown}, ${translateChallanText('total {amount} rupees', { amount: totalSpoken })}`;
    }

    speakCashDetailsSummary(cashDetails, totalAmount) {
        if (!this.voiceEnabled || !cashDetails || !(totalAmount > 0)) return;
        const summary = this.buildCashDetailsSpeechText(cashDetails, totalAmount);
        if (summary) {
            this.speakText(summary);
        }
    }

    adjustCashCount(inputId, delta) {
        const input = document.getElementById(inputId);
        if (!input) return;

        const current = parseInt(input.value, 10);
        const base = Number.isFinite(current) && current >= 0 ? current : 0;
        const next = Math.min(Number(input.max), Math.max(0, base + delta));

        if (delta > 0) {
            const unitValue = inputId.startsWith('denom-')
                ? parseInt(inputId.replace('denom-', ''), 10)
                : 1;
            if (this.transactionData.amount + (unitValue * delta) > MAX_TRANSACTION_AMOUNT) {
                this.showNotification('Maximum amount exceeded', 'warning');
                return;
            }
        }

        input.value = next === 0 ? '' : String(next);
        this.recalculateCashDetails();
    }

    clearCashDetails(resetAmount = true) {
        if (this._cashSpeechTimer) {
            clearTimeout(this._cashSpeechTimer);
            this._cashSpeechTimer = null;
        }
        this._lastAnnouncedCashKey = null;

        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        denominations.forEach((denom) => {
            const input = document.getElementById(`denom-${denom}`);
            const rsCell = document.getElementById(`denom-rs-${denom}`);
            if (input) input.value = '';
            if (rsCell) rsCell.textContent = '0';
            const row = input?.closest('tr');
            if (row) row.classList.remove('has-notes');
        });
        const coinsRsInput = document.getElementById('coins-rs-input');
        const coinsPaiseInput = document.getElementById('coins-paise-input');
        if (coinsRsInput) {
            coinsRsInput.value = '';
            coinsRsInput.closest('tr')?.classList.remove('has-notes');
        }
        if (coinsPaiseInput) coinsPaiseInput.value = '';

        const totalCountCell = document.getElementById('cash-total-count');
        const totalRsCell = document.getElementById('cash-total-rs');
        const totalPaiseCell = document.getElementById('cash-total-paise');
        const notesValue = document.getElementById('cash-notes-value');
        const coinsValue = document.getElementById('cash-coins-value');
        if (notesValue) notesValue.textContent = '0';
        if (coinsValue) coinsValue.textContent = '0.00';
        if (totalCountCell) totalCountCell.textContent = '0';
        if (totalRsCell) totalRsCell.textContent = '0';
        if (totalPaiseCell) totalPaiseCell.textContent = '00';

        this.transactionData.cashDetails = null;
        if (resetAmount) {
            this.transactionData.amount = 0;
            this.updateAmountDisplay(0, false);
        }
    }
    
    updateDateTime() {
        const datetimeElement = document.getElementById('datetime');
        if (datetimeElement) {
            const now = new Date();
            const options = {
                weekday: 'short',
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            };
            datetimeElement.textContent = now.toLocaleString(this.locale, options);
        }
    }
    
    startSessionTimer() {
        this.sessionInterval = setInterval(() => {
            this.sessionTimer--;
            this.updateSessionDisplay();
            
            if (this.sessionTimer <= 0) {
                this.sessionTimeout();
            } else if (this.sessionTimer <= 30) {
                this.showSessionWarning();
            }
        }, 1000);
    }
    
    updateSessionDisplay() {
        const sessionElement = document.getElementById('session-timer');
        if (sessionElement) {
            const minutes = Math.floor(this.sessionTimer / 60);
            const seconds = this.sessionTimer % 60;
            const time = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
            setChallanText(sessionElement, 'Session: {time}', { time });
        }
    }
    
    pauseSession() {
        if (this.sessionInterval) {
            clearInterval(this.sessionInterval);
            this.sessionInterval = null;
        }
    }
    
    resumeSession() {
        if (!this.sessionInterval && this.sessionTimer > 0) {
            this.startSessionTimer();
        }
    }
    
    showSessionWarning() {
        // Show warning when less than 30 seconds remaining
        if (this.sessionTimer === 30 || this.sessionTimer === 10) {
            const parameters = { seconds: this.sessionTimer };
            this.showNotification('Session expiring in {seconds} seconds', 'warning', parameters);
            if (this.voiceEnabled) {
                this.speakText('Session expiring in {seconds} seconds', parameters);
            }
        }
    }
    
    sessionTimeout() {
        this.showNotification('Session expired. Starting new session...', 'info');
        this.restartSession();
    }
    
    restartSession() {
        // Reset session
        this.sessionTimer = 300;
        this.lastApiResponse = null;
        this._lastFetchedAccount = null;
        this.transactionData = {
            type: null,
            accountNumber: '',
            accountHolderName: '',
            amount: 0,
            cashDetails: null,
            timestamp: null
        };
        
        // Clear all inputs
        this.clearAllInputs();
        
        // Go to welcome screen
        this.showScreen('welcome-screen');
        
        // Restart timer
        if (this.sessionInterval) {
            clearInterval(this.sessionInterval);
        }
        this.startSessionTimer();
    }
    
    clearAllInputs() {
        // Clear transaction inputs and keep saved accessibility preferences.
        document.querySelectorAll('.screen input').forEach(input => {
            if (input.type === 'checkbox') {
                input.checked = false;
            } else {
                input.value = '';
            }
        });
        const accountInput = document.getElementById('account-number');
        if (accountInput) delete accountInput.dataset.actualValue;

        const lookupBadge = document.getElementById('account-lookup-badge');
        if (lookupBadge) {
            lookupBadge.textContent = '';
            lookupBadge.className = 'account-lookup-badge';
            lookupBadge.style.display = 'none';
        }
        
        // Reset amount display
        this.clearCashDetails(false);
        this.updateAmountDisplay(0);
    }
    
    // Screen Management
    showScreen(screenId) {
        if (this.currentScreen === 'amount-screen' && screenId !== this.currentScreen) {
            this.cancelAmountSpeechTimers();
            window.voiceSystem?.stopSpeaking();
        }
        if (screenId !== 'account-screen' || this.currentScreen === 'welcome-screen') window.stopScanner?.();

        // Hide all screens
        const screens = document.querySelectorAll('.screen');
        screens.forEach(screen => {
            screen.classList.remove('active');
        });
        
        // Show target screen
        const targetScreen = document.getElementById(screenId);
        if (targetScreen) {
            targetScreen.classList.add('active');
            this.currentScreen = screenId;
            window.scrollTo(0, 0);
            
            // Screen-specific initialization
            this.initializeScreen(screenId);
        }
    }
    
    initializeScreen(screenId) {
        switch(screenId) {
            case 'welcome-screen':
                this.speakWelcome();
                break;
            case 'account-screen':
                document.getElementById('account-number').focus();
                break;
            case 'amount-screen':
                this.resetAmountInput();
                break;
            case 'confirmation-screen':
                this.populateConfirmationDetails();
                break;
        }
    }
    
    // Transaction Flow
    updateAvailableInputMethods(type = this.transactionData.type) {
        const isDeposit = type === 'deposit';
        const screen = document.getElementById('amount-screen');
        screen?.classList?.toggle('deposit-mode', isDeposit);
        const title = screen?.querySelector?.('.screen-title');
        if (title) setChallanText(title, isDeposit ? 'Cash Details' : 'Enter Amount');
        const keypadBtn = document.getElementById('keypad-method-btn');
        const voiceBtn = document.getElementById('voice-method-btn');
        const textBtn = document.getElementById('text-method-btn');
        const cashDetailsBtn = document.getElementById('cash-details-method-btn');
        if (keypadBtn) keypadBtn.hidden = isDeposit;
        if (voiceBtn) voiceBtn.hidden = isDeposit;
        if (textBtn) textBtn.hidden = isDeposit;
        if (cashDetailsBtn) cashDetailsBtn.hidden = !isDeposit;
    }

    selectTransactionType(type) {
        this.transactionData.type = type;
        this.updateAvailableInputMethods(type);
        if (type !== 'deposit') {
            this.clearCashDetails(false);
        }
        this.showScreen('account-screen');

        // Voice feedback
        this.speakText('You selected {type}. Please enter your account number.', {
            type: this.currentLanguage !== 'en' ? translateChallanText(TRANSACTION_LABELS[type]) : type
        });
    }
    
    proceedToAmount() {
        // Validate account details
        const accountNumber = document.getElementById('account-number').value.replace(/\s/g, '');
        const confirmAccountNumber = document.getElementById('confirm-account-number').value;
        const accountHolderName = document.getElementById('account-holder-name').value.trim();
        
        if (accountNumber !== DEMO_ACCOUNT_NUMBER && accountNumber.length !== 12) {
            this.showNotification('Please enter a valid account number', 'error');
            this.shakeElement('account-number');
            return;
        }
        
        if (accountNumber !== confirmAccountNumber) {
            this.showNotification('Account numbers do not match', 'error');
            this.shakeElement('confirm-account-number');
            return;
        }
        
        if (!accountHolderName || accountHolderName.length < 3) {
            this.showNotification('Please enter a valid account holder name', 'error');
            this.shakeElement('account-holder-name');
            return;
        }
        
        // Save transaction data
        this.transactionData.accountNumber = accountNumber;
        this.transactionData.accountHolderName = accountHolderName;
        
        // Proceed to amount screen
        document.querySelector('.notification-success')?.remove();
        this.showScreen('amount-screen');
        if (this.transactionData.type === 'deposit') {
            this.speakText('Please enter the cash details.');
        } else {
            this.speakText('Please enter the amount using the keypad or voice input.');
        }
    }
    
    // Amount Input Methods
    setInputMethod(method) {
        this.cancelAmountSpeechTimers();
        if (this.isListening) {
            this.stopVoiceInput();
        }
        if (this.transactionData.type === 'deposit') {
            method = 'cash-details';
        } else if (method === 'cash-details') {
            method = 'keypad';
        }

        // Update method buttons
        document.querySelectorAll('[data-input-method]').forEach(button => {
            button.classList.toggle('active', button.dataset.inputMethod === method);
        });
        
        // Show corresponding input method
        const inputMethods = document.querySelectorAll('.input-method');
        inputMethods.forEach(method => method.classList.remove('active'));
        
        const targetMethod = document.getElementById(`${method}-input`);
        if (targetMethod) {
            targetMethod.classList.add('active');
        }
        
        // Focus appropriate input
        if (method === 'text') {
            setTimeout(() => {
                const textInput = document.getElementById('amount-text-input');
                if (textInput) textInput.focus();
            }, 100);
        }
    }
    
    addDigit(digit) {
        if (!Number.isInteger(this.transactionData.amount)) {
            this.showNotification('Use Text to edit paise, or press Clear to enter a new amount.', 'warning');
            return;
        }
        const currentAmount = this.transactionData.amount.toString();
        const newAmount = currentAmount + digit;
        
        // Prevent amount from being too large
        if (parseInt(newAmount, 10) > MAX_TRANSACTION_AMOUNT) {
            this.showNotification('Maximum amount exceeded', 'warning');
            return;
        }
        
        this.transactionData.cashDetails = null;
        this.transactionData.amount = parseInt(newAmount, 10);
        this.updateAmountDisplay(this.transactionData.amount);
        this.scheduleKeypadAmountSpeech(this.transactionData.amount);
    }
    
    setAmount(amount, { announce = true } = {}) {
        this.cancelAmountSpeechTimers();
        this.transactionData.cashDetails = null;
        this.transactionData.amount = amount;
        this.updateAmountDisplay(amount);
        
        if (announce && this.voiceEnabled) {
            this.announceKeypadAmount(amount, { force: true });
        }
    }
    
    clearAmount() {
        this.cancelAmountSpeechTimers();
        this._lastAnnouncedKeypadAmount = null;
        this.clearCashDetails(false);
        this.transactionData.amount = 0;
        this.updateAmountDisplay(0);
    }
    
    updateAmountDisplay(amount, syncTextInput = true) {
        const displayElement = document.getElementById('amount-display');
        if (displayElement) {
            displayElement.textContent = (Number(amount) || 0).toLocaleString('en-IN',
                this.transactionData.type === 'deposit' ? { minimumFractionDigits: 2 } : {});
        }
        
        // Update text input if visible
        const textInput = document.getElementById('amount-text-input');
        if (syncTextInput && textInput && document.getElementById('text-input').classList.contains('active')) {
            textInput.value = amount ? String(amount) : '';
            if (!amount) {
                this.setTextAmountHint('default', 'Type amount in words (e.g. "five hundred") or numbers (e.g. 500)');
            }
        }
    }
    
    resetAmountInput() {
        if (this.isListening) {
            this.stopVoiceInput();
        }
        this.cancelAmountSpeechTimers();
        this._lastAnnouncedKeypadAmount = null;
        this._lastAnnouncedTextAmount = null;
        this.clearCashDetails(false);
        this.transactionData.amount = 0;
        const textInput = document.getElementById('amount-text-input');
        if (textInput) textInput.value = '';
        this.setTextAmountHint('default', 'Type amount in words (e.g. "five hundred") or numbers (e.g. 500)');
        ['#voice-status .status-text', '#keypad-voice-status .status-text'].forEach((selector) => {
            const el = document.querySelector(selector);
            if (el) setChallanText(el, 'Ready to listen');
        });
        this.updateAmountDisplay(0);
        
        // Reset to default input method for the selected transaction type
        this.updateAvailableInputMethods();
        this.setInputMethod(this.transactionData.type === 'deposit' ? 'cash-details' : 'keypad');
    }
    
    proceedToConfirmation() {
        if (this.isListening) {
            this.stopVoiceInput();
        }
        this.cancelAmountSpeechTimers();
        const amount = this.transactionData.amount;
        if (!(amount > 0 && amount <= MAX_TRANSACTION_AMOUNT)) {
            this.showNotification('Enter ₹0.01 to ₹1,00,00,00,000 with up to two decimal places.', 'error');
            this.shakeElement('amount-display');
            return;
        }
        
        // Set timestamp
        this.transactionData.timestamp = new Date().toISOString();
        
        // Show confirmation screen
        this.showScreen('confirmation-screen');
        this.speakText('Please confirm your transaction details.');
    }
    
    populateConfirmationDetails({ resetConfirmation = true } = {}) {
        // Update confirmation screen with transaction details
        const confirmCheckbox = document.getElementById('confirm-checkbox');
        if (resetConfirmation && confirmCheckbox) confirmCheckbox.checked = false;

        const typeElement = document.getElementById('confirm-type');
        const accountElement = document.getElementById('confirm-account');
        const nameElement = document.getElementById('confirm-name');
        const amountElement = document.getElementById('confirm-amount');
        const datetimeElement = document.getElementById('confirm-datetime');
        
        if (typeElement) {
            typeElement.textContent = translateChallanText(TRANSACTION_LABELS[this.transactionData.type] || '-');
        }
        
        if (accountElement) {
            // Format account number with spaces
            const formatted = this.transactionData.accountNumber.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3');
            accountElement.textContent = formatted;
        }
        
        if (nameElement) {
            nameElement.textContent = this.transactionData.accountHolderName || '-';
        }
        
        if (amountElement) {
            const amount = this.transactionData.amount;
            amountElement.textContent = `₹${amount.toLocaleString('en-IN', {
                minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
                maximumFractionDigits: 2
            })}`;
        }
        
        if (datetimeElement) {
            const date = new Date(this.transactionData.timestamp);
            datetimeElement.textContent = date.toLocaleString(this.locale);
        }

        const confirmCashDetails = document.getElementById('confirm-cash-details');
        if (confirmCashDetails) {
            if (this.transactionData.type === 'deposit' && this.transactionData.cashDetails) {
                confirmCashDetails.innerHTML = this.buildCashDetailsHtml(this.transactionData.cashDetails, false);
                confirmCashDetails.hidden = false;
            } else {
                confirmCashDetails.innerHTML = '';
                confirmCashDetails.hidden = true;
            }
        }
    }

    buildCashDetailsHtml(cashDetails, compact = false) {
        if (!cashDetails) return '';
        const label = (source) => escapeChallanText(translateChallanText(source));
        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        let totalCount = 0;
        let notesRs = 0;
        const rows = [];

        denominations.forEach((denom) => {
            const count = Number(cashDetails[String(denom)] || 0);
            if (compact && count === 0) return;
            const rowRs = denom * count;
            totalCount += count;
            notesRs += rowRs;
            rows.push(`
                <tr>
                    <td class="denom-label">${denom} ×</td>
                    <td>${count.toLocaleString('en-IN')}</td>
                    <td class="cash-rs-cell">${rowRs.toLocaleString('en-IN')}</td>
                    <td class="cash-paise-cell">00</td>
                </tr>
            `);
        });

        const coinsRs = Number(cashDetails.coins_rs || 0);
        const coinsPaise = Number(cashDetails.coins_paise || 0);
        if (!compact || coinsRs > 0 || coinsPaise > 0) {
            rows.push(`
                <tr>
                    <td class="denom-label">${label('Coins')}</td>
                    <td class="cash-dash-cell">—</td>
                    <td class="cash-rs-cell">${coinsRs.toLocaleString('en-IN')}</td>
                    <td class="cash-paise-cell">${String(coinsPaise).padStart(2, '0')}</td>
                </tr>
            `);
        }

        const totalPaise = (notesRs * 100) + (coinsRs * 100) + coinsPaise;
        const totalRs = Math.floor(totalPaise / 100);
        const remPaise = totalPaise % 100;

        return `
            <div class="${compact ? 'challan-cash-details' : ''}">
                <h4>${label('CASH DETAILS')}</h4>
                <table class="cash-details-table ${compact ? 'challan-cash-table' : ''}">
                    <thead>
                        <tr>
                            <th>${label('Notes')}</th>
                            <th>${label('No.')}</th>
                            <th>${label('Rs.')}</th>
                            <th>${label('P.')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.join('')}
                    </tbody>
                    <tfoot>
                        <tr class="cash-total-row">
                            <td>${label('Total')}</td>
                            <td>${totalCount.toLocaleString('en-IN')}</td>
                            <td>${totalRs.toLocaleString('en-IN')}</td>
                            <td>${String(remPaise).padStart(2, '0')}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        `;
    }
    
    async generateChallan() {
        // Check if confirmation checkbox is checked
        const confirmCheckbox = document.getElementById('confirm-checkbox');
        if (!confirmCheckbox || !confirmCheckbox.checked) {
            this.showNotification('Please confirm the transaction details', 'warning');
            this.shakeElement('confirm-checkbox');
            return;
        }
        
        // Submit to API
        await this.submitChallanToAPI();
    }
    
    // ==========================================
    // API Integration Methods
    // ==========================================
    
    showLoadingSpinner(message = 'Processing...') {
        // Remove any existing spinner
        this.hideLoadingSpinner();
        this.isLoading = true;
        
        const overlay = document.createElement('div');
        overlay.id = 'loading-overlay';
        overlay.className = 'loading-overlay';
        overlay.innerHTML = `
            <div class="loading-spinner-container">
                <div class="loading-spinner"></div>
                <p class="loading-message"></p>
            </div>
        `;
        setChallanText(overlay.querySelector('.loading-message'), message);
        document.body.appendChild(overlay);
    }
    
    hideLoadingSpinner() {
        this.isLoading = false;
        const overlay = document.getElementById('loading-overlay');
        if (overlay) {
            overlay.classList.add('fade-out');
            setTimeout(() => overlay.remove(), 300);
        }
    }
    
    /**
     * Automatically fetch customer name and details by account number.
     * Hits GET /api/transaction/validate/?account_number=<number>
     * and auto-populates the account holder name and confirmation inputs.
     */
    async fetchCustomerByAccountNumber(accountNumber) {
        if (!accountNumber) return null;
        const clean = accountNumber.toString().trim().replace(/[^0-9]/g, '');
        if (clean.length !== 12 && clean !== DEMO_ACCOUNT_NUMBER) return null;
        
        // Prevent duplicate calls if already fetched
        if (this._lastFetchedAccount === clean) return null;
        
        const nameInput = document.getElementById('account-holder-name');
        const confirmInput = document.getElementById('confirm-account-number');
        const badge = document.getElementById('account-lookup-badge');
        const accountInput = document.getElementById('account-number');
        const transactionData = this.transactionData;
        const lookupIsCurrent = () => this.transactionData === transactionData
            && this.currentScreen === 'account-screen'
            && this._lastFetchedAccount !== clean
            && accountInput?.value.replace(/[^0-9]/g, '') === clean;
        
        if (badge) {
            badge.style.display = 'inline-flex';
            badge.className = 'account-lookup-badge loading';
            badge.innerHTML = '<span>⏳</span> <span></span>';
            setChallanText(badge.lastElementChild, 'Looking up customer details...');
        }
        
        try {
            let data;
            if (clean === DEMO_ACCOUNT_NUMBER) {
                data = { success: true, data: { account_holder_name: DEMO_ACCOUNT_NAME } };
            } else {
                const response = await fetch(`${this.API_BASE_URL}/transaction/validate/?account_number=${encodeURIComponent(clean)}`, {
                    headers: { 'Accept': 'application/json' }
                });
                data = await response.json();
            }
            if (!lookupIsCurrent()) return null;
            
            if (data.success && data.data) {
                this._lastFetchedAccount = clean;
                const customer = data.data;
                
                // Automatically populate Account Holder Name
                if (nameInput) {
                    nameInput.value = customer.account_holder_name;
                    nameInput.classList.add('auto-filled-highlight');
                    setTimeout(() => nameInput.classList.remove('auto-filled-highlight'), 1800);
                }
                
                // Automatically populate Confirm Account Number
                if (confirmInput) {
                    confirmInput.value = clean;
                }
                
                // Update transaction data state
                this.transactionData.accountNumber = clean;
                this.transactionData.accountHolderName = customer.account_holder_name;
                
                // Hide lookup badge once account details are populated
                if (badge) {
                    badge.textContent = '';
                    badge.className = 'account-lookup-badge';
                    badge.style.display = 'none';
                }
                
                this.showNotification('Account verified: {name}', 'success', { name: customer.account_holder_name });
                if (this.voiceEnabled) {
                    const spokenName = clean === DEMO_ACCOUNT_NUMBER
                        ? 'Mister Chandru A E'
                        : customer.account_holder_name;
                    this.speakText('Customer {name} verified', { name: spokenName });
                }
                return customer;
            } else {
                // If not in database, give user clear feedback
                if (badge) {
                    badge.className = 'account-lookup-badge warning';
                    badge.innerHTML = '<span>ℹ</span> <span></span>';
                    setChallanText(badge.lastElementChild, 'New account number. Please enter account holder name.');
                }
                return null;
            }
        } catch (error) {
            console.error('Error fetching customer details:', error);
            if (badge && lookupIsCurrent()) {
                badge.style.display = 'none';
            }
            return null;
        }
    }

    /**
     * Scan barcode via API: GET /api/challan/scan/<barcode>/
     * Called from scanner.js when a barcode is detected or entered manually.
     */
    async scanBarcode(barcodeValue) {
        if (!barcodeValue || barcodeValue.trim() === '') {
            this.showNotification('Please enter or scan a barcode', 'warning');
            return null;
        }
        
        const cleanBarcode = barcodeValue.trim().replace(/\s/g, '');
        const session = this.transactionData;
        this.showLoadingSpinner('Looking up barcode...');
        
        try {
            const response = await fetch(`${this.API_BASE_URL}/challan/scan/${encodeURIComponent(cleanBarcode)}/`, {
                method: 'GET',
                headers: { 'Accept': 'application/json' },
            });
            
            const result = await response.json();
            this.hideLoadingSpinner();
            if (this.currentScreen !== 'account-screen' || this.transactionData !== session) return null;
            
            if (result.success) {
                this.populateFromScanResult(result);
                this.showNotification('Customer details found!', 'success');
                this.speakText('Customer details found successfully.');
                return result;
            } else {
                this.showNotification(this.getApiErrorMessage(result.error, 'Barcode not found'), 'error');
                this.speakText('Barcode not found. Please try again.');
                return null;
            }
        } catch (error) {
            this.hideLoadingSpinner();
            console.error('API Error:', error);
            this.showNotification('Could not connect to server. Please check your connection.', 'error');
            this.speakText('Server connection failed.');
            return null;
        }
    }
    
    async findSavedChallan(reference) {
        if (this.isLoading || this.currentScreen !== 'welcome-screen') return;
        const challanNumber = reference.trim();
        if (!/^CH[A-Z0-9-]{1,18}$/i.test(challanNumber)) {
            this.showNotification('Enter the challan number shown on your receipt.', 'warning');
            return;
        }

        const session = this.transactionData;
        this.showLoadingSpinner('Finding saved challan...');
        try {
            const response = await fetch(
                `${this.API_BASE_URL}/challan/scan/${encodeURIComponent(challanNumber)}/`,
                { headers: { 'Accept': 'application/json' } }
            );
            if (this.currentScreen !== 'welcome-screen' || this.transactionData !== session) return;

            if (response.status === 404) {
                this.showNotification('Saved challan not found. Check the number on your receipt.', 'warning');
                return;
            }
            if (!response.ok) throw new Error('Challan lookup failed.');

            const result = await response.json();
            if (this.currentScreen !== 'welcome-screen' || this.transactionData !== session) return;

            if (!result.success || result.source !== 'challan' || result.data?.challan_number !== challanNumber) {
                this.showNotification('Saved challan not found. Check the number on your receipt.', 'warning');
                return;
            }

            this.showSavedReceipt(result);
            this.showNotification('Saved challan found.', 'success');
        } catch (error) {
            if (this.currentScreen === 'welcome-screen' && this.transactionData === session) {
                this.showNotification('Could not look up the challan. Please try again.', 'error');
            }
        } finally {
            this.hideLoadingSpinner();
        }
    }

    showSavedReceipt(result) {
        this.generateChallanContentFromApi(result.data);
        this.lastApiResponse = result;
        this.showScreen('challan-screen');
    }

    /**
     * Create challan via API: POST /api/challan/create/
     * Called when the user confirms the transaction.
     */
    async submitChallanToAPI() {
        if (this.isLoading) return;
        this.showLoadingSpinner('Generating Challan...');
        
        const payload = {
            transaction_type: this.transactionData.type,
            account_number: this.transactionData.accountNumber,
            account_holder_name: this.transactionData.accountHolderName,
            amount: parseFloat(this.transactionData.amount),
        };
        if (this.transactionData.type === 'deposit' && this.transactionData.cashDetails) {
            payload.cash_details = this.transactionData.cashDetails;
        }
        
        try {
            const response = await fetch(`${this.API_BASE_URL}/challan/create/`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                },
                body: JSON.stringify(payload),
            });
            
            const result = await response.json();
            this.hideLoadingSpinner();
            
            if (response.ok && result.success && result.data?.challan_number) {
                this.showSavedReceipt(result);
                this.showNotification('Challan generated successfully!', 'success');
                this.speakText('Challan generated successfully. You can now print or save your challan as a PDF.');
            } else {
                const reason = this.getApiErrorMessage(result.error, 'Failed to generate challan');
                this.showNotification(reason, 'error');
                this.speakText(reason);
            }
        } catch (error) {
            this.hideLoadingSpinner();
            console.error('API Error:', error);
            this.showNotification('Could not verify challan creation. Check transaction status before trying again.', 'error');
            this.speakText('Could not verify challan creation.');
        }
    }
    
    /**
     * Populate UI fields from API scan result.
     */
    populateFromScanResult(result) {
        const data = result.data;
        
        if (result.source === 'challan') {
            // Use the matched account, keeping the selected transaction type.
            const acct = data.account;
            this.transactionData.accountNumber = acct.account_number;
            this.transactionData.accountHolderName = acct.account_holder_name;
            
            // Auto-fill form inputs
            this.fillAccountInputs(acct.account_number, acct.account_holder_name);
            
        } else if (result.source === 'account') {
            // Came from an account number lookup
            this.transactionData.accountNumber = data.account_number;
            this.transactionData.accountHolderName = data.account_holder_name;
            
            // Auto-fill form inputs
            this.fillAccountInputs(data.account_number, data.account_holder_name);
        }
    }
    
    fillAccountInputs(accountNumber, holderName) {
        const accountInput = document.getElementById('account-number');
        const confirmInput = document.getElementById('confirm-account-number');
        const nameInput = document.getElementById('account-holder-name');
        
        if (accountInput) accountInput.value = accountNumber;
        if (confirmInput) confirmInput.value = accountNumber;
        if (nameInput) nameInput.value = holderName;
    }
    
    /**
     * Generate challan HTML from API response data (server-authoritative).
     */
    generateChallanContentFromApi(apiData) {
        const challanDocument = document.getElementById('challan-document');
        if (!challanDocument) return;
        
        const txn = apiData.transaction || {};
        const acct = apiData.account || {};
        const label = (source) => escapeChallanText(translateChallanText(source));
        const challanNumber = escapeChallanText(apiData.challan_number);
        const barcodeReference = apiData.barcode_number || apiData.challan_number;
        const formattedAccount = (acct.account_number || this.transactionData.accountNumber)
            .replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3');
        const amount = Number(txn.amount ?? this.transactionData.amount).toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        
        const challanHTML = `
            <div class="challan-header">
                <div class="bank-info">
                    <h2>${label('Bank Challan Receipt')}</h2>
                    <p>${label('Academic Prototype · Simulated Transaction')}</p>
                </div>
                <div class="challan-number">
                    <p>${label('Challan No:')} ${challanNumber}</p>
                    <p class="barcode-ref">${label('Lookup reference:')} ${escapeChallanText(barcodeReference)}</p>
                </div>
            </div>
            
            <div class="challan-details">
                <div class="section">
                    <h3>${label('Transaction Details')}</h3>
                    <div class="detail-grid">
                        <div class="detail-item">
                            <label>${label('Transaction Type:')}</label>
                            <span>${label(txn.type || TRANSACTION_LABELS[this.transactionData.type] || '—')}</span>
                        </div>
                        <div class="detail-item">
                            <label>${label('Transaction ID:')}</label>
                            <span>${txn.transaction_id ? escapeChallanText(txn.transaction_id) : label('N/A')}</span>
                        </div>
                        <div class="detail-item">
                            <label>${label('Date:')}</label>
                            <span>${escapeChallanText(txn.date || '—')}</span>
                        </div>
                        <div class="detail-item">
                            <label>${label('Time:')}</label>
                            <span>${escapeChallanText(txn.time || '—')}</span>
                        </div>
                    </div>
                </div>
                
                <div class="section">
                    <h3>${label('Account Information')}</h3>
                    <div class="detail-grid">
                        <div class="detail-item">
                            <label>${label('Account Number:')}</label>
                            <span>${escapeChallanText(formattedAccount)}</span>
                        </div>
                        <div class="detail-item">
                            <label>${label('Account Holder:')}</label>
                            <span>${escapeChallanText(acct.account_holder_name || this.transactionData.accountHolderName)}</span>
                        </div>
                    </div>
                </div>
                
                <div class="section amount-section">
                    <h3>${label('Amount Details')}</h3>
                    <div class="amount-breakdown">
                        <div class="amount-row">
                            <label>${label('Principal Amount:')}</label>
                            <span>₹${amount}</span>
                        </div>
                        <div class="amount-row">
                            <label>${label('Processing Fee:')}</label>
                            <span>₹0.00</span>
                        </div>
                        <div class="amount-row total">
                            <label>${label('Total Amount:')}</label>
                            <span>₹${amount}</span>
                        </div>
                    </div>
                    ${apiData.cash_details ? this.buildCashDetailsHtml(apiData.cash_details, true) : ''}
                </div>
            </div>
            
            <div class="challan-footer">
                <div class="receipt-qr" id="challan-qr"></div>
                <div class="verification-info">
                    <p>${label('Demo receipt for academic evaluation only.')}</p>
                </div>
            </div>
        `;
        
        challanDocument.innerHTML = challanHTML;
        const qrContainer = document.getElementById('challan-qr');
        if (qrContainer && barcodeReference && window.ZXingBrowser?.BrowserQRCodeSvgWriter) {
            try {
                const qr = new window.ZXingBrowser.BrowserQRCodeSvgWriter().write(barcodeReference, 120, 120);
                qr.setAttribute('role', 'img');
                qr.setAttribute('aria-label', translateChallanText('Challan lookup QR code'));
                qr.style.backgroundColor = 'white';
                qrContainer.appendChild(qr);
            } catch (error) {
                console.warn('Could not render the receipt QR code.', error);
            }
        }
    }
    
    // Voice System
    initializeVoice() {
        this.voiceAvailable = Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
        this.voiceEnabled = this.voiceAvailable;
    }

    speakWelcome() {
        this.speakText(WELCOME_MESSAGE);
    }

    getApiErrorMessage(error, fallback) {
        if (typeof error !== 'string' || !error) return fallback;
        return this.currentLanguage !== 'en' && translateChallanText(error) === error ? fallback : error;
    }

    updateVoiceControls() {
        const welcomeButton = document.getElementById('welcome-voice-button');
        if (welcomeButton) welcomeButton.hidden = !this.voiceEnabled;
        const hearCash = document.querySelector?.('.hear-cash');
        if (hearCash) hearCash.hidden = !this.voiceEnabled;
        const voiceToggle = document.getElementById('voice-toggle');
        if (voiceToggle) {
            voiceToggle.checked = this.voiceEnabled;
            voiceToggle.disabled = !this.voiceAvailable;
        }
    }
    
    speakText(text, parameters) {
        if (!this.voiceEnabled) return;

        const spokenText = translateChallanText(text, parameters);
        if (window.voiceSystem && window.voiceSystem.speak) {
            window.voiceSystem.speak(spokenText, { language: this.locale });
            return;
        }
        
        // Cancel any ongoing speech
        window.speechSynthesis.cancel();
        
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = this.locale;
        utterance.rate = 0.9;
        utterance.pitch = 1;
        utterance.volume = 1;
        
        window.speechSynthesis.speak(utterance);
    }

    speakEnglishHelp() {
        if (!this.voiceEnabled || !('speechSynthesis' in window)) return;
        const helpText = 'English assistance is active. Select deposit or withdrawal to begin.';
        if (window.voiceSystem && window.voiceSystem.speak) {
            window.voiceSystem.speak(helpText, { language: 'en-IN' });
            return;
        }
        const utterance = new SpeechSynthesisUtterance(helpText);
        utterance.lang = 'en-IN';
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
    }
    
    formatNumberForSpeech(number) {
        const numberToWords = (num) => {
            const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
            const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
            const teens = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];

            if (num === 0) return 'zero';
            if (num < 10) return ones[num];
            if (num < 20) return teens[num - 10];
            if (num < 100) {
                const ten = Math.floor(num / 10);
                const one = num % 10;
                return tens[ten] + (one ? ' ' + ones[one] : '');
            }
            if (num < 1000) {
                const hundred = Math.floor(num / 100);
                const remainder = num % 100;
                return ones[hundred] + ' hundred' + (remainder ? ' ' + numberToWords(remainder) : '');
            }
            if (num < 100000) {
                const thousand = Math.floor(num / 1000);
                const remainder = num % 1000;
                return numberToWords(thousand) + ' thousand' + (remainder ? ' ' + numberToWords(remainder) : '');
            }
            if (num < 10000000) {
                const lakh = Math.floor(num / 100000);
                const remainder = num % 100000;
                return numberToWords(lakh) + ' lakh' + (remainder ? ' ' + numberToWords(remainder) : '');
            }
            const crore = Math.floor(num / 10000000);
            const remainder = num % 10000000;
            return numberToWords(crore) + ' crore' + (remainder ? ' ' + numberToWords(remainder) : '');
        };

        return this.currentLanguage !== 'en' || !Number.isInteger(number)
            ? number.toLocaleString('en-IN')
            : numberToWords(number);
    }

    speakNumber(number) {
        const amount = this.formatNumberForSpeech(number);
        this.speakText('{amount} rupees', { amount });
    }
    
    // Voice Input for Amount
    getActiveVoiceControls() {
        const boxId = this._voiceTarget === 'keypad' ? 'keypad-voice-status' : 'voice-status';
        const btnId = this._voiceTarget === 'keypad' ? 'keypad-voice-btn' : 'voice-btn';
        const box = document.getElementById(boxId);
        return {
            btn: document.getElementById(btnId),
            indicator: box?.querySelector('.status-indicator'),
            statusText: box?.querySelector('.status-text'),
        };
    }

    toggleVoiceInput(target = 'amount') {
        if (!this.recognition) {
            this.initSpeechRecognition();
        }
        
        if (this.isListening && this._voiceTarget === target) {
            this.stopVoiceInput();
        } else {
            if (this.isListening) {
                this.stopVoiceInput();
            }
            this._voiceTarget = target;
            this.startVoiceInput();
        }
    }

    toggleKeypadVoiceInput() {
        this.toggleVoiceInput('keypad');
    }
    
    initSpeechRecognition() {
        if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            this.recognition = new SpeechRecognition();
            
            this.recognition.continuous = false;
            this.recognition.interimResults = true;
            this.recognition.maxAlternatives = 5;
            this.recognition.lang = 'en-IN';
            
            this.recognition.onresult = (event) => {
                const lastResult = event.results[event.results.length - 1];
                if (!lastResult) return;

                if (!lastResult.isFinal) {
                    const interim = lastResult[0]?.transcript?.trim();
                    if (interim) {
                        const { statusText } = this.getActiveVoiceControls();
                        if (statusText) {
                            statusText.removeAttribute('data-i18n');
                            statusText.textContent = `"${interim}"`;
                        }
                    }
                    return;
                }

                const alternatives = [];
                for (let i = 0; i < lastResult.length; i++) {
                    const transcript = lastResult[i]?.transcript?.trim();
                    if (transcript) alternatives.push(transcript);
                }
                this.processVoiceInput(alternatives);
            };
            
            this.recognition.onerror = (event) => {
                console.error('Speech recognition error:', event.error);
                this.stopVoiceInput({ fromEvent: true });
                if (event.error !== 'aborted') {
                    this.showNotification('Voice input failed. Please try again.', 'error');
                }
            };
            
            this.recognition.onend = () => {
                this.stopVoiceInput({ fromEvent: true });
            };
        } else {
            this.showNotification('Voice input not supported in this browser', 'warning');
        }
    }
    
    startVoiceInput() {
        if (!this.recognition) {
            this.showNotification('Voice input not available', 'warning');
            return;
        }
        
        // Stop any active speech synthesis before opening the mic so TTS does not interfere with recognition.
        window.voiceSystem?.stopSpeaking();
        this.cancelAmountSpeechTimers();

        const { btn, indicator, statusText } = this.getActiveVoiceControls();
        if (btn) btn.classList.add('listening');
        if (indicator) indicator.classList.add('active');
        if (statusText) setChallanText(statusText, 'Listening...');
        
        this.isListening = true;
        try {
            this.recognition.start();
        } catch (error) {
            console.error('Error starting speech recognition:', error);
            this.stopVoiceInput({ fromEvent: true });
            this.showNotification('Voice input failed. Please try again.', 'error');
        }
    }
    
    stopVoiceInput({ fromEvent = false } = {}) {
        const { btn, indicator, statusText } = this.getActiveVoiceControls();
        if (btn) btn.classList.remove('listening');
        if (indicator) indicator.classList.remove('active');
        if (statusText && this.isListening && !statusText.textContent.startsWith('₹')) {
            setChallanText(statusText, 'Ready to listen');
        }
        
        const wasListening = this.isListening;
        this.isListening = false;
        
        if (!fromEvent && wasListening && this.recognition) {
            try {
                this.recognition.stop();
            } catch (error) {
                // Ignore if recognition already stopped
            }
        }
    }

    computeCashDetailsTotal(cashDetails) {
        if (!cashDetails) return 0;
        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        let totalPaise = 0;
        denominations.forEach((denom) => {
            totalPaise += denom * Number(cashDetails[String(denom)] || 0) * 100;
        });
        totalPaise += (Number(cashDetails.coins_rs || 0) * 100) + Number(cashDetails.coins_paise || 0);
        return Number((totalPaise / 100).toFixed(2));
    }

    applyVoiceCashDetails(cashDetails, matchedTranscript, { updateCashStatus = true } = {}) {
        const totalAmount = this.computeCashDetailsTotal(cashDetails);
        if (!(totalAmount > 0 && totalAmount <= MAX_TRANSACTION_AMOUNT)) {
            this.showNotification('Enter ₹0.01 to ₹1,00,00,00,000 with up to two decimal places.', 'error');
            return false;
        }

        const denominations = [500, 200, 100, 50, 20, 10, 5, 1];
        denominations.forEach((denom) => {
            const input = document.getElementById(`denom-${denom}`);
            const count = Number(cashDetails[String(denom)] || 0);
            if (input) input.value = count > 0 ? String(count) : '';
        });

        const coinsRsInput = document.getElementById('coins-rs-input');
        const coinsPaiseInput = document.getElementById('coins-paise-input');
        if (coinsRsInput) coinsRsInput.value = cashDetails.coins_rs > 0 ? String(cashDetails.coins_rs) : '';
        if (coinsPaiseInput) coinsPaiseInput.value = cashDetails.coins_paise > 0 ? String(cashDetails.coins_paise) : '';

        this.recalculateCashDetails({ announce: false });
        this._lastAnnouncedCashKey = JSON.stringify(this.transactionData.cashDetails);

        const formatted = totalAmount.toLocaleString('en-IN', {
            minimumFractionDigits: Number.isInteger(totalAmount) ? 0 : 2,
            maximumFractionDigits: 2
        });

        if (updateCashStatus) {
            const cashStatus = document.getElementById('cash-voice-status');
            if (cashStatus) {
                cashStatus.removeAttribute('data-i18n');
                cashStatus.className = 'cash-voice-status success';
                cashStatus.textContent = `₹${formatted} ("${matchedTranscript}")`;
            }
        } else {
            const statusText = document.querySelector('#voice-status .status-text');
            if (statusText) {
                statusText.removeAttribute('data-i18n');
                statusText.textContent = `₹${formatted} ("${matchedTranscript}")`;
            }
        }

        this.showNotification('Amount set: ₹{amount}', 'success', { amount: formatted });
        this.speakCashDetailsSummary(this.transactionData.cashDetails, totalAmount);
        return true;
    }

    processCashDetailsVoiceInput(transcriptOrAlternatives) {
        const candidates = Array.isArray(transcriptOrAlternatives)
            ? transcriptOrAlternatives
            : [transcriptOrAlternatives];
        console.log('Cash details voice input:', candidates);

        for (const candidate of candidates) {
            const cashDetails = this.extractCashDetailsFromText(candidate);
            if (cashDetails) {
                this.applyVoiceCashDetails(cashDetails, candidate, { updateCashStatus: true });
                return;
            }
        }

        const cashStatus = document.getElementById('cash-voice-status');
        if (cashStatus) {
            cashStatus.className = 'cash-voice-status';
            setChallanText(cashStatus, 'Tip: Tap Speak Notes and say e.g. "500 1 note and 100 1 note"');
        }
        this.showNotification('Could not understand the note counts. Say e.g. 500 1 note and 100 1 note.', 'warning');
        this.speakText('Could not understand the note counts. Please try again.');
    }
    
    processVoiceInput(transcriptOrAlternatives) {
        const candidates = Array.isArray(transcriptOrAlternatives)
            ? transcriptOrAlternatives
            : [transcriptOrAlternatives];
        console.log('Voice input:', candidates);

        // First check if user spoke a denomination breakdown like "500 1 note and 100 1 note"
        for (const candidate of candidates) {
            const cashDetails = this.extractCashDetailsFromText(candidate);
            if (cashDetails) {
                if (this.transactionData.type === 'deposit') {
                    this.applyVoiceCashDetails(cashDetails, candidate, { updateCashStatus: false });
                    return;
                }
                const totalAmount = this.computeCashDetailsTotal(cashDetails);
                if (totalAmount > 0 && totalAmount <= MAX_TRANSACTION_AMOUNT) {
                    this.setAmount(totalAmount, { announce: false });
                    const formatted = totalAmount.toLocaleString('en-IN', {
                        minimumFractionDigits: Number.isInteger(totalAmount) ? 0 : 2,
                        maximumFractionDigits: 2
                    });
                    const { statusText } = this.getActiveVoiceControls();
                    if (statusText) {
                        statusText.removeAttribute('data-i18n');
                        statusText.textContent = `₹${formatted} ("${candidate}")`;
                    }
                    this.showNotification('Amount set: ₹{amount}', 'success', { amount: formatted });
                    this.speakText('Amount set to {amount} rupees', {
                        amount: this.formatNumberForSpeech(totalAmount)
                    });
                    return;
                }
            }
        }

        let matchedTranscript = candidates[0] || '';
        let amount = null;

        for (const candidate of candidates) {
            const parsed = this.extractAmountFromText(candidate, { strict: false });
            if (parsed !== null && parsed > 0) {
                amount = parsed;
                matchedTranscript = candidate;
                break;
            }
        }

        const { statusText } = this.getActiveVoiceControls();

        if (amount !== null && amount > MAX_TRANSACTION_AMOUNT) {
            if (statusText) setChallanText(statusText, 'Ready to listen');
            this.showNotification('Enter ₹0.01 to ₹1,00,00,00,000 with up to two decimal places.', 'error');
            this.speakText('Enter ₹0.01 to ₹1,00,00,00,000 with up to two decimal places.');
            return;
        }

        if (amount !== null && amount > 0) {
            const rounded = Number(amount.toFixed(2));
            this.setAmount(rounded, { announce: false });
            const formatted = rounded.toLocaleString('en-IN', {
                minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
                maximumFractionDigits: 2
            });
            if (statusText) {
                statusText.removeAttribute('data-i18n');
                statusText.textContent = `₹${formatted} ("${matchedTranscript}")`;
            }
            this.showNotification('Amount set: ₹{amount}', 'success', { amount: formatted });
            this.speakText('Amount set to {amount} rupees', {
                amount: this.formatNumberForSpeech(rounded)
            });
        } else {
            if (statusText) setChallanText(statusText, 'Ready to listen');
            this.showNotification('Could not understand the amount. Please try again.', 'warning');
            this.speakText('Could not understand the amount. Please try again.');
        }
    }

    extractCashDetailsFromText(text) {
        if (!text || typeof text !== 'string') return null;

        const lower = text
            .toLowerCase()
            .replace(/₹/g, ' ')
            .replace(/(\d),(?=\d)/g, '$1')
            .replace(/(\d+)\s*[x×]\s*(\d+)/g, '$1 x $2')
            .replace(/[-]+/g, ' ')
            .trim();

        if (!/\b(?:notes?|coins?|×|x)\b/.test(lower)) {
            return null;
        }

        const VALID_DENOMS = new Set([500, 200, 100, 50, 20, 10, 5, 1]);
        const wordNums = {
            zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
            six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
            eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
            sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
            twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
            sixty: 60, seventy: 70, eighty: 80, ninety: 90,
            hundred: 100
        };

        const tokenizeClause = (clause) => {
            const rawTokens = clause
                .replace(/\b(?:a|an)\s+(?=notes?\b|\d+\s*(?:rupees?|rs\.?)?\s*notes?\b|hundred\b|five\s+hundred\b|two\s+hundred\b)/g, '1 ')
                .replace(/[^\w.\s]/g, ' ')
                .split(/\s+/)
                .filter(Boolean);

            const items = [];
            let acc = null;
            const flushAcc = () => {
                if (acc !== null) {
                    items.push({ type: 'num', value: acc, hasRupeeAfter: false });
                    acc = null;
                }
            };

            for (const tok of rawTokens) {
                if (/^\d+$/.test(tok)) {
                    flushAcc();
                    items.push({ type: 'num', value: parseInt(tok, 10), hasRupeeAfter: false });
                } else if (wordNums[tok] !== undefined) {
                    const val = wordNums[tok];
                    if (val === 100) {
                        acc = (acc === null || acc === 0 ? 1 : acc) * 100;
                        flushAcc();
                    } else if (acc !== null && acc < 10 && val < 10) {
                        flushAcc();
                        acc = val;
                    } else {
                        acc = (acc === null ? 0 : acc) + val;
                    }
                } else if (tok === 'rupee' || tok === 'rupees' || tok === 'rs' || tok === 'inr') {
                    if (acc !== null) flushAcc();
                    if (items.length > 0 && items[items.length - 1].type === 'num') {
                        items[items.length - 1].hasRupeeAfter = true;
                    }
                } else {
                    flushAcc();
                    items.push({ type: 'word', value: tok });
                }
            }
            flushAcc();
            return items;
        };

        const result = {
            '500': 0, '200': 0, '100': 0, '50': 0,
            '20': 0, '10': 0, '5': 0, '1': 0,
            coins_rs: 0, coins_paise: 0
        };
        let matchedAny = false;

        const clauses = lower
            .split(/\s*(?:,|;|\band\b|&|\+)\s*/)
            .map((c) => c.trim())
            .filter(Boolean);

        for (const clause of clauses) {
            const items = tokenizeClause(clause);
            const nums = items.filter((item) => item.type === 'num');
            if (nums.length === 0) continue;

            if (/\bcoins?\b/.test(clause)) {
                const paiseMatch = clause.match(/(\d+)\s*(?:paise|paisa)\b/);
                if (paiseMatch) {
                    const pVal = parseInt(paiseMatch[1], 10);
                    if (pVal >= 0 && pVal <= 99) {
                        result.coins_paise += pVal;
                        matchedAny = true;
                    }
                }
                const firstNum = nums[0].value;
                if (!paiseMatch || nums.length > 1) {
                    result.coins_rs += firstNum;
                    matchedAny = true;
                }
                continue;
            }

            if (nums.length === 1) {
                const single = nums[0].value;
                if (VALID_DENOMS.has(single) && single >= 5 && /\bnotes?\b/.test(clause)) {
                    result[String(single)] += 1;
                    matchedAny = true;
                } else if (!VALID_DENOMS.has(single) && single >= 300 && single <= 900 && single % 100 === 0 && /\bnotes?\b/.test(clause)) {
                    result['100'] += single / 100;
                    matchedAny = true;
                }
                continue;
            }

            const a = nums[0];
            const b = nums[1];
            let denom = null;
            let count = null;

            const hasX = items.some((item) => item.type === 'word' && (item.value === 'x' || item.value === '×'));
            const hasNoteOf = /\bnotes?\s+of\b/.test(clause);

            if (hasX && VALID_DENOMS.has(a.value)) {
                denom = a.value;
                count = b.value;
            } else if (hasNoteOf && VALID_DENOMS.has(b.value)) {
                count = a.value;
                denom = b.value;
            } else if (VALID_DENOMS.has(a.value) && !VALID_DENOMS.has(b.value)) {
                denom = a.value;
                count = b.value;
            } else if (!VALID_DENOMS.has(a.value) && VALID_DENOMS.has(b.value)) {
                count = a.value;
                denom = b.value;
            } else if (VALID_DENOMS.has(a.value) && VALID_DENOMS.has(b.value)) {
                if (a.hasRupeeAfter && !b.hasRupeeAfter) {
                    denom = a.value;
                    count = b.value;
                } else if (b.hasRupeeAfter && !a.hasRupeeAfter) {
                    count = a.value;
                    denom = b.value;
                } else if (a.value >= 10 && b.value < a.value) {
                    denom = a.value;
                    count = b.value;
                } else if (b.value >= 10 && a.value < b.value) {
                    count = a.value;
                    denom = b.value;
                } else {
                    denom = a.value;
                    count = b.value;
                }
            }

            if (denom !== null && count !== null && count > 0 && count <= 99999) {
                result[String(denom)] += count;
                matchedAny = true;
            }
        }

        if (!matchedAny) return null;
        if (result.coins_paise > 99) {
            result.coins_rs += Math.floor(result.coins_paise / 100);
            result.coins_paise = result.coins_paise % 100;
        }
        return this.computeCashDetailsTotal(result) > 0 ? result : null;
    }
    
    extractAmountFromText(text, { strict = false } = {}) {
        if (!text || typeof text !== 'string') return null;

        const cleaned = text
            .trim()
            .replace(/₹/g, ' ')
            .replace(/(\d),(?=\d)/g, '$1')
            .replace(/(\d+)\s*([kK])\b/g, '$1 thousand')
            .replace(/(\d+(?:\.\d+)?)\s*cr\b/gi, '$1 crore')
            .replace(/\bdouble\s+(zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)\b/gi, '$1 $1')
            .replace(/\btriple\s+(zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)\b/gi, '$1 $1 $1')
            .trim();

        if (!cleaned) return null;

        // Direct numeric amount (e.g. "500", "500.50", "1,500.25", "10000000")
        if (/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) {
            const num = Number(cleaned);
            return Number.isFinite(num) ? Number(num.toFixed(2)) : null;
        }

        // Never round malformed typed numbers into a different spoken amount.
        if (strict && (/^[+-]/.test(cleaned) || /^[\d.]+$/.test(cleaned) ||
            /\.\d{3}|\d\.\./.test(cleaned))) return null;

        const smallWords = {
            zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
            six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
            eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
            sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
            twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
            sixty: 60, seventy: 70, eighty: 80, ninety: 90
        };
        const scaleWords = {
            k: 1000,
            thousand: 1000,
            thousands: 1000,
            lakh: 100000,
            lakhs: 100000,
            lac: 100000,
            lacs: 100000,
            million: 1000000,
            millions: 1000000,
            crore: 10000000,
            crores: 10000000,
            billion: 1000000000,
            billions: 1000000000
        };
        const fillerWords = new Set(['and', 'rupee', 'rupees', 'rs', 'inr', 'only']);

        const parseIntegerPhrase = (phrase) => {
            const tokens = phrase
                .toLowerCase()
                .replace(/[-_,]/g, ' ')
                .replace(/[^\w.\s]/g, ' ')
                .trim()
                .split(/\s+/)
                .filter(Boolean);

            if (tokens.length === 0) return { valid: false, value: 0 };

            const meaningfulTokens = [];
            for (const token of tokens) {
                if (fillerWords.has(token)) continue;
                const isDigit = /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token);
                const isWord = smallWords[token] !== undefined || token === 'hundred' || token === 'hundreds' || scaleWords[token] !== undefined;
                if (!isDigit && !isWord) {
                    if (strict) return { valid: false, value: 0 };
                    continue;
                }
                meaningfulTokens.push(token);
            }

            if (meaningfulTokens.length === 0) return { valid: false, value: 0 };

            // Handle space-separated digit groups from ASR like "10 000", "1 00 00 000", or "1 0 0 0 0"
            if (meaningfulTokens.length > 1 && meaningfulTokens.every((t) => /^\d+$/.test(t))) {
                const allSingleDigits = meaningfulTokens.every((t) => t.length === 1);
                const groupedZeros = meaningfulTokens.slice(1).every((t) => /^0+$/.test(t) || (/^0\d+$/.test(t) && (t.length === 2 || t.length === 3)));
                if (allSingleDigits || groupedZeros) {
                    return { valid: true, value: Number(meaningfulTokens.join('')) };
                }
            }

            // Handle spoken digit-by-digit sequences like "one zero zero zero zero" or "ten zero zero zero"
            const toSingleDigit = (t) => {
                if (/^\d$/.test(t)) return t;
                if (smallWords[t] !== undefined && smallWords[t] <= 9) return String(smallWords[t]);
                return null;
            };
            if (meaningfulTokens.length > 1 && meaningfulTokens.every((t) => toSingleDigit(t) !== null)) {
                return { valid: true, value: Number(meaningfulTokens.map(toSingleDigit).join('')) };
            }
            if (
                meaningfulTokens.length > 1
                && (/^\d{1,2}$/.test(meaningfulTokens[0]) || (smallWords[meaningfulTokens[0]] !== undefined && smallWords[meaningfulTokens[0]] >= 10 && smallWords[meaningfulTokens[0]] <= 99))
                && meaningfulTokens.slice(1).every((t) => toSingleDigit(t) === '0')
            ) {
                const head = /^\d{1,2}$/.test(meaningfulTokens[0]) ? meaningfulTokens[0] : String(smallWords[meaningfulTokens[0]]);
                return { valid: true, value: Number(head + meaningfulTokens.slice(1).map(toSingleDigit).join('')) };
            }

            let total = 0;
            let current = 0;

            for (const token of meaningfulTokens) {
                if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) {
                    current += Number(token);
                } else if (smallWords[token] !== undefined) {
                    current += smallWords[token];
                } else if (token === 'hundred' || token === 'hundreds') {
                    current = (current === 0 ? 1 : current) * 100;
                } else if (scaleWords[token] !== undefined) {
                    total += (current === 0 ? 1 : current) * scaleWords[token];
                    current = 0;
                }
            }

            return { valid: true, value: total + current };
        };

        const normalized = cleaned.toLowerCase().replace(/\brs\.?\b/g, ' rs ');

        // Handle "<rupees> ... <paise> paise" format
        const paiseMatch = normalized.match(/^(.*?)\b(?:paise|paisa)\b(.*)$/);
        if (paiseMatch) {
            const beforePaise = paiseMatch[1].trim();
            const afterPaise = paiseMatch[2].replace(/\bonly\b/g, '').trim();
            if (strict && afterPaise) return null;

            const sepRegex = /\b(?:rupees|rupee|rs|inr|and)\b/g;
            let lastMatch = null;
            let m;
            while ((m = sepRegex.exec(beforePaise)) !== null) {
                lastMatch = m;
            }

            let rupees = 0;
            let paiseText = beforePaise;
            if (lastMatch) {
                const rupeesText = beforePaise.slice(0, lastMatch.index).trim();
                paiseText = beforePaise.slice(lastMatch.index + lastMatch[0].length).trim();
                if (rupeesText) {
                    const rupeesRes = parseIntegerPhrase(rupeesText);
                    if (!rupeesRes.valid) return null;
                    rupees = rupeesRes.value;
                }
            }

            const paiseRes = parseIntegerPhrase(paiseText);
            if (!paiseRes.valid || !Number.isInteger(paiseRes.value) || paiseRes.value < 0 || paiseRes.value > 99) {
                return null;
            }
            return Number((rupees + (paiseRes.value / 100)).toFixed(2));
        }

        // Handle "<rupees> point <decimal>" format
        const pointMatch = normalized.match(/^(.*?)\bpoint\b(.*)$/);
        if (pointMatch) {
            const rupeesRes = parseIntegerPhrase(pointMatch[1].trim());
            if (!rupeesRes.valid) return null;

            const decTokens = pointMatch[2]
                .replace(/[^\w\s]/g, ' ')
                .trim()
                .split(/\s+/)
                .filter((t) => t && !fillerWords.has(t));
            if (decTokens.length === 0) return null;

            let decDigits = '';
            for (const token of decTokens) {
                if (/^\d+$/.test(token)) {
                    decDigits += token;
                } else if (smallWords[token] !== undefined && smallWords[token] <= 9) {
                    decDigits += String(smallWords[token]);
                } else if (smallWords[token] !== undefined && decTokens.length === 1) {
                    decDigits += String(smallWords[token]);
                } else if (strict) {
                    return null;
                }
            }
            if (!decDigits || (strict && decDigits.length > 2)) return null;
            const fraction = Number(`0.${decDigits.slice(0, 2)}`);
            return Number((rupeesRes.value + fraction).toFixed(2));
        }

        const result = parseIntegerPhrase(normalized);
        if (!result.valid) return null;
        return Number(result.value.toFixed(2));
    }
    
    // Barcode Scanner
    checkCameraSupport() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            console.warn('Camera not supported');
            return false;
        }
        return true;
    }
    
    // Utility Functions
    goBack() {
        if (this.currentScreen === 'challan-screen' && this.lastApiResponse?.source === 'challan') {
            this.restartSession();
            return;
        }
        const screenFlow = ['welcome-screen', 'account-screen', 'amount-screen', 'confirmation-screen', 'challan-screen'];
        const currentIndex = screenFlow.indexOf(this.currentScreen);
        
        if (currentIndex > 0) {
            this.showScreen(screenFlow[currentIndex - 1]);
        }
    }
    
    showNotification(message, type = 'info', parameters) {
        document.querySelector('.notification')?.remove();
        // Create notification element
        const notification = document.createElement('div');
        notification.className = `notification notification-${type} notification-slide-in`;
        notification.setAttribute('role', type === 'error' ? 'alert' : 'status');
        notification.innerHTML = `
            <div class="notification-content">
                <span class="notification-message"></span>
                <button class="notification-close" type="button"
                    data-i18n-aria-label="Dismiss notification" aria-label="${translateChallanText('Dismiss notification')}"
                    onclick="this.parentElement.parentElement.remove()">×</button>
            </div>
        `;
        setChallanText(notification.querySelector('.notification-message'), message, parameters);
        
        // Add to page
        document.body.appendChild(notification);
        
        // Auto-remove after 5 seconds
        setTimeout(() => {
            if (notification.parentElement) {
                notification.classList.add('notification-slide-out');
                setTimeout(() => notification.remove(), 300);
            }
        }, 5000);
    }
    
    shakeElement(elementId) {
        const element = document.getElementById(elementId);
        if (element) {
            element.classList.add('shake');
            setTimeout(() => element.classList.remove('shake'), 500);
        }
    }
    
    showHelp() {
        const modal = document.getElementById('help-modal');
        if (modal) {
            modal.style.display = 'block';
            this.pauseSession();
        }
    }
    
    closeHelp() {
        const modal = document.getElementById('help-modal');
        if (modal) {
            modal.style.display = 'none';
            this.resumeSession();
        }
    }

    openPreferences(id) {
        const modal = document.getElementById(id);
        if (!modal) return;
        modal.hidden = false;
        modal.style.display = 'block';
        this.pauseSession();
        const firstControl = modal.querySelector('select, input, button');
        if (firstControl) firstControl.focus();
    }

    closePreferences(id) {
        const modal = document.getElementById(id);
        if (!modal) return;
        modal.hidden = true;
        modal.style.display = 'none';
        this.resumeSession();
    }

    changeLanguage(language) {
        if (!window.challanI18n.supported(language)) return;
        this.currentLanguage = language;
        window.challanI18n.setLanguage(language);
        this.updateDateTime();
        this.updateSessionDisplay();
        if (this.currentScreen === 'confirmation-screen') {
            this.populateConfirmationDetails({ resetConfirmation: false });
        }
        if (this.lastApiResponse?.data?.challan_number) {
            this.generateChallanContentFromApi(this.lastApiResponse.data);
        }
        const select = document.getElementById('language-select');
        if (select) select.value = language;
        if (window.voiceSystem && window.voiceSystem.setLanguage) {
            window.voiceSystem.setLanguage(this.locale);
        }
    }

    updateAccessibility(setting, enabled) {
        const className = `accessibility-${setting.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
        document.body.classList.toggle(className, enabled);
        localStorage.setItem(`accessibility-${setting}`, enabled);
        if (setting === 'voice') {
            this.voiceEnabled = enabled && this.voiceAvailable;
            this.updateVoiceControls();
            if (!this.voiceEnabled) {
                this.cancelAmountSpeechTimers();
                window.voiceSystem?.stopSpeaking();
            }
        }
    }

    loadAccessibilityPreferences() {
        ['largeText', 'highContrast', 'reducedMotion'].forEach((setting) => {
            const enabled = localStorage.getItem(`accessibility-${setting}`) === 'true';
            this.updateAccessibility(setting, enabled);
            const toggle = document.getElementById(`${setting.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-toggle`);
            if (toggle) toggle.checked = enabled;
        });
        const savedVoice = localStorage.getItem('accessibility-voice');
        if (savedVoice !== null) {
            this.updateAccessibility('voice', savedVoice === 'true');
        }
    }
    
    loadUserPreferences() {
        // Load saved preferences from localStorage
        const savedVoice = localStorage.getItem('voiceEnabled');
        if (savedVoice !== null) {
            this.voiceEnabled = this.voiceAvailable && savedVoice === 'true';
        }
        
        const savedLanguage = localStorage.getItem('language');
        if (savedLanguage) {
            this.currentLanguage = window.challanI18n.supported(savedLanguage) ? savedLanguage : 'en';
        }
        this.changeLanguage(this.currentLanguage);
        this.loadAccessibilityPreferences();
        this.updateVoiceControls();
    }
    
    saveUserPreferences() {
        localStorage.setItem('voiceEnabled', this.voiceEnabled);
        localStorage.setItem('language', this.currentLanguage);
    }
}

// Initialize the application when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.challanApp = new ChallanApp();
});

// Global functions for HTML onclick handlers
function selectTransactionType(type) {
    window.challanApp.selectTransactionType(type);
}

function proceedToAmount() {
    window.challanApp.proceedToAmount();
}

function addDigit(digit) {
    window.challanApp.addDigit(digit);
}

function setAmount(amount) {
    window.challanApp.setAmount(amount);
}

function clearAmount() {
    window.challanApp.clearAmount();
}

function clearCashDetails() {
    window.challanApp.clearCashDetails();
}

function adjustCashCount(inputId, delta) {
    window.challanApp.adjustCashCount(inputId, delta);
}

function proceedToConfirmation() {
    window.challanApp.proceedToConfirmation();
}

function generateChallan() {
    window.challanApp.generateChallan();
}

function goBack() {
    window.challanApp.goBack();
}

function showHelp() {
    window.challanApp.showHelp();
}

function closeHelp() {
    window.challanApp.closeHelp();
}

function showLanguageSelector() {
    window.challanApp.openPreferences('language-modal');
}

function showAccessibilityOptions() {
    window.challanApp.openPreferences('accessibility-modal');
}

function closePreferences(id) {
    window.challanApp.closePreferences(id);
}

function changeLanguage(language) {
    window.challanApp.changeLanguage(language);
    if (language !== 'en' && window.challanApp.currentScreen === 'welcome-screen') {
        window.challanApp.speakWelcome();
    }
}

function updateAccessibility(setting, enabled) {
    window.challanApp.updateAccessibility(setting, enabled);
}

function speakEnglishHelp() {
    window.challanApp.speakEnglishHelp();
}

function toggleVoiceInput() {
    window.challanApp.toggleVoiceInput();
}

function toggleKeypadVoiceInput() {
    window.challanApp.toggleKeypadVoiceInput();
}

function hearEnteredAmount() {
    window.challanApp.hearEnteredAmount();
}

// Modal close on outside click
window.onclick = function(event) {
    const modal = document.getElementById('help-modal');
    if (event.target === modal) {
        closeHelp();
    }
    ['language-modal', 'accessibility-modal'].forEach((id) => {
        const preferenceModal = document.getElementById(id);
        if (event.target === preferenceModal) closePreferences(id);
    });
}
