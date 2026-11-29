import type { Ref } from 'react';
import '../../styles/onboarding/HttpPasswordDialog.css';

export default function HttpPasswordDialog({ dialogRef }: { dialogRef: Ref<HTMLDialogElement> }) {
    return (
        <dialog
            ref={dialogRef}
            className='http-password-dialog'
            aria-labelledby='http-password-title'
            aria-describedby='http-password-description'
        >
            <form method='dialog'>
                <h2 id='http-password-title'>This server uses HTTP</h2>
                <p id='http-password-description'>
                    Your password will be sent without encryption. Continue only if you trust this network and server.
                </p>
                <div className='http-password-actions'>
                    <button value='cancel' data-type='secondary' autoFocus>Cancel</button>
                    <button value='once' data-type='secondary'>Continue once</button>
                    <button value='remember' data-type='primary'>Always allow for this server</button>
                </div>
            </form>
        </dialog>
    );
}
