// The Android shell. It shows the shared interface in the system web view
// and provides the platform services the interface cannot do for itself:
// sending web requests to AI services, keeping keys in the Android
// Keystore, saving files and choosing files. Learning rules never live
// here; they are in the Ankhwiz core, which runs inside the interface.
//
// This is an interim shell built with plain Android tools. The plan's Tauri
// shell replaces it once the Android SDK and NDK are available to the build.

package app.ankhwiz;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.content.pm.PackageManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.KeyStore;
import java.util.Iterator;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class MainActivity extends Activity {
    /** The interface is served from this address inside the app; nothing is fetched from the network for it. */
    private static final String HOST = "app.ankhwiz.local";
    private static final String START = "https://" + HOST + "/index.html";
    private static final String KEY_ALIAS = "ankhwiz-secrets";
    private static final int PICK_FILE = 1;
    private static final int SAVE_FILE = 2;

    private WebView web;
    /** The dictionary connection, when the learner turned it on. */
    private AnkiConnectServer ankiConnect;
    /** The phone's own text-to-speech, for reading cards aloud. */
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private ValueCallback<Uri[]> pendingPick;
    /** A page's request for the microphone, waiting for the learner's answer to Android's own question. */
    private PermissionRequest pendingMic;
    private static final int MIC = 4;
    private byte[] pendingSave;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equals(uri.getHost()) && "/index.html".equals(uri.getPath())) {
                    try {
                        return new WebResourceResponse("text/html", "utf-8", getAssets().open("index.html"));
                    } catch (Exception e) {
                        // Falls through to the empty reply below.
                    }
                }
                // The interface needs nothing else; any other request from the page is refused.
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                // The page never navigates away from the interface; an https
                // link (a new release, say) opens in the phone's browser.
                if (HOST.equals(Uri.parse(url).getHost())) return false;
                openInBrowser(url);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // The microphone, for recording your own voice: only audio, and only after Android's own question.
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                boolean audio = false;
                for (String r : request.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true;
                if (!audio) {
                    request.deny();
                    return;
                }
                final String[] grant = new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE };
                if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(grant);
                } else {
                    if (pendingMic != null) pendingMic.deny();
                    pendingMic = request;
                    requestPermissions(new String[] { android.Manifest.permission.RECORD_AUDIO }, MIC);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingPick != null) pendingPick.onReceiveValue(null);
                pendingPick = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                // Anki packages have no registered type, so every file is offered.
                intent.setType("*/*");
                try {
                    startActivityForResult(intent, PICK_FILE);
                } catch (Exception e) {
                    pendingPick = null;
                    return false;
                }
                return true;
            }
        });

        startSpeech(getSharedPreferences("speech", MODE_PRIVATE).getString("engine", ""));

        web.addJavascriptInterface(new Bridge(), "AnkhwizAndroid");
        if (state == null) web.loadUrl(START);
        else web.restoreState(state);
        takeShare(getIntent());
    }

    /** Something shared to Ankhwiz from another app, waiting for the interface to take it. */
    private volatile String pendingShare = "";

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (takeShare(intent)) web.evaluateJavascript("window.dispatchEvent(new Event('ankhwiz-share'))", null);
    }

    /**
     * Keeps a shared web address, text or file (a PDF, a Word document, text)
     * for the interface, which offers to add it to a deck. Files are read here,
     * up to 25 MB, and handed over as base64.
     */
    private boolean takeShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        try {
            JSONObject out = new JSONObject();
            Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream != null) {
                String name = "shared";
                android.database.Cursor c = getContentResolver().query(stream, new String[] { android.provider.OpenableColumns.DISPLAY_NAME }, null, null, null);
                if (c != null) {
                    if (c.moveToFirst()) name = c.getString(0);
                    c.close();
                }
                InputStream in = getContentResolver().openInputStream(stream);
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[65536];
                int n;
                while (in != null && (n = in.read(chunk)) > 0) {
                    buf.write(chunk, 0, n);
                    if (buf.size() > 25 * 1024 * 1024) throw new Exception("too big");
                }
                if (in != null) in.close();
                out.put("kind", "file");
                out.put("name", name);
                out.put("type", intent.getType() == null ? "" : intent.getType());
                out.put("base64", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
            } else {
                String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (text == null || text.trim().isEmpty()) return false;
                out.put("kind", "text");
                out.put("text", text);
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                out.put("subject", subject == null ? "" : subject);
            }
            pendingShare = out.toString();
            return true;
        } catch (Exception e) {
            pendingShare = "{\"kind\":\"error\"}";
            return true;
        }
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        if (recognizer != null) recognizer.destroy();
        if (ankiConnect != null) ankiConnect.stop();
        KeepAliveService.set(this, "");
        super.onDestroy();
    }

    /** Starts the text-to-speech engine: the one chosen in Ankhwiz, or the phone's default. */
    private void startSpeech(String engine) {
        ttsReady = false;
        if (tts != null) tts.shutdown();
        TextToSpeech.OnInitListener ready = new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                ttsReady = status == TextToSpeech.SUCCESS;
                if (ttsReady) tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String id) {
                    }

                    @Override
                    public void onDone(String id) {
                        js("window.__ankhwizSpoken && window.__ankhwizSpoken(" + JSONObject.quote(id) + ")");
                    }

                    @Override
                    @SuppressWarnings("deprecation")
                    public void onError(String id) {
                        onDone(id);
                    }
                });
            }
        };
        tts = engine == null || engine.isEmpty() ? new TextToSpeech(this, ready) : new TextToSpeech(this, ready, engine);
    }

    /** Run a line of script in the interface, from any thread. */
    private void js(final String script) {
        web.post(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(script, null);
            }
        });
    }

    /** The phone's speech recognition, while the learner speaks. */
    private SpeechRecognizer recognizer;

    private void heard(String id, String kind, String what) {
        js("window.__ankhwizHeard && window.__ankhwizHeard(" + JSONObject.quote(id) + "," + JSONObject.quote(kind) + "," + JSONObject.quote(what) + ")");
    }

    private static String listJson(Bundle results) {
        org.json.JSONArray a = new org.json.JSONArray();
        java.util.ArrayList<String> list = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list != null) for (String s : list) a.put(s);
        return a.toString();
    }

    private void startListening(final String id, String lang) {
        if (recognizer != null) recognizer.destroy();
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override
            public void onReadyForSpeech(Bundle params) {
            }

            @Override
            public void onBeginningOfSpeech() {
            }

            @Override
            public void onRmsChanged(float db) {
            }

            @Override
            public void onBufferReceived(byte[] buffer) {
            }

            @Override
            public void onEndOfSpeech() {
            }

            @Override
            public void onError(int error) {
                heard(id, "error", error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "nothing" : "failed");
            }

            @Override
            public void onResults(Bundle results) {
                heard(id, "done", listJson(results));
            }

            @Override
            public void onPartialResults(Bundle partial) {
                heard(id, "part", listJson(partial));
            }

            @Override
            public void onEvent(int type, Bundle params) {
            }
        });
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeOf(lang).toLanguageTag());
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            heard(id, "error", "failed");
        }
    }

    private void openInBrowser(String url) {
        if (url == null || !url.startsWith("https://")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception e) {
            // No browser installed: nothing to open it with.
        }
    }

    private Locale localeOf(String lang) {
        return lang == null || lang.isEmpty() ? Locale.getDefault() : Locale.forLanguageTag(lang.replace('_', '-'));
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // The interface steps back one screen; from the library, the app closes.
        web.evaluateJavascript("window.__ankhwizBack ? window.__ankhwizBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == MIC && pendingMic != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) pendingMic.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            else pendingMic.deny();
            pendingMic = null;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE) {
            Uri[] picked = result == RESULT_OK && data != null && data.getData() != null ? new Uri[] { data.getData() } : null;
            if (pendingPick != null) pendingPick.onReceiveValue(picked);
            pendingPick = null;
        } else if (request == SAVE_FILE) {
            byte[] bytes = pendingSave;
            pendingSave = null;
            if (result == RESULT_OK && data != null && data.getData() != null && bytes != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    out.write(bytes);
                } catch (Exception e) {
                    // The learner sees no file where they chose; nothing else to do here.
                }
            }
        }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int n;
        while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
        in.close();
        return out.toString("UTF-8");
    }

    private SecretKey secretKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY_ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey(KEY_ALIAS, null);
    }

    private SharedPreferences secrets() {
        return getSharedPreferences("secrets", MODE_PRIVATE);
    }

    /** What the interface can ask of this shell. Mirrors src/lib/platform.ts. */
    private java.util.List<String> listOf(String json) {
        java.util.List<String> out = new java.util.ArrayList<>();
        try {
            org.json.JSONArray a = new org.json.JSONArray(json);
            for (int i = 0; i < a.length(); i++) out.add(a.getString(i));
        } catch (Exception ignored) {
        }
        return out;
    }

    private class Bridge {
        /** Start the dictionary connection on 127.0.0.1:port. Returns where, or "error:…". */
        @JavascriptInterface
        public String ankiConnectStart(int port, String allowedJson) {
            if (ankiConnect == null) {
                ankiConnect = new AnkiConnectServer(new AnkiConnectServer.Hand() {
                    @Override
                    public void forward(final long id, final String origin, final String body) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                web.evaluateJavascript("window.__ankiconnect && window.__ankiconnect(" + id + "," + org.json.JSONObject.quote(origin) + "," + org.json.JSONObject.quote(body) + ")", null);
                            }
                        });
                    }
                });
            }
            return ankiConnect.start(port, listOf(allowedJson));
        }

        @JavascriptInterface
        public void ankiConnectStop() {
            if (ankiConnect != null) ankiConnect.stop();
        }

        @JavascriptInterface
        public void ankiConnectAllow(String allowedJson) {
            if (ankiConnect != null) ankiConnect.allow(listOf(allowedJson));
        }

        @JavascriptInterface
        public void ankiConnectReply(long id, String body) {
            if (ankiConnect != null) ankiConnect.reply(id, body);
        }

        /** The item shared to Ankhwiz, once: JSON, or empty when there is none. */
        @JavascriptInterface
        public String takeShared() {
            String s = pendingShare;
            pendingShare = "";
            return s;
        }

        /**
         * Sends a web request on a background thread and answers through
         * window.__ankhwizHttp. With "stream" set, each line of a good reply is
         * handed over as it arrives (window.__ankhwizHttpPart), so the first
         * words show at once. The connection is left open for the next request.
         */
        @JavascriptInterface
        public void http(final String id, final String requestJson) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    int status = 0;
                    String body = "";
                    try {
                        JSONObject request = new JSONObject(requestJson);
                        String method = request.optString("method", "GET");
                        HttpURLConnection connection = (HttpURLConnection) new URL(request.getString("url")).openConnection();
                        connection.setRequestMethod(method);
                        connection.setConnectTimeout(15000);
                        connection.setReadTimeout(180000);
                        JSONObject headers = request.optJSONObject("headers");
                        if (headers != null) {
                            for (Iterator<String> it = headers.keys(); it.hasNext();) {
                                String name = it.next();
                                connection.setRequestProperty(name, headers.getString(name));
                            }
                        }
                        String payload = request.optString("body", "");
                        if (!"GET".equals(method) && payload.length() > 0) {
                            connection.setDoOutput(true);
                            OutputStream out = connection.getOutputStream();
                            out.write(payload.getBytes("UTF-8"));
                            out.close();
                        }
                        status = connection.getResponseCode();
                        if (request.optBoolean("stream") && status < 400) {
                            BufferedReader lines = new BufferedReader(new InputStreamReader(connection.getInputStream(), "UTF-8"), 1024);
                            StringBuilder all = new StringBuilder();
                            String line;
                            while ((line = lines.readLine()) != null) {
                                if (line.isEmpty()) continue;
                                all.append(line).append('\n');
                                js("window.__ankhwizHttpPart && window.__ankhwizHttpPart(" + JSONObject.quote(id) + "," + JSONObject.quote(line) + ")");
                            }
                            // Read to the end and closed, not disconnected: that keeps the connection for next time.
                            lines.close();
                            body = all.toString();
                        } else {
                            body = read(status >= 400 ? connection.getErrorStream() : connection.getInputStream());
                        }
                    } catch (Exception e) {
                        status = 0;
                        body = "";
                    }
                    js("window.__ankhwizHttp(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(body) + ")");
                }
            }).start();
        }

        /** Keep running while the window is away, with this sentence in the notification; empty to stop. */
        @JavascriptInterface
        public void keepAlive(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    KeepAliveService.set(MainActivity.this, text);
                }
            });
        }

        /** Whether this phone can turn speech into text. */
        @JavascriptInterface
        public boolean canListen() {
            return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
        }

        /**
         * Listen once in a language and write down what is heard. Answers
         * through window.__ankhwizHeard(id, "part" | "done" | "error", JSON list or reason).
         */
        @JavascriptInterface
        public void listen(final String id, final String lang) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[] { android.Manifest.permission.RECORD_AUDIO }, 5);
                        heard(id, "error", "permission");
                        return;
                    }
                    startListening(id, lang);
                }
            });
        }

        @JavascriptInterface
        public void stopListening() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (recognizer != null) recognizer.stopListening();
                }
            });
        }

        /** Reads text at a speed (1 is normal) and says when it has finished: window.__ankhwizSpoken(id). */
        @JavascriptInterface
        public String speakAt(String id, String text, String lang, double rate) {
            if (!ttsReady) return "not-ready";
            Locale locale = localeOf(lang);
            if (tts.isLanguageAvailable(locale) < TextToSpeech.LANG_AVAILABLE) return "no-voice";
            tts.setLanguage(locale);
            tts.setSpeechRate((float) rate);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
            tts.setSpeechRate(1f);
            return "ok";
        }

        /** Secrets are encrypted with a key held by the Android Keystore, then kept in app-private storage. */
        @JavascriptInterface
        public void setSecret(String name, String value) throws Exception {
            if (value == null || value.length() == 0) {
                secrets().edit().remove(name).apply();
                return;
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, secretKey());
            String stored = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":"
                    + Base64.encodeToString(cipher.doFinal(value.getBytes("UTF-8")), Base64.NO_WRAP);
            secrets().edit().putString(name, stored).apply();
        }

        @JavascriptInterface
        public String getSecret(String name) {
            try {
                String stored = secrets().getString(name, null);
                if (stored == null) return "";
                String[] parts = stored.split(":");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        /** The daily reminder: on or off, the time, the days of the week (0 = Sunday) and what it says. */
        @JavascriptInterface
        public void setReminder(boolean on, int hour, int minute, String days, String text) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit()
                    .putBoolean("on", on).putInt("hour", hour).putInt("minute", minute)
                    .putString("days", days).putString("text", text).apply();
            ReminderReceiver.schedule(MainActivity.this);
        }

        /** Something was studied today (a local day number): no reminder today. */
        @JavascriptInterface
        public void markStudied(long day) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit().putLong("studied", day).apply();
        }

        /** Ask to show notifications (Android 13 and later ask the learner). Returns granted, asked or off. */
        @JavascriptInterface
        public String askNotifications() {
            if (Build.VERSION.SDK_INT < 33) return "granted";
            String permission = "android.permission.POST_NOTIFICATIONS";
            if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return "granted";
            requestPermissions(new String[] { permission }, 3);
            return "asked";
        }

        /** Opens the system's "save as" screen; the file is written where the learner chooses. */
        @JavascriptInterface
        public String saveFile(final String name, final String text) throws Exception {
            return save(name, text.getBytes("UTF-8"), "application/json");
        }

        /** The same for binary files (exported decks), sent as base64. */
        @JavascriptInterface
        public String saveBase64(final String name, final String base64) {
            return save(name, Base64.decode(base64, Base64.DEFAULT), "application/octet-stream");
        }

        /** Opens an https page in the phone's browser. */
        @JavascriptInterface
        public void openLink(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openInBrowser(url);
                }
            });
        }

        /** Reads text aloud: "ok", "no-voice" when the language has no voice installed, or "not-ready". */
        @JavascriptInterface
        public String speak(String text, String lang) {
            if (!ttsReady) return "not-ready";
            Locale locale = localeOf(lang);
            if (tts.isLanguageAvailable(locale) < TextToSpeech.LANG_AVAILABLE) return "no-voice";
            tts.setLanguage(locale);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ankhwiz");
            return "ok";
        }

        /**
         * Reads pieces one after another, each in its own language: JSON
         * [{"text": ..., "lang": ...}]. Each utterance keeps the language set
         * when it was queued, so the voices take turns without overlapping.
         */
        @JavascriptInterface
        public String speakPieces(String json) {
            if (!ttsReady) return "not-ready";
            try {
                org.json.JSONArray list = new org.json.JSONArray(json);
                int queued = 0;
                for (int i = 0; i < list.length(); i++) {
                    org.json.JSONObject p = list.getJSONObject(i);
                    String text = p.optString("text", "");
                    if (text.trim().isEmpty()) continue;
                    Locale locale = localeOf(p.optString("lang", ""));
                    if (tts.isLanguageAvailable(locale) < TextToSpeech.LANG_AVAILABLE) continue;
                    tts.setLanguage(locale);
                    tts.speak(text, queued == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "ankhwiz-" + i);
                    queued++;
                }
                return queued > 0 ? "ok" : "no-voice";
            } catch (org.json.JSONException e) {
                return "error";
            }
        }

        /** The speech engines on this phone, as JSON [{"name": package, "label": shown name}], and the one in use. */
        @JavascriptInterface
        public String speechEngines() {
            try {
                org.json.JSONObject out = new org.json.JSONObject();
                org.json.JSONArray list = new org.json.JSONArray();
                if (tts != null) {
                    for (TextToSpeech.EngineInfo e : tts.getEngines()) {
                        org.json.JSONObject o = new org.json.JSONObject();
                        o.put("name", e.name);
                        o.put("label", e.label);
                        list.put(o);
                    }
                    out.put("current", tts.getDefaultEngine());
                }
                out.put("chosen", getSharedPreferences("speech", MODE_PRIVATE).getString("engine", ""));
                out.put("engines", list);
                return out.toString();
            } catch (org.json.JSONException e) {
                return "{}";
            }
        }

        /** Use another speech engine ("" for the phone's default); it starts again in the background. */
        @JavascriptInterface
        public void setSpeechEngine(final String name) {
            getSharedPreferences("speech", MODE_PRIVATE).edit().putString("engine", name == null ? "" : name).apply();
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startSpeech(name);
                }
            });
        }

        /** Opens the phone's text-to-speech settings, where voices are added. */
        @JavascriptInterface
        public void openSpeechSettings() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception e) {
                        try {
                            startActivity(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        } catch (Exception ignored) {
                            // Nothing on this phone can show them.
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void stopSpeaking() {
            if (ttsReady) tts.stop();
        }

        /** "yes" or "no" for a language's voice, or "not-ready". */
        @JavascriptInterface
        public String voiceFor(String lang) {
            if (!ttsReady) return "not-ready";
            return tts.isLanguageAvailable(localeOf(lang)) >= TextToSpeech.LANG_AVAILABLE ? "yes" : "no";
        }

        private String save(final String name, final byte[] bytes, final String type) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingSave = bytes;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(type);
                    intent.putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(intent, SAVE_FILE);
                    } catch (Exception e) {
                        pendingSave = null;
                    }
                }
            });
            return "Choose where to save the file.";
        }
    }
}
