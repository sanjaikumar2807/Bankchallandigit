// Speech audio stays on the device, including names and amounts.
window.localSpeech = (() => {
    let engine, context, source, version = 0;
    function stop() {
        version++;
        if (source) {
            source.onended = null;
            source.stop();
            source = null;
        }
    }

    async function speak(owner, text, code) {
        stop();
        const request = version;
        try {
            context ??= new (window.AudioContext || window.webkitAudioContext)();
            if (context.state !== 'running') await context.resume();
            if (version !== request) return;
            engine ??= import('./vendor/tamil/espeak-ng.js?v=4').then(async module => {
                const lib = await module.default();
                const voice = new lib.eSpeakNGWorker();
                voice.set_rate(150);
                return voice;
            });
            const voice = await engine;
            if (version !== request) return;
            if (voice.set_voice(code) !== 0) throw new Error('Voice unavailable: ' + code);
            const chunks = [];
            voice.synthesize(text, samples => {
                if (samples.length) chunks.push(Float32Array.from(samples, x => x / 32768));
                return false;
            });
            const size = chunks.reduce((n, chunk) => n + chunk.length, 0);
            const buffer = context.createBuffer(1, size, voice.get_samplerate());
            let offset = 0;
            for (const chunk of chunks) {
                buffer.copyToChannel(chunk, 0, offset);
                offset += chunk.length;
            }
            source = context.createBufferSource();
            source.buffer = buffer;
            source.connect(context.destination);
            source.onended = () => {
                source = null;
                owner.isSpeaking = false;
                owner.onSpeechEnd(text);
            };
            source.start();
            owner.isSpeaking = true;
            owner.onSpeechStart(text);
        } catch (error) {
            engine = null;
            if (version === request) owner.onSpeechError(error.message, text);
        }
    }
    return { speak, stop };
})();
