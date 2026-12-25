// Voice System for Bank Challan Machine

const GUIDANCE_AUDIO_VERSION = '2';
const PREFERRED_VOICE_NAMES = {
    en: /\b(?:female|heera|zira|hazel|susan|samantha|karen|tessa|veena|neerja(?:neural)?)\b/i,
    ta: /\b(?:male|valluvar(?:neural)?)\b/i
};

class VoiceSystem {
    constructor() {
        this.synthesis = window.speechSynthesis;
        this.guidanceAudio = document.getElementById('guidance-audio');
        this.playbackId = 0;
        this.recognition = null;
        this.isListening = false;
        this.isSpeaking = false;
        this.currentLanguage = 'en-IN';
        this.voiceSettings = {
            rate: 0.9,
            pitch: 1.0,
            volume: 1.0
        };
        
        this.supportedLanguages = {
            'en-IN': 'English (India)',
            'hi-IN': 'Hindi (India)',
            'bn-IN': 'Bengali (India)',
            'gu-IN': 'Gujarati (India)',
            'kn-IN': 'Kannada (India)',
            'ml-IN': 'Malayalam (India)',
            'mr-IN': 'Marathi (India)',
            'pa-IN': 'Punjabi (India)',
            'ta-IN': 'Tamil (India)',
            'te-IN': 'Telugu (India)',
            'ur-IN': 'Urdu (India)'
        };
        
        this.initialize();
    }
    
    initialize() {
        this.initializeSpeechRecognition();
        this.synthesis?.getVoices();
        console.log('Voice system initialized');
    }
    
    initializeSpeechRecognition() {
        if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            this.recognition = new SpeechRecognition();
            
            // Configure recognition
            this.recognition.continuous = false;
            this.recognition.interimResults = false;
            this.recognition.lang = this.currentLanguage;
            this.recognition.maxAlternatives = 1;
            
            // Set up event handlers
            this.recognition.onstart = () => {
                this.isListening = true;
                this.onRecognitionStart();
            };
            
            this.recognition.onend = () => {
                this.isListening = false;
                this.onRecognitionEnd();
            };
            
            this.recognition.onresult = (event) => {
                const transcript = event.results[0][0].transcript;
                const confidence = event.results[0][0].confidence;
                this.onRecognitionResult(transcript, confidence);
            };
            
            this.recognition.onerror = (event) => {
                console.error('Speech recognition error:', event.error);
                this.onRecognitionError(event.error);
            };
            
            console.log('Speech recognition initialized');
        } else {
            console.warn('Speech recognition not supported');
        }
    }
    
    playPrompt(prompt, language, onError) {
        const player = this.guidanceAudio;
        if (!player) return false;

        this.stopSpeaking();
        const playback = this.playbackId;
        const source = `${player.dataset.baseUrl}${prompt}-${language}.wav?v=${GUIDANCE_AUDIO_VERSION}`;
        if (player.getAttribute('src') !== source) {
            player.src = source;
        } else {
            player.currentTime = 0;
        }

        player.play().catch((error) => {
            if (playback === this.playbackId) onError(error);
        });
        return true;
    }

    findPreferredVoice(language) {
        const locale = language.toLowerCase();
        const base = locale.split('-')[0];
        const voices = this.synthesis.getVoices()
            .filter(voice => voice.lang.toLowerCase().split('-')[0] === base);
        const namePattern = PREFERRED_VOICE_NAMES[base];
        const preferred = namePattern ? voices.filter(voice => namePattern.test(voice.name)) : [];
        const matchesLocale = voice => voice.lang.toLowerCase() === locale;
        return preferred.find(matchesLocale) || preferred[0] || voices.find(matchesLocale) || voices[0];
    }
    
    // Text-to-Speech Methods
    speak(text, options = {}) {
        if (window.challanApp?.voiceEnabled === false) return false;
        if (!this.synthesis) {
            console.warn('Speech synthesis not supported');
            return false;
        }
        
        this.stopSpeaking();
        const playback = this.playbackId;
        
        const utterance = new SpeechSynthesisUtterance(text);
        
        // Apply settings
        const settings = { ...this.voiceSettings, ...options };
        utterance.rate = settings.rate;
        utterance.pitch = settings.pitch;
        utterance.volume = settings.volume;
        utterance.lang = settings.language || this.currentLanguage;
        
        // Set voice if specified
        const voice = settings.voice || this.findPreferredVoice(utterance.lang);
        if (voice) utterance.voice = voice;
        
        // Set up event handlers
        utterance.onstart = () => {
            if (playback !== this.playbackId) return;
            this.isSpeaking = true;
            this.onSpeechStart(text);
        };
        
        utterance.onend = () => {
            if (playback !== this.playbackId) return;
            this.isSpeaking = false;
            this.onSpeechEnd(text);
        };
        
        utterance.onerror = (event) => {
            if (playback !== this.playbackId) return;
            this.isSpeaking = false;
            if (event.error === 'not-allowed') {
                this.updateSpeakingIndicator(false);
                return;
            }
            this.onSpeechError(event.error, text);
        };
        
        // Start speaking
        this.synthesis.speak(utterance);
        return true;
    }
    
    stopSpeaking() {
        this.playbackId++;
        this.guidanceAudio?.pause();
        this.synthesis?.cancel();
        this.isSpeaking = false;
        this.updateSpeakingIndicator(false);
    }
    
    // Speech-to-Text Methods
    startListening(options = {}) {
        if (!this.recognition) {
            console.warn('Speech recognition not available');
            return false;
        }
        
        if (this.isListening) {
            console.warn('Already listening');
            return false;
        }
        
        // Configure options
        if (options.language) {
            this.recognition.lang = options.language;
        }
        
        if (options.continuous !== undefined) {
            this.recognition.continuous = options.continuous;
        }
        
        try {
            this.stopSpeaking();
            this.recognition.start();
            return true;
        } catch (error) {
            console.error('Error starting speech recognition:', error);
            return false;
        }
    }
    
    stopListening() {
        if (this.recognition && this.isListening) {
            this.recognition.stop();
        }
    }
    
    // Event Handlers
    onSpeechStart(text) {
        console.log('Started speaking:', text);
        // Update UI if needed
        this.updateSpeakingIndicator(true);
    }
    
    onSpeechEnd(text) {
        console.log('Finished speaking:', text);
        // Update UI if needed
        this.updateSpeakingIndicator(false);
    }
    
    onSpeechError(error, text) {
        console.error('Speech error:', error, 'for text:', text);
        this.updateSpeakingIndicator(false);
    }
    
    onRecognitionStart() {
        console.log('Started listening');
        this.updateListeningIndicator(true);
    }
    
    onRecognitionEnd() {
        console.log('Stopped listening');
        this.updateListeningIndicator(false);
    }
    
    onRecognitionResult(transcript, confidence) {
        console.log('Recognition result:', transcript, 'Confidence:', confidence);
        this.processVoiceCommand(transcript, confidence);
    }
    
    onRecognitionError(error) {
        console.error('Recognition error:', error);
        this.updateListeningIndicator(false);
        
        const errorMessage = this.getRecognitionErrorMessage(error);
        window.challanApp.showNotification(errorMessage, 'error');
    }
    
    getRecognitionErrorMessage(error) {
        const errorMessages = {
            'no-speech': 'No speech detected. Please try again.',
            'audio-capture': 'Microphone not available. Please check your microphone.',
            'not-allowed': 'Microphone permission denied. Please allow microphone access.',
            'network': 'Network error occurred. Please check your connection.',
            'service-not-allowed': 'Speech recognition service not allowed.'
        };
        
        return errorMessages[error] || 'Speech recognition failed. Please try again.';
    }
    
    // Voice Command Processing
    processVoiceCommand(transcript, confidence) {
        const command = transcript.toLowerCase().trim();
        
        // Handle navigation commands
        if (this.handleNavigationCommand(command)) {
            return;
        }
        
        // Handle amount commands
        if (this.handleAmountCommand(command)) {
            return;
        }
        
        // Handle help commands
        if (this.handleHelpCommand(command)) {
            return;
        }
        
        // Unknown command
        this.handleUnknownCommand(command);
    }
    
    handleNavigationCommand(command) {
        const navigationCommands = {
            'go back': () => window.challanApp.goBack(),
            'back': () => window.challanApp.goBack(),
            'home': () => window.challanApp.showScreen('welcome-screen'),
            'main menu': () => window.challanApp.showScreen('welcome-screen'),
            'help': () => window.challanApp.showHelp(),
            'cancel': () => this.stopListening(),
            'stop': () => this.stopListening()
        };
        
        for (const [keyword, action] of Object.entries(navigationCommands)) {
            if (command.includes(keyword)) {
                action();
                return true;
            }
        }
        
        return false;
    }
    
    handleAmountCommand(command) {
        // Extract amount from command
        const amount = this.extractAmountFromText(command);
        
        if (amount > 0) {
            window.challanApp.setAmount(amount);
            return true;
        }
        
        return false;
    }
    
    handleHelpCommand(command) {
        const helpCommands = [
            'help',
            'what can i say',
            'commands',
            'instructions'
        ];
        
        if (helpCommands.some(helpCmd => command.includes(helpCmd))) {
            this.provideHelpInstructions();
            return true;
        }
        
        return false;
    }
    
    handleUnknownCommand(command) {
        console.log('Unknown command:', command);
        this.speak('I did not understand that. Please say help for instructions.');
    }
    
    provideHelpInstructions() {
        const instructions = [
            'You can say: go back, home, help, or stop to control the application.',
            'For amounts, say: one hundred rupees, five hundred, or two thousand.',
            'You can also say: scan barcode, or print challan when available.'
        ];
        
        this.speak(instructions.join(' '));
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
        
        // Look for direct numbers first
        const numberMatch = text.match(/\d+/);
        if (numberMatch) {
            return parseInt(numberMatch[0]);
        }
        
        // Convert words to numbers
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
    
    // UI Update Methods
    updateSpeakingIndicator(speaking) {
        const voiceBtn = document.getElementById('voice-btn');
        if (voiceBtn) {
            if (speaking) {
                voiceBtn.classList.add('speaking');
            } else {
                voiceBtn.classList.remove('speaking');
            }
        }
    }
    
    updateListeningIndicator(listening) {
        const voiceBtn = document.getElementById('voice-btn');
        const voiceStatus = document.getElementById('voice-status');
        
        if (voiceBtn) {
            if (listening) {
                voiceBtn.classList.add('listening');
            } else {
                voiceBtn.classList.remove('listening');
            }
        }
        
        if (voiceStatus) {
            const statusIndicator = voiceStatus.querySelector('.status-indicator');
            const statusText = voiceStatus.querySelector('.status-text');
            
            if (listening) {
                statusIndicator.classList.add('active');
                statusText.textContent = 'Listening...';
            } else {
                statusIndicator.classList.remove('active');
                statusText.textContent = 'Ready to listen';
            }
        }
    }
    
    // Utility Methods
    setLanguage(language) {
        if (this.supportedLanguages[language]) {
            this.currentLanguage = language;
            
            // Update recognition language
            if (this.recognition) {
                this.recognition.lang = language;
            }
            
            return true;
        }
        
        return false;
    }
    
    getSupportedLanguages() {
        return { ...this.supportedLanguages };
    }
    
    updateSettings(settings) {
        if (settings.rate !== undefined) {
            this.voiceSettings.rate = Math.max(0.1, Math.min(10, settings.rate));
        }
        
        if (settings.pitch !== undefined) {
            this.voiceSettings.pitch = Math.max(0, Math.min(2, settings.pitch));
        }
        
        if (settings.volume !== undefined) {
            this.voiceSettings.volume = Math.max(0, Math.min(1, settings.volume));
        }
        
        if (settings.language) {
            this.setLanguage(settings.language);
        }
    }
    
    getSettings() {
        return {
            ...this.voiceSettings,
            language: this.currentLanguage
        };
    }
    
    // Pre-defined speech methods
    speakWelcome() {
        const messages = [
            'Welcome to Bank Challan Machine',
            'Please select a transaction type to begin',
            'You can choose deposit or withdrawal'
        ];
        
        messages.forEach((message, index) => {
            setTimeout(() => this.speak(message), index * 2000);
        });
    }
    
    speakTransactionType(type) {
        const messages = {
            'deposit': 'You selected deposit. Please enter your account number.',
            'withdrawal': 'You selected withdrawal. Please enter your account number.'
        };
        
        this.speak(messages[type] || 'Transaction selected');
    }
    
    speakAmount(amount) {
        this.speak(`Amount set to ${amount} rupees`);
    }
    
    speakConfirmation() {
        this.speak('Please confirm your transaction details before proceeding.');
    }
    
    speakSuccess() {
        this.speak('Transaction completed successfully. Your challan has been generated.');
    }
    
    speakError(error) {
        this.speak(`Error: ${error}. Please try again.`);
    }
    
    speakHelp() {
        this.provideHelpInstructions();
    }
    
    // Status Methods
    isVoiceEnabled() {
        return !!(this.synthesis && this.recognition);
    }
    
    isCurrentlySpeaking() {
        return this.isSpeaking;
    }
    
    isCurrentlyListening() {
        return this.isListening;
    }
    
    // Cleanup
    destroy() {
        this.stopSpeaking();
        this.stopListening();
    }
}

// Initialize voice system
window.voiceSystem = new VoiceSystem();

// Global functions for HTML onclick handlers
function toggleVoiceInput() {
    if (window.voiceSystem.isCurrentlyListening()) {
        window.voiceSystem.stopListening();
    } else {
        window.voiceSystem.startListening();
    }
}

// Make voice system globally accessible for the main app
window.VoiceSystem = VoiceSystem;
