package app.pocketgod;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/*
 * The apps PocketGod houses (0.0.30), as on an iPhone (ios/app.c, "The apps PocketGod houses"): web apps, each a folder
 * in PocketGod's Apps (docs/apps.md), each run in a web view of its own at an address of its own,
 * https://<id>.app.pocketgod.invalid/..., served from its folder alone (shouldInterceptRequest: nothing of it leaves
 * the phone), so it never sees PocketGod's page, its key, its chats or another app. What it says to PocketGod comes
 * through its own interface, PocketGodApp.post (window.pocketgod, the page's src/app-bridge.js, put at the top of each
 * page of it as it is served), and goes to the page as pgApp(id, said); the page answers in it with eval. The page
 * asks {apps: {op, ...}}, as the iPhone's app takes it:
 *
 *   load {id, entry, script}, show {id, rect}, hide {}, unload {id}, reload {id}, eval {id, js},
 *   dialog {dialog, yes, text}, reset {}
 *
 * and is told pgAppEvent({id, kind, ...}): missing {path, main}, failed {text}, gone, dialog {dialog, type, text,
 * value}. A picture of one is the files op applook {app, path} (look, below).
 *
 * Its views sit in the page's own frame, behind the page (Z 0: still running) or, shown, in front of it (Z 2) at the
 * page's rect, in the page's pixels (the phone's dp).
 */
final class Apps {
  static final String HOST = ".app.pocketgod.invalid";
  static final int MOST = 12;
  static final Charset UTF8 = Charset.forName("UTF-8");

  final PocketGod app;
  final FrameLayout root;
  final Map<String, WebView> views = new HashMap<String, WebView>();
  final Map<String, String> scripts = new HashMap<String, String>();
  final Map<Long, JsResult> dialogs = new HashMap<Long, JsResult>();
  final Map<Long, WebView> dialogViews = new HashMap<Long, WebView>();
  long dialogCount;

  Apps(PocketGod app, FrameLayout root) {
    this.app = app;
    this.root = root;
  }

  static boolean idOk(String id) {
    return id != null && id.matches("[a-z0-9][a-z0-9-]{0,39}");
  }

  /* One of the page's requests (on the screen's thread). */
  void ask(JSONObject a) {
    String op = a.optString("op", ""), id = a.optString("id", "");
    if ("load".equals(op)) load(id, a.optString("entry", "index.html"), a.optString("script", ""));
    else if ("show".equals(op)) show(id, a.optJSONObject("rect"));
    else if ("hide".equals(op)) hide();
    else if ("unload".equals(op)) letGo(id);
    else if ("reload".equals(op)) {
      WebView v = views.get(id);
      if (v != null) v.reload();
    } else if ("eval".equals(op)) {
      WebView v = views.get(id);
      if (v != null) v.evaluateJavascript(a.optString("js", ""), null);
    } else if ("dialog".equals(op)) {
      long n = a.optLong("dialog", -1);
      JsResult r = dialogs.remove(n);
      dialogViews.remove(n);
      if (r == null) return;
      boolean yes = a.optBoolean("yes", false);
      if (r instanceof JsPromptResult && yes) ((JsPromptResult) r).confirm(a.optString("text", ""));
      else if (yes) r.confirm();
      else r.cancel();
    } else if ("reset".equals(op)) {
      for (String k : new ArrayList<String>(views.keySet())) letGo(k);
    }
  }

  /* To the page: pgAppEvent(event). */
  void event(String id, String kind, String key, Object value, String key2, Object value2) {
    JSONObject e = new JSONObject();
    try {
      e.put("id", id);
      e.put("kind", kind);
      if (key != null) e.put(key, value);
      if (key2 != null) e.put(key2, value2);
    } catch (Exception x) {
      return;
    }
    app.run("window.pgAppEvent&&pgAppEvent(" + e.toString() + ")");
  }

