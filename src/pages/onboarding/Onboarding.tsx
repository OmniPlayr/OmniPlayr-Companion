import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import Startup from './Startup';
import Welcome from './Welcome';
import Discovery from './Discovery';
import ManualConnection from './ManualConnection';
import CheckingServer from './CheckingServer';
import ServerAuthentication from './ServerAuthentication';
import HttpPasswordDialog from './HttpPasswordDialog';
import { checkServer, authenticateServer, saveServer, normalizeServerUrl, type ConfirmHttpPassword, type ServerConnection } from '../../modules/servers';
import '../../styles/onboarding/Onboarding.css';
import '../../styles/onboarding/ConnectionFlow.css';

type Stage = 'welcome' | 'discovery' | 'manual' | 'checking' | 'authentication';

function Setup({ confirmHttpPassword, onServerSaved }: {
    confirmHttpPassword: ConfirmHttpPassword;
    onServerSaved: () => void;
}) {
    const [stage, setStage] = useState<Stage>('welcome');
    const [source, setSource] = useState<'discovery' | 'manual'>('discovery');
    const [server, setServer] = useState<ServerConnection | null>(null);
    const [error, setError] = useState('');
    const busy = useRef(false);
    const generation = useRef(0);
    const [discoveryAttempt, setDiscoveryAttempt] = useState(0);

    function back() {
        if (busy.current) return;
        setError('');
        if (stage === 'checking') {
            generation.current++;
            if (source === 'discovery') setDiscoveryAttempt(value => value + 1);
            setStage(source);
        } else if (stage === 'authentication') {
            if (source === 'discovery') setDiscoveryAttempt(value => value + 1);
            setStage(source);
        } else if (stage === 'manual') {
            setDiscoveryAttempt(value => value + 1);
            setStage('discovery');
        } else if (stage === 'discovery') {
            setDiscoveryAttempt(value => value + 1);
            setStage('welcome');
        }
    }

    const onHardwareBack = useEffectEvent(back);

    useEffect(() => {
        const currentGeneration = generation;
        const listener = App.addListener('backButton', () => onHardwareBack());
        return () => {
            currentGeneration.current++;
            void listener.then(handle => handle.remove()).catch(() => {});
        };
    }, []);

    async function selectServer(candidate: ServerConnection, origin: 'discovery' | 'manual') {
        if (busy.current || stage === 'checking') return;
        const attempt = ++generation.current;
        setError('');
        setSource(origin);
        let selected: ServerConnection;
        try {
            selected = { ...candidate, url: normalizeServerUrl(candidate.url) };
        } catch {
            setError('Please enter a valid server address.');
            return;
        }
        setServer(selected);
        setStage('checking');
        try {
            const result = await checkServer(selected);
            if (attempt !== generation.current) return;
            if (result.passwordRequired) {
                setStage('authentication');
            } else {
                busy.current = true;
                try {
                    await saveServer(selected, result.token, null);
                    if (attempt === generation.current) onServerSaved();
                } finally {
                    busy.current = false;
                }
            }
        } catch (cause) {
            if (attempt !== generation.current) return;
            setError(cause instanceof Error ? cause.message : 'Unable to connect to the server.');
            if (origin === 'discovery') setDiscoveryAttempt(value => value + 1);
            setStage(origin);
        }
    }

    async function connect(selected: ServerConnection, password: string) {
        if (busy.current) return;
        busy.current = true;
        try {
            const token = await authenticateServer(selected, password, confirmHttpPassword);
            await saveServer(selected, token, token.password_protected ? password : null);
            onServerSaved();
        } finally {
            busy.current = false;
        }
    }

    const step = stage === 'welcome' ? 0 : ['discovery', 'manual', 'checking'].includes(stage) ? 1 : 2;
    const subpage = stage === 'checking' ? 2 : stage === 'manual' || (step === 2 && source === 'manual') ? 1 : 0;
    const pageClass = (index: number, current: number) => `onboarding-page ${index === current ? 'active' : index < current ? 'previous' : 'next'}`;

    const pages = [
        <Welcome onGetStarted={() => setStage('discovery')} />,
        <div className='onboarding-connection-flow'>
            {error && step === 1 && stage !== 'checking' && <div className='onboarding-connection-error' role='alert'>{error}</div>}
            <div className='onboarding-subpages onboarding-connection-pages'>
                <div inert={stage !== 'discovery'} className={pageClass(0, subpage)}>
                    <Discovery key={discoveryAttempt} active={stage === 'discovery'} onBack={back} onServerSelected={candidate => void selectServer(candidate, 'discovery')} onManualConnection={() => { setError(''); setStage('manual'); }} />
                </div>
                <div inert={stage !== 'manual'} className={pageClass(1, subpage)}>
                    <ManualConnection onBack={back} onConnect={candidate => void selectServer(candidate, 'manual')} />
                </div>
                <div inert={stage !== 'checking'} className={pageClass(2, subpage)}>
                    {server && <CheckingServer server={server} />}
                </div>
            </div>
        </div>,
        server && stage === 'authentication' && <ServerAuthentication server={server} onBack={back} onConnect={connect} />
    ];

    return (
        <div className='onboarding'>
            <div className='onboarding-steps'>
                {pages.map((_, index) => (
                    <div key={index} className={`onboarding-step ${index <= step ? 'active' : ''}`}>
                        <div className='onboarding-step-filling' />
                    </div>
                ))}
            </div>
            <div className='onboarding-pages'>
                {pages.map((page, index) => (
                    <div key={index} inert={index !== step} className={pageClass(index, step)}>{page}</div>
                ))}
            </div>
        </div>
    );
}

export default function Onboarding() {
    const dialogRef = useRef<HTMLDialogElement>(null);

    const confirmHttpPassword: ConfirmHttpPassword = useCallback(async () => {
        const dialog = dialogRef.current;
        if (!dialog || dialog.open) return 'cancel';
        dialog.returnValue = '';
        dialog.showModal();
        return await new Promise(resolve => {
            dialog.addEventListener('close', () => {
                const choice = dialog.returnValue;
                resolve(choice === 'once' || choice === 'remember' ? choice : 'cancel');
            }, { once: true });
        });
    }, []);

    return (
        <>
            <Startup confirmHttpPassword={confirmHttpPassword} setup={Setup} />
            <HttpPasswordDialog dialogRef={dialogRef} />
        </>
    );
}
