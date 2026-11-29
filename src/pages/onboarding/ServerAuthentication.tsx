import { useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, Server, LoaderCircle } from 'lucide-react';
import type { ServerConnection } from './ManualConnection';
import '../../styles/onboarding/ServerAuthentication.css';

type ServerAuthenticationProps = {
    server: ServerConnection;
    onBack: () => void;
    onConnect: (server: ServerConnection, password: string) => Promise<void>;
};

function ServerAuthentication({
    server,
    onBack,
    onConnect
}: ServerAuthenticationProps) {
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [error, setError] = useState('');

    async function handleConnect(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (connecting) return;

        setConnecting(true);
        setError('');

        try {
            await onConnect(server, password);
            setPassword('');
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : 'Unable to connect to the server.'
            );
        } finally {
            setConnecting(false);
        }
    }

    return (
        <form
            className='onboarding-authentication'
            onSubmit={handleConnect}
        >
            <div className='onboarding-authentication-top'>
                <div className='onboarding-header'>
                    <ArrowLeft
                        className='onboarding-back'
                        onClick={() => {
                            if (!connecting) {
                                setPassword('');
                                setError('');
                                onBack();
                            }
                        }}
                    />
                </div>

                <h1 className='onboarding-authentication-title'>
                    Connect to your server
                </h1>

                <div className='onboarding-authentication-server'>
                    <div className='onboarding-authentication-server-icon'>
                        <Server size={36} />
                    </div>

                    <h2 className='onboarding-authentication-server-name'>
                        {server.name}
                    </h2>

                    <span className='onboarding-authentication-server-address'>
                        {server.url}
                    </span>
                </div>

                <p className='onboarding-authentication-description'>
                    Enter your server password to connect to OmniPlayr.
                </p>

                <div className='onboarding-authentication-fields'>
                    <label className='onboarding-authentication-field'>
                        <span>Server password</span>

                        <div className='onboarding-authentication-password'>
                            <input
                                type={showPassword ? 'text' : 'password'}
                                placeholder='Server password'
                                value={password}
                                onChange={e => {
                                    setPassword(e.target.value);
                                    setError('');
                                }}
                                autoCapitalize='none'
                                autoCorrect='off'
                                spellCheck={false}
                                disabled={connecting}
                            />

                            <button
                                type='button'
                                className='onboarding-authentication-password-toggle'
                                onClick={() => setShowPassword(previous => !previous)}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                                {showPassword ? <EyeOff /> : <Eye />}
                            </button>
                        </div>
                    </label>

                    {error && (
                        <p className='onboarding-authentication-error'>
                            {error}
                        </p>
                    )}
                </div>
            </div>

            <div className='onboarding-authentication-bottom'>
                <button
                    type='submit'
                    data-type='primary'
                    className='onboarding-authentication-connect'
                    disabled={connecting}
                >
                    {connecting ? (
                        <>
                            <LoaderCircle className='onboarding-authentication-spinner' />
                            Connecting...
                        </>
                    ) : (
                        'Connect'
                    )}
                </button>
            </div>
        </form>
    );
}

export default ServerAuthentication;