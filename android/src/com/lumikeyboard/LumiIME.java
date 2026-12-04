package com.lumikeyboard;

import android.inputmethodservice.InputMethodService;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;

// O teclado é o mesmo index.html do preview (modo ?ime=1); aqui ele ganha o campo de texto de verdade.
// O JS mantém o texto antes do cursor e manda só a diferença: apagar N caracteres e escrever o resto.
public class LumiIME extends InputMethodService {
    private static final int KB_DP = 252; // barra de sugestões (40) + 4 fileiras (4 × 51) + margem (8)
    private WebView web;
    private FrameLayout box;
    private boolean loaded;
    private String pending; // JS pedido antes da página carregar
    private int expected = -1; // onde o cursor deve estar depois das nossas edições; diferente disso = mudou por fora
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override public View onCreateInputView() {
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(0xFF171717);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true); // idiomas, cor e palavras aprendidas (o mesmo da tela de configuração)
            web.setFocusable(false); // o foco fica no campo do app, não no teclado
            web.setFocusableInTouchMode(false);
            web.setVerticalScrollBarEnabled(false);
            web.setHorizontalScrollBarEnabled(false);
            web.setOverScrollMode(View.OVER_SCROLL_NEVER);
            web.setHapticFeedbackEnabled(false);
            web.setOnLongClickListener(new View.OnLongClickListener() { // sem lambda: android.jar não tem LambdaMetafactory
                public boolean onLongClick(View v) { return true; } // segurar = acentos (no JS)
            });
            web.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView v, String url) {
                    loaded = true;
                    if (pending != null) { js(pending); pending = null; }
                }
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            });
            web.addJavascriptInterface(new Bridge(), "Kb");
            web.loadUrl("file:///android_asset/index.html?ime=1");
            box = new FrameLayout(this);
        }
        if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        if (box.getParent() != null) ((ViewGroup) box.getParent()).removeView(box);
        int h = Math.round(KB_DP * getResources().getDisplayMetrics().density);
        box.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, h));
        return box;
    }

    // novo campo: manda o texto que já está antes do cursor e o tipo do campo (senha, número, e-mail...)
    @Override public void onStartInputView(EditorInfo info, boolean restarting) {
        super.onStartInputView(info, restarting);
        expected = info.initialSelStart;
        int cls = info.inputType & InputType.TYPE_MASK_CLASS, var = info.inputType & InputType.TYPE_MASK_VARIATION;
        String mode = cls == InputType.TYPE_CLASS_NUMBER || cls == InputType.TYPE_CLASS_PHONE || cls == InputType.TYPE_CLASS_DATETIME ? "num"
            : cls == InputType.TYPE_CLASS_TEXT && (var == InputType.TYPE_TEXT_VARIATION_PASSWORD || var == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                || var == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) ? "pass"
            : cls == InputType.TYPE_CLASS_TEXT && (var == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS || var == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS) ? "email"
            : cls == InputType.TYPE_CLASS_TEXT && var == InputType.TYPE_TEXT_VARIATION_URI ? "url" : "text";
        js("window.start && start(" + JSONObject.quote(before()) + "," + JSONObject.quote(mode) + ")");
    }

    // cursor mudou sem ser por nós (toque no texto, app limpou o campo depois de enviar): o JS relê o texto
    @Override public void onUpdateSelection(int oldSelStart, int oldSelEnd, int newSelStart, int newSelEnd, int candStart, int candEnd) {
        super.onUpdateSelection(oldSelStart, oldSelEnd, newSelStart, newSelEnd, candStart, candEnd);
        if (newSelStart == expected) return;
        expected = newSelStart;
        js("window.reset && reset(" + JSONObject.quote(before()) + ")");
    }

    private String before() {
        InputConnection ic = getCurrentInputConnection();
        CharSequence t = ic == null ? null : ic.getTextBeforeCursor(200, 0);
        return t == null ? "" : t.toString();
    }

    private void js(String code) {
        if (web == null) return;
        if (!loaded) { pending = pending == null ? code : pending + ";" + code; return; }
        web.evaluateJavascript(code, null);
    }

    class Bridge {
        // apaga `del` caracteres antes do cursor e escreve `ins` (uma edição só, pro app não piscar)
        @JavascriptInterface public void edit(final int del, final String ins) {
            main.post(new Runnable() { public void run() {
                InputConnection ic = getCurrentInputConnection();
                if (ic == null) return;
                ic.beginBatchEdit();
                if (del > 0) ic.deleteSurroundingText(del, 0);
                if (!ins.isEmpty()) ic.commitText(ins, 1);
                ic.endBatchEdit();
                if (expected >= 0) expected = expected - del + ins.length();
            } });
        }
        // ⏎ num campo de uma linha com ação (enviar, buscar, ir): faz a ação em vez de pular linha
        @JavascriptInterface public boolean enterIsAction() {
            EditorInfo ei = getCurrentInputEditorInfo();
            if (ei == null || (ei.imeOptions & EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0) return false;
            int a = ei.imeOptions & EditorInfo.IME_MASK_ACTION;
            return a != EditorInfo.IME_ACTION_NONE && a != EditorInfo.IME_ACTION_UNSPECIFIED;
        }
        @JavascriptInterface public void action() {
            main.post(new Runnable() { public void run() {
                InputConnection ic = getCurrentInputConnection(); EditorInfo ei = getCurrentInputEditorInfo();
                if (ic != null && ei != null) ic.performEditorAction(ei.imeOptions & EditorInfo.IME_MASK_ACTION);
            } });
        }
        // vibração curta em cada tecla, menos no modo silencioso
        @JavascriptInterface public void haptic() {
            AudioManager am = getSystemService(AudioManager.class);
            if (am == null || am.getRingerMode() == AudioManager.RINGER_MODE_SILENT) return;
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null && v.hasVibrator()) v.vibrate(android.os.Build.VERSION.SDK_INT >= 29
                ? VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK) : VibrationEffect.createOneShot(10, VibrationEffect.DEFAULT_AMPLITUDE));
        }
    }
}
