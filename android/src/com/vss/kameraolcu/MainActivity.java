package com.vss.kameraolcu;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Ekranlar assets/web içindedir ve http://localhost adresinden uygulamanın kendi dosyalarından okunur. */
public class MainActivity extends Activity {
    static final String HOST = "localhost", START = "http://localhost/mobile/index.html";
    static final int REQ_CAMERA = 1, REQ_BLE = 2, REQ_FILE = 3;
    private WebView web;
    private Ble ble;
    private PermissionRequest camWait;
    private ValueCallback<Uri[]> fileWait;
    private Runnable bleWait;
    private volatile String invite;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // ölçü alırken ekran kapanmasın
        invite = inviteOf(getIntent());
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true); // yalnız deneme derlemesi
        web = new WebView(this);
        web.setBackgroundColor(0xfff3f5f8);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        ble = new Ble(this, new Ble.Out() {
            @Override
            public void send(final String json) {
                runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript("window.__ble && window.__ble(" + json + ")", null); } });
            }
        });
        web.addJavascriptInterface(new Bridge(), "Yerel");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | 0x10); // koyu simgeler; 0x10: gezinme çubuğu (Android 8+)
        setContentView(web);
        web.loadUrl(START);
    }

    private static String inviteOf(Intent i) {
        Uri u = i == null ? null : i.getData();
        return u != null && "kameraolcu".equals(u.getScheme()) ? u.toString() : null;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String t = inviteOf(i);
        if (t != null) web.evaluateJavascript("window.__invite && window.__invite(" + Ble.quote(t) + ")", null);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.__back && window.__back())", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }

    @Override
    protected void onDestroy() {
        ble.close();
        WebView w = web;
        web = null;
        w.destroy();
        super.onDestroy();
    }

    // ---------------------------------------------------------------- ekranın çağırdıkları
    class Bridge {
        @JavascriptInterface public String takeInvite() { String t = invite; invite = null; return t == null ? "" : t; }
        @JavascriptInterface public void bleScan() { withBle(new Runnable() { @Override public void run() { ble.scan(); } }); }
        @JavascriptInterface public void bleStop() { runOnUiThread(new Runnable() { @Override public void run() { ble.stopScan(); } }); }
        @JavascriptInterface public void bleConnect(final String addr) { withBle(new Runnable() { @Override public void run() { ble.connect(addr); } }); }
        @JavascriptInterface public void bleWrite(final String svc, final String chr, final String b64) { runOnUiThread(new Runnable() { @Override public void run() { ble.write(svc, chr, b64); } }); }
        @JavascriptInterface public void bleClose() { runOnUiThread(new Runnable() { @Override public void run() { ble.close(); } }); }
    }

    private void withBle(final Runnable r) {
        runOnUiThread(new Runnable() { @Override public void run() {
            List<String> need = new ArrayList<>();
            // Bazı Android 12+ telefonlar konum izni olmadan tarama sonucu vermez; konum bilgisi okunmaz.
            String[] all = Build.VERSION.SDK_INT >= 31
                    ? new String[] {"android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT", Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION}
                    : new String[] {Manifest.permission.ACCESS_FINE_LOCATION};
            for (String p : all) if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) need.add(p);
            if (need.isEmpty()) { r.run(); return; }
            bleWait = r;
            requestPermissions(need.toArray(new String[0]), REQ_BLE);
        } });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        boolean ok = res.length > 0;
        for (int i = 0; i < res.length; i++) if (res[i] != PackageManager.PERMISSION_GRANTED && !Manifest.permission.ACCESS_COARSE_LOCATION.equals(perms[i])) ok = false;
        if (code == REQ_CAMERA && camWait != null) {
            if (ok) camWait.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else camWait.deny();
            camWait = null;
        } else if (code == REQ_BLE && bleWait != null) {
            Runnable r = bleWait;
            bleWait = null;
            if (ok) r.run(); else ble.error("Bluetooth metre için istenen izinler verilmedi. Telefon ayarlarından Kamera Ölçü izinlerini açın.");
        }
    }

    // ---------------------------------------------------------------- kamera izni ve galeri
    class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(final PermissionRequest q) {
            runOnUiThread(new Runnable() { @Override public void run() {
                boolean video = false;
                for (String r : q.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
                if (!video || !HOST.equals(q.getOrigin().getHost())) { q.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { q.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE}); return; }
                camWait = q;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, REQ_CAMERA);
            } });
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileWait != null) fileWait.onReceiveValue(null);
            fileWait = cb;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            try {
                startActivityForResult(Intent.createChooser(i, "Fotoğraf seç"), REQ_FILE);
            } catch (RuntimeException e) {
                fileWait = null;
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent d) {
        if (req != REQ_FILE || fileWait == null) return;
        fileWait.onReceiveValue(res == RESULT_OK && d != null && d.getData() != null ? new Uri[] {d.getData()} : null);
        fileWait = null;
    }

    // ---------------------------------------------------------------- uygulamanın kendi dosyaları
    class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) {
            Uri u = q.getUrl();
            if (!HOST.equals(u.getHost()) || u.getPort() != -1) return null;
            String path = u.getPath();
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            if (path != null && !path.contains("..")) {
                try {
                    String m = mime(path);
                    return new WebResourceResponse(m, m.startsWith("text/") || m.endsWith("json") ? "utf-8" : null, 200, "OK", h, getAssets().open("web" + path));
                } catch (IOException e) { /* aşağıda 404 */ }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
        }

        /** Çizim süreci bellek yüzünden kapanırsa uygulama kapanmaz, ekran yeniden kurulur; ölçüler telefonda kayıtlıdır. */
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            android.util.Log.e("KameraOlcu", "cizim sureci kapandi, cokme: " + d.didCrash());
            recreate();
            return true;
        }

        // Android 7+ bu imzayı çağırır (derlenen eski kütüphanede tanımlı değil)
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
            return !HOST.equals(q.getUrl().getHost()); // uygulama içinde başka site açılmaz
        }
    }

    static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        return "application/octet-stream";
    }
}
