package app.ankhwiz;

// The dictionary connection on Android: a small web server on the phone only
// (127.0.0.1) that speaks AnkiConnect's protocol, so a dictionary in the
// browser (Yomitan in Firefox or Edge) can add cards while Ankhwiz is open.
// Requests are handed to the interface, which answers them
// (src/lib/ankiconnect.ts). Same rules as the desktop server: extensions and
// apps on the phone may use it, web pages only once the learner allowed them.

import android.util.Base64;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import org.json.JSONArray;
import org.json.JSONObject;

final class AnkiConnectServer {
    interface Hand {
        /** Give one request to the interface. */
        void forward(long id, String origin, String body);
    }

    private final Hand hand;
    private ServerSocket socket;
    private volatile boolean running;
    private final AtomicLong next = new AtomicLong(1);
    private final Map<Long, BlockingQueue<String>> waiting = new ConcurrentHashMap<Long, BlockingQueue<String>>();
    private volatile List<String> allowed = new ArrayList<String>();

    AnkiConnectServer(Hand hand) {
        this.hand = hand;
    }

    synchronized String start(int port, List<String> allow) {
        stop();
        allowed = allow;
        try {
            socket = new ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"));
        } catch (Exception e) {
            return "error:" + e.getMessage();
        }
        running = true;
        final ServerSocket s = socket;
        new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket c = s.accept();
                        new Thread(new Runnable() {
                            @Override
                            public void run() {
                                serve(c);
                            }
                        }).start();
                    } catch (Exception e) {
                        if (!running) break;
                    }
                }
            }
        }).start();
        return "127.0.0.1:" + port;
    }

    synchronized void stop() {
        running = false;
        if (socket != null) {
            try {
                socket.close();
            } catch (Exception ignored) {
            }
            socket = null;
        }
    }

    void allow(List<String> allow) {
        allowed = allow;
    }

    void reply(long id, String body) {
        BlockingQueue<String> q = waiting.get(id);
        if (q != null) q.offer(body);
    }

    private boolean originOk(String origin) {
        return origin.isEmpty() || origin.equals("null") || origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://") || allowed.contains(origin);
    }

    private static String readLine(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') b.write(c);
        }
        return b.toString("UTF-8");
    }

    private void serve(Socket c) {
        try {
            c.setSoTimeout(130000);
            InputStream in = new BufferedInputStream(c.getInputStream());
            String first = readLine(in);
            String method = first.split(" ")[0];
            String origin = "";
            int length = 0;
            String line;
            while (!(line = readLine(in)).isEmpty()) {
                int colon = line.indexOf(':');
                if (colon < 0) continue;
                String key = line.substring(0, colon).trim().toLowerCase();
                String value = line.substring(colon + 1).trim();
                if (key.equals("origin")) origin = value;
                else if (key.equals("content-length")) length = Math.min(Integer.parseInt(value), 64 * 1024 * 1024);
            }
            OutputStream out = c.getOutputStream();
            if (method.equals("OPTIONS")) {
                send(out, 200, "", origin);
                return;
            }
            byte[] body = new byte[length];
            int read = 0;
            while (read < length) {
                int n = in.read(body, read, length - read);
                if (n < 0) break;
                read += n;
            }
            String text = new String(body, 0, read, "UTF-8");
            if (text.trim().isEmpty()) {
                send(out, 200, "\"AnkiConnect v.6 (Ankhwiz)\"", origin);
                return;
            }
            JSONObject req = new JSONObject(text);
            String action = req.optString("action", "");
            if (!originOk(origin) && !action.equals("requestPermission")) {
                send(out, 403, new JSONObject().put("result", JSONObject.NULL).put("error", "This site has not been allowed in Ankhwiz. Ask for permission first (requestPermission).").toString(), origin);
                return;
            }
            fetchMedia(req);
            long id = next.getAndIncrement();
            BlockingQueue<String> q = new ArrayBlockingQueue<String>(1);
            waiting.put(id, q);
            hand.forward(id, origin, req.toString());
            String answer = q.poll(120, TimeUnit.SECONDS);
            waiting.remove(id);
            if (answer == null) answer = "{\"result\":null,\"error\":\"Ankhwiz did not answer in time.\"}";
            send(out, 200, answer, origin);
        } catch (Exception e) {
            // A broken request: nothing to answer.
        } finally {
            try {
                c.close();
            } catch (Exception ignored) {
            }
        }
    }

    private void send(OutputStream out, int status, String body, String origin) throws Exception {
        byte[] bytes = body.getBytes("UTF-8");
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(status).append(status == 200 ? " OK" : " Forbidden").append("\r\n");
        h.append("Content-Type: application/json\r\n");
        h.append("Content-Length: ").append(bytes.length).append("\r\n");
        if (!origin.isEmpty()) {
            h.append("Access-Control-Allow-Origin: ").append(origin).append("\r\n");
            h.append("Access-Control-Allow-Headers: *\r\nAccess-Control-Allow-Methods: POST, GET, OPTIONS\r\nAccess-Control-Allow-Private-Network: true\r\n");
        }
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes("UTF-8"));
        out.write(bytes);
        out.flush();
    }

    /** Media given by address is downloaded here and handed on as data. */
    private static void fetchMedia(Object v) {
        try {
            if (v instanceof JSONObject) {
                JSONObject o = (JSONObject) v;
                if (o.has("url") && o.has("filename") && !o.has("data")) {
                    String data = download(o.optString("url"));
                    if (data != null) o.put("data", data);
                }
                Iterator<String> keys = o.keys();
                while (keys.hasNext()) fetchMedia(o.get(keys.next()));
            } else if (v instanceof JSONArray) {
                JSONArray a = (JSONArray) v;
                for (int i = 0; i < a.length(); i++) fetchMedia(a.get(i));
            }
        } catch (Exception ignored) {
        }
    }

    private static String download(String address) {
        if (!(address.startsWith("https://") || address.startsWith("http://"))) return null;
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(address).openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(30000);
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0 && b.size() < 16 * 1024 * 1024) b.write(buf, 0, n);
            in.close();
            return Base64.encodeToString(b.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }
}
