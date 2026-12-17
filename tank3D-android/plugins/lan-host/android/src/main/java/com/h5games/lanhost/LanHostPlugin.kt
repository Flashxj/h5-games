package com.h5games.lanhost

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.java_websocket.WebSocket
import org.java_websocket.client.WebSocketClient
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.handshake.ServerHandshake
import org.java_websocket.server.WebSocketServer
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * LanHost —— 局域网合作传输插件。
 *
 * WebView 不能监听端口，Host 侧必须原生提供服务：
 *  - startHost：本机起一个 WebSocket 服务（Java-WebSocket），只接受 1 个 Guest；
 *  - connect：Guest 侧连接 ws://ip:port；
 *  - send：向对端发一条 JSON 文本；
 *  - advertise / discover：Android NSD（_tank3d._tcp）注册与发现，
 *    失败不阻塞——UI 回退为「显示 IP + 手动输入」。
 *
 * 事件（JS 侧 Capacitor.addListener）：
 *  - "message"          { data }   收到对端文本
 *  - "peerConnected"    {}         Guest 已连上（Host 侧）
 *  - "peerDisconnected" {}         对端断开（Guest 侧连接失败也走这里，带 error 字段）
 */
@CapacitorPlugin(name = "LanHost")
class LanHostPlugin : Plugin() {

    companion object {
        const val SERVICE_TYPE = "_tank3d._tcp."
        const val DEFAULT_PORT = 8765
        const val DEFAULT_NAME = "Tank3D 主机"
    }

    // ---- 服务 / 客户端状态（WS 回调在后台线程，统一 post 回主线程再 notifyListeners）----
    @Volatile private var server: TankWsServer? = null
    @Volatile private var client: TankWsClient? = null
    @Volatile private var advertised: NsdServiceInfo? = null
    @Volatile private var registrationListener: NsdManager.RegistrationListener? = null

    private val mainHandler = Handler(Looper.getMainLooper())

    // ================= 公开方法 =================

    @PluginMethod
    fun getLocalIp(call: PluginCall) {
        val ip = findLocalIpv4()
        if (ip == null) {
            call.reject("未找到本机局域网 IPv4（请连接 Wi-Fi）")
            return
        }
        val ret = JSObject()
        ret.put("ip", ip)
        call.resolve(ret)
    }

    @PluginMethod
    fun startHost(call: PluginCall) {
        val port = call.getInt("port", DEFAULT_PORT) ?: DEFAULT_PORT
        if (server != null) {
            // 已在服务：直接回报当前地址（幂等）
            resolveHostReady(call, findLocalIpv4() ?: "127.0.0.1", port)
            return
        }
        val ip = findLocalIpv4()
        if (ip == null) {
            call.reject("未找到本机局域网 IPv4（请连接 Wi-Fi）")
            return
        }
        try {
            val s = TankWsServer(InetSocketAddress(port))
            s.start() // 内部自起线程，不阻塞
            server = s
            // 服务就绪即注册 NSD（失败不影响手动输入 IP 加入）
            val name = call.getString("name", DEFAULT_NAME) ?: DEFAULT_NAME
            registerNsd(ip, port, name)
            resolveHostReady(call, ip, port)
        } catch (e: Exception) {
            call.reject("启动服务失败: " + e.message)
        }
    }

    @PluginMethod
    fun stopHost(call: PluginCall) {
        try { client?.close() } catch (_: Exception) {}
        client = null
        val s = server
        server = null
        unregisterNsd()
        // WebSocketServer.stop() 会阻塞等待线程退出，放后台执行
        if (s != null) {
            Thread {
                try { s.stop(100) } catch (_: Exception) {}
            }.start()
        }
        val ret = JSObject()
        ret.put("ok", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        val url = call.getString("url") ?: ""
        if (url.isEmpty()) {
            call.reject("缺少连接地址")
            return
        }
        try {
            val uri = URI(url)
            if (uri.host == null || uri.port <= 0) {
                call.reject("连接地址无效: " + url)
                return
            }
            try { client?.close() } catch (_: Exception) {}
            val c = TankWsClient(uri)
            client = c
            c.connect() // 异步连接：结果经 peerConnected / peerDisconnected 事件下发
            call.resolve(JSObject())
        } catch (e: Exception) {
            call.reject("连接失败: " + e.message)
        }
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        try { client?.close() } catch (_: Exception) {}
        client = null
        val guest = server?.conn
        if (guest != null) {
            try { guest.close(1000, "断开") } catch (_: Exception) {}
        }
        val ret = JSObject()
        ret.put("ok", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun send(call: PluginCall) {
        val data = call.getString("data") ?: ""
        val guest = server?.conn
        if (guest != null && guest.isOpen) {
            guest.send(data)
        } else if (client != null && client!!.isOpen) {
            client!!.send(data)
        } else {
            call.reject("连接未建立")
            return
        }
        val ret = JSObject()
        ret.put("ok", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun advertise(call: PluginCall) {
        val port = call.getInt("port", DEFAULT_PORT) ?: DEFAULT_PORT
        val name = call.getString("name", DEFAULT_NAME) ?: DEFAULT_NAME
        val ip = findLocalIpv4()
        if (ip == null) {
            call.reject("未找到本机局域网 IPv4")
            return
        }
        registerNsd(ip, port, name)
        val ret = JSObject()
        ret.put("ok", advertised != null)
        call.resolve(ret)
    }

    @PluginMethod
    fun unadvertise(call: PluginCall) {
        unregisterNsd()
        val ret = JSObject()
        ret.put("ok", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun discover(call: PluginCall) {
        val nsd = nsdManager()
        if (nsd == null) {
            call.reject("设备不支持 NSD 服务发现")
            return
        }
        val results = mutableListOf<JSObject>()
        val latch = CountDownLatch(1)

        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(type: String) {}

            override fun onServiceFound(service: NsdServiceInfo) {
                // 逐个解析主机名 → IP（异步，解析完计入结果）
                try {
                    nsd.resolveService(service, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(s: NsdServiceInfo, code: Int) {}
                        override fun onServiceResolved(si: NsdServiceInfo) {
                            val host = si.host?.hostAddress
                            val port = si.port
                            if (host != null && port > 0) {
                                synchronized(results) {
                                    results.add(makeServiceJson(si.serviceName ?: "", host, port))
                                }
                            }
                        }
                    })
                } catch (_: Exception) {}
            }

            override fun onServiceLost(service: NsdServiceInfo) {}
            override fun onDiscoveryStopped(type: String) {}

            override fun onStartDiscoveryFailed(type: String, code: Int) {
                latch.countDown()
            }

            override fun onStopDiscoveryFailed(type: String, code: Int) {}
        }

        // 2.2 秒发现窗口：到点停止浏览并回包（已解析到的服务即可用）
        mainHandler.postDelayed({
            try { nsd.stopServiceDiscovery(listener) } catch (_: Exception) {}
            latch.countDown()
        }, 2200)

        try {
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: Exception) {
            call.reject("NSD 浏览启动失败: " + e.message)
            return
        }

        // 等窗口结束（后台线程），解析可能还在途，稍等一拍再回主线程 resolve
        Thread {
            try { latch.await(4, TimeUnit.SECONDS) } catch (_: InterruptedException) {}
            Thread.sleep(150)
            mainHandler.post {
                val ret = JSObject()
                val arr = org.json.JSONArray()
                synchronized(results) {
                    for (r in results) arr.put(r)
                }
                ret.put("services", arr)
                call.resolve(ret)
            }
        }.start()
    }

    // ================= 内部：WebSocket 服务端 =================

    /** 只接受 1 个 Guest 的 WebSocket 服务 */
    private inner class TankWsServer(addr: InetSocketAddress) : WebSocketServer(addr) {

        @Volatile var conn: WebSocket? = null

        override fun onOpen(ws: WebSocket, handshake: ClientHandshake) {
            // 已有客满：拒绝新的连接（只允许 1 个 Guest）
            if (conn != null && conn !== ws) {
                try { ws.close(1000, "房间已满") } catch (_: Exception) {}
                return
            }
            conn = ws
            mainHandler.post {
                notifyListeners("peerConnected", JSObject())
            }
        }

        override fun onMessage(ws: WebSocket, message: String) {
            val ev = JSObject()
            ev.put("data", message)
            mainHandler.post {
                notifyListeners("message", ev)
            }
        }

        override fun onClose(ws: WebSocket, code: Int, reason: String, remote: Boolean) {
            if (ws === conn) {
                conn = null
                mainHandler.post {
                    notifyListeners("peerDisconnected", JSObject())
                }
            }
        }

        override fun onStart() {}
        override fun onError(ws: WebSocket?, ex: Exception) {}
    }

    // ================= 内部：WebSocket 客户端 =================

    private inner class TankWsClient(uri: URI) : WebSocketClient(uri) {

        override fun onOpen(handshakedata: ServerHandshake) {
            mainHandler.post {
                notifyListeners("peerConnected", JSObject())
            }
        }

        override fun onMessage(message: String) {
            val ev = JSObject()
            ev.put("data", message)
            mainHandler.post {
                notifyListeners("message", ev)
            }
        }

        override fun onClose(code: Int, reason: String, remote: Boolean) {
            mainHandler.post {
                notifyListeners("peerDisconnected", JSObject())
            }
        }

        override fun onError(ex: Exception) {
            mainHandler.post {
                val ev = JSObject()
                ev.put("error", ex.message ?: "连接失败")
                notifyListeners("peerDisconnected", ev)
            }
        }
    }

    // ================= 内部：工具 =================

    private fun resolveHostReady(call: PluginCall, ip: String, port: Int) {
        val ret = JSObject()
        ret.put("ip", ip)
        ret.put("port", port)
        call.resolve(ret)
    }

    private fun makeServiceJson(name: String, host: String, port: Int): JSObject {
        val o = JSObject()
        o.put("name", name)
        o.put("host", host)
        o.put("port", port)
        return o
    }

    private fun nsdManager(): NsdManager? {
        val ctx = activity
        return ctx?.getSystemService(Context.NSD_SERVICE) as? NsdManager
    }

    private fun registerNsd(ip: String, port: Int, name: String) {
        val nsd = nsdManager() ?: return
        unregisterNsd()
        try {
            val info = NsdServiceInfo()
            info.serviceName = name
            info.serviceType = SERVICE_TYPE
            info.port = port
            info.host = InetAddress.getByName(ip)
            val listener = object : NsdManager.RegistrationListener {
                override fun onServiceRegistered(registered: NsdServiceInfo) {
                    advertised = registered
                }
                override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, code: Int) {}
                override fun onServiceUnregistered(serviceInfo: NsdServiceInfo) {
                    advertised = null
                }
                override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, code: Int) {}
            }
            registrationListener = listener
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Exception) {}
    }

    private fun unregisterNsd() {
        val nsd = nsdManager() ?: return
        val listener = registrationListener ?: return
        registrationListener = null
        advertised = null
        try { nsd.unregisterService(listener) } catch (_: Exception) {}
    }

    /** 找本机站点内 IPv4：优先 wlan 接口，其次任何非回环站点内 IPv4 */
    private fun findLocalIpv4(): String? {
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return null
            val list = mutableListOf<NetworkInterface>()
            while (ifaces.hasMoreElements()) list.add(ifaces.nextElement())
            list.sortByDescending {
                val n = it.name.lowercase()
                n.contains("wlan") || n.contains("wifi")
            }
            var fallback: String? = null
            for (iface in list) {
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                val isWlan = iface.name.lowercase().contains("wlan") ||
                    iface.name.lowercase().contains("wifi")
                while (addrs.hasMoreElements()) {
                    val a = addrs.nextElement()
                    if (a is Inet4Address && !a.isLoopbackAddress && a.isSiteLocalAddress) {
                        val s = a.hostAddress ?: continue
                        if (isWlan) return s
                        if (fallback == null) fallback = s
                    }
                }
            }
            return fallback
        } catch (_: Exception) {
            return null
        }
    }

    override fun handleOnDestroy() {
        try { client?.close() } catch (_: Exception) {}
        client = null
        val s = server
        server = null
        unregisterNsd()
        if (s != null) {
            Thread {
                try { s.stop(100) } catch (_: Exception) {}
            }.start()
        }
        super.handleOnDestroy()
    }
}
