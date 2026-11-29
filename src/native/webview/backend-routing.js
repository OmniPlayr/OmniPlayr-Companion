(function (backendUrl, frontendOrigin) {
    if (window.top !== window || location.origin !== frontendOrigin) return;

    const backend = new URL(backendUrl);
    const original = new URL(frontendOrigin);
    if (['8223', '8323', '8523'].includes(original.port)) original.port = '8224';

    function map(value, websocket = false) {
        try {
            const url = new URL(String(value), location.href);
            const httpOrigin = url.origin.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
            if (httpOrigin !== frontendOrigin && httpOrigin !== original.origin) return value;
            if (!/^\/api(?:\/|$)/.test(url.pathname) && !(websocket && /^\/ws(?:\/|$)/.test(url.pathname))) return value;

            const target = new URL(backend.origin);
            target.pathname = backend.pathname.replace(/\/$/, '') + url.pathname;
            target.search = url.search;
            target.hash = url.hash;
            if (websocket) target.protocol = backend.protocol === 'https:' ? 'wss:' : 'ws:';
            return target.href;
        } catch {
            return value;
        }
    }

    const fetch = window.fetch;
    window.fetch = function (input, init) {
        if (input instanceof Request) {
            const mapped = map(input.url);
            if (mapped !== input.url) input = new Request(mapped, input);
        } else {
            input = map(input);
        }
        return fetch.call(window, input, init);
    };

    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...args) {
        return open.call(this, method, map(url), ...args);
    };

    window.WebSocket = new Proxy(window.WebSocket, {
        construct(target, args) {
            args[0] = map(args[0], true);
            return Reflect.construct(target, args);
        }
    });
})
