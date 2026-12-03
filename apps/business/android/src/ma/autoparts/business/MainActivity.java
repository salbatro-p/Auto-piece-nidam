package ma.autoparts.business;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;
import java.net.URI;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

public final class MainActivity extends Activity {
    static final int INK = Color.rgb(25, 61, 54);
    static final int IVORY = Color.rgb(251, 248, 239);
    static final int LINE = Color.rgb(217, 215, 201);
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private final ExecutorService credentials = Executors.newSingleThreadExecutor();
    private final ExecutorService exports = Executors.newSingleThreadExecutor();
    private final AtomicInteger epoch = new AtomicInteger();
    private SharedPreferences preferences;
    private SnapshotStore snapshots;
    private String origin;
    private String language;
    private WebView web;
    private LinearLayout root;
    private LinearLayout toolbar;
    private FrameLayout body;
    private TextView progress;
    private String statusKey;
    private String progressKind;
    private int progressCount, progressTotal;
    private final java.util.Map<String,Button> languageChoices = new java.util.HashMap<>();
    private OfflineScreen offline;
    private boolean syncing;
    private boolean connectionFailed;
    private boolean passwordPromptOpen;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;
    private long offlineUnlockedAt;
    private String offlineUnlockedGeneration = "";
    private byte[] pendingExport;
    private int pendingExportEpoch;
    private static final int EXPORT_LIMIT = 8 * 1024 * 1024;
    private long lastInteraction, lastWebActivity;
    private boolean foreground;
    private final Runnable idleCheck = new Runnable() {
        @Override public void run() {
            if (!foreground) return;
            if (!syncing && offline != null && offline.getVisibility() == View.VISIBLE && !passwordPromptOpen
                && android.os.SystemClock.elapsedRealtime() - lastInteraction > 180000) {
                offline.hideDetails(); offline.setVisibility(View.GONE);
                offlineUnlockedAt = 0; offlineUnlockedGeneration = ""; openOffline();
            }
            ui.postDelayed(this,10000);
        }
    };
    private void recordActivity() {
        lastInteraction = android.os.SystemClock.elapsedRealtime();
        if (foreground && lastInteraction - lastWebActivity > 1000 && web != null && trusted(web.getUrl())) {
            lastWebActivity = lastInteraction;
            web.evaluateJavascript("window.dispatchEvent(new Event('autoparts-native-activity'))",null);
        }
    }
    @Override public void onUserInteraction() { super.onUserInteraction(); recordActivity(); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(INK);
        getWindow().setNavigationBarColor(IVORY);
        preferences = getSharedPreferences("company-settings", MODE_PRIVATE);
        language = preferences.getString("language", "ar");
        origin = preferences.getString("origin", BuildSettings.SERVER);
        snapshots = new SnapshotStore(this);
        if (preferences.getBoolean("offlineRevoked", false)) downloads.execute(() -> {
            snapshots.clear();
            preferences.edit().remove("offlineRevoked").commit();
        });
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(IVORY);
        LinearLayout languages = new LinearLayout(this);
        languages.setPadding(dp(8),dp(4),dp(8),dp(4));
        for (String locale : new String[]{"ar","fr","en"}) {
            Button choice = button(locale.equals("ar") ? "العربية" : locale.equals("fr") ? "Français" : "English", v -> chooseLanguage(locale));
            languageChoices.put(locale,choice);
            languages.addView(choice,new LinearLayout.LayoutParams(0,-2,1));
        }
        toolbar = new LinearLayout(this);
        toolbar.setPadding(dp(8), dp(4), dp(8), dp(4));
        progress = text("", 13, false);
        progress.setPadding(dp(12), 0, dp(12), dp(4));
        progress.setVisibility(View.GONE);
        body = new FrameLayout(this);
        root.addView(languages);
        root.addView(toolbar);
        root.addView(progress);
        root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        configureWeb();
        drawToolbar();
        if (validOrigin(origin)) web.loadUrl(origin + "/");
        else showSettings(false);
    }
    int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    String language() { return language; }
    String word(String key) { return Words.get(key, language); }
    SnapshotStore snapshots() { return snapshots; }
    void clearSaved() {
        epoch.incrementAndGet();
        syncing = false;
        offlineUnlockedAt = 0;
        offlineUnlockedGeneration = "";
        snapshots.clear();
        statusKey = null; progressKind = null;
        drawToolbar();
        progress.setVisibility(View.GONE);
    }
    TextView text(String value, int size, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(INK);
        view.setTextSize(size);
        view.setTextLocale(Words.locale(language));
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        view.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG);
        return view;
    }
    Button button(String value, View.OnClickListener click) {
        Button button = new Button(this);
        button.setText(value);
        button.setTextColor(INK);
        button.setTextSize(14);
        button.setTextLocale(Words.locale(language));
        button.setAllCaps(false);
        button.setMinHeight(dp(48));
        button.setPadding(dp(8), 0, dp(8), 0);
        GradientDrawable background = new GradientDrawable();
        background.setColor(Color.rgb(246, 243, 231));
        background.setCornerRadius(dp(12));
        background.setStroke(dp(1), LINE);
        button.setBackground(background);
        button.setOnClickListener(click);
        return button;
    }
    private void drawToolbar() {
        root.setLayoutDirection(language.equals("ar") ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        for (java.util.Map.Entry<String,Button> choice : languageChoices.entrySet()) {
            boolean selected = choice.getKey().equals(language);
            choice.getValue().setSelected(selected);
            choice.getValue().setTypeface(Typeface.DEFAULT,selected ? Typeface.BOLD : Typeface.NORMAL);
            ((GradientDrawable)choice.getValue().getBackground()).setColor(selected ? Color.rgb(239,218,166) : Color.rgb(246,243,231));
        }
        updateStatus();
        toolbar.removeAllViews();
        String[] labels = {word("online"), word(syncing ? "cancel" : "saveShort"), word("offlineShort"), "⋮"};
        View.OnClickListener[] actions = {v -> showOnline(), v -> synchronize(), v -> openOffline(), v -> showSettings(true)};
        for (int i = 0; i < labels.length; i++) {
            Button button = button(labels[i], actions[i]);
            if (i == 3) button.setContentDescription(word("settings"));
            LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(i == 3 ? dp(48) : 0, -2, i == 3 ? 0 : 1);
            layout.setMarginEnd(dp(4));
            toolbar.addView(button, layout);
        }
    }
    void chooseLanguage(String value) {
        if (!value.equals("ar") && !value.equals("fr") && !value.equals("en")) return;
        language = value;
        preferences.edit().putString("language", value).apply();
        if (offline != null) {
            JSONObject saved = snapshots.metadata();
            if (saved != null) preferences.edit().putString("pendingLocaleUser", saved.optString("userId")).putString("pendingLocale", value).apply();
        }
        drawToolbar();
        if (trusted(web.getUrl())) {
            web.evaluateJavascript("(function(){var p=document.querySelector('[data-testid=language-picker]');"
                + "if(p){p.open=true;var b=p.querySelector('[data-testid=language-" + value + "]');if(b)b.click();}})()", null);
        }
        if (offline != null) offline.redraw();
    }
    private static boolean validOrigin(String value) {
        try {
            URI uri = new URI(value);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getRawUserInfo() == null
                && uri.getRawQuery() == null && uri.getRawFragment() == null
                && (uri.getPath() == null || uri.getPath().isEmpty() || uri.getPath().equals("/"));
        } catch (Exception invalid) { return false; }
    }
    private boolean trusted(String value) {
        try {
            URI a = new URI(origin), b = new URI(value);
            return b.getRawUserInfo() == null && a.getScheme().equals(b.getScheme()) && a.getHost().equalsIgnoreCase(b.getHost())
                && (a.getPort() == -1 ? 443 : a.getPort()) == (b.getPort() == -1 ? 443 : b.getPort());
        } catch (Exception invalid) { return false; }
    }
    @SuppressWarnings("SetJavaScriptEnabled")
    private void configureWeb() {
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setBackgroundColor(IVORY);
        web.addJavascriptInterface(new NativeActions(), "AutoPartsNative");
        web.setDownloadListener((url, userAgent, disposition, mime, length) -> {
            if (!trusted(url)) return;
            final int current = epoch.get();
            exports.execute(() -> {
                java.net.HttpURLConnection connection = null;
                try {
                    connection = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(10000); connection.setReadTimeout(15000);
                    String cookie = CookieManager.getInstance().getCookie(origin + "/api");
                    if (cookie != null) connection.setRequestProperty("Cookie", cookie);
                    if (connection.getResponseCode() != 200) throw new java.io.IOException();
                    byte[] bytes;
                    try (java.io.InputStream input = connection.getInputStream(); java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream()) {
                        byte[] buffer = new byte[8192]; int size;
                        while ((size = input.read(buffer)) != -1) {
                            if (output.size() + size > EXPORT_LIMIT || epoch.get() != current) throw new java.io.IOException();
                            output.write(buffer, 0, size);
                        }
                        bytes = output.toByteArray();
                    }
                    final String name = android.webkit.URLUtil.guessFileName(url, disposition, mime);
                    ui.post(() -> {
                        if (epoch.get() == current) offerExport(name, mime, bytes);
                        else java.util.Arrays.fill(bytes, (byte) 0);
                    });
                } catch (Exception failure) { ui.post(() -> connectionMessage("exportFailed")); }
                finally { if (connection != null) connection.disconnect(); }
            });
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return bundledAsset(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (trusted(url)) return false;
                if (request.isForMainFrame() && url.startsWith("https://")) {
                    startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
                }
                return true;
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                connectionFailed = true;
                connectionMessage("tls");
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) { connectionFailed = true; connectionMessage("network"); }
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!trusted(url)) return;
                view.evaluateJavascript("(function(){if(window.__autoPartsBound)return;window.__autoPartsBound=true;window.print=function(){AutoPartsNative.print();};"
                    + "var blobs=new Map(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);"
                    + "URL.createObjectURL=function(b){var u=create(b);blobs.set(u,b);return u;};"
                    + "URL.revokeObjectURL=function(u){blobs.delete(u);return revoke(u);};"
                    + "document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[download]');"
                    + "if(!a||!a.href.startsWith('blob:'))return;e.preventDefault();function save(b){"
                    + "if(b.size>8388608){AutoPartsNative.exportFailed();return;}var f=new FileReader();"
                    + "f.onload=function(){AutoPartsNative.save(a.download,b.type,String(f.result).split(',')[1]);};f.readAsDataURL(b);}"
                    + "var b=blobs.get(a.href);if(b)save(b);else fetch(a.href).then(r=>r.blob()).then(save).catch(()=>AutoPartsNative.exportFailed());},true);"
                    + "function check(){"
                    + "if(document.querySelector('.topbar'))AutoPartsNative.ready();"
                    + "AutoPartsNative.language(document.documentElement.lang);"
                    + "}new MutationObserver(check).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['lang']});check();})()", null);
                CookieManager.getInstance().flush();
            }
        });
        android.webkit.ServiceWorkerController.getInstance().setServiceWorkerClient(new android.webkit.ServiceWorkerClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebResourceRequest request) { return bundledAsset(request); }
        });
        android.webkit.ServiceWorkerController.getInstance().getServiceWorkerWebSettings().setAllowFileAccess(false);
        android.webkit.ServiceWorkerController.getInstance().getServiceWorkerWebSettings().setAllowContentAccess(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!trusted(view.getUrl())) return false;
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent chooser = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                chooser.addCategory(Intent.CATEGORY_OPENABLE);
                chooser.setType("*/*");
                chooser.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                String[] types = params.getAcceptTypes();
                if (types.length > 0 && !types[0].isEmpty()) chooser.putExtra(Intent.EXTRA_MIME_TYPES, types);
                startActivityForResult(chooser, 80);
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                ui.post(() -> {
                    if (!trusted(request.getOrigin().toString())) { request.deny(); return; }
                    boolean video = false;
                    for (String resource : request.getResources()) if (resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) video = true;
                    if (!video) { request.deny(); return; }
                    if (cameraRequest != null) { request.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                        request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    else { cameraRequest = request; requestPermissions(new String[]{Manifest.permission.CAMERA}, 81); }
                });
            }
        });
        body.addView(web, new FrameLayout.LayoutParams(-1, -1));
    }
    private android.webkit.WebResourceResponse bundledAsset(WebResourceRequest request) {
        if (!request.getMethod().equals("GET") || !trusted(request.getUrl().toString())) return null;
        String path = request.getUrl().getPath();
        if (path == null || path.equals("/api") || path.startsWith("/api/") || path.contains("..") || path.contains("\\") || path.indexOf('\0') >= 0) return null;
        if (path.equals("/")) path = "/index.html";
        try {
            java.io.InputStream data = getAssets().open("business" + path);
            String mime = java.net.URLConnection.guessContentTypeFromName(path);
            if (path.endsWith(".js")) mime = "application/javascript";
            else if (path.endsWith(".css")) mime = "text/css";
            else if (path.endsWith(".svg")) mime = "image/svg+xml";
            else if (path.endsWith(".json") || path.endsWith(".webmanifest")) mime = "application/json";
            else if (path.endsWith(".woff2")) mime = "font/woff2";
            else if (path.endsWith(".woff")) mime = "font/woff";
            java.util.Map<String,String> headers = new java.util.HashMap<>();
            headers.put("Cache-Control","no-store"); headers.put("X-Content-Type-Options","nosniff");
            headers.put("Referrer-Policy","same-origin"); headers.put("X-Frame-Options","DENY");
            headers.put("Content-Security-Policy","default-src 'self'; img-src 'self' data: blob:; style-src 'self'; font-src 'self'; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
            return new android.webkit.WebResourceResponse(mime == null ? "application/octet-stream" : mime,
                mime != null && (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg")) ? "UTF-8" : null,
                200,"OK",headers,data);
        } catch (java.io.IOException missing) { return null; }
    }
    private final class NativeActions {
        @JavascriptInterface public String getLanguage() { return preferences.getString("language", ""); }
        @JavascriptInterface public String getPendingLanguage(String userId) {
            return userId != null && userId.equals(preferences.getString("pendingLocaleUser", "")) ? preferences.getString("pendingLocale", "") : "";
        }
        @JavascriptInterface public void localeSaved(String userId, String locale) {
            ui.post(() -> {
                if (userId != null && locale != null && trusted(web.getUrl()) && userId.equals(preferences.getString("pendingLocaleUser", "")) && locale.equals(preferences.getString("pendingLocale", "")))
                    preferences.edit().remove("pendingLocaleUser").remove("pendingLocale").apply();
            });
        }
        @JavascriptInterface public void networkUnavailable() {
            ui.post(() -> {
                if (!trusted(web.getUrl())) return;
                connectionFailed = true;
                connectionMessage("network");
                if (offline == null && !passwordPromptOpen) openOffline();
            });
        }
        @JavascriptInterface public void connected() {
            ui.post(() -> {
                if (!trusted(web.getUrl())) return;
                connectionFailed = false;
                if ("network".equals(statusKey) || "tls".equals(statusKey)) {
                    statusKey = null; progress.setVisibility(View.GONE);
                }
            });
        }
        @JavascriptInterface public void locked() {
            ui.post(() -> {
                if (!trusted(web.getUrl())) return;
                offlineUnlockedAt = 0; offlineUnlockedGeneration = "";
                if (offline != null) { offline.hideDetails(); offline.setVisibility(View.GONE); openOffline(); }
            });
        }
        @JavascriptInterface public void ready() {
            ui.post(() -> {
                if (!trusted(web.getUrl())) return;
                if (!"network".equals(statusKey) && !"tls".equals(statusKey)) connectionFailed = false;
            });
        }
        @JavascriptInterface public void exportFailed() { ui.post(() -> connectionMessage("exportFailed")); }
        @JavascriptInterface public void save(String name, String mime, String encoded) {
            if (encoded == null || encoded.length() > (EXPORT_LIMIT * 4L / 3L + 8)) { exportFailed(); return; }
            final int current = epoch.get();
            exports.execute(() -> {
                try {
                    byte[] bytes = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT);
                    ui.post(() -> {
                        if (epoch.get() == current && trusted(web.getUrl())) offerExport(name, mime, bytes);
                        else java.util.Arrays.fill(bytes, (byte) 0);
                    });
                } catch (Exception invalid) { exportFailed(); }
            });
        }
        @JavascriptInterface public void language(String value) {
            if (!value.equals("ar") && !value.equals("fr") && !value.equals("en")) return;
            ui.post(() -> {
                if (!trusted(web.getUrl()) || value.equals(language)) return;
                language = value;
                preferences.edit().putString("language", value).apply();
                drawToolbar();
            });
        }
        @JavascriptInterface public void signedOut() {
            ui.post(() -> {
                if (!trusted(web.getUrl())) return;
                epoch.incrementAndGet();
                discardExport();
                preferences.edit().putBoolean("offlineRevoked", true).commit();
                offlineUnlockedAt = 0; offlineUnlockedGeneration = "";
                if (offline != null) showOnline();
                downloads.execute(() -> {
                    snapshots.clear();
                    preferences.edit().remove("offlineRevoked").commit();
                    ui.post(() -> {
                        preferences.edit().remove("offlineAttempts").remove("offlineBlocked").apply();
                        offlineUnlockedAt = 0;
                        offlineUnlockedGeneration = "";
                        if (offline != null) showOnline();
                    });
                });
            });
        }
        @JavascriptInterface public void print() {
            ui.post(() -> {
                if (!trusted(web.getUrl())) return;
                PrintManager printer = (PrintManager) getSystemService(PRINT_SERVICE);
                printer.print("AutoParts", web.createPrintDocumentAdapter("AutoParts"), null);
            });
        }
    }
    private void connectionMessage(String key) {
        statusKey = key; progressKind = null; updateStatus();
        progress.setVisibility(offline != null && (key.equals("network") || key.equals("tls")) ? View.GONE : View.VISIBLE);
    }
    private void updateStatus() {
        if (progress == null) return;
        if (progressKind != null && syncing) {
            java.text.NumberFormat numbers = java.text.NumberFormat.getIntegerInstance(Words.locale(language));
            progress.setText(word(progressKind) + " · " + numbers.format(progressCount) + " / " + numbers.format(progressTotal));
        } else if (statusKey != null) progress.setText(word(statusKey));
    }
    private void discardExport() {
        if (pendingExport != null) java.util.Arrays.fill(pendingExport, (byte) 0);
        pendingExport = null;
    }
    private void offerExport(String name, String mime, byte[] bytes) {
        if (pendingExport != null || bytes.length > EXPORT_LIMIT) {
            java.util.Arrays.fill(bytes, (byte) 0); connectionMessage("exportFailed"); return;
        }
        pendingExport = bytes; pendingExportEpoch = epoch.get();
        String fileName = name == null ? "AutoParts-export" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (fileName.length() > 120) fileName = fileName.substring(0, 120);
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        create.addCategory(Intent.CATEGORY_OPENABLE);
        create.setType(mime == null || !mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+") ? "application/octet-stream" : mime);
        create.putExtra(Intent.EXTRA_TITLE, fileName);
        try { startActivityForResult(create, 82); }
        catch (Exception unavailable) { discardExport(); connectionMessage("exportFailed"); }
    }
    private void showSettings(boolean confirmChange) {
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(20), dp(12), dp(20), dp(8));
        LinearLayout languages = new LinearLayout(this);
        TextView hint = text(word("connectionHint"), 16, false);
        EditText address = new EditText(this);
        final AlertDialog[] displayed = new AlertDialog[1];
        for (String value : new String[]{"ar", "fr", "en"}) {
            Button choice = button(value.equals("ar") ? "العربية" : value.equals("fr") ? "Français" : "English", v -> {
                chooseLanguage(value);
                form.setLayoutDirection(value.equals("ar") ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
                hint.setText(word("connectionHint"));
                address.setHint(word("server"));
                address.setContentDescription(word("server"));
                if (displayed[0] != null) {
                    displayed[0].setTitle(word("settings"));
                    displayed[0].getButton(AlertDialog.BUTTON_POSITIVE).setText(word("connect"));
                    displayed[0].getButton(AlertDialog.BUTTON_NEGATIVE).setText(word("cancel"));
                }
            });
            languages.addView(choice, new LinearLayout.LayoutParams(0, -2, 1));
        }
        form.addView(languages);
        form.addView(hint);
        address.setText(origin);
        address.setHint(word("server"));
        address.setContentDescription(word("server"));
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setTextDirection(View.TEXT_DIRECTION_LTR);
        form.addView(address);
        AlertDialog box = new AlertDialog.Builder(this).setTitle(word("settings")).setView(form)
            .setNegativeButton(word("cancel"), null).setPositiveButton(word("connect"), null).create();
        displayed[0] = box;
        box.setOnShowListener(dialog -> box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String next = address.getText().toString().trim().replaceAll("/+$", "");
            if (!validOrigin(next)) { address.setError(word("https")); return; }
            Runnable connect = () -> {
                if (!next.equals(origin)) {
                    epoch.incrementAndGet();
                    discardExport();
                    snapshots.clear();
                    CookieManager.getInstance().removeAllCookies(null);
                }
                origin = next;
                preferences.edit().putString("origin", origin).apply();
                box.dismiss();
                showOnline();
                web.loadUrl(origin + "/");
            };
            if (confirmChange && !next.equals(origin)) new AlertDialog.Builder(this).setMessage(word("changeServer"))
                .setNegativeButton(word("cancel"), null).setPositiveButton(word("connect"), (a, b) -> connect.run()).show();
            else connect.run();
        }));
        box.show();
    }
    private void synchronize() {
        if (syncing) {
            epoch.incrementAndGet();
            syncing = false;
            statusKey = null; progressKind = null;
            drawToolbar();
            progress.setVisibility(View.GONE);
            return;
        }
        if (!validOrigin(origin)) { showSettings(false); return; }
        String cookie = CookieManager.getInstance().getCookie(origin + "/api");
        if (cookie == null || cookie.isEmpty()) { connectionMessage("signIn"); return; }
        askPassword("sync", password -> startDownload(cookie, password));
    }
    private void askPassword(String purpose, java.util.function.Consumer<char[]> submit) {
        if (passwordPromptOpen) return;
        passwordPromptOpen = true;
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(20), dp(8), dp(20), dp(8));
        EditText input = new EditText(this);
        input.setHint(word("password"));
        input.setContentDescription(word("password"));
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(200)});
        LinearLayout languages = new LinearLayout(this);
        final AlertDialog[] displayed = new AlertDialog[1];
        for (String locale : new String[]{"ar","fr","en"}) {
            Button languageChoice = button(locale.equals("ar") ? "العربية" : locale.equals("fr") ? "Français" : "English", v -> {
                chooseLanguage(locale);
                form.setLayoutDirection(locale.equals("ar") ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
                input.setHint(word("password"));
                input.setContentDescription(word("password"));
                if (displayed[0] != null) {
                    displayed[0].setTitle(word(purpose));
                    displayed[0].getButton(AlertDialog.BUTTON_POSITIVE).setText(word(purpose));
                    displayed[0].getButton(AlertDialog.BUTTON_NEGATIVE).setText(word("cancel"));
                }
            });
            languages.addView(languageChoice,new LinearLayout.LayoutParams(0,-2,1));
        }
        form.addView(languages);
        form.addView(input);
        AlertDialog box = new AlertDialog.Builder(this).setTitle(word(purpose)).setView(form)
            .setNegativeButton(word("cancel"), (dialog,which) -> { if (purpose.equals("unlock")) closeOfflineView(); }).setPositiveButton(word(purpose), null).create();
        displayed[0] = box;
        box.setOnDismissListener(dialog -> passwordPromptOpen = false);
        box.setOnCancelListener(dialog -> { if (purpose.equals("unlock")) closeOfflineView(); });
        box.setOnShowListener(dialog -> box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            if (input.length() == 0) { input.setError(word("password")); return; }
            char[] password = new char[input.length()];
            input.getText().getChars(0, input.length(), password, 0);
            input.getText().clear();
            box.dismiss();
            submit.accept(password);
        }));
        box.show();
    }
    private void startDownload(String cookie, char[] password) {
        syncing = true;
        drawToolbar();
        int current = epoch.incrementAndGet();
        statusKey = "sync"; progressKind = null; updateStatus();
        progress.setVisibility(View.VISIBLE);
        downloads.execute(new SyncEngine(origin, cookie, password, snapshots, epoch, new SyncEngine.Listener() {
            @Override public void progress(String kind, int count, int total) {
                ui.post(() -> {
                    if (epoch.get() == current) {
                        recordActivity();
                        progressKind = kind; progressCount = count; progressTotal = total; updateStatus();
                    }
                });
            }
            @Override public void finished(JSONObject metadata) {
                ui.post(() -> {
                    if (epoch.get() != current) return;
                    syncing = false;
                    preferences.edit().remove("offlineRevoked").apply();
                    drawToolbar();
                    statusKey = "downloaded"; progressKind = null; updateStatus();
                    if (offline != null) offline.redraw();
                });
            }
            @Override public void failed(String reason) {
                ui.post(() -> {
                    if (epoch.get() != current && !reason.equals("signIn")) return;
                    syncing = false;
                    if (reason.equals("signIn")) {
                        offlineUnlockedAt = 0; offlineUnlockedGeneration = "";
                        if (offline != null) showOnline();
                    }
                    drawToolbar();
                    statusKey = reason; progressKind = null; updateStatus();
                    progress.setVisibility(View.VISIBLE);
                });
            }
            @Override public void invalidated() {
                ui.post(() -> {
                    if (epoch.get() == current && offline != null) showOnline();
                    offlineUnlockedAt = 0; offlineUnlockedGeneration = "";
                });
            }
        })::execute);
    }
    void openOffline() {
        if (preferences.getBoolean("offlineRevoked", false)) { connectionMessage("signIn"); return; }
        JSONObject metadata = snapshots.metadata();
        final String requestedGeneration = snapshots.generation();
        final int requestedEpoch = epoch.get();
        if (metadata != null && (!offlineUnlockedGeneration.equals(snapshots.generation())
            || android.os.SystemClock.elapsedRealtime() - offlineUnlockedAt > 300000)) {
            long blocked = preferences.getLong("offlineBlocked", 0);
            if (blocked > System.currentTimeMillis()) { connectionMessage("wait"); return; }
            askPassword("unlock", password -> credentials.execute(() -> {
                boolean matched;
                try { matched = OfflinePassword.matches(password, metadata.getJSONObject("offlinePassword")); }
                catch (Exception invalid) { matched = false; }
                finally { java.util.Arrays.fill(password, '\0'); }
                final boolean valid = matched;
                ui.post(() -> {
                    if (requestedEpoch != epoch.get() || !requestedGeneration.equals(snapshots.generation())) return;
                    if (!valid) {
                        int attempts = preferences.getInt("offlineAttempts", 0) + 1;
                        SharedPreferences.Editor changes = preferences.edit().putInt("offlineAttempts", attempts);
                        if (attempts >= 10) changes.putLong("offlineBlocked", System.currentTimeMillis() + 300000).putInt("offlineAttempts", 0);
                        changes.apply();
                        connectionMessage("wrongPassword");
                        if (offline != null) showOnline();
                        return;
                    }
                    preferences.edit().remove("offlineAttempts").remove("offlineBlocked").apply();
                    offlineUnlockedAt = android.os.SystemClock.elapsedRealtime();
                    recordActivity();
                    offlineUnlockedGeneration = snapshots.generation();
                    revealOffline();
                });
            }));
            return;
        }
        revealOffline();
    }
    private void revealOffline() {
        displayOffline();
    }
    private void displayOffline() {
        if (!syncing) progress.setVisibility(View.GONE);
        if (offline != null) { offline.setVisibility(View.VISIBLE); return; }
        web.setVisibility(View.GONE);
        offline = new OfflineScreen(this);
        body.addView(offline, new FrameLayout.LayoutParams(-1, -1));
    }
    void showOnline() {
        closeOfflineView();
        if ((web.getUrl() == null || connectionFailed) && validOrigin(origin)) web.loadUrl(origin + "/");
    }
    private void closeOfflineView() {
        if (offline != null) { body.removeView(offline); offline.close(); offline = null; }
        web.setVisibility(View.VISIBLE);
        if (statusKey != null) { updateStatus(); progress.setVisibility(View.VISIBLE); }
    }
    @Override public void onBackPressed() {
        if (offline != null) { showOnline(); return; }
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 82) {
            byte[] bytes = pendingExport; pendingExport = null;
            if (bytes == null) return;
            if (result != RESULT_OK || data == null || data.getData() == null || pendingExportEpoch != epoch.get()) {
                java.util.Arrays.fill(bytes, (byte) 0); return;
            }
            Uri destination = data.getData();
            exports.execute(() -> {
                try (java.io.OutputStream output = getContentResolver().openOutputStream(destination, "w")) {
                    if (output == null) throw new java.io.IOException();
                    output.write(bytes);
                    ui.post(() -> connectionMessage("exported"));
                } catch (Exception failure) { ui.post(() -> connectionMessage("exportFailed")); }
                finally { java.util.Arrays.fill(bytes, (byte) 0); }
            });
            return;
        }
        if (request != 80 || fileCallback == null) return;
        Uri[] selected = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                selected = new Uri[count];
                for (int i = 0; i < count; i++) selected[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) selected = new Uri[]{data.getData()};
        }
        fileCallback.onReceiveValue(selected);
        fileCallback = null;
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request == 81 && cameraRequest != null) {
            if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED)
                cameraRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else cameraRequest.deny();
            cameraRequest = null;
        }
    }
    @Override protected void onPause() {
        foreground = false; ui.removeCallbacks(idleCheck);
        offlineUnlockedAt = 0;
        if (offline != null) offline.setVisibility(View.GONE);
        if (offline != null) offline.hideDetails();
        CookieManager.getInstance().flush();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        foreground = true; recordActivity(); ui.removeCallbacks(idleCheck); ui.postDelayed(idleCheck,10000);
        if (offline != null) ui.post(this::openOffline);
    }
    @Override protected void onDestroy() {
        foreground = false; ui.removeCallbacks(idleCheck);
        epoch.incrementAndGet();
        downloads.shutdownNow();
        credentials.shutdownNow();
        exports.shutdownNow();
        discardExport();
        if (offline != null) offline.close();
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        if (cameraRequest != null) cameraRequest.deny();
        web.destroy();
        super.onDestroy();
    }
}
