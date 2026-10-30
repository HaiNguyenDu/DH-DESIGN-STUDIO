// Ports differ from the defaults 4317/4318 so E2E never collides with a running Studio.
export const E2E_LOCAL_PORT = 4417;
export const E2E_LAN_HOST = '127.0.0.1';
export const E2E_LAN_PORT = 4419;
export const E2E_LAN_FRAME_PORT = 4420;

export const E2E_LOCAL_ORIGIN = `http://127.0.0.1:${E2E_LOCAL_PORT}`;
export const E2E_LAN_ORIGIN = `http://${E2E_LAN_HOST}:${E2E_LAN_PORT}`;
export const E2E_LAN_FRAME_ORIGIN = `http://${E2E_LAN_HOST}:${E2E_LAN_FRAME_PORT}`;
