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
    private OfflineScreen offline;
    private boolean syncing;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;
    private long offlineUnlockedAt;
    private String offlineUnlockedGeneration = "";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(INK);
        getWindow().setNavigationBarColor(IVORY);
        preferences = getSharedPreferences("company-settings", MODE_PRIVATE);
        language = preferences.getString("language", "ar");
        origin = preferences.getString("origin", BuildSettings.SERVER);
        snapshots = new SnapshotStore(this);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(IVORY);
        LinearLayout languages = new LinearLayout(this);
        languages.setPadding(dp(8),dp(4),dp(8),dp(4));
        for (String locale : new String[]{"ar","fr","en"}) {
            languages.addView(button(locale.equals("ar") ? "العربية" : locale.equals("fr") ? "Français" : "English",
                v -> chooseLanguage(locale)),new LinearLayout.LayoutParams(0,-2,1));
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
        toolbar.removeAllViews();
        String[] labels = {word("online"), word(syncing ? "cancel" : "saveShort"), word("offlineShort"), "⋮"};
        View.OnClickListener[] actions = {v -> showOnline(), v -> synchronize(), v -> openOffline(), v -> showSettings(true)};
        for (int i = 0; i < labels.length; i++) {
            Button button = button(labels[i], actions[i]);
            if (i == 3) button.setContentDescription(word("settings"));
            LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(0, -2, i == 3 ? 0.35f : 1);
            layout.setMarginEnd(dp(4));
            toolbar.addView(button, layout);
        }
    }
    void chooseLanguage(String value) {
        if (!value.equals("ar") && !value.equals("fr") && !value.equals("en")) return;
        language = value;
        preferences.edit().putString("language", value).apply();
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
            return a.getScheme().equals(b.getScheme()) && a.getHost().equalsIgnoreCase(b.getHost())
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
        web.setWebViewClient(new WebViewClient() {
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
                connectionMessage("tls");
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) connectionMessage("network");
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!trusted(url)) return;
                view.evaluateJavascript("(function(){window.print=function(){AutoPartsNative.print();};"
                    + "var cleared=false;function check(){"
                    + "AutoPartsNative.language(document.documentElement.lang);"
                    + "if(document.querySelector('[data-testid=logout]'))cleared=false;"
                    + "if(!cleared&&document.querySelector('.login-layout [data-testid=login-email]')){cleared=true;AutoPartsNative.signedOut();}"
                    + "}new MutationObserver(check).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['lang']});check();})()", null);
                CookieManager.getInstance().flush();
            }
        });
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
    private final class NativeActions {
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
                downloads.execute(() -> {
                    snapshots.clear();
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
        progress.setText(word(key));
        progress.setVisibility(View.VISIBLE);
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
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(20), dp(8), dp(20), dp(8));
        EditText input = new EditText(this);
        input.setHint(word("password"));
        input.setContentDescription(word("password"));
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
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
            .setNegativeButton(word("cancel"), null).setPositiveButton(word(purpose), null).create();
        displayed[0] = box;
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
        progress.setText(word("sync"));
        progress.setVisibility(View.VISIBLE);
        downloads.execute(new SyncEngine(origin, cookie, password, snapshots, epoch, new SyncEngine.Listener() {
            @Override public void progress(String kind, int count, int total) {
                ui.post(() -> {
                    if (epoch.get() == current) {
                        java.text.NumberFormat numbers = java.text.NumberFormat.getIntegerInstance(Words.locale(language));
                        progress.setText(word(kind) + " · " + numbers.format(count) + " / " + numbers.format(total));
                    }
                });
            }
            @Override public void finished(JSONObject metadata) {
                ui.post(() -> {
                    if (epoch.get() != current) return;
                    syncing = false;
                    drawToolbar();
                    progress.setText(word("downloaded"));
                    if (offline != null) offline.redraw();
                });
            }
            @Override public void failed(String reason) {
                ui.post(() -> {
                    if (epoch.get() != current && !reason.equals("signIn")) return;
                    syncing = false;
                    drawToolbar();
                    progress.setText(word(reason));
                    progress.setVisibility(View.VISIBLE);
                });
            }
        })::execute);
    }
    void openOffline() {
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
        if (offline != null) { offline.setVisibility(View.VISIBLE); return; }
        web.setVisibility(View.GONE);
        offline = new OfflineScreen(this);
        body.addView(offline, new FrameLayout.LayoutParams(-1, -1));
    }
    void showOnline() {
        if (offline != null) { body.removeView(offline); offline.close(); offline = null; }
        web.setVisibility(View.VISIBLE);
        if (web.getUrl() == null && validOrigin(origin)) web.loadUrl(origin + "/");
    }
    @Override public void onBackPressed() {
        if (offline != null) { showOnline(); return; }
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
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
        offlineUnlockedAt = 0;
        if (offline != null) offline.setVisibility(View.GONE);
        if (offline != null) offline.hideDetails();
        CookieManager.getInstance().flush();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (offline != null) ui.post(this::openOffline);
    }
    @Override protected void onDestroy() {
        epoch.incrementAndGet();
        downloads.shutdownNow();
        credentials.shutdownNow();
        if (offline != null) offline.close();
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        if (cameraRequest != null) cameraRequest.deny();
        web.destroy();
        super.onDestroy();
    }
}
