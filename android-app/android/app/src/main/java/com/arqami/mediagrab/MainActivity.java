package com.arqami.mediagrab;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final Pattern URL = Pattern.compile("https?://[^\s]+");

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DownloaderPlugin.class);
        super.onCreate(savedInstanceState);
        handleShare(getIntent(), 1500);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleShare(intent, 0);
    }

    // Share ⇒ MediaGrab: pull the first link out of the shared text and hand it
    // to the page (window.mgShare is defined in platformBridge.js).
    private void handleShare(Intent intent, long delayMs) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null) return;
        Matcher m = URL.matcher(text);
        final String shared = m.find() ? m.group() : text.trim();
        intent.setAction(Intent.ACTION_MAIN); // handle once
        final String js = "window.__mgShared=" + org.json.JSONObject.quote(shared)
            + ";if(window.mgShare)window.mgShare(window.__mgShared);";
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().evaluateJavascript(js, null);
        }, delayMs);
    }
}
