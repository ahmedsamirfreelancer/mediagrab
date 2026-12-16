package com.arqami.mediagrab;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * The "pop-up": a full-screen WebView that loads the real platform page
 * (TikTok/Instagram/…) with a mobile user-agent and persistent cookies, and
 * injects download buttons. Tapping one calls back to the native engine via the
 * MGNative JavaScript bridge — nothing is rendered inside the app itself.
 */
public class EmbeddedBrowserActivity extends Activity {

    private WebView web;
    private static final String MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/126.0.0.0 Mobile Safari/537.36";

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String url = getIntent().getStringExtra("url");
        if (url == null || url.isEmpty()) url = "https://www.tiktok.com";

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        // Same paper + ink bar as the desktop embed windows; colour only on the download buttons.
        bar.setBackgroundColor(Color.parseColor("#f6f5f1"));
        bar.setPadding(16, 8, 16, 8);
        bar.setGravity(Gravity.CENTER_VERTICAL);

        Button close = new Button(this);
        close.setText("✕");
        close.setTextSize(18);
        close.setTextColor(Color.parseColor("#47444d"));
        close.setBackgroundColor(Color.TRANSPARENT);
        close.setContentDescription("اقفل");
        close.setOnClickListener(v -> finish());

        TextView title = new TextView(this);
        title.setText("MediaGrab");
        title.setTextSize(16);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.parseColor("#17161a"));

        bar.addView(close);
        bar.addView(title);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(MOBILE_UA);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "MGNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String u) {
                view.evaluateJavascript(INJECT, null);
            }
        });

        root.addView(bar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        View hairline = new View(this);
        hairline.setBackgroundColor(Color.parseColor("#e7e4dd"));
        root.addView(hairline, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
            Math.max(1, Math.round(getResources().getDisplayMetrics().density))));
        root.addView(web, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        web.loadUrl(url);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private class Bridge {
        @JavascriptInterface
        public void download(String url, String title) {
            DownloaderPlugin.enqueueFromBrowser(url, title);
            runOnUiThread(() -> Toast.makeText(EmbeddedBrowserActivity.this,
                "بدأ التحميل…", Toast.LENGTH_SHORT).show());
        }
    }

    // Injected on every page load: a floating "download current" button plus
    // per-video-link buttons. Buttons pass the page/permalink URL to yt-dlp,
    // which resolves and downloads it — no CDN-URL scraping needed.
    private static final String INJECT =
        "(function(){"
        + "if(window.__mgInjected)return;window.__mgInjected=true;"
        + "function dl(u,t){try{MGNative.download(u,t||document.title);}catch(e){}}"
        + "var b=document.createElement('div');"
        + "b.textContent='\\u2B07 \\u0646\\u0632\\u0651\\u0644 \\u062F\\u0647';"
        + "b.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:20px;z-index:2147483647;background:#0a7d74;color:#fff;padding:13px 22px;border-radius:999px;font:700 15px sans-serif;direction:rtl;box-shadow:0 10px 28px -10px rgba(10,125,116,.7);';"
        + "b.onclick=function(){dl(location.href,document.title);};"
        + "document.body.appendChild(b);"
        + "function add(){var as=document.querySelectorAll('a[href]');for(var i=0;i<as.length;i++){var a=as[i];if(a.__mg)continue;var h=a.href||'';if(/\\/video\\/|\\/reel\\/|\\/reels\\/|\\/p\\/|\\/pin\\/|watch\\?v=|\\/watch\\//.test(h)){a.__mg=1;var x=document.createElement('button');x.textContent='\\u2B07';x.style.cssText='position:absolute;top:6px;right:6px;z-index:2147483647;background:#0a7d74;color:#fff;border:none;border-radius:50%;width:34px;height:34px;font-size:15px;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer;';(function(href,lbl){x.onclick=function(e){e.preventDefault();e.stopPropagation();dl(href,lbl);return false;};})(h,a.textContent);try{a.style.position='relative';a.appendChild(x);}catch(e){}}}}"
        + "add();setInterval(add,1500);"
        + "})();";
}
