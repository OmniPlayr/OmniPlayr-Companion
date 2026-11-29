(function () {
    if (window.top !== window) return;

    const maxBytes = 32 * 1024 * 1024;

    async function save(anchor) {
        try {
            // Start reading before the caller can revoke the object URL.
            const response = await fetch(anchor.href);
            const blob = await response.blob();
            if (blob.size > maxBytes) throw new Error('File is too large');
            const reader = new FileReader();
            reader.addEventListener('load', () => {
                OmniPlayrDownload.postMessage(JSON.stringify({
                    name: anchor.download,
                    mime: blob.type,
                    data: reader.result.split(',')[1]
                }));
            });
            reader.addEventListener('error', showError);
            reader.readAsDataURL(blob);
        } catch {
            showError();
        }
    }

    function showError() {
        OmniPlayrDownload.postMessage('error');
    }

    function isDownload(anchor) {
        return anchor?.hasAttribute('download') && /^(blob|data):/.test(anchor.href);
    }

    window.addEventListener('click', event => {
        const anchor = event.target?.closest?.('a[href]');
        if (event.defaultPrevented || !isDownload(anchor)) return;
        event.preventDefault();
        void save(anchor);
    });

    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
        if (this.isConnected || !isDownload(this)) return click.call(this);
        void save(this);
    };
})();