  void load(final String id, String entry, String script) {
    if (!idOk(id)) return;
    letGo(id);
    if (views.size() >= MOST) {
      event(id, "failed", "text", "Too many apps are running at once: unload one first.", null, null);
      return;
    }
    scripts.put(id, script);
    WebView v = new WebView(app);
    WebSettings s = v.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setTextZoom(100);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMediaPlaybackRequiresUserGesture(true);
    v.setBackgroundColor(Color.BLACK);
    v.addJavascriptInterface(new Said(id), "PocketGodApp");
    v.setWebViewClient(new Client(id));
    v.setWebChromeClient(new Chrome(id));
    v.setZ(0f);
    root.addView(v, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    views.put(id, v);
    String path = entry == null || entry.isEmpty() ? "index.html" : entry.replaceAll("^/+", "");
    v.loadUrl("https://" + id + HOST + "/" + Uri.encode(path, "/"));
  }

  void show(String id, JSONObject rect) {
    WebView v = views.get(id);
    if (v == null || rect == null) return;
    float d = app.getResources().getDisplayMetrics().density;
    int w = Math.round((float) rect.optDouble("w", 0) * d), h = Math.round((float) rect.optDouble("h", 0) * d);
    if (w < 1 || h < 1) return;
    for (WebView o : views.values()) if (o != v) o.setZ(0f);
    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(w, h);
    lp.leftMargin = Math.round((float) rect.optDouble("x", 0) * d);
    lp.topMargin = Math.round((float) rect.optDouble("y", 0) * d);
    v.setLayoutParams(lp);
    v.setZ(2f);
    v.requestFocus();
  }

  void hide() {
    for (WebView o : views.values()) o.setZ(0f);
    if (app.web != null) app.web.requestFocus();
  }

  /* Its view let go: an alert of its waiting answered no. */
  void letGo(String id) {
    WebView v = views.remove(id);
    scripts.remove(id);
    if (v == null) return;
    for (Long n : new ArrayList<Long>(dialogViews.keySet())) {
      if (dialogViews.get(n) != v) continue;
      dialogViews.remove(n);
      JsResult r = dialogs.remove(n);
      if (r != null) r.cancel();
    }
    root.removeView(v);
    v.stopLoading();
    v.destroy();
  }

  String idOf(WebView v) {
    for (Map.Entry<String, WebView> e : views.entrySet()) if (e.getValue() == v) return e.getKey();
    return null;
  }

  /* applook {app, path}: a picture of a running app, as it shows (drawn into a bitmap, behind the page or not), a PNG
     at path in its folder (on the screen's thread). */
  void look(String ident, JSONObject a) {
    String id = a.optString("app", ""), path = a.optString("path", "");
    WebView v = views.get(id);
    if (v == null) { app.answer(ident, Files.refused("It isn't running: open it first.")); return; }
    if (!path.startsWith("Apps/" + id + "/")) { app.answer(ident, Files.refused("Its picture goes in its own folder.")); return; }
    int w = v.getWidth(), h = v.getHeight();
    if (w < 1 || h < 1) { app.answer(ident, Files.refused("It has no size to draw yet.")); return; }
    try {
      Files.Place p = Files.place(app, path, true);
      if (p.file == null) { app.answer(ident, Files.refused(p.why)); return; }
      Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      v.draw(new Canvas(b));
      File parent = p.file.getParentFile();
      if (parent != null) parent.mkdirs();
      FileOutputStream out = new FileOutputStream(p.file);
      b.compress(Bitmap.CompressFormat.PNG, 100, out);
      out.close();
      b.recycle();
      JSONObject o = Files.answer(true);
      o.put("path", path);
      o.put("width", w);
      o.put("height", h);
      o.put("size", p.file.length());
      app.answer(ident, o);
    } catch (Exception e) {
      app.answer(ident, Files.refused("Its picture couldn't be taken: " + e.getMessage()));
    }
  }

  /* What a file is, by its name's end, as a browser wants to be told. */
  static String kindOf(String name) {
    String n = name.toLowerCase(Locale.ROOT);
    int dot = n.lastIndexOf('.');
    String e = dot >= 0 ? n.substring(dot + 1) : "";
    String[][] kinds = {
      {"html", "text/html"}, {"htm", "text/html"}, {"js", "text/javascript"}, {"mjs", "text/javascript"}, {"css", "text/css"},
      {"json", "application/json"}, {"txt", "text/plain"}, {"md", "text/plain"}, {"csv", "text/csv"}, {"xml", "application/xml"},
      {"svg", "image/svg+xml"}, {"png", "image/png"}, {"jpg", "image/jpeg"}, {"jpeg", "image/jpeg"}, {"gif", "image/gif"},
      {"webp", "image/webp"}, {"ico", "image/x-icon"}, {"wasm", "application/wasm"}, {"mp3", "audio/mpeg"}, {"m4a", "audio/mp4"},
      {"wav", "audio/wav"}, {"ogg", "audio/ogg"}, {"mp4", "video/mp4"}, {"webm", "video/webm"}, {"woff", "font/woff"},
      {"woff2", "font/woff2"}, {"ttf", "font/ttf"}, {"otf", "font/otf"}, {"glb", "model/gltf-binary"}, {"gltf", "model/gltf+json"}};
    for (String[] k : kinds) if (k[0].equals(e)) return k[1];
    return "application/octet-stream";
  }

  /* Where in a page its script goes: just inside its <head> (or <html>), else at its very start. */
  static int tagEnd(String text, String tag) {
    String low = text.toLowerCase(Locale.ROOT);
    int from = 0;
    for (int k = 0; k < 64; k++) {
      int at = low.indexOf(tag, from);
      if (at < 0) return 0;
      int after = at + tag.length();
      char next = after < text.length() ? text.charAt(after) : 0;
      if (next == '>' || next == ' ' || next == '\n' || next == '\r' || next == '\t') {
        int close = text.indexOf('>', after);
        return close < 0 ? 0 : close + 1;
      }
      from = after;
    }
    return 0;
  }

  static byte[] readAll(File f) throws IOException {
    InputStream in = new FileInputStream(f);
    try {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
      return out.toByteArray();
    } finally {
      in.close();
    }
  }

  static WebResourceResponse respond(int status, String reason, String kind, byte[] data) {
    Map<String, String> headers = new HashMap<String, String>();
    headers.put("Cache-Control", "no-store");
    boolean text = kind.startsWith("text/") || kind.endsWith("json") || kind.endsWith("xml") || kind.endsWith("javascript");
    return new WebResourceResponse(kind, text ? "utf-8" : null, status, reason, headers, new ByteArrayInputStream(data));
  }

  /* What an app says (its interface: a JSON string), to the page. */
  final class Said {
    final String id;

    Said(String id) {
      this.id = id;
    }

    @JavascriptInterface
    public void post(final String said) {
      if (said == null) return;
      app.runOnUiThread(new Runnable() {
        public void run() {
          if (!views.containsKey(id)) return;
          app.run("(function(a){window.pgApp&&pgApp(a[0],a[1])})(" + new JSONArray().put(id).put(said).toString() + ")");
        }
      });
    }
  }

  /* Its files, from its own folder alone; a link out, to the app the phone has for it. */
  final class Client extends WebViewClient {
    final String id;

    Client(String id) {
      this.id = id;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      Uri u = request.getUrl();
      if (u == null || !(id + HOST).equals(u.getHost())) return null;             // (anything else: as a browser would)
      byte[] none = "Not in this app's folder.".getBytes(UTF8);
      final boolean main = request.isForMainFrame();
      try {
        List<String> parts = Files.parts(u.getPath() == null ? "" : u.getPath());
        if (parts.isEmpty()) parts.add("index.html");
        for (String p : parts) if (".".equals(p) || "..".equals(p)) return respond(404, "Not Found", "text/plain", none);
        File top = new File(new File(Files.folder(app), Files.APPS), id);
        File f = Files.inside(top, parts);
        if (f == null || !f.isFile()) {
          final StringBuilder path = new StringBuilder();
          for (String p : parts) path.append(path.length() > 0 ? "/" : "").append(p);
          app.runOnUiThread(new Runnable() {
            public void run() {
              event(id, "missing", "path", path.toString(), "main", main);
            }
          });
          return respond(404, "Not Found", "text/plain", none);
        }
        byte[] data = readAll(f);
        String kind = kindOf(f.getName());
        String script = scripts.get(id);
        if ("text/html".equals(kind) && script != null && !script.isEmpty()) {
          String text = new String(data, UTF8);
          int at = tagEnd(text, "<head");
          if (at == 0) at = tagEnd(text, "<html");
          data = (text.substring(0, at) + "<script>" + script + "</script>" + text.substring(at)).getBytes(UTF8);
        }
        return respond(200, "OK", kind, data);
      } catch (Exception e) {
        return respond(500, "Error", "text/plain", ("It couldn't be read: " + e.getMessage()).getBytes(UTF8));
      }
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
      Uri u = Uri.parse(url);
      String scheme = u.getScheme();
      if ((id + HOST).equals(u.getHost()) || "about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme)) return false;
      try {
        app.startActivity(new Intent(Intent.ACTION_VIEW, u));
      } catch (ActivityNotFoundException e) {
        /* (nothing on the phone opens it) */
      }
      return true;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      if (request.isForMainFrame() && views.get(id) == view) event(id, "failed", "text", String.valueOf(error.getDescription()), null, null);
    }

    /* (Android 8 and on: newer than the android.jar it is built against, so no @Override) */
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      if (views.get(id) == view) {
        letGo(id);
        event(id, "gone", null, null, null, null);
      } else {
        ViewGroup parent = (ViewGroup) view.getParent();
        if (parent != null) parent.removeView(view);
        view.destroy();
      }
      return true;
    }
  }

  /* Its alert, confirm and prompt, in the page's sheet; a file picked for it as for the page; its camera and
     microphone: not in this version. */
  final class Chrome extends WebChromeClient {
    final String id;

    Chrome(String id) {
      this.id = id;
    }

    boolean dialog(WebView view, String type, String text, String value, JsResult result) {
      long n = ++dialogCount;
      dialogs.put(n, result);
      dialogViews.put(n, view);
      JSONObject e = new JSONObject();
      try {
        e.put("id", id);
        e.put("kind", "dialog");
        e.put("dialog", n);
        e.put("type", type);
        e.put("text", text == null ? "" : text);
        e.put("value", value == null ? "" : value);
      } catch (Exception x) {
        result.cancel();
        return true;
      }
      app.run("window.pgAppEvent&&pgAppEvent(" + e.toString() + ")");
      return true;
    }

    @Override
    public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
      return dialog(view, "alert", message, null, result);
    }

    @Override
    public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
      return dialog(view, "confirm", message, null, result);
    }

    @Override
    public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
      return dialog(view, "prompt", message, value, result);
    }

    @Override
    public void onPermissionRequest(PermissionRequest r) {
      r.deny();
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
      if (app.choosing != null) app.choosing.onReceiveValue(null);
      app.choosing = callback;
      Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
      pick.addCategory(Intent.CATEGORY_OPENABLE);
      pick.setType("*/*");
      String[] types = params.getAcceptTypes();
      if (types != null && types.length == 1 && types[0] != null && types[0].contains("/")) pick.setType(types[0]);
      if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
      try {
        app.startActivityForResult(pick, PocketGod.CHOOSE);
      } catch (ActivityNotFoundException e) {
        app.choosing = null;
        return false;
      }
      return true;
    }
  }
}
