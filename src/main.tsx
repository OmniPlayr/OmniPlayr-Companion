import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css';
import './styles/themes/light.css';
import Onboarding from './pages/onboarding/Onboarding'
import '@fontsource-variable/inter';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
      <Onboarding />
  </StrictMode>,
)
