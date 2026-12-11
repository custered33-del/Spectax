package app.spectax.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageInfo;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.util.HashMap;
import java.util.HashSet;

/**
 * Spectax for TVs: the Spectax web app, full screen, driven by the remote.
 *
 * The page knows it's on a TV from "SpectaxTV" in the user agent and switches to
 * its TV layout (menu on the left, arrows move a focus ring, OK presses).
 * Back asks the page first (close a sheet, go back a page); on the home
 * screen it leaves the app.
 *
 * Every other remote key (arrows, OK, play / pause, next, rewind…) goes straight
 * to the page's window.spectaxKey, so a YouTube or TikTok frame that grabbed the
 * focus can't swallow it. The page answers "native" when the key belongs to the
 * page itself (◀ ▶ and OK while typing in a box); those are passed on as usual.
 */
public class MainActivity extends Activity {
    private static final String HOME = "https://custered33-del.github.io/Spectax/";

    private FrameLayout root;
    private WebView web;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;
    private WebChromeClient chrome;

    /** Remote keys the page takes, and the names it knows them by. */
    private static final HashMap<Integer, String> KEYS = new HashMap<>();
    static {
        KEYS.put(KeyEvent.KEYCODE_DPAD_UP, "ArrowUp");
        KEYS.put(KeyEvent.KEYCODE_DPAD_DOWN, "ArrowDown");
        KEYS.put(KeyEvent.KEYCODE_DPAD_LEFT, "ArrowLeft");
        KEYS.put(KeyEvent.KEYCODE_DPAD_RIGHT, "ArrowRight");
        KEYS.put(KeyEvent.KEYCODE_DPAD_CENTER, "Enter");
        KEYS.put(KeyEvent.KEYCODE_ENTER, "Enter");
        KEYS.put(KeyEvent.KEYCODE_NUMPAD_ENTER, "Enter");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, "MediaPlayPause");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PLAY, "MediaPlay");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PAUSE, "MediaPause");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_NEXT, "MediaTrackNext");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PREVIOUS, "MediaTrackPrevious");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, "MediaFastForward");
        KEYS.put(KeyEvent.KEYCODE_MEDIA_REWIND, "MediaRewind");
        KEYS.put(KeyEvent.KEYCODE_CHANNEL_UP, "ChannelUp");
        KEYS.put(KeyEvent.KEYCODE_CHANNEL_DOWN, "ChannelDown");
    }
    private final HashSet<Integer> waiting = new HashSet<>();     // asked the page, no answer yet
    private final HashSet<Integer> passedOn = new HashSet<>();    // the page said "native": its key-up goes there too
    private final HashMap<Integer, KeyEvent> heldUps = new HashMap<>();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0A0A0A);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0A0A0A);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Keep the page's renderer at full speed while it's on screen
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        }
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // videos start with sound, no tap needed
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setTextZoom(100); // the TV's text-size setting would otherwise push the layout out of shape
        s.setUserAgentString(s.getUserAgentString() + " SpectaxTV/" + BuildConfig.VERSION_NAME);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Stay inside the app; ignore links to other apps (intent:, market:, …)
                String scheme = request.getUrl().getScheme();
                return scheme == null || !(scheme.equals("https") || scheme.equals("http"));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }
        });

        chrome = new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                hideSystemBars();
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                web.setVisibility(View.VISIBLE);
                if (customCallback != null) customCallback.onCustomViewHidden();
                customCallback = null;
                web.requestFocus();
            }

            @Override
            public Bitmap getDefaultVideoPoster() {
                // No grey "play" picture before a video starts
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        };
        web.setWebChromeClient(chrome);

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(HOME);
        web.requestFocus();
        warnIfOldWebView();
    }

    /**
     * Spectax needs a recent Chrome engine (the TV's "Android System WebView").
     * Some TVs never update it by themselves: say how to, once per start.
     */
    private void warnIfOldWebView() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            PackageInfo p = WebView.getCurrentWebViewPackage();
            if (p == null || p.versionName == null) return;
            int major = Integer.parseInt(p.versionName.split("\\.")[0]);
            if (major < 111) {
                Toast.makeText(this, "Spectax runs best with the newest Android System WebView. Update it in the Play Store (Apps → Android System WebView).", Toast.LENGTH_LONG).show();
            }
        } catch (RuntimeException ignored) {
            // Unknown version: say nothing
        }
    }

    private void showOffline() {
        String html = "<html><body style=\"margin:0;height:100vh;display:flex;align-items:center;justify-content:center;"
                + "background:#0a0a0a;color:#fff;font-family:sans-serif;text-align:center\"><div>"
                + "<h1 style=\"font-size:28px\">Can't reach Spectax</h1>"
                + "<p style=\"color:#aaa\">Check the TV's internet connection, then press OK to try again.</p>"
                + "<button autofocus onclick=\"location.href='" + HOME + "'\" style=\"margin-top:16px;font-size:18px;padding:12px 28px;"
                + "border-radius:999px;border:0;background:#fff;color:#000;font-weight:bold\">Try again</button>"
                + "</div></body></html>";
        web.loadDataWithBaseURL(HOME, html, "text/html", "utf-8", null);
    }

    private void hideSystemBars() {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    /** Back: leave a full-screen video, else let the page decide, else leave the app. */
    private void goBack() {
        if (customView != null) {
            chrome.onHideCustomView();
            return;
        }
        web.evaluateJavascript("(window.spectaxBack ? window.spectaxBack() : false)", value -> {
            if ("true".equals(value)) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_ESCAPE) {
            if (event.getAction() == KeyEvent.ACTION_UP) goBack();
            return true;
        }
        String key = KEYS.get(code);
        if (key != null && customView == null) return sendToPage(event, code, key);
        return super.dispatchKeyEvent(event);
    }

    /**
     * A remote key → window.spectaxKey(key, repeat). If the page answers "native" (or
     * isn't Spectax yet, e.g. the offline screen) the key goes to the page as a plain
     * key press instead, key-up included.
     */
    private boolean sendToPage(KeyEvent event, int code, String key) {
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            final KeyEvent down = new KeyEvent(event);
            boolean repeat = event.getRepeatCount() > 0;
            waiting.add(code);
            web.evaluateJavascript("(window.spectaxKey ? window.spectaxKey('" + key + "', " + repeat + ") : 'native')", value -> {
                waiting.remove(code);
                if (value == null || "null".equals(value) || value.contains("native")) {
                    passedOn.add(code);
                    web.dispatchKeyEvent(down);
                }
                KeyEvent up = heldUps.remove(code);
                if (up != null && passedOn.remove(code)) web.dispatchKeyEvent(up);
            });
            return true;
        }
        if (event.getAction() == KeyEvent.ACTION_UP) {
            if (waiting.contains(code)) heldUps.put(code, new KeyEvent(event));
            else if (passedOn.remove(code)) web.dispatchKeyEvent(new KeyEvent(event));
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        hideSystemBars();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }
}
