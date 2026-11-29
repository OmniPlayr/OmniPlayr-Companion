(() => {
    if (window.top !== window || !window.OmniPlayrStatusBar) return;

    let frame = 0;
    let lastMessage;
    let lastSurface;
    let surfaceColor;
    const chip = document.createElement('canvas');
    chip.width = chip.height = 1;
    const context = chip.getContext('2d', { willReadFrequently: true });

    function update() {
        frame = 0;
        let message;
        if (/^\/login\/?$/.test(location.pathname) || document.querySelector('.login__screen, .account-select')) {
            message = 'sample';
        } else {
            const surface = getComputedStyle(document.documentElement).getPropertyValue('--clr-surface-a0').trim();
            if (!surface || !context) return;
            if (surface !== lastSurface) {
                // Transparent themes are composited against the native WebView background.
                context.fillStyle = '#161616';
                context.fillRect(0, 0, 1, 1);
                context.fillStyle = surface;
                context.fillRect(0, 0, 1, 1);
                const rgb = context.getImageData(0, 0, 1, 1).data.slice(0, 3);
                surfaceColor = '#' + Array.from(rgb, value => value.toString(16).padStart(2, '0')).join('');
                lastSurface = surface;
            }
            message = surfaceColor;
        }

        if (message !== lastMessage) {
            window.OmniPlayrStatusBar.postMessage(message);
            lastMessage = message;
        }
    }

    function scheduleUpdate() {
        if (!frame) frame = requestAnimationFrame(update);
    }

    const observer = new MutationObserver(scheduleUpdate);
    observer.observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-theme', 'class', 'style'],
    });
    document.addEventListener('load', scheduleUpdate, true);
    window.addEventListener('popstate', scheduleUpdate);
    window.addEventListener('pageshow', () => {
        lastMessage = undefined;
        scheduleUpdate();
    });
    scheduleUpdate();
})();
