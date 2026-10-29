/** Token DI cho lõi (`StudioCore`, tạo ngoài Nest) và cổng đang nghe của app. */
export const STUDIO_CORE = Symbol('STUDIO_CORE');
export const PORT_REF = Symbol('PORT_REF');

/** Cổng thật của app, gán sau khi `listen` (cổng 0 trong test cho ra cổng ngẫu nhiên). */
export interface PortRef {
  port: number;
}
