package com.vss.kameraolcu;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/** Bluetooth metre: tarar, bağlanır, cihazın bildirdiği her paketi olduğu gibi ekrana iletir. Çözümleme ekranda yapılır. */
class Ble {
    interface Out { void send(String json); }

    private static final UUID CCC = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private final Activity act;
    private final Out out;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Runnable> jobs = new ArrayDeque<>(); // Android aynı anda tek Bluetooth işlemi yapar
    private final Set<String> seen = new HashSet<>();
    private boolean working;
    private BluetoothGatt gatt;
    private BluetoothLeScanner scanner;
    private String name = "";

    Ble(Activity a, Out o) { act = a; out = o; }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : (s == null ? "" : s).toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 32 || c == '<' || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    void error(String m) { out.send("{\"t\":\"error\",\"msg\":" + quote(m) + "}"); }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) act.getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter a = m == null ? null : m.getAdapter();
        if (a == null) { error("Bu telefonda Bluetooth yok."); return null; }
        if (!a.isEnabled()) { error("Bluetooth kapalı. Telefonun ayarlarından açıp tekrar deneyin."); return null; }
        return a;
    }

    // ---------------------------------------------------------------- tarama
    private final ScanCallback cb = new ScanCallback() {
        @Override
        public void onScanResult(int type, ScanResult r) {
            try {
                String n = r.getScanRecord() == null ? null : r.getScanRecord().getDeviceName();
                if (n == null) n = r.getDevice().getName();
                if (n == null || n.trim().isEmpty() || !seen.add(r.getDevice().getAddress())) return;
                out.send("{\"t\":\"found\",\"addr\":" + quote(r.getDevice().getAddress()) + ",\"name\":" + quote(n) + ",\"rssi\":" + r.getRssi() + "}");
            } catch (SecurityException e) { error("Bluetooth izni yok."); }
        }

        @Override
        public void onScanFailed(int code) { scanner = null; out.send("{\"t\":\"scan\",\"on\":false}"); error("Tarama başlatılamadı (kod " + code + "). Bluetooth'u kapatıp açın."); }
    };
    private final Runnable stop = new Runnable() { @Override public void run() { stopScan(); } };

    void scan() {
        stopScan();
        BluetoothAdapter a = adapter();
        if (a == null) return;
        try {
            scanner = a.getBluetoothLeScanner();
            if (scanner == null) { error("Bluetooth hazır değil, tekrar deneyin."); return; }
            seen.clear();
            scanner.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), cb);
            out.send("{\"t\":\"scan\",\"on\":true}");
            ui.postDelayed(stop, 12000);
        } catch (SecurityException e) { scanner = null; error("Bluetooth izni yok."); }
    }

    void stopScan() {
        ui.removeCallbacks(stop);
        if (scanner == null) return;
        try { scanner.stopScan(cb); } catch (RuntimeException e) { /* Bluetooth kapatılmış */ }
        scanner = null;
        out.send("{\"t\":\"scan\",\"on\":false}");
    }

    // ---------------------------------------------------------------- bağlantı
    void connect(String addr) {
        stopScan();
        close();
        BluetoothAdapter a = adapter();
        if (a == null) return;
        try {
            BluetoothDevice d = a.getRemoteDevice(addr);
            name = d.getName() == null ? "Ölçüm cihazı" : d.getName();
            gatt = d.connectGatt(act, false, gcb, BluetoothDevice.TRANSPORT_LE);
            final BluetoothGatt mine = gatt;
            ui.postDelayed(new Runnable() { @Override public void run() { if (gatt == mine && gatt != null && !ready) { close(); error("Cihaza bağlanılamadı. Metrenin Bluetooth'u açık ve yakında mı?"); } } }, 20000);
        } catch (SecurityException e) { error("Bluetooth izni yok."); } catch (IllegalArgumentException e) { error("Cihaz adresi geçersiz."); }
    }

    private volatile boolean ready;

    private final BluetoothGattCallback gcb = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(final BluetoothGatt g, final int status, final int state) {
            ui.post(new Runnable() { @Override public void run() {
                if (g != gatt) return;
                if (state == BluetoothProfile.STATE_CONNECTED) { try { g.discoverServices(); } catch (SecurityException e) { error("Bluetooth izni yok."); } }
                else if (state == BluetoothProfile.STATE_DISCONNECTED) { boolean was = ready; close(); if (!was) error("Bağlantı kurulamadı (kod " + status + "). Tekrar deneyin."); }
            } });
        }

        @Override
        public void onServicesDiscovered(final BluetoothGatt g, int status) { ui.post(new Runnable() { @Override public void run() { if (g == gatt) open(g); } }); }

        @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int s) { next(); }
        @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int s) { next(); }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            byte[] v = c.getValue();
            if (v != null) out.send("{\"t\":\"data\",\"uuid\":" + quote(c.getUuid().toString()) + ",\"b\":\"" + Base64.encodeToString(v, Base64.NO_WRAP) + "\"}");
        }
    };

    /** Bildirim gönderebilen bütün kanallar açılır, sonra "bağlandı" haberi verilir. */
    private void open(final BluetoothGatt g) {
        StringBuilder sv = new StringBuilder();
        int n = 0;
        for (BluetoothGattService s : g.getServices()) {
            if (sv.length() > 0) sv.append(',');
            sv.append(quote(s.getUuid().toString()));
            for (final BluetoothGattCharacteristic c : s.getCharacteristics()) {
                final int p = c.getProperties();
                if ((p & (BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE)) == 0) continue;
                n++;
                job(new Runnable() { @Override public void run() {
                    boolean ok = false;
                    try {
                        g.setCharacteristicNotification(c, true);
                        BluetoothGattDescriptor d = c.getDescriptor(CCC);
                        if (d != null) {
                            d.setValue((p & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0 ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE : BluetoothGattDescriptor.ENABLE_INDICATION_VALUE);
                            ok = g.writeDescriptor(d);
                        }
                    } catch (SecurityException e) { error("Bluetooth izni yok."); }
                    if (!ok) next();
                } });
            }
        }
        if (n == 0) { close(); error("Bu cihaz ölçü göndermiyor. Klavye modunu deneyin."); return; }
        final String msg = "{\"t\":\"connected\",\"name\":" + quote(name) + ",\"services\":[" + sv + "]}";
        job(new Runnable() { @Override public void run() { ready = true; out.send(msg); next(); } });
    }

    void write(String svc, String chr, String b64) {
        final BluetoothGatt g = gatt;
        if (g == null) return;
        BluetoothGattService s = g.getService(UUID.fromString(svc));
        final BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(UUID.fromString(chr));
        if (c == null) return;
        final byte[] v = Base64.decode(b64, Base64.DEFAULT);
        job(new Runnable() { @Override public void run() {
            boolean ok = false;
            try { c.setValue(v); ok = g.writeCharacteristic(c); } catch (SecurityException e) { error("Bluetooth izni yok."); }
            if (!ok) next();
        } });
    }

    private void job(final Runnable r) { ui.post(new Runnable() { @Override public void run() { jobs.add(r); if (!working) next(); } }); }

    private final Runnable late = new Runnable() { @Override public void run() { next(); } }; // cevap gelmezse sıra takılmasın

    private void next() {
        ui.post(new Runnable() { @Override public void run() {
            ui.removeCallbacks(late);
            Runnable r = jobs.poll();
            working = r != null;
            if (r != null) { ui.postDelayed(late, 4000); r.run(); }
        } });
    }

    void close() {
        jobs.clear();
        ui.removeCallbacks(late);
        working = false;
        boolean was = ready;
        ready = false;
        BluetoothGatt g = gatt;
        gatt = null;
        if (g != null) try { g.disconnect(); g.close(); } catch (SecurityException e) { /* izin geri alınmış */ }
        if (was) out.send("{\"t\":\"disconnected\"}");
    }
}
