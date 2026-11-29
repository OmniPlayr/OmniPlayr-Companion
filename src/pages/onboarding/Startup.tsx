import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { Capacitor } from '@capacitor/core';
import { getSavedServer, openSavedServer, reconnectServer } from '../../modules/webview';
import type { ConfirmHttpPassword } from '../../modules/servers';
import { ChevronDown, Eye, EyeOff, RefreshCw } from 'lucide-react';
import offline from '../../assets/illustrations/offline.svg';
import unreachable from '../../assets/illustrations/server-unreachable.svg';
import locked from '../../assets/illustrations/password-required.svg';
import failed from '../../assets/illustrations/connection-error.svg';
import logo from '../../native/webview/logo.svg';
import '../../native/webview/loading.css';
import '../../styles/onboarding/Startup.css';

type Props = {
    setup: ComponentType<{ onServerSaved: () => void; confirmHttpPassword: ConfirmHttpPassword }>;
    confirmHttpPassword: ConfirmHttpPassword;
};

function describeError(error: string, online: boolean) {
    if (/incorrect.*password|invalid password|password.*required|enter your server password/i.test(error)) {
        return { title: 'Your server needs a password', description: 'The saved password is missing or no longer accepted. Enter the current server password to reconnect.', art: locked, password: true };
    }
    if (/certificate|ssl|tls|secure connection/i.test(error)) {
        return { title: 'Secure connection failed', description: 'We couldn’t verify the server’s secure connection. Check its HTTPS certificate and your device clock, then try again.', art: locked, password: false };
    }
    if (!online) {
        return { title: 'You’re offline', description: 'Reconnect to Wi-Fi or mobile data to get back to your music. If your server is local, join the same network as your server.', art: offline, password: false };
    }
    if (/resolve host|hostname|unknownhost|dns|reach|network|connect|timed? ?out|timeout/i.test(error)) {
        return { title: 'Can’t reach your server', description: 'We couldn’t connect to your OmniPlayr server. Check your network connection and make sure the server is online.', art: unreachable, password: false };
    }
    return { title: 'Something went wrong', description: 'OmniPlayr couldn’t finish connecting. Try again. If the problem continues, check the technical details below.', art: failed, password: false };
}

export default function Startup({ setup: Setup, confirmHttpPassword }: Props) {
    const [showSetup, setShowSetup] = useState(false);
    const [serverOpened, setServerOpened] = useState(false);
    const [error, setError] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [online, setOnline] = useState(navigator.onLine);
    const started = useRef(false);
    const connecting = useRef(false);

    const connect = useCallback(async (override?: string, useSavedSession = false) => {
        if (connecting.current) return;
        connecting.current = true;
        setShowSetup(false);
        setServerOpened(false);
        setError('');
        try {
            if (useSavedSession) await openSavedServer(confirmHttpPassword);
            else await reconnectServer(confirmHttpPassword, override);
            setPassword('');
            if (Capacitor.getPlatform() === 'ios') setServerOpened(true);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to connect.');
        } finally {
            connecting.current = false;
        }
    }, [confirmHttpPassword]);

    const initialize = useCallback(async () => {
        setError('');
        try {
            const saved = await getSavedServer();
            if (!saved) {
                setShowSetup(true);
                return;
            }
            await connect();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to read saved server.');
        }
    }, [connect]);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void initialize();
    }, [initialize]);

    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);

    if (showSetup) {
        return <Setup confirmHttpPassword={confirmHttpPassword} onServerSaved={() => void connect(undefined, true)} />;
    }

    if (serverOpened) {
        return (
            <div className='omni-startup'>
                <main className='omni-startup-main'>
                    <img className='omni-startup-logo' src={logo} alt='' />
                    <h1>OmniPlayr</h1>
                </main>
                <footer className='omni-startup-actions'>
                    <button className='omni-startup-primary' onClick={() => void connect(undefined, true)}>Open server</button>
                </footer>
            </div>
        );
    }

    if (!error) {
        return (
            <main className='omni-loading' role='status' aria-label='Loading OmniPlayr'>
                <img className='omni-loading-logo' src={logo} alt='' />
            </main>
        );
    }

    const detail = describeError(error, online);

    return (
        <div className='omni-startup'>
            <main className='omni-startup-main' aria-live='polite'>
                <img className='omni-startup-art' src={detail.art} alt='' />
                <h1>{detail.title}</h1>
                <p>{detail.description}</p>
            </main>
            <footer className='omni-startup-actions'>
                {detail.password ? (
                    <form onSubmit={e => { e.preventDefault(); void connect(password); }}>
                        <label htmlFor='startup-password'>Server password</label>
                        <div className='omni-startup-password'>
                            <input id='startup-password' type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder='Enter server password' autoCapitalize='none' autoCorrect='off' spellCheck={false} required />
                            <button type='button' className='omni-startup-eye' aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(v => !v)}>{showPassword ? <EyeOff size={20} /> : <Eye size={20} />}</button>
                        </div>
                        <button type='submit' className='omni-startup-primary' disabled={!password}>Reconnect</button>
                    </form>
                ) : <button className='omni-startup-primary' onClick={() => void initialize()}><RefreshCw size={18} /> Try again</button>}
                <details className='omni-startup-details'><summary>Technical details <ChevronDown size={16} /></summary><div>{error}</div></details>
            </footer>
        </div>
    );
}
