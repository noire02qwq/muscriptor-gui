import { createRoot } from 'react-dom/client'
import { TamaguiProvider } from 'tamagui'
import { App } from './App'
import { config, palette } from './theme'

const root = createRoot(document.getElementById('root')!)
root.render(
  <TamaguiProvider config={config} defaultTheme="dark">
    <div style={{ background: palette.bg, minHeight: '100vh' }}>
      <App />
    </div>
  </TamaguiProvider>,
)
