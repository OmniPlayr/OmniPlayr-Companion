import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

export type ServerConnection = {
    id?: string;
    name: string;
    url: string;
    backendUrl?: string;
};

export type ServerToken = {
    access_token: string;
    refresh_token: string;
    password_protected: boolean;
};

export type ConfirmHttpPassword = () => Promise<'once' | 'remember' | 'cancel'>;

export function normalizeServerUrl(value: string) {
    const input = value.trim();
    if (!input) throw new Error('Enter a server address.');
    const url = new URL(input.includes('://') ? input : `http://${input}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('Enter a valid HTTP or HTTPS server address.');
    }
    return url.href.replace(/\/+$/, '');
}

export function resolveBackendUrl(server: ServerConnection) {
    if (server.backendUrl) return normalizeServerUrl(server.backendUrl);

    const url = new URL(server.url);
    const ports: Record<string, string> = {
        '8223': '8224',
        '8323': '8324',
        '8523': '8524'
    };

    if (ports[url.port]) {
        url.port = ports[url.port];
        url.pathname = '/';
    }

    return url.href.replace(/\/+$/, '');
}

async function request(
    backendUrl: string,
    path: string,
    data?: object
) {
    const url = `${backendUrl}/api${path}`;

    console.log('[OmniPlayr] Requesting:', url);

    const response = await withTimeout(
        CapacitorHttp.request({
            url,
            method: data ? 'POST' : 'GET',
            headers: {
                Accept: 'application/json',
                ...(data ? { 'Content-Type': 'application/json' } : {})
            },
            data,
            responseType: 'json',
            connectTimeout: 5000,
            readTimeout: 5000,
            disableRedirects: true
        })
    );

    console.log('[OmniPlayr] Response status:', response.status);

    let body = response.data;

    if (typeof body === 'string') {
        try {
            body = JSON.parse(body);
        } catch {
            body = null;
        }
    }

    return { ...response, data: body };
}

function isToken(value: unknown): value is ServerToken {
    if (!value || typeof value !== 'object') return false;
    const token = value as Partial<ServerToken>;
    return typeof token.access_token === 'string' && !!token.access_token &&
        typeof token.refresh_token === 'string' && !!token.refresh_token &&
        typeof token.password_protected === 'boolean';
}

export async function checkServer(server: ServerConnection) {
    const response = await request(resolveBackendUrl(server), '/server/token', {});
    if (response.status === 400 && response.data?.detail === 'Password is required') {
        return { passwordRequired: true as const };
    }
    if (response.status === 200 && isToken(response.data) && !response.data.password_protected) {
        return { passwordRequired: false as const, token: response.data };
    }
    throw new Error(`Unable to verify OmniPlayr server (HTTP ${response.status}). Check the frontend and backend addresses.`);
}

export async function authenticateServer(server: ServerConnection, password: string, confirmHttpPassword: ConfirmHttpPassword) {
    if (!password) throw new Error('Enter your server password.');
    const backendUrl = resolveBackendUrl(server);
    if (new URL(backendUrl).protocol === 'http:') {
        const key = `omniplayr.httpPasswordAllowed:${backendUrl}`;
        const allowed = await withTimeout(SecureStorage.get(key), 5000).catch(() => null);
        if (allowed !== true) {
            const choice = await confirmHttpPassword();
            if (choice === 'cancel') throw new Error('Connection cancelled.');
            if (choice === 'remember') {
                await withTimeout(SecureStorage.set(key, true), 5000);
            }
        }
    }
    const response = await request(backendUrl, '/server/token', { password });
    if (response.status === 400 && response.data?.detail === 'Invalid password') {
        throw new Error('Incorrect server password.');
    }
    if (response.status !== 200 || !isToken(response.data)) {
        throw new Error('Unable to authenticate with this server.');
    }
    return response.data;
}

export async function saveServer(
    server: ServerConnection,
    token: ServerToken,
    password: string | null
) {
    if (!Capacitor.isNativePlatform()) {
        throw new Error('Secure storage is only available in the mobile app.');
    }

    console.log('[OmniPlayr] Saving server connection');

    await withTimeout(
        SecureStorage.set('omniplayr.activeServer', {
            ...server,
            backendUrl: resolveBackendUrl(server),
            token,
            password
        }),
        5000
    );

    console.log('[OmniPlayr] Server connection saved');
}

export async function loadServer() {
    if (!Capacitor.isNativePlatform()) return null;
    return await SecureStorage.get('omniplayr.activeServer');
}

async function withTimeout<T>(
    promise: Promise<T>,
    timeout = 10000
): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;

    try {
        return await Promise.race([
            promise,
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    reject(new Error('Connection timed out.'));
                }, timeout);
            })
        ]);
    } finally {
        clearTimeout(timer!);
    }
}
