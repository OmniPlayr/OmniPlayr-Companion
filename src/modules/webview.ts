import { registerPlugin } from '@capacitor/core';
import {
    loadServer,
    checkServer,
    authenticateServer,
    saveServer,
    resolveBackendUrl,
    type ConfirmHttpPassword,
    type ServerConnection,
    type ServerToken
} from './servers';

type CompleteToken = ServerToken & {
    access_token_expires: string;
    refresh_token_expires: string;
};

type SavedServer = ServerConnection & {
    token: ServerToken;
    password: string | null;
};

export type OpenOmniPlayrWebViewOptions = {
    serverName: string;
    frontendUrl: string;
    backendUrl: string;
    accessToken: string;
    refreshToken: string;
    accessTokenExpires: string;
    refreshTokenExpires: string;
};

const NativeWebView = registerPlugin<{
    open(options: OpenOmniPlayrWebViewOptions): Promise<void>;
}>('OmniPlayrWebView');

function hasCompleteToken(token: ServerToken): token is CompleteToken {
    const value = token as Partial<CompleteToken>;
    return typeof value.access_token === 'string' && !!value.access_token &&
        typeof value.refresh_token === 'string' && !!value.refresh_token &&
        typeof value.access_token_expires === 'string' &&
        Number.isFinite(Date.parse(value.access_token_expires)) &&
        typeof value.refresh_token_expires === 'string' &&
        Number.isFinite(Date.parse(value.refresh_token_expires));
}

export async function openOmniPlayrWebView(options: OpenOmniPlayrWebViewOptions) {
    await NativeWebView.open(options);
}

export async function getSavedServer(): Promise<SavedServer | null> {
    const value = await loadServer();
    if (value == null) return null;
    if (typeof value !== 'object' || !('url' in value) || !('token' in value)) {
        throw new Error('Saved server configuration is invalid.');
    }
    return value as SavedServer;
}

async function openServer(server: ServerConnection, token: CompleteToken) {
    await openOmniPlayrWebView({
        serverName: server.name,
        frontendUrl: server.url,
        backendUrl: resolveBackendUrl(server),
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        accessTokenExpires: token.access_token_expires,
        refreshTokenExpires: token.refresh_token_expires
    });
}

export async function openSavedServer(confirmHttpPassword: ConfirmHttpPassword) {
    const server = await getSavedServer();
    if (!server) throw new Error('No saved server found.');
    if (!hasCompleteToken(server.token) || Date.parse(server.token.access_token_expires) <= Date.now()) {
        await reconnectServer(confirmHttpPassword);
        return;
    }
    await openServer(server, server.token);
}

export async function reconnectServer(confirmHttpPassword: ConfirmHttpPassword, passwordOverride?: string) {
    const server = await getSavedServer();
    if (!server) throw new Error('No saved server found.');
    const result = await checkServer(server);
    const password = passwordOverride ?? server.password;
    if (result.passwordRequired && !password) throw new Error('Server password required.');
    const token = result.passwordRequired ? await authenticateServer(server, password!, confirmHttpPassword) : result.token;
    if (!hasCompleteToken(token)) throw new Error('The server did not return complete authentication credentials.');
    if (Date.parse(token.access_token_expires) <= Date.now()) throw new Error('The server returned an expired access token. Check the server and device clocks.');
    await saveServer(server, token, result.passwordRequired ? password : null);
    await openServer(server, token);
}
