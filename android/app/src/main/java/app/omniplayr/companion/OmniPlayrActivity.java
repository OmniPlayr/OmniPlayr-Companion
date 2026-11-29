package app.omniplayr.companion;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.util.Log;
import android.view.PixelCopy;
import android.view.View;
import android.view.Window;
import android.webkit.*;
import android.net.http.SslError;
import android.net.Uri;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.core.graphics.ColorUtils;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewFeature;
import androidx.webkit.ScriptHandler;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.JavaScriptReplyProxy;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.stream.Collectors;

public class OmniPlayrActivity extends Activity {
    private WebView web;
    private WebView statusView;
    private View statusBarBackground;
    private int statusBarColor = BACKGROUND;
    private boolean sampleStatusBarColor;
    private Integer serverStatusBarColor;
    private String url;
    private String origin;
    private String backend;
    private String serverName;
    private String authScript;
    private ScriptHandler authHandler;
    private OnBackInvokedCallback backCallback;
    private boolean failed;
    private boolean ready;
    private OmniPlayrDownloads downloads;
    private boolean playbackBound;
    private OmniPlayrPlaybackService playback;
    private JSONObject playbackSnapshot;
    private JavaScriptReplyProxy playbackPage;
    private final ServiceConnection playbackConnection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            playback = ((OmniPlayrPlaybackService.LocalBinder) binder).getService();
            updatePlayback();
        }

        @Override public void onServiceDisconnected(ComponentName name) {
            playback = null;
        }
    };
    private final Set<WebView> popups = new HashSet<>();
    private static final int BACKGROUND = Color.rgb(22, 22, 22);
    private static final String STATUS_DIRECTORY = "webview/";
    private static final String STATUS_BASE_URL = "https://" + WebViewAssetLoader.DEFAULT_DOMAIN + "/assets/" + STATUS_DIRECTORY;

    static String originOf(String value) {
        try {
            URI uri = new URI(value);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(java.util.Locale.ROOT);
            if (( !"https".equals(scheme) && !"http".equals(scheme)) || uri.getHost() == null || uri.getUserInfo() != null) return "";
            int port = uri.getPort();
            boolean standard = port == -1 || (port == 443 && "https".equals(scheme)) || (port == 80 && "http".equals(scheme));
            return scheme + "://" + uri.getHost().toLowerCase(java.util.Locale.ROOT) + (standard ? "" : ":" + port);
        } catch (Exception e) {
            return "";
        }
    }

    @Override public void onCreate(Bundle state) {
        setTheme(android.R.style.Theme_Material_NoActionBar);
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        url = getIntent().getStringExtra("frontendUrl");
        origin = originOf(url);
        backend = getIntent().getStringExtra("backendUrl");
        serverName = getIntent().getStringExtra("serverName");
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT < 35) getWindow().setStatusBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setStatusBarContrastEnforced(false);
        getWindow().setNavigationBarColor(BACKGROUND);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(false);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        statusBarBackground = new View(this);
        statusBarBackground.setBackgroundColor(BACKGROUND);
        root.addView(statusBarBackground, new FrameLayout.LayoutParams(-1, 0));
        FrameLayout content = new FrameLayout(this);
        root.addView(content, new FrameLayout.LayoutParams(-1, -1));
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            int barTypes = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
            Insets bars = insets.getInsets(barTypes);
            Insets safe = insets.getInsets(barTypes | WindowInsetsCompat.Type.ime());
            content.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            FrameLayout.LayoutParams barLayout = (FrameLayout.LayoutParams) statusBarBackground.getLayoutParams();
            if (barLayout.height != bars.top) {
                barLayout.height = bars.top;
                statusBarBackground.setLayoutParams(barLayout);
            }
            return WindowInsetsCompat.CONSUMED;
        });
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        content.addView(web, new FrameLayout.LayoutParams(-1, -1));
        WebViewAssetLoader statusAssets = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        statusView = new WebView(this);
        statusView.setBackgroundColor(BACKGROUND);
        statusView.getSettings().setJavaScriptEnabled(false);
        statusView.getSettings().setAllowFileAccess(false);
        statusView.getSettings().setAllowContentAccess(false);
        statusView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                // loadDataWithBaseURL uses an internal data URL for the status document.
                if (request.isForMainFrame() && "data".equals(request.getUrl().getScheme())) return null;
                if (request.getUrl().toString().startsWith(STATUS_BASE_URL)) {
                    WebResourceResponse response = statusAssets.shouldInterceptRequest(request.getUrl());
                    if (response != null) return response;
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame()) {
                    String target = request.getUrl().toString();
                    if (target.equals("omniplayr://retry") && failed && ready) load();
                }
                return true;
            }
        });
        content.addView(statusView, new FrameLayout.LayoutParams(-1, -1));
        statusView.setVisibility(View.GONE);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::navigateBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        if (Build.VERSION.SDK_INT >= 26) trackStatusBarBackground(root);
        String access = getIntent().getStringExtra("accessToken");
        String refresh = getIntent().getStringExtra("refreshToken");
        String accessExpiry = getIntent().getStringExtra("accessTokenExpires");
        String refreshExpiry = getIntent().getStringExtra("refreshTokenExpires");
        if (origin.isEmpty() || originOf(backend).isEmpty() || access == null || refresh == null || accessExpiry == null || refreshExpiry == null || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            showError("login", 0);
            return;
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        downloads = new OmniPlayrDownloads(this);
        web.setDownloadListener((address, agent, disposition, mime, length) ->
            downloads.fromWeb(address, agent, disposition, mime));
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message result) {
                if (!userGesture || !origin.equals(originOf(view.getUrl()))) return false;
                WebView popup = new WebView(OmniPlayrActivity.this);
                popups.add(popup);
                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView child, WebResourceRequest request) {
                        if (!request.isForMainFrame()) return false;
                        Uri target = request.getUrl();
                        if ("about:blank".equals(target.toString())) return false;
                        if (origin.equals(originOf(target.toString()))) web.loadUrl(target.toString());
                        else openExternal(target);
                        web.post(() -> destroyPopup(child));
                        return true;
                    }
                });
                popup.setWebChromeClient(new WebChromeClient() {
                    @Override public void onCloseWindow(WebView window) {
                        web.post(() -> destroyPopup(window));
                    }
                });
                ((WebView.WebViewTransport) result.obj).setWebView(popup);
                result.sendToTarget();
                web.postDelayed(() -> destroyPopup(popup), 120_000);
                return true;
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                String requestingOrigin = originOf(request.getOrigin().toString());
                String protectedMedia = PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID;
                if (origin.startsWith("https://")
                    && origin.equals(originOf(web.getUrl()))
                    && "https://sdk.scdn.co".equals(requestingOrigin)
                    && java.util.Arrays.asList(request.getResources()).contains(protectedMedia)) {
                    request.grant(new String[] { protectedMedia });
                } else {
                    request.deny();
                }
            }
        });
        CookieManager.getInstance().setAcceptCookie(true);
        watchBlobDownloads();
        authScript = "if(window.top===window && location.origin===" + JSONObject.quote(origin) + "){" +
            "localStorage.setItem('access_token'," + JSONObject.quote(access) + ");" +
            "localStorage.setItem('refresh_token'," + JSONObject.quote(refresh) + ");" +
            "localStorage.setItem('access_token_expires'," + JSONObject.quote(accessExpiry) + ");" +
            "localStorage.setItem('refresh_token_expires'," + JSONObject.quote(refreshExpiry) + ");" +
            "if(location.pathname==='/login'||location.pathname==='/login/'){history.replaceState(null,'','/');}" +
            "}";
        try {
            String rewrite = readStatusAsset("backend-routing.js") + "("
                + JSONObject.quote(backend) + "," + JSONObject.quote(origin) + ");";
            WebViewCompat.addDocumentStartJavaScript(web, rewrite, Collections.singleton(origin));
        } catch (IOException error) {
            Log.e("OmniPlayrActivity", "Could not load backend routing", error);
            showError("login", 0);
            return;
        }
        watchServerTheme();
        watchPlayback();
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (!request.isForMainFrame() || origin.equals(originOf(target.toString()))) return false;
                boolean connected = statusView.getVisibility() != View.VISIBLE && origin.equals(originOf(view.getUrl()));
                if ("GET".equals(request.getMethod()) && (request.hasGesture() || connected)) {
                    openExternal(target);
                } else if (statusView.getVisibility() == View.VISIBLE) {
                    view.post(() -> showError("connection", 0));
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String pageUrl, Bitmap favicon) {
                clearPlayback();
                sampleStatusBarColor = false;
                serverStatusBarColor = null;
            }
            @Override public void onPageCommitVisible(WebView view, String pageUrl) {
                if (!failed && origin.equals(originOf(pageUrl))) {
                    if (authHandler != null) { authHandler.remove(); authHandler = null; }
                    statusView.setVisibility(View.GONE);
                    view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                    if (serverStatusBarColor != null) applyStatusBarColor(serverStatusBarColor);
                }
            }
            @Override public void onPageFinished(WebView view, String pageUrl) {
                if (!failed && origin.equals(originOf(pageUrl))) CookieManager.getInstance().flush();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                String kind = error.getErrorCode() == ERROR_HOST_LOOKUP || error.getErrorCode() == ERROR_CONNECT || error.getErrorCode() == ERROR_TIMEOUT ? "offline" : "connection";
                showError(kind, 0);
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) showError("http", response.getStatusCode());
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                if (origin.equals(originOf(error.getUrl()))) showError("certificate", 0);
            }
        });
        ready = true;
        Bundle history = state == null ? null : state.getBundle("webHistory");
        if (history != null) {
            showStatus("loading.html", "", 0);
            if (web.restoreState(history) != null) return;
        }
        load();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (ready && !failed && origin.equals(originOf(web.getUrl()))) {
            Bundle history = new Bundle();
            if (web.saveState(history) != null) state.putBundle("webHistory", history);
        }
    }

    private void watchPlayback() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        try {
            String script = readStatusAsset("android-media-session.js");
            WebViewCompat.addWebMessageListener(web, "OmniPlayrMedia", Collections.singleton(origin),
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (failed || !isMainFrame || !origin.equals(originOf(sourceOrigin.toString()))
                        || message.getType() != WebMessageCompat.TYPE_STRING) return;
                    String data = message.getData();
                    if (data == null || data.length() > 104 * 1024) return;
                    try {
                        playbackSnapshot = new JSONObject(data);
                        playbackPage = reply;
                        if (!playbackBound && "playing".equals(playbackSnapshot.optString("state"))) {
                            playbackBound = bindService(new Intent(this, OmniPlayrPlaybackService.class),
                                playbackConnection, Context.BIND_AUTO_CREATE);
                        }
                        updatePlayback();
                    } catch (JSONException error) {
                        Log.w("OmniPlayrActivity", "Could not read media state", error);
                    }
                });
            WebViewCompat.addDocumentStartJavaScript(web, script, Collections.singleton(origin));
        } catch (IOException error) {
            Log.w("OmniPlayrActivity", "Could not load media controls", error);
        }
    }

    private void updatePlayback() {
        if (playback != null && playbackSnapshot != null) playback.update(playbackSnapshot, playbackPage);
    }

    private void clearPlayback() {
        playbackSnapshot = null;
        playbackPage = null;
        if (playback != null) playback.clear();
    }

    private void openExternal(Uri target) {
        if (originOf(target.toString()).isEmpty()) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, target).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (android.content.ActivityNotFoundException error) {
            Toast.makeText(this, "Couldn't open the link.", Toast.LENGTH_SHORT).show();
        }
    }

    private void destroyPopup(WebView popup) {
        if (popups.remove(popup)) popup.destroy();
    }

    private void watchBlobDownloads() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        try {
            String script = readStatusAsset("android-blob-download.js");
            WebViewCompat.addWebMessageListener(web, "OmniPlayrDownload", Collections.singleton(origin),
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (isMainFrame && origin.equals(originOf(sourceOrigin.toString()))
                        && message.getType() == WebMessageCompat.TYPE_STRING) {
                        downloads.fromPage(message.getData());
                    }
                });
            WebViewCompat.addDocumentStartJavaScript(web, script, Collections.singleton(origin));
        } catch (IOException error) {
            Log.e("OmniPlayrActivity", "Could not load the download handler", error);
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OmniPlayrDownloads.SAVE_FILE && downloads != null) downloads.complete(result, data);
    }

    private void load() {
        if (!ready) return;
        failed = false;
        showStatus("loading.html", "", 0);
        web.setVisibility(View.VISIBLE);
        if (authHandler != null) authHandler.remove();
        authHandler = WebViewCompat.addDocumentStartJavaScript(web, authScript, Collections.singleton(origin));
        web.loadUrl(url);
    }

    private String escape(String value) {
        return value == null ? "" : value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&#39;");
    }

    private void watchServerTheme() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        try {
            String script = readStatusAsset("status-bar-theme.js");
            WebViewCompat.addWebMessageListener(web, "OmniPlayrStatusBar", Collections.singleton(origin),
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (!isMainFrame || !origin.equals(originOf(sourceOrigin.toString()))
                        || message.getType() != WebMessageCompat.TYPE_STRING) return;
                    String value = message.getData();
                    if ("sample".equals(value)) {
                        sampleStatusBarColor = true;
                        serverStatusBarColor = null;
                        view.invalidate();
                    } else if (value != null && value.matches("#[0-9a-f]{6}")) {
                        sampleStatusBarColor = false;
                        serverStatusBarColor = Color.parseColor(value);
                        if (!failed && statusView.getVisibility() != View.VISIBLE) {
                            applyStatusBarColor(serverStatusBarColor);
                        }
                    }
                });
            WebViewCompat.addDocumentStartJavaScript(web, script, Collections.singleton(origin));
        } catch (IOException ex) {
            Log.w("OmniPlayrActivity", "Could not read the server theme", ex);
        }
    }

    private String readStatusAsset(String filename) throws IOException {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                getAssets().open(STATUS_DIRECTORY + filename), StandardCharsets.UTF_8))) {
            return reader.lines().collect(Collectors.joining("\n"));
        }
    }

    @android.annotation.TargetApi(26)
    private void trackStatusBarBackground(View root) {
        Bitmap sample = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        Handler handler = new Handler(Looper.getMainLooper());
        int[] location = new int[2];
        Rect source = new Rect();
        root.getViewTreeObserver().addOnDrawListener(new android.view.ViewTreeObserver.OnDrawListener() {
            private boolean pending;
            private boolean redrawPending;

            @Override public void onDraw() {
                if (!canSampleStatusBar()) return;
                if (pending) {
                    redrawPending = true;
                    return;
                }
                scheduleSample();
            }

            private void scheduleSample() {
                pending = true;
                root.postOnAnimation(this::sampleTopEdge);
            }

            private void sampleTopEdge() {
                redrawPending = false;
                if (!canSampleStatusBar()) {
                    pending = false;
                    return;
                }
                web.getLocationInWindow(location);
                int x = location[0];
                int y = location[1];
                source.set(x, y, x + 1, y + 1);
                try {
                    PixelCopy.request(getWindow(), source, sample, this::onSampleComplete, handler);
                } catch (IllegalArgumentException ignored) {
                    // The window surface can disappear before a queued sample runs.
                    pending = false;
                }
            }

            private void onSampleComplete(int result) {
                pending = false;
                if (!canSampleStatusBar()) return;
                if (result == PixelCopy.SUCCESS) {
                    applyStatusBarColor(sample.getPixel(0, 0));
                }
                if (redrawPending) scheduleSample();
            }
        });
    }

    private boolean canSampleStatusBar() {
        return !isFinishing() && !isDestroyed() && hasWindowFocus() && !failed && ready && sampleStatusBarColor
            && statusView.getVisibility() != View.VISIBLE
            && statusBarBackground.getHeight() > 0 && web.isShown() && web.getWidth() > 0 && web.getHeight() > 0;
    }

    private void applyStatusBarColor(int color) {
        if (color == statusBarColor) return;
        boolean darkIcons = ColorUtils.calculateLuminance(color) > 0.179;
        boolean hadDarkIcons = ColorUtils.calculateLuminance(statusBarColor) > 0.179;
        statusBarColor = color;
        statusBarBackground.setBackgroundColor(color);
        if (darkIcons != hadDarkIcons) {
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(darkIcons);
        }
    }

    private void showStatus(String page, String error, int statusCode) {
        applyStatusBarColor(BACKGROUND);
        try {
            String html = readStatusAsset(page)
                .replace("{{error}}", error)
                .replace("{{retry}}", Boolean.toString(ready))
                .replace("{{statusCode}}", Integer.toString(statusCode))
                .replace("{{serverName}}", escape(serverName));
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            statusView.loadDataWithBaseURL(STATUS_BASE_URL, html, "text/html", "UTF-8", null);
            statusView.setVisibility(View.VISIBLE);
        } catch (IOException ex) {
            Log.e("OmniPlayrActivity", "Could not load status page " + page, ex);
            if (failed) finish();
            else statusView.setVisibility(View.GONE);
        }
    }

    private void showError(String error, int statusCode) {
        if (failed) return;
        failed = true;
        clearPlayback();
        web.stopLoading();
        web.setVisibility(View.INVISIBLE);
        showStatus("error.html", error, statusCode);
    }

    @Override public void onBackPressed() {
        navigateBack();
    }

    private void navigateBack() {
        if (!web.canGoBack()) {
            moveTaskToBack(true);
            return;
        }
        if (failed) {
            failed = false;
            showStatus("loading.html", "", 0);
            web.setVisibility(View.VISIBLE);
        } else if (statusView.getVisibility() == View.VISIBLE) {
            return;
        }
        web.goBack();
    }

    @Override protected void onDestroy() {
        clearPlayback();
        if (playbackBound) unbindService(playbackConnection);
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        if (authHandler != null) { authHandler.remove(); authHandler = null; }
        for (WebView popup : popups) popup.destroy();
        popups.clear();
        if (web != null) { web.stopLoading(); ((android.view.ViewGroup) web.getParent()).removeView(web); web.destroy(); }
        if (statusView != null) { statusView.stopLoading(); ((android.view.ViewGroup) statusView.getParent()).removeView(statusView); statusView.destroy(); }
        super.onDestroy();
    }
}
