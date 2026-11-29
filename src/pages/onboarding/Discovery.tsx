import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Server } from 'lucide-react';
import {
    discoverServers,
    type DiscoveredServer
} from '../../modules/discovery';
import logo from '../../native/webview/logo.svg';
import '../../styles/onboarding/Discovery.css';

type DiscoveryProps = {
    active: boolean;
    onBack: () => void;
    onServerSelected: (server: DiscoveredServer) => void;
    onManualConnection: () => void;
};

function Discovery({
    active,
    onBack,
    onServerSelected,
    onManualConnection
}: DiscoveryProps) {
    const [servers, setServers] = useState<DiscoveredServer[]>([]);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!active) return;

        const controller = new AbortController();

        discoverServers(
            setServers,
            setError,
            controller.signal
        ).catch(console.error);

        return () => {
            controller.abort();
        };
    }, [active]);

    return (
        <div className='onboarding-discovery'>
            <div className='onboarding-discovery-top'>
                <div className='onboarding-header'>
                    <ArrowLeft
                        className='onboarding-back'
                        onClick={onBack}
                    />
                </div>

                <h1 className='onboarding-discovery-title'>
                    {servers.length > 0
                        ? 'Select your server'
                        : 'Finding your server'}
                </h1>
            </div>

            <div className='onboarding-discovery-content'>
                {servers.length === 0 ? (
                    <>
                        <div className='onboarding-discovery-scanner-container'>
                            <div className='onboarding-discovery-scanner'>
                                {!error && (
                                    <>
                                        <div className='onboarding-discovery-ripple' />
                                        <div className='onboarding-discovery-ripple' />
                                        <div className='onboarding-discovery-ripple' />
                                    </>
                                )}

                                <img
                                    src={logo}
                                    className='onboarding-discovery-logo'
                                    alt='OmniPlayr'
                                />
                            </div>
                        </div>

                        <p className='onboarding-discovery-description'>
                            {error || (
                                'Make sure your OmniPlayr server is running and connected to the same network as your device.'
                            )}
                        </p>
                    </>
                ) : (
                    <div className='onboarding-discovery-servers'>
                        {servers.map(server => (
                            <button
                                key={server.id}
                                data-type='secondary'
                                className='onboarding-discovery-server'
                                onClick={() => onServerSelected(server)}
                            >
                                <div className='onboarding-discovery-server-icon'>
                                    <Server size={25} />
                                </div>

                                <div className='onboarding-discovery-server-info'>
                                    <span className='onboarding-discovery-server-name'>
                                        {server.name}
                                    </span>

                                    <span className='onboarding-discovery-server-address'>
                                        {server.url}
                                    </span>
                                </div>

                                <ChevronRight
                                    className='onboarding-discovery-server-arrow'
                                    size={22}
                                />
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className='onboarding-discovery-bottom'>
                <button
                    className='onboarding-discovery-manual-button'
                    data-type='secondary'
                    onClick={onManualConnection}
                >
                    Connect manually
                </button>
            </div>
        </div>
    );
}

export default Discovery;
