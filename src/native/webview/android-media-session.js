(() => {
    if (window !== window.top || typeof OmniPlayrMedia === 'undefined') return;

    // The WebView plays the audio. Android's media card sends commands back to this same page.
    const bridge = OmniPlayrMedia;
    const handlers = new Map();
    const observed = new WeakSet();
    let metadata = null;
    let artwork = '';
    let artworkRequest = 0;
    let playbackState = 'none';
    let audio = null;
    let pluginPlayback = null;
    let scheduled = false;
    let lastMessage = '';

    function publish() {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            const hasTrack = audio && (audio.currentSrc || audio.getAttribute('src')) && !audio.error;
            const playing = hasTrack && !audio.paused && !audio.ended;
            const message = JSON.stringify({
                state: pluginPlayback?.state ?? (!hasTrack ? 'none' : playing ? 'playing' : 'paused'),
                title: metadata?.title?.slice(0, 512),
                artist: metadata?.artist?.slice(0, 512),
                album: metadata?.album?.slice(0, 512),
                artwork,
                duration: pluginPlayback?.duration ?? (hasTrack && Number.isFinite(audio.duration) ? audio.duration : 0),
                position: pluginPlayback?.position ?? (hasTrack ? audio.currentTime : 0),
                rate: !pluginPlayback && hasTrack ? audio.playbackRate : 1,
                previous: handlers.has('previoustrack'),
                next: handlers.has('nexttrack'),
            });
            if (message === lastMessage) return;
            lastMessage = message;
            bridge.postMessage(message);
        });
    }

    async function loadArtwork(images, request) {
        for (const { src } of images) {
            if (request !== artworkRequest) return;
            try {
                const image = new Image();
                image.crossOrigin = 'anonymous';
                image.src = new URL(src, document.baseURI).href;
                await image.decode();
                if (request !== artworkRequest) return;
                const canvas = document.createElement('canvas');
                const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight));
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                const context = canvas.getContext('2d');
                if (!context) return;
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                const jpeg = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
                if (jpeg && jpeg.length <= 96 * 1024) {
                    artwork = jpeg;
                    publish();
                    return;
                }
            } catch { /* The system card can use the app icon when the artwork is unavailable. */ }
        }
    }

    function observe(element) {
        if (observed.has(element)) return;
        observed.add(element);
        for (const event of ['play', 'playing', 'pause', 'ended', 'error', 'emptied', 'durationchange', 'seeked', 'ratechange']) {
            element.addEventListener(event, () => {
                if (event === 'playing') audio = element;
                if (element === audio) publish();
            });
        }
    }

    // The server uses new Audio(), which doesn't dispatch events through document.
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
        if (this instanceof HTMLAudioElement) observe(this);
        return play.apply(this, args);
    };
    document.addEventListener('playing', event => {
        if (!(event.target instanceof HTMLAudioElement)) return;
        observe(event.target);
        audio = event.target;
        publish();
    }, true);
    document.addEventListener('visibilitychange', publish);
    window.addEventListener('omniplayr:plugin-playback', event => {
        const detail = event.detail;
        if (!detail || !['playing', 'paused', 'none'].includes(detail.state)) return;
        if (detail.state === 'none') {
            pluginPlayback = null;
        } else {
            audio = null;
            pluginPlayback = detail;
        }
        publish();
    });

    const nativeSession = navigator.mediaSession;
    const session = {
        get metadata() { return metadata; },
        set metadata(value) {
            metadata = value;
            artwork = '';
            void loadArtwork(value?.artwork ?? [], ++artworkRequest);
            if (nativeSession) nativeSession.metadata = value;
            publish();
        },
        get playbackState() { return playbackState; },
        set playbackState(value) {
            if (nativeSession) nativeSession.playbackState = value;
            playbackState = value;
            publish();
        },
        setActionHandler(action, handler) {
            if (handler) handlers.set(action, handler);
            else handlers.delete(action);
            if (nativeSession) {
                try { nativeSession.setActionHandler(action, handler); } catch { /* Support varies by WebView. */ }
            }
            publish();
        },
        setPositionState(state) {
            nativeSession?.setPositionState(state);
            publish();
        },
    };
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
    if (typeof window.MediaMetadata !== 'function') {
        window.MediaMetadata = class {
            constructor(init = {}) {
                this.title = String(init.title ?? '');
                this.artist = String(init.artist ?? '');
                this.album = String(init.album ?? '');
                this.artwork = init.artwork ?? [];
            }
        };
    }

    bridge.onmessage = event => {
        const { action, seekTime } = JSON.parse(event.data);
        const handler = handlers.get(action);
        if (action === 'pause' && document.hidden && typeof pluginPlayback?.pause === 'function') {
            // The in-app fade uses animation frames, which stop while the WebView is hidden.
            pluginPlayback.pause();
        } else if (handler) {
            handler(action === 'seekto' ? { action, seekTime } : { action });
        } else if (action === 'play') {
            audio?.play().catch(() => {});
        } else if (action === 'pause') {
            audio?.pause();
        } else if (action === 'seekto' && audio && Number.isFinite(seekTime)) {
            audio.currentTime = seekTime;
        }
    };
})();
