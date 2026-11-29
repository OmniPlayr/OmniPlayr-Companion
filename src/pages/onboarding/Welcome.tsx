import logo from '../../native/webview/logo.svg';
import '../../styles/onboarding/Welcome.css';

type WelcomeProps = {
    onGetStarted: () => void;
};

function Welcome({ onGetStarted }: WelcomeProps) {
    return (
        <>
            <div className='onboarding-welcome'>
                <div className='onboarding-welcome-top'>
                    <img src={logo} className='onboarding-welcome-logo'/>
                    <div className='onboarding-welcome-titles'>
                        <h1 className='onboarding-welcome-title'>OmniPlayr</h1>
                        <h1 className='onboarding-welcome-title'>Companion app</h1>
                    </div>
                    <span className='onboarding-welcome-description'>OmniPlayr is an open-source, self-hosted music platform that brings your favorite music sources together through a customizable experience and community-driven plugins.</span>
                </div>
                <div className='onboarding-welcome-bottom'>
                    <button className='onboarding-get-started-button' onClick={onGetStarted}>Get Started</button>
                </div>
            </div>
        </>
    )
}

export default Welcome
