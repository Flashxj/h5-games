// LanHost 插件接口定义（TypeScript 声明，供文档与 IDE 参考；www 层不依赖）
//
// window.Capacitor.Plugins.LanHost 提供以下方法（全部返回 Promise）：
//
//   getLocalIp(): Promise<{ ip: string }>
//     返回本机 Wi-Fi IPv4（无网络时 reject）
//
//   startHost(options?: { port?: number }): Promise<{ ip: string; port: number }>
//     启动本机 WebSocket 服务（默认端口 8765），只接受 1 个 Guest；
//     重复调用返回当前状态。stopHost 后可再次启动。
//
//   stopHost(): Promise<{ ok: boolean }>
//     关闭服务并断开已连接的 Guest。
//
//   connect(options: { url: string }): Promise<{ ok: boolean }>
//     Guest 侧：连接 ws://ip:port。
//
//   disconnect(): Promise<{ ok: boolean }>
//     断开当前连接（Host / Guest 通用）。
//
//   send(options: { data: string }): Promise<{ ok: boolean }>
//     向对端发送一条文本消息（JSON）。
//
//   advertise(options: { name?: string; port: number }): Promise<{ ok: boolean }>
//     Host 侧：通过 Android NSD 注册服务（_tank3d._tcp），供 Guest 发现。
//
//   unadvertise(): Promise<{ ok: boolean }>
//     注销 NSD 服务。
//
//   discover(): Promise<{ services: Array<{ name: string; host: string; port: number }> }>
//     Guest 侧：一次性浏览局域网内的 _tank3d._tcp 服务（约 2 秒窗口）。
//
// 事件（window.Capacitor.addListener）：
//   "message"          { data: string }        收到对端文本消息
//   "peerConnected"    {}                      Guest 已连接（Host 侧）
//   "peerDisconnected" {}                      对端断开
//   "hostReady"        { ip: string; port: number }  NSD 服务就绪（可选）

export interface LanHostPlugin {
  getLocalIp(): Promise<{ ip: string }>;
  startHost(options?: { port?: number }): Promise<{ ip: string; port: number }>;
  stopHost(): Promise<{ ok: boolean }>;
  connect(options: { url: string }): Promise<{ ok: boolean }>;
  disconnect(): Promise<{ ok: boolean }>;
  send(options: { data: string }): Promise<{ ok: boolean }>;
  advertise(options: { name?: string; port: number }): Promise<{ ok: boolean }>;
  unadvertise(): Promise<{ ok: boolean }>;
  discover(): Promise<{ services: Array<{ name: string; host: string; port: number }> }>;
}