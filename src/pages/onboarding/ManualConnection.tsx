import { useState, type FormEvent } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { normalizeServerUrl, resolveBackendUrl, type ServerConnection } from '../../modules/servers';
import '../../styles/onboarding/ManualConnection.css';
import '../../styles/onboarding/AdvancedConnection.css';

export type { ServerConnection } from '../../modules/servers';

type ManualConnectionProps = {
    onBack: () => void;
    onConnect: (server: ServerConnection) => void;
};

function ManualConnection({ onBack, onConnect }: ManualConnectionProps) {
    const [name, setName] = useState('');
    const [url, setUrl] = useState('');
    const [error, setError] = useState('');
    const [advanced, setAdvanced] = useState(false);
    const [backendUrl, setBackendUrl] = useState('');

    let automaticBackend = '';
    try {
        automaticBackend = resolveBackendUrl({ name, url: normalizeServerUrl(url) });
    } catch {
        // An incomplete address has no automatic backend yet.
    }

    function handleConnect(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!name.trim()) return;
        try {
            const address = normalizeServerUrl(url);
            const backend = backendUrl.trim() ? normalizeServerUrl(backendUrl) : undefined;
            setError('');
            onConnect({ name: name.trim(), url: address, backendUrl: backend });
        } catch {
            setError('Please enter a valid frontend and backend address.');
        }
    }

    return (
        <form className='onboarding-manual' onSubmit={handleConnect}>
            <div className='onboarding-manual-top'>
                <div className='onboarding-header'>
                    <ArrowLeft className='onboarding-back' onClick={onBack} />
                </div>
                <h1 className='onboarding-manual-title'>Connect manually</h1>
                <p className='onboarding-manual-description'>Enter the name and address of your OmniPlayr server.</p>
                <div className='onboarding-manual-fields'>
                    <label className='onboarding-manual-field'>
                        <span>Server name</span>
                        <input type='text' placeholder='OmniPlayr' value={name} onChange={e => setName(e.target.value)} required />
                    </label>
                    <label className='onboarding-manual-field'>
                        <span>Server address</span>
                        <input type='text' inputMode='url' placeholder='http://192.168.178.20:8223' value={url} onChange={e => { setUrl(e.target.value); setError(''); }} autoCapitalize='none' autoCorrect='off' spellCheck={false} required />
                    </label>
                    <button type='button' data-type='secondary' className='onboarding-manual-advanced-toggle' aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}>
                        Advanced options
                        <ChevronDown size={18} className={advanced ? 'expanded' : ''} />
                    </button>
                    {advanced && (
                        <label className='onboarding-manual-field'>
                            <span>Backend URL (optional)</span>
                            <input type='text' inputMode='url' placeholder={automaticBackend || 'Automatically detected'} value={backendUrl} onChange={e => { setBackendUrl(e.target.value); setError(''); }} autoCapitalize='none' autoCorrect='off' spellCheck={false} />
                            <span className='onboarding-manual-advanced-description'>Leave empty to use the automatically selected backend address. Enter the server base URL without /api.</span>
                        </label>
                    )}
                    {error && <p className='onboarding-manual-error' role='alert'>{error}</p>}
                </div>
            </div>
            <div className='onboarding-manual-bottom'>
                <button type='submit' data-type='primary' className='onboarding-manual-connect' disabled={!name.trim() || !url.trim()}>Continue</button>
            </div>
        </form>
    );
}

export default ManualConnection;
