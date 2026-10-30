import { ConnectionProvider } from './api/connection.js';
import { CanvasPage } from './canvas/CanvasPage.js';
import { HomePage } from './pages/HomePage.js';
import { TokensPage } from './pages/TokensPage.js';
import { PaletteProvider } from './palette/PaletteProvider.js';
import { PhonePrototype } from './phone/PhonePrototype.js';
import { useRoute } from './router.js';
import { StudioThemeProvider } from './theme/StudioThemeProvider.js';

function Routes() {
  const route = useRoute();
  // Trang mẫu token: `_` không hợp lệ trong slug nên không đụng workspace nào.
  if (location.pathname === '/__tokens') return <TokensPage />;
  if (route.name === 'project') return <CanvasPage key={`${route.workspace}/${route.project}`} workspace={route.workspace} project={route.project} search={route.search} />;
  return <HomePage workspace={route.workspace} />;
}

export function App() {
  const route = useRoute();
  // The phone page is served over LAN on its own: no Studio WebSocket, palette or Studio theme switch.
  // The Studio theme still follows the system so token colours (`:root[data-studio-theme]`) apply.
  if (route.name === 'phone') {
    return (
      <StudioThemeProvider>
        <PhonePrototype workspace={route.workspace} project={route.project} />
      </StudioThemeProvider>
    );
  }
  return (
    <StudioThemeProvider>
      <ConnectionProvider>
        <PaletteProvider>
          <Routes />
        </PaletteProvider>
      </ConnectionProvider>
    </StudioThemeProvider>
  );
}
