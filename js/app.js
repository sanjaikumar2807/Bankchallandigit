// Bank Challan Machine - Main Application JavaScript

const GUIDANCE_MESSAGES = {
    welcome: 'Welcome to Bank Challan Service. Please select a transaction type to begin.',
    deposit: 'You selected Deposit. Please enter your account number.',
    withdrawal: 'You selected Withdrawal. Please enter your account number.',
    amount: 'Please enter the amount using the keypad or voice input.',
    confirm: 'Please confirm your transaction details.',
    receipt: 'Challan generated successfully. You can now print or save your challan as a PDF.'
};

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
            timestamp: null
        };
        this.sessionTimer = 300; // 5 minutes in seconds
        this.sessionInterval = null;
        this.voiceEnabled = true;
        this.currentLanguage = 'en';
        this.isLoading = false;
        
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

        document.getElementById('welcome-voice-button')?.addEventListener('click', () => this.speakWelcome(true));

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
                
                // When exactly 12 digits are typed, automatically fetch customer name
                if (rawVal.length === 12) {
                    this.fetchCustomerByAccountNumber(rawVal);
                } else {
                    const badge = document.getElementById('account-lookup-badge');
                    if (badge && rawVal.length < 12) {
                        badge.style.display = 'none';
                    }
                    if (rawVal.length !== 12) {
                        this._lastFetchedAccount = null;
                    }
                }
            });

            accountInput.addEventListener('blur', (e) => {
                const rawVal = (e.target.dataset.actualValue || e.target.value).replace(/[^0-9]/g, '');
                if (rawVal.length === 12) {
                    this.fetchCustomerByAccountNumber(rawVal);
                }
            });

            accountInput.addEventListener('paste', (e) => {
                setTimeout(() => {
                    const rawVal = e.target.value.replace(/[^0-9]/g, '');
                    if (rawVal.length === 12) {
                        this.fetchCustomerByAccountNumber(rawVal);
                    }
                }, 50);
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
                const value = e.target.value.trim();
                const isValidDecimal = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value);
                this.transactionData.amount = isValidDecimal ? Number(value) : 0;
                this.updateAmountDisplay(this.transactionData.amount, false);
            });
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
            datetimeElement.textContent = now.toLocaleString('en-IN', options);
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
            sessionElement.textContent = `Session: ${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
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
            this.showNotification(`Session expiring in ${this.sessionTimer} seconds`, 'warning');
            if (this.voiceEnabled) {
                this.speakText(`Session expiring in ${this.sessionTimer} seconds`);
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
        this.updateAmountDisplay(0);
    }
    
    // Screen Management
    showScreen(screenId) {
        window.voiceSystem?.stopSpeaking();
        if (screenId !== 'account-screen') window.stopScanner?.();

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
                this.playGuidance(this.transactionData.type);
                break;
            case 'amount-screen':
                this.resetAmountInput();
                this.playGuidance('amount');
                break;
            case 'confirmation-screen':
                this.populateConfirmationDetails();
                this.playGuidance('confirm');
                break;
        }
    }
    
    // Transaction Flow
    selectTransactionType(type) {
        this.transactionData.type = type;
        this.showScreen('account-screen');
    }
    
    proceedToAmount() {
        // Validate account details
        const accountNumber = document.getElementById('account-number').value.replace(/\s/g, '');
        const confirmAccountNumber = document.getElementById('confirm-account-number').value;
        const accountHolderName = document.getElementById('account-holder-name').value.trim();
        
        if (!accountNumber || accountNumber.length !== 12) {
            this.showNotification('Please enter a valid 12-digit account number', 'error');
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
        this.showScreen('amount-screen');
    }
    
    // Amount Input Methods
    setInputMethod(method) {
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
        if (parseInt(newAmount) > 999999) {
            this.showNotification('Maximum amount exceeded', 'warning');
            return;
        }
        
        this.transactionData.amount = parseInt(newAmount);
        this.updateAmountDisplay(this.transactionData.amount);
        
        // Voice feedback for large amounts
        if (this.voiceEnabled && this.transactionData.amount > 0 && this.transactionData.amount % 1000 === 0) {
            this.speakNumber(this.transactionData.amount);
        }
    }
    
    setAmount(amount) {
        this.transactionData.amount = amount;
        this.updateAmountDisplay(amount);
        
        if (this.voiceEnabled) {
            this.speakNumber(amount);
        }
    }
    
    clearAmount() {
        this.transactionData.amount = 0;
        this.updateAmountDisplay(0);
    }
    
    updateAmountDisplay(amount, syncTextInput = true) {
        const displayElement = document.getElementById('amount-display');
        if (displayElement) {
            displayElement.textContent = (Number(amount) || 0).toLocaleString('en-IN');
        }
        
        // Update text input if visible
        const textInput = document.getElementById('amount-text-input');
        if (syncTextInput && textInput && document.getElementById('text-input').classList.contains('active')) {
            textInput.value = amount;
        }
    }
    
    resetAmountInput() {
        this.transactionData.amount = 0;
        this.updateAmountDisplay(0);
        
        // Reset to keypad input
        this.setInputMethod('keypad');
    }
    
    proceedToConfirmation() {
        const amount = this.transactionData.amount;
        if (!(amount > 0 && amount <= 1000000)) {
            this.showNotification('Enter ₹0.01 to ₹10,00,000 with up to two decimal places.', 'error');
            this.shakeElement('amount-display');
            return;
        }
        
        // Set timestamp
        this.transactionData.timestamp = new Date().toISOString();
        
        // Show confirmation screen
        this.showScreen('confirmation-screen');
    }
    
    populateConfirmationDetails() {
        // Update confirmation screen with transaction details
        const confirmCheckbox = document.getElementById('confirm-checkbox');
        if (confirmCheckbox) confirmCheckbox.checked = false;

        const typeElement = document.getElementById('confirm-type');
        const accountElement = document.getElementById('confirm-account');
        const nameElement = document.getElementById('confirm-name');
        const amountElement = document.getElementById('confirm-amount');
        const datetimeElement = document.getElementById('confirm-datetime');
        
        if (typeElement) {
            const typeNames = {
                'deposit': 'Deposit',
                'withdrawal': 'Withdrawal'
            };
            typeElement.textContent = typeNames[this.transactionData.type] || '-';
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
            datetimeElement.textContent = date.toLocaleString('en-IN');
        }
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
                <p class="loading-message">${message}</p>
            </div>
        `;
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
        if (clean.length !== 12) return null;
        
        // Prevent duplicate calls if already fetched
        if (this._lastFetchedAccount === clean) return null;
        
        const nameInput = document.getElementById('account-holder-name');
        const confirmInput = document.getElementById('confirm-account-number');
        const badge = document.getElementById('account-lookup-badge');
        const accountInput = document.getElementById('account-number');
        const transactionData = this.transactionData;
        const lookupIsCurrent = () => this.transactionData === transactionData
            && accountInput?.value.replace(/[^0-9]/g, '') === clean;
        
        if (badge) {
            badge.style.display = 'inline-flex';
            badge.className = 'account-lookup-badge loading';
            badge.innerHTML = '<span>⏳</span> <span>Looking up customer details...</span>';
        }
        
        try {
            const response = await fetch(`${this.API_BASE_URL}/transaction/validate/?account_number=${encodeURIComponent(clean)}`, {
                headers: { 'Accept': 'application/json' }
            });
            const data = await response.json();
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
                
                // Display success badge
                if (badge) {
                    const typeDisplay = customer.account_type ? customer.account_type.toUpperCase() : 'SAVINGS';
                    const balanceDisplay = (customer.balance !== undefined) 
                        ? ` &bull; Balance: ₹${Number(customer.balance).toLocaleString('en-IN')}` 
                        : '';
                    badge.className = 'account-lookup-badge success';
                    badge.innerHTML = `<span>✓</span> <span><strong>${escapeChallanText(customer.account_holder_name)}</strong> (${escapeChallanText(typeDisplay)}${balanceDisplay})</span>`;
                }
                
                this.showNotification(`Account verified: ${customer.account_holder_name}`, 'success');
                if (this.voiceEnabled) {
                    this.speakText('Account verified.');
                }
                return customer;
            } else {
                // If not in database, give user clear feedback
                if (badge) {
                    badge.className = 'account-lookup-badge warning';
                    badge.innerHTML = `<span>ℹ</span> <span>New account number. Please enter account holder name.</span>`;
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
                this.showNotification(result.error || 'Barcode not found', 'error');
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
                this.playGuidance('receipt');
            } else {
                this.showNotification(result.error || 'Failed to generate challan', 'error');
                this.speakText('Failed to generate challan. ' + (result.error || ''));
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
                    <h2>Bank Challan Receipt</h2>
                    <p>Academic Prototype · Simulated Transaction</p>
                </div>
                <div class="challan-number">
                    <p>Challan No: ${challanNumber}</p>
                    <p class="barcode-ref">Lookup reference: ${escapeChallanText(barcodeReference)}</p>
                </div>
            </div>
            
            <div class="challan-details">
                <div class="section">
                    <h3>Transaction Details</h3>
                    <div class="detail-grid">
                        <div class="detail-item">
                            <label>Transaction Type:</label>
                            <span>${escapeChallanText(txn.type || this.transactionData.type)}</span>
                        </div>
                        <div class="detail-item">
                            <label>Transaction ID:</label>
                            <span>${escapeChallanText(txn.transaction_id || 'N/A')}</span>
                        </div>
                        <div class="detail-item">
                            <label>Date:</label>
                            <span>${escapeChallanText(txn.date || '—')}</span>
                        </div>
                        <div class="detail-item">
                            <label>Time:</label>
                            <span>${escapeChallanText(txn.time || '—')}</span>
                        </div>
                    </div>
                </div>
                
                <div class="section">
                    <h3>Account Information</h3>
                    <div class="detail-grid">
                        <div class="detail-item">
                            <label>Account Number:</label>
                            <span>${escapeChallanText(formattedAccount)}</span>
                        </div>
                        <div class="detail-item">
                            <label>Account Holder:</label>
                            <span>${escapeChallanText(acct.account_holder_name || this.transactionData.accountHolderName)}</span>
                        </div>
                    </div>
                </div>
                
                <div class="section amount-section">
                    <h3>Amount Details</h3>
                    <div class="amount-breakdown">
                        <div class="amount-row">
                            <label>Principal Amount:</label>
                            <span>₹${amount}</span>
                        </div>
                        <div class="amount-row">
                            <label>Processing Fee:</label>
                            <span>₹0.00</span>
                        </div>
                        <div class="amount-row total">
                            <label>Total Amount:</label>
                            <span>₹${amount}</span>
                        </div>
                    </div>
                </div>
            </div>
            
            <div class="challan-footer">
                <div class="receipt-qr" id="challan-qr"></div>
                <div class="verification-info">
                    <p>Demo receipt for academic evaluation only.</p>
                </div>
            </div>
        `;
        
        challanDocument.innerHTML = challanHTML;
        const qrContainer = document.getElementById('challan-qr');
        if (qrContainer && barcodeReference && window.ZXingBrowser?.BrowserQRCodeSvgWriter) {
            try {
                const qr = new window.ZXingBrowser.BrowserQRCodeSvgWriter().write(barcodeReference, 120, 120);
                qr.setAttribute('role', 'img');
                qr.setAttribute('aria-label', 'Challan lookup QR code');
                qr.style.backgroundColor = 'white';
                qrContainer.appendChild(qr);
            } catch (error) {
                console.warn('Could not render the receipt QR code.', error);
            }
        }
    }
    
    // Voice System
    initializeVoice() {
        this.voiceAvailable = Boolean(window.voiceSystem?.guidanceAudio
            || (window.speechSynthesis && window.SpeechSynthesisUtterance));
        this.voiceEnabled = this.voiceAvailable;
    }

    speakWelcome(requested = false) {
        this.playGuidance('welcome', requested);
    }

    playGuidance(prompt, requested = false) {
        const text = GUIDANCE_MESSAGES[prompt];
        if (!this.voiceEnabled || !text) return;

        const fallback = () => {
            if (!this.speakText(text) && requested) {
                this.showNotification('Voice playback is unavailable on this device.', 'warning');
            }
        };

        const started = window.voiceSystem?.playPrompt(prompt, this.currentLanguage, (error) => {
            if (error.name === 'NotAllowedError') {
                if (requested) this.showNotification('Allow sound for this site, then tap Hear welcome again.', 'warning');
                return;
            }
            fallback();
        });
        if (!started) fallback();
    }

    updateVoiceControls() {
        const welcomeButton = document.getElementById('welcome-voice-button');
        if (welcomeButton) welcomeButton.hidden = !this.voiceEnabled;
        const voiceToggle = document.getElementById('voice-toggle');
        if (voiceToggle) {
            voiceToggle.checked = this.voiceEnabled;
            voiceToggle.disabled = !this.voiceAvailable;
        }
    }
    
    speakText(text) {
        if (!this.voiceEnabled) return false;

        const spokenText = this.currentLanguage === 'ta' ? this.translateSpeech(text) : text;
        if (window.voiceSystem && window.voiceSystem.speak) {
            return window.voiceSystem.speak(spokenText, { language: this.currentLanguage === 'ta' ? 'ta-IN' : 'en-IN' });
        }
        if (!window.speechSynthesis) return false;
        
        // Cancel any ongoing speech
        window.speechSynthesis.cancel();
        
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = this.currentLanguage === 'ta' ? 'ta-IN' : 'en-IN';
        utterance.rate = 0.9;
        utterance.pitch = 1;
        utterance.volume = 1;
        
        window.speechSynthesis.speak(utterance);
        return true;
    }

    translateSpeech(text) {
        const translations = {
            [GUIDANCE_MESSAGES.welcome]: 'வங்கி சலான் சேவைக்கு வரவேற்கிறோம். தொடங்க ஒரு பரிவர்த்தனை வகையைத் தேர்ந்தெடுக்கவும்.',
            [GUIDANCE_MESSAGES.deposit]: 'பணம் செலுத்தல் தேர்ந்தெடுக்கப்பட்டது. உங்கள் கணக்கு எண்ணை உள்ளிடவும்.',
            [GUIDANCE_MESSAGES.withdrawal]: 'பணம் எடுத்தல் தேர்ந்தெடுக்கப்பட்டது. உங்கள் கணக்கு எண்ணை உள்ளிடவும்.',
            [GUIDANCE_MESSAGES.amount]: 'விசைப்பலகை அல்லது குரல் உள்ளீட்டைப் பயன்படுத்தி தொகையை உள்ளிடவும்.',
            [GUIDANCE_MESSAGES.confirm]: 'உங்கள் பரிவர்த்தனை விவரங்களை உறுதிப்படுத்தவும்.',
            [GUIDANCE_MESSAGES.receipt]: 'சலான் வெற்றிகரமாக உருவாக்கப்பட்டது. அதை அச்சிடலாம் அல்லது பி டி எப் ஆக சேமிக்கலாம்.',
            'Account verified.': 'கணக்கு சரிபார்க்கப்பட்டது.',
            'Please say the amount clearly': 'தொகையைத் தெளிவாகக் கூறவும்.',
            'Could not understand the amount. Please try again.': 'தொகையைப் புரிந்துகொள்ள முடியவில்லை. மீண்டும் முயற்சிக்கவும்.'
        };
        if (translations[text]) return translations[text];
        if (text.startsWith('Amount set to ')) {
            return `தொகை ${text.replace(/[^0-9]/g, '')} ரூபாய் என அமைக்கப்பட்டது.`;
        }
        if (text.startsWith('Session expiring in ')) {
            return `அமர்வு ${text.replace(/[^0-9]/g, '')} விநாடிகளில் முடிவடைகிறது.`;
        }
        return text;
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
    
    speakNumber(number) {
        if (this.currentLanguage === 'ta' || !Number.isInteger(number)) {
            this.speakText(this.currentLanguage === 'ta' ? `${number} ரூபாய்` : `${number} rupees`);
            return;
        }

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
            
            return num.toString();
        };
        
        const words = numberToWords(number);
        this.speakText(`${words} rupees`);
    }
    
    // Voice Input for Amount
    toggleVoiceInput() {
        const voiceBtn = document.getElementById('voice-btn');
        const voiceStatus = document.getElementById('voice-status');
        
        if (!this.recognition) {
            this.initSpeechRecognition();
        }
        
        if (this.isListening) {
            this.stopVoiceInput();
        } else {
            this.startVoiceInput();
        }
    }
    
    initSpeechRecognition() {
        if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            this.recognition = new SpeechRecognition();
            
            this.recognition.continuous = false;
            this.recognition.interimResults = false;
            this.recognition.lang = 'en-IN';
            
            this.recognition.onresult = (event) => {
                const transcript = event.results[0][0].transcript;
                this.processVoiceInput(transcript);
            };
            
            this.recognition.onerror = (event) => {
                console.error('Speech recognition error:', event.error);
                this.stopVoiceInput();
                this.showNotification('Voice input failed. Please try again.', 'error');
            };
            
            this.recognition.onend = () => {
                this.stopVoiceInput();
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
        
        const voiceBtn = document.getElementById('voice-btn');
        const voiceStatus = document.getElementById('voice-status');
        const statusIndicator = voiceStatus.querySelector('.status-indicator');
        const statusText = voiceStatus.querySelector('.status-text');
        
        voiceBtn.classList.add('listening');
        statusIndicator.classList.add('active');
        statusText.textContent = 'Listening...';
        
        this.isListening = true;
        this.recognition.start();
        
        // Visual feedback
        this.speakText('Please say the amount clearly');
    }
    
    stopVoiceInput() {
        const voiceBtn = document.getElementById('voice-btn');
        const voiceStatus = document.getElementById('voice-status');
        const statusIndicator = voiceStatus.querySelector('.status-indicator');
        const statusText = voiceStatus.querySelector('.status-text');
        
        if (voiceBtn) voiceBtn.classList.remove('listening');
        if (statusIndicator) statusIndicator.classList.remove('active');
        if (statusText) statusText.textContent = 'Ready to listen';
        
        this.isListening = false;
        
        if (this.recognition) {
            this.recognition.stop();
        }
    }
    
    processVoiceInput(transcript) {
        console.log('Voice input:', transcript);
        
        // Extract amount from voice input
        const amount = this.extractAmountFromText(transcript);
        
        if (amount > 0) {
            this.setAmount(amount);
            this.showNotification(`Amount set: ₹${amount.toLocaleString('en-IN')}`, 'success');
            this.speakText(`Amount set to ${amount} rupees`);
        } else {
            this.showNotification('Could not understand the amount. Please try again.', 'warning');
            this.speakText('Could not understand the amount. Please try again.');
        }
    }
    
    extractAmountFromText(text) {
        const numberWords = {
            'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
            'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
            'eleven': 11, 'twelve': 12, 'thirteen': 13, 'fourteen': 14, 'fifteen': 15,
            'sixteen': 16, 'seventeen': 17, 'eighteen': 18, 'nineteen': 19, 'twenty': 20,
            'thirty': 30, 'forty': 40, 'fifty': 50, 'sixty': 60, 'seventy': 70,
            'eighty': 80, 'ninety': 90, 'hundred': 100, 'thousand': 1000,
            'lakh': 100000, 'crore': 10000000
        };
        
        // Look for numbers in the text
        const numberMatch = text.match(/\d+/);
        if (numberMatch) {
            return parseInt(numberMatch[0]);
        }
        
        // Convert words to numbers (simplified)
        const words = text.toLowerCase().split(' ');
        let amount = 0;
        let current = 0;
        
        for (const word of words) {
            if (numberWords[word] !== undefined) {
                const value = numberWords[word];
                if (value >= 100) {
                    current = current === 0 ? value : current * value;
                    amount += current;
                    current = 0;
                } else {
                    current += value;
                }
            }
        }
        
        return amount + current;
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
    
    showNotification(message, type = 'info') {
        document.querySelector('.notification')?.remove();
        // Create notification element
        const notification = document.createElement('div');
        notification.className = `notification notification-${type} notification-slide-in`;
        notification.setAttribute('role', type === 'error' ? 'alert' : 'status');
        notification.innerHTML = `
            <div class="notification-content">
                <span class="notification-message"></span>
                <button class="notification-close" type="button" aria-label="Dismiss notification" onclick="this.parentElement.parentElement.remove()">×</button>
            </div>
        `;
        notification.querySelector('.notification-message').textContent = message;
        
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
        const translations = {
            en: { language: 'Language', accessibility: 'Accessibility', chooseLanguage: 'Choose language', accessibilityOptions: 'Accessibility options', largeText: 'Large text', highContrast: 'High contrast', reducedMotion: 'Reduce motion', voiceGuidance: 'Voice guidance', englishHelp: 'Speak English help', hearWelcome: 'Hear welcome' },
            ta: { language: 'மொழி', accessibility: 'அணுகல்தன்மை', chooseLanguage: 'மொழியைத் தேர்ந்தெடுக்கவும்', accessibilityOptions: 'அணுகல்தன்மை விருப்பங்கள்', largeText: 'பெரிய எழுத்து', highContrast: 'உயர் மாறுபாடு', reducedMotion: 'குறைந்த இயக்கம்', voiceGuidance: 'குரல் வழிகாட்டுதல்', englishHelp: 'ஆங்கில உதவியைப் பேசவும்', hearWelcome: 'வரவேற்பைக் கேளுங்கள்' }
        };
        if (!translations[language]) return;
        this.currentLanguage = language;
        document.documentElement.lang = language === 'ta' ? 'ta' : 'en';
        document.querySelectorAll('[data-i18n]').forEach((element) => {
            element.textContent = translations[language][element.dataset.i18n];
        });
        localStorage.setItem('language', language);
        const select = document.getElementById('language-select');
        if (select) select.value = language;
        if (window.voiceSystem && window.voiceSystem.setLanguage) {
            window.voiceSystem.setLanguage(language === 'ta' ? 'ta-IN' : 'en-IN');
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
                if (window.voiceSystem) window.voiceSystem.stopSpeaking();
                else window.speechSynthesis?.cancel();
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
            this.currentLanguage = savedLanguage === 'ta' ? 'ta' : 'en';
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
    if (window.challanApp.currentScreen === 'welcome-screen') window.challanApp.speakWelcome();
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
