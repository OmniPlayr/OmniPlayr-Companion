import { LoaderCircle } from 'lucide-react';
import type { ServerConnection } from './ManualConnection';
import '../../styles/onboarding/CheckingServer.css';

type CheckingServerProps = {
    server: ServerConnection;
};

function CheckingServer({ server }: CheckingServerProps) {
    return (
        <div className='onboarding-checking'>
            <LoaderCircle className='onboarding-checking-spinner' />

            <h1>Checking your server</h1>

            <p>Establishing a connection to {server.name}...</p>

            <span className='onboarding-checking-address'>
                {server.url}
            </span>
        </div>
    );
}

export default CheckingServer;