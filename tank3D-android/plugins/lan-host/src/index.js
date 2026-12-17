// LanHost 插件 JS 层说明
//
// 本游戏的 www/ 走经典 <script>（无打包器），不通过 npm 引入插件 JS；
// 真机里原生实现由 Capacitor 桥接为 window.Capacitor.Plugins.LanHost，
// net.js 直接读取该全局对象（见 www/js/net.js 的 getLanHost()）。
//
// 这个入口只作为包元数据占位（cap sync 需要合法的 main），
// 在浏览器 / 冒烟测试环境被 require 时返回一个「不支持」桩。
module.exports = {
  // 环境不支持时的占位实现：所有方法都抛「不可用」
  unavailable: function (name) {
    return Promise.reject(new Error("LanHost 插件不可用（" + name + "）：仅在 Android WebView 内有效"));
  },
};