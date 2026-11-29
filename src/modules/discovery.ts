import { Capacitor } from '@capacitor/core';
import { Mdns } from 'capacitor-mdns';

const SERVICE_TYPE = '_omniplayr._tcp.';

export type DiscoveredServer = {
    id: string;
    name: string;
    address: string;
    port: number;
    protocol: 'http' | 'https';
    url: string;
};

export async function discoverServers(
    onUpdate: (servers: DiscoveredServer[]) => void,
    onError: (message: string) => void,
    signal: AbortSignal
) {
    if (!Capacitor.isNativePlatform()) {
        onError('Automatic discovery is only available in the mobile app.');
        return;
    }

    const servers = new Map<string, DiscoveredServer>();

    const listener = await Mdns.addListener('discover', ({ action, service }) => {
        if (signal.aborted) return;

        const id = service.txtRecord?.id || service.name;

        if (action === 'removed') {
            servers.delete(id);
            onUpdate(Array.from(servers.values()));
            return;
        }

        if (action !== 'resolved') return;

        const address = service.ipv4Addresses[0];

        if (!address || !service.port) return;

        const protocol = service.txtRecord?.protocol === 'https'
            ? 'https'
            : 'http';

        servers.set(id, {
            id,
            name: service.txtRecord?.name || service.name,
            address,
            port: service.port,
            protocol,
            url: `${protocol}://${address}:${service.port}`
        });

        onUpdate(Array.from(servers.values()));
    });

    const errorListener = await Mdns.addListener('error', error => {
        if (!signal.aborted) {
            onError(error.message);
        }
    });

    try {
        if (signal.aborted) return;

        await Mdns.watch({
            type: SERVICE_TYPE,
            domain: 'local.',
            addressFamily: 'ipv4'
        });

        if (!signal.aborted) {
            await new Promise<void>(resolve => {
                signal.addEventListener('abort', () => resolve(), {
                    once: true
                });
            });
        }
    } catch (error) {
        if (!signal.aborted) {
            onError(
                error instanceof Error
                    ? error.message
                    : 'Unable to discover servers.'
            );
        }
    } finally {
        await Mdns.unwatch({
            type: SERVICE_TYPE
        }).catch(console.error);

        await listener.remove();
        await errorListener.remove();
    }
}