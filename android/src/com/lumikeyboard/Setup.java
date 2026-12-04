package com.lumikeyboard;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.provider.Settings;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

// Tela do app: os dois passos pra ativar o teclado e, embaixo, o preview pra testar e escolher idiomas, cor e corretor.
public class Setup extends Activity {
    private WebView web;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
        });
        web.addJavascriptInterface(new Bridge(), "KbSetup");
        web.loadUrl("file:///android_asset/index.html");
        setContentView(web);
    }

    // voltou das configurações do Android ou o seletor de teclado fechou: atualiza os passos
    @Override protected void onResume() { super.onResume(); refresh(); }
    @Override public void onWindowFocusChanged(boolean focus) { super.onWindowFocusChanged(focus); if (focus) refresh(); }
    private void refresh() { if (web != null) web.evaluateJavascript("window.refreshSetup && refreshSetup()", null); }

    class Bridge {
        // "off": ainda não ativado · "enabled": ativado mas não é o atual · "current": é o teclado em uso
        @JavascriptInterface public String state() {
            String cur = Settings.Secure.getString(getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD);
            if (cur != null && cur.startsWith(getPackageName() + "/")) return "current";
            InputMethodManager imm = getSystemService(InputMethodManager.class);
            for (InputMethodInfo i : imm.getEnabledInputMethodList()) if (i.getPackageName().equals(getPackageName())) return "enabled";
            return "off";
        }
        @JavascriptInterface public void enable() {
            try { startActivity(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS)); } catch (Exception ignored) { }
        }
        @JavascriptInterface public void pick() {
            runOnUiThread(new Runnable() { public void run() { getSystemService(InputMethodManager.class).showInputMethodPicker(); } });
        }
    }
}
