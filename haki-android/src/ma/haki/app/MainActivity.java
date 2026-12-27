package ma.haki.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Shows the Haki web app from the APK's own assets and saves its files to Downloads. */
public class MainActivity extends Activity {
    // Domain reserved by Google for in-app assets: gives the page a secure https origin.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/haki/index.html";
    private WebView web;
    private String waitName, waitMime;
    private byte[] waitData;
    private PermissionRequest waitMic;
    private final ExecutorService heavy = Executors.newSingleThreadExecutor();
    private final Native fast = new Native(new Native.Files() {
        @Override
        public byte[] read(String name) throws IOException {
            try (InputStream i = getAssets().open(name)) {
                ByteArrayOutputStream o = new ByteArrayOutputStream(Math.max(1024, i.available()));
                byte[] b = new byte[1 << 16];
                for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n);
                return o.toByteArray();
            }
        }
    });

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        open();
    }

    private void open() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.wall));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "HakiApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        setContentView(web);
        web.loadUrl(HOME);
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String path = u.getPath();
            try {
                if (path == null || !path.startsWith("/haki/") || path.contains("..")) throw new IOException("outside app");
                String name = path.equals("/haki/") ? "haki/index.html" : path.substring(1);
                String mime = mime(name);
                boolean text = mime.startsWith("text/") || mime.endsWith("json");
                return new WebResourceResponse(mime, text ? "utf-8" : null, getAssets().open(name));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
            } catch (ActivityNotFoundException e) {
                toast("لا يوجد متصفح لفتح الرابط");
            }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // Usually the phone ran out of memory: start the page again instead of crashing.
            v.destroy();
            open();
            toast("ذاكرة الهاتف لم تكفِ. أغلق التطبيقات الأخرى وجرّب نصًا أقصر");
            return true;
        }
    }

    /** Microphone access, for the voice cloning test version. */
    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest r) {
            boolean ours = HOST.equals(r.getOrigin().getHost());
            boolean micOnly = r.getResources().length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r.getResources()[0]);
            if (!ours || !micOnly) { r.deny(); return; }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                r.grant(r.getResources());
            } else {
                waitMic = r;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 2);
            }
        }
    }

    private static String mime(String n) {
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".js") || n.endsWith(".mjs")) return "text/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".wasm")) return "application/wasm";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webmanifest")) return "application/manifest+json";
        return "text/plain";
    }

    private class Bridge {
        /** Answers with hakiNative(id, result); an empty result tells the page to do the work itself. */
        @JavascriptInterface
        public void convert(final int id, final String payload) {
            heavy.execute(new Runnable() {
                @Override
                public void run() {
                    String out = "";
                    try {
                        out = fast.convert(payload);
                    } catch (Exception | LinkageError | OutOfMemoryError e) {
                        Log.w("Haki", "native converter unavailable", e);
                    }
                    final String js = "hakiNative(" + id + ",'" + out + "')";
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() { web.evaluateJavascript(js, null); }
                    });
                }
            });
        }

        @JavascriptInterface
        public void save(final String name, final String mime, String base64) {
            final byte[] data = Base64.decode(base64, Base64.DEFAULT);
            final String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        waitName = safe; waitMime = mime; waitData = data;
                        requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1);
                    } else {
                        write(safe, mime, data);
                    }
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == 2) {
            if (waitMic == null) return;
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) waitMic.grant(waitMic.getResources());
            else waitMic.deny();
            waitMic = null;
            return;
        }
        if (waitData != null && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) write(waitName, waitMime, waitData);
        else toast("يحتاج الحفظ إلى إذن التخزين");
        waitData = null;
    }

    private void write(String name, String mime, byte[] data) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri u = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (u == null) throw new IOException("no destination");
                OutputStream o = cr.openOutputStream(u);
                if (o == null) throw new IOException("no stream");
                try { o.write(data); } finally { o.close(); }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("no folder");
                File f = new File(dir, name);
                FileOutputStream o = new FileOutputStream(f);
                try { o.write(data); } finally { o.close(); }
                MediaScannerConnection.scanFile(this, new String[]{f.getPath()}, new String[]{mime}, null);
            }
            toast("حُفظ في التنزيلات: " + name);
        } catch (IOException | RuntimeException e) {
            toast("تعذّر الحفظ. تأكد من وجود مساحة فارغة");
        }
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_LONG).show();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        heavy.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
}
