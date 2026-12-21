package app.pocketgod;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.Parcelable;
import android.os.RemoteException;
import android.os.SystemClock;
import android.util.Base64;
import android.view.MotionEvent;
import android.view.SurfaceView;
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
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.Locale;
import java.util.Map;

/*
 * The apps PocketGod houses (0.0.30), as on an iPhone (ios/app.c, "The apps PocketGod houses"): web apps, each a folder
 * in PocketGod's Apps (docs/apps.md), each run in a web view of its own at an address of its own,
 * https://<id>.app.pocketgod.invalid/..., served from its folder alone (serve: nothing of it leaves the phone), so it
 * never sees PocketGod's page, its key, its chats or another app. What it says to PocketGod comes through its own
 * interface, PocketGodApp.post (window.pocketgod, the page's src/app-bridge.js, put at the top of each page of it as it
 * is served), and goes to the page as pgApp(id, said); the page answers in it with eval. The page asks
 * {apps: {op, ...}}, as the iPhone's app takes it:
 *
 *   load {id, entry, script}, show {id, rect}, hide {}, unload {id}, reload {id}, eval {id, js},
 *   dialog {dialog, yes, text}, reset {}
 *
 * and is told pgAppEvent({id, kind, ...}): missing {path, main}, failed {text}, gone, dialog {dialog, type, text,
 * value}, and (0.0.31) note {text}, a line for its logs. A picture of one is the files op applook {app, path} (look).
 *
 * Where it runs (0.0.31): on Android 13 and newer, in a process of its own (AppHost.java: Remote below), as each app
 * has a process of its own on an iPhone, so a crash of its web page stops it alone; Android's web views share one
 * renderer within a process, and before, an app's crash took PocketGod's page down with it. Its view there is drawn
 * into PocketGod's window by a SurfaceView. Below Android 13 (where typing in a view drawn from another process can't
 * work), or if its own process can't start, it runs here, in PocketGod's (Local below), as in 0.0.30.
 *
 * Its view sits in the page's own frame, behind the page (still running) or, shown, in front of it at the page's rect,
 * in the page's pixels (the phone's dp).
 */
final class Apps {
  static final String HOST = ".app.pocketgod.invalid";
  static final int MOST = 12;
  static final Charset UTF8 = Charset.forName("UTF-8");
  /* (0.0.31) Apps in processes of their own from this Android on: 13, where typing in a view drawn from another
     process came (SurfaceControlViewHost and the keyboard). */
  static final int OWN_PROCESS = 33;

  final PocketGod app;
  final FrameLayout root;
  final Map<String, Housed> views = new HashMap<String, Housed>();
  /* Its alerts waiting for an answer: a JsResult here, or one in its own process (Waiting). */
  final Map<Long, Object> dialogs = new HashMap<Long, Object>();
  final Map<Long, Housed> dialogViews = new HashMap<Long, Housed>();
  long dialogCount;
  final Handler main = new Handler(Looper.getMainLooper());
  /* Its own processes' places (AppHost.SLOTS): taken until the process that had it has ended. */
  final boolean[] slots = new boolean[MOST];
  int nextSlot;
  /* A process of its own didn't work on this phone: every app runs here until PocketGod starts again. */
  boolean apart = true;

  Apps(PocketGod app, FrameLayout root) {
    this.app = app;
    this.root = root;
  }

  static boolean idOk(String id) {
    return id != null && id.matches("[a-z0-9][a-z0-9-]{0,39}");
  }

  /* One running app: its view here, or the view of its own process. */
  interface Housed {
    View view();
    void show(int x, int y, int w, int h);
    /* (0.0.33) Under the page at its slot, in sight where the page leaves a hole for it (a sheet of PocketGod's over it),
       above any other app's view kept there; touches go to the page. */
    void under(int x, int y, int w, int h);
    void hide();
    void eval(String js);
    void reload();
    /* Let go: its view taken away, it stopped. */
    void end();
    /* A PNG of it as it shows, in file (path, as the page named it): the answer to ident. */
    void look(String ident, String path, File file);
    /* (0.0.37) Its picture for the page's slot, while the page's screens slide (its view can't): pgAppEvent look {src}. */
    void snap();
    /* PocketGod went away (true) or came back. */
    void away(boolean away);
    /* (0.0.39) Its start not under way 4 s after its view was made: what it is doing, for its log; its process's id
       (0 if not known); and the next way to start it (false: none left). */
    String state();
    int pid();
    boolean again();
  }

  /* One of the page's requests (on the screen's thread). */
  void ask(JSONObject a) {
    String op = a.optString("op", ""), id = a.optString("id", "");
    if ("load".equals(op)) load(id, a.optString("entry", "index.html"), a.optString("script", ""));
    else if ("show".equals(op)) show(id, a.optJSONObject("rect"), false);
    else if ("under".equals(op)) show(id, a.optJSONObject("rect"), true);
    else if ("hide".equals(op)) {
      hide();
      String look = a.optString("look", "");          // (0.0.37: going out of sight as a screen moves: its picture)
      if (!look.isEmpty()) snapSoon(look);
    } else if ("look".equals(op)) snapSoon(id);       // (0.0.37: settled in sight: its picture, ready for a slide)
    else if ("unload".equals(op)) letGo(id);
    else if ("reload".equals(op)) {
      Housed v = views.get(id);
      if (v != null) v.reload();
    } else if ("eval".equals(op)) {
      Housed v = views.get(id);
      if (v != null) v.eval(a.optString("js", ""));
    } else if ("dialog".equals(op)) {
      long n = a.optLong("dialog", -1);
      Object r = dialogs.remove(n);
      dialogViews.remove(n);
      boolean yes = a.optBoolean("yes", false);
      String text = a.optString("text", "");
      if (r instanceof Waiting) ((Waiting) r).answer(yes, text);
      else if (r instanceof JsPromptResult && yes) ((JsPromptResult) r).confirm(text);
      else if (r instanceof JsResult && yes) ((JsResult) r).confirm();
      else if (r instanceof JsResult) ((JsResult) r).cancel();
    } else if ("reset".equals(op)) {
      endAll();
    }
  }

  void endAll() {
    for (String k : new ArrayList<String>(views.keySet())) letGo(k);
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

  /* What an app says, to the page: pgApp(id, said). */
  void said(String id, String said) {
    app.run("(function(a){window.pgApp&&pgApp(a[0],a[1])})(" + new JSONArray().put(id).put(said).toString() + ")");
  }

  /* An alert, confirm or prompt of an app, to the page's sheet: n, its number there. */
  long dialog(String id, Housed from, Object waiting, String type, String text, String value) {
    long n = ++dialogCount;
    dialogs.put(n, waiting);
    dialogViews.put(n, from);
    JSONObject e = new JSONObject();
    try {
      e.put("id", id);
      e.put("kind", "dialog");
      e.put("dialog", n);
      e.put("type", type);
      e.put("text", text == null ? "" : text);
      e.put("value", value == null ? "" : value);
    } catch (Exception x) {
      return n;
    }
    app.run("window.pgAppEvent&&pgAppEvent(" + e.toString() + ")");
    return n;
  }

  /* Its view let go: its alerts still waiting answered no. */
  void dropDialogs(Housed v) {
    for (Long n : new ArrayList<Long>(dialogViews.keySet())) {
      if (dialogViews.get(n) != v) continue;
      dialogViews.remove(n);
      Object r = dialogs.remove(n);
      if (r instanceof JsResult) ((JsResult) r).cancel();
    }
  }

  void load(final String id, String entry, String script) {
    if (!idOk(id)) return;
    letGo(id);
    moving.remove(id);
    /* (0.0.40) An address that isn't its own fails its start at once, saying so, as an iPhone's does (ios/app.c). */
    String at = address(id, entry);
    Uri u = Uri.parse(at);
    if (!"https".equals(u.getScheme()) || !(id + HOST).equals(u.getHost())) {
      event(id, "failed", "text", "its address came out wrong (" + at + ")", null, null);
      return;
    }
    if (views.size() >= MOST) {
      event(id, "failed", "text", "Too many apps are running at once: unload one first.", null, null);
      return;
    }
    if (apart && Build.VERSION.SDK_INT >= OWN_PROCESS) {
      int slot = freeSlot();
      if (slot >= 0) {
        Remote r = new Remote(id, entry, script, slot);
        views.put(id, r);
        if (r.start()) return;
        views.remove(id);
        r.end();
        apart = false;
        event(id, "note", "text", "(PocketGod) Its own process couldn't start on this phone: it runs inside PocketGod's.", null, null);
      }
    }
    views.put(id, new Local(id, entry, script));
  }

  /* A place for an app's own process that no process has now, or -1 (they go round, so an ended one has time to go). */
  int freeSlot() {
    for (int k = 0; k < MOST; k++) {
      int s = (nextSlot + k) % MOST;
      if (!slots[s]) {
        slots[s] = true;
        nextSlot = (s + 1) % MOST;
        return s;
      }
    }
    return -1;
  }

  /* Over the page at the page's rect (show), or under it there (under, 0.0.33: the page keeps the focus). */
  void show(String id, JSONObject rect, boolean under) {
    Housed v = views.get(id);
    if (v == null || rect == null) return;
    float d = app.getResources().getDisplayMetrics().density;
    int w = Math.round((float) rect.optDouble("w", 0) * d), h = Math.round((float) rect.optDouble("h", 0) * d);
    if (w < 1 || h < 1) return;
    for (Housed o : views.values()) if (o != v) o.hide();
    int x = Math.round((float) rect.optDouble("x", 0) * d), y = Math.round((float) rect.optDouble("y", 0) * d);
    if (!under) {
      v.show(x, y, w, h);
      return;
    }
    v.under(x, y, w, h);
    if (app.web != null) app.web.requestFocus();
  }

  void hide() {
    for (Housed o : views.values()) o.hide();
    if (app.web != null) app.web.requestFocus();
  }

  /* PocketGod away (its timers stopped, as Android's web views here are, all at once) or back. */
  void away(boolean away) {
    for (Housed o : views.values()) o.away(away);
  }

  void letGo(String id) {
    Housed v = views.remove(id);
    if (v == null) return;
    dropDialogs(v);
    v.end();
  }

  /* applook {app, path}: a picture of a running app, as it shows (drawn into a bitmap, behind the page or not), a PNG
     at path in its folder (on the screen's thread). */
  void look(String ident, JSONObject a) {
    String id = a.optString("app", ""), path = a.optString("path", "");
    Housed v = views.get(id);
    if (v == null) { app.answer(ident, Files.refused("It isn't running: open it first.")); return; }
    if (!path.startsWith("Apps/" + id + "/")) { app.answer(ident, Files.refused("Its picture goes in its own folder.")); return; }
    try {
      Files.Place p = Files.place(app, path, true);
      if (p.file == null) { app.answer(ident, Files.refused(p.why)); return; }
      v.look(ident, path, p.file);
    } catch (Exception e) {
      app.answer(ident, Files.refused("Its picture couldn't be taken: " + e.getMessage()));
    }
  }

  /* (0.0.37) Its picture taken once the screen has drawn what changed (hidden first, so the slide starts at once). */
  void snapSoon(String id) {
    final Housed v = views.get(id);
    if (v == null) return;
    main.post(new Runnable() {
      public void run() {
        if (views.containsValue(v)) v.snap();
      }
    });
  }

  /* (0.0.37) A view drawn into a JPEG at two-thirds of its sharpness (as an iPhone's, ios/app.c slideTake; 1000 pixels
     across at most); null if it can't be drawn. The bytes cross from a plugin's own process as they are (SNAPPED). */
  static byte[] snapped(View v) {
    int w = v.getWidth(), h = v.getHeight();
    if (w < 1 || h < 1) return null;
    float s = Math.min(2f / 3f, 1000f / w);
    try {
      Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)), Bitmap.Config.ARGB_8888);
      Canvas c = new Canvas(b);
      c.scale(s, s);
      v.draw(c);
      if (blank(b)) {                                 // (nothing drawn, as by a view out of sight: no picture, the last kept)
        b.recycle();
        return null;
      }
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      b.compress(Bitmap.CompressFormat.JPEG, 62, out);
      b.recycle();
      return out.toByteArray();
    } catch (Throwable e) {
      return null;
    }
  }

  /* (0.0.37) Whether nothing was drawn into a new picture: every one of 64 points across it still clear. */
  static boolean blank(Bitmap b) {
    for (int i = 0; i < 8; i++)
      for (int j = 0; j < 8; j++)
        if ((b.getPixel(b.getWidth() * (2 * i + 1) / 16, b.getHeight() * (2 * j + 1) / 16) >>> 24) != 0) return false;
    return true;
  }

  /* (0.0.37) A plugin's picture to the page: pgAppEvent look {src: a JPEG data URL}. */
  void looked(String id, byte[] jpeg) {
    if (jpeg != null && jpeg.length > 0) event(id, "look", "src", "data:image/jpeg;base64," + Base64.encodeToString(jpeg, Base64.NO_WRAP), null, null);
  }

  /* A view drawn into a PNG file: its width, height and size, or why not. */
  static JSONObject drawn(View v, File file) {
    int w = v.getWidth(), h = v.getHeight();
    if (w < 1 || h < 1) return Files.refused("It has no size to draw yet.");
    try {
      Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      v.draw(new Canvas(b));
      File parent = file.getParentFile();
      if (parent != null) parent.mkdirs();
      FileOutputStream out = new FileOutputStream(file);
      b.compress(Bitmap.CompressFormat.PNG, 100, out);
      out.close();
      b.recycle();
      JSONObject o = Files.answer(true);
      o.put("width", w);
      o.put("height", h);
      o.put("size", file.length());
      return o;
    } catch (Exception e) {
      return Files.refused("Its picture couldn't be taken: " + e.getMessage());
    }
  }

  /* A link: to the app the phone has for it. */
  void open(Uri u) {
    try {
      app.startActivity(new Intent(Intent.ACTION_VIEW, u));
    } catch (ActivityNotFoundException e) {
      /* (nothing on the phone opens it) */
    } catch (Exception e) {
      /* (not a link anything opens) */
    }
  }

  /* A file for an app (its <input type=file>): the phone's own picker, as for the page; what is picked, to done. */
  boolean choose(String[] types, boolean multiple, ValueCallback<Uri[]> done) {
    if (app.choosing != null) app.choosing.onReceiveValue(null);
    app.choosing = done;
    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
    pick.addCategory(Intent.CATEGORY_OPENABLE);
    pick.setType("*/*");
    if (types != null && types.length == 1 && types[0] != null && types[0].contains("/")) pick.setType(types[0]);
    if (multiple) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    try {
      app.startActivityForResult(pick, PocketGod.CHOOSE);
    } catch (ActivityNotFoundException e) {
      app.choosing = null;
      return false;
    }
    return true;
  }

  /* -- What both kinds share: an app's web view, its files, its links --------------------------------------------- */

  /* A web view set as an app's: its own storage, no file access, black behind it. */
  static void setUp(WebView v) {
    WebSettings s = v.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setTextZoom(100);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMediaPlaybackRequiresUserGesture(true);
    v.setBackgroundColor(Color.BLACK);
  }

  /* Where an app's page is: https://<id>.app.pocketgod.invalid/<entry>. */
  static String address(String id, String entry) {
    String path = entry == null || entry.isEmpty() ? "index.html" : entry.replaceAll("^/+", "");
    return "https://" + id + HOST + "/" + Uri.encode(path, "/");
  }

  /* Whether a link stays in its view: its own pages, and about:, blob: and data:; anything else goes out. */
  static boolean stays(String id, Uri u) {
    String scheme = u.getScheme();
    return (id + HOST).equals(u.getHost()) || "about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme);
  }

  /* Told of a file its folder doesn't have, and (0.0.38) of its page served: its start, step by step (step). */
  interface Told {
    void missing(String path, boolean main);
    void served(String text);
  }

  /* (0.0.38) A step of an app's start, to the page: pgAppEvent({id, kind: step, step, text}); its logs say each, and a
     start that never ends says how far it got (made, served, begun, loaded; the page's own: ran). The same words as on
     an iPhone (ios/app.c, appStep). */
  void step(String id, String step, String text) {
    if ("served".equals(step) || "begun".equals(step) || "loaded".equals(step)) moving.add(id);
    event(id, "step", "step", step, "text", text);
  }

  /* (0.0.39) An app's start, watched, as an iPhone watches it (ios/app.c, appStall): its page served, begun or loaded
     puts it under way (moving: cleared as each way begins, so a step heard before its view is shown still counts); 4 s
     after its view is made, if it isn't, what its view and the WebView say goes into its log (stall) and it is started
     the next way: in its own process, then in PocketGod's, then with its page given to its view directly. */
  final Set<String> moving = new HashSet<String>();

  void watch(final String id, final Housed v) {
    main.postDelayed(new Runnable() {
      public void run() {
        stall(id, v);
      }
    }, 4000);
  }

  void stall(final String id, Housed v) {
    if (views.get(id) != v || moving.contains(id)) return;
    final int pid = v.pid() > 0 ? v.pid() : android.os.Process.myPid();
    line(id, "warn", "(PocketGod) after 4 s: " + v.state() + ", its process " + (v.pid() > 0 ? String.valueOf(v.pid()) : "not known")
        + " (PocketGod's: " + android.os.Process.myPid() + ")");
    new Thread(new Runnable() {
      public void run() {
        final List<String> lines = webViewLines(pid, 60);
        main.post(new Runnable() {
          public void run() {
            if (lines.isEmpty()) line(id, "info", "(PocketGod) The WebView said nothing in its log (or its lines couldn't be read).");
            for (String l : lines) line(id, "info", "(WebView) " + l);
          }
        });
      }
    }).start();
    v.again();
  }

  /* (0.0.39) A line for its log alone: pgAppEvent({id, kind: line, level, text}). */
  void line(String id, String level, String text) {
    event(id, "line", "level", level, "text", text);
  }

  /* (0.0.39) The WebView's own lines in a process of this app (Android lets an app read its own, logcat --pid), the
     last `most` of them, newest last. */
  static List<String> webViewLines(int pid, int most) {
    List<String> out = new ArrayList<String>();
    try {
      java.lang.Process p = new ProcessBuilder("logcat", "-d", "-v", "time", "-t", "600", "--pid=" + pid).redirectErrorStream(true).start();
      BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), UTF8));
      for (String l = r.readLine(); l != null; l = r.readLine()) {
        if (!(l.contains("chromium") || l.contains("cr_") || l.contains("WebView") || l.contains("AwContents"))) continue;
        out.add(l.length() > 400 ? l.substring(0, 400) : l);
        if (out.size() > most) out.remove(0);
      }
      r.close();
      p.destroy();
    } catch (Exception e) {
      out.clear();
    }
    return out;
  }

  static String servedText(String path, int bytes, boolean page, boolean withPart) {
    return "its page served: " + path + ", " + bytes + " bytes" + (!page ? ", not a page" : withPart ? ", PocketGod's script in it" : ", without PocketGod's script");
  }

  /* One of its requests: its own address from its own folder (top: Apps/<id>), its script at the top of each of its
     pages; anything else as a browser would (null). */
  static WebResourceResponse serve(Context c, String id, String script, WebResourceRequest request, Told told) {
    Uri u = request.getUrl();
    if (u == null || !(id + HOST).equals(u.getHost())) return null;
    byte[] none = "Not in this app's folder.".getBytes(UTF8);
    try {
      String path = u.getPath() == null ? "" : u.getPath();
      File f = fileFor(new File(new File(Files.folder(c), Files.APPS), id), path);
      if (f == null || !f.isFile()) {
        told.missing(named(path), request.isForMainFrame());
        return respond(404, "Not Found", "text/plain", none);
      }
      byte[] data = readAll(f);
      String kind = kindOf(f.getName());
      boolean page = "text/html".equals(kind), withPart = page && script != null && !script.isEmpty();
      if (withPart) data = withScript(data, script);
      if (request.isForMainFrame()) told.served(servedText(named(path), data.length, page, withPart));
      return respond(200, "OK", kind, data);
    } catch (Exception e) {
      return respond(500, "Error", "text/plain", ("It couldn't be read: " + e.getMessage()).getBytes(UTF8));
    }
  }

  /* (0.0.39) Its page's bytes from its folder (its entry), or null. */
  static byte[] pageOf(Context c, String id, String entry) {
    try {
      File f = fileFor(new File(new File(Files.folder(c), Files.APPS), id), entry == null ? "" : entry);
      return f != null && f.isFile() ? readAll(f) : null;
    } catch (IOException e) {
      return null;
    }
  }

  /* The file a request's path names in an app's folder (top): index.html for none; null for one that would lead
     outside it. (0.0.31: Files.inside reads a path from its second part, the first naming the folder, so the folder's
     own name goes first; 0.0.30 gave it the path alone, and every file was looked for one folder off: index.html was
     never found, and no app opened on Android.) */
  static File fileFor(File top, String path) throws IOException {
    List<String> parts = Files.parts(path == null ? "" : path);
    if (parts.isEmpty()) parts.add("index.html");
    for (String p : parts) if (".".equals(p) || "..".equals(p)) return null;
    parts.add(0, top.getName());
    return Files.inside(top, parts);
  }

  /* A request's path as its logs name it: its parts, index.html for none. */
  static String named(String path) {
    List<String> parts = Files.parts(path == null ? "" : path);
    if (parts.isEmpty()) return "index.html";
    StringBuilder b = new StringBuilder();
    for (String p : parts) b.append(b.length() > 0 ? "/" : "").append(p);
    return b.toString();
  }

  /* A page with its script just inside its <head> (or <html>), else at its very start. */
  static byte[] withScript(byte[] data, String script) {
    String text = new String(data, UTF8);
    int at = tagEnd(text, "<head");
    if (at == 0) at = tagEnd(text, "<html");
    return (text.substring(0, at) + "<script>" + script + "</script>" + text.substring(at)).getBytes(UTF8);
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

  /* -- An app run here, in PocketGod's process (below Android 13, or when its own can't start) --------------------- */

  final class Local implements Housed {
    final String id, entry, script;
    final WebView web;
    boolean direct;                                  // (0.0.39: its page given to it directly, the last way)

    Local(String id, String entry, String script) {
      this.id = id;
      this.entry = entry;
      this.script = script;
      web = new WebView(app);
      setUp(web);
      web.addJavascriptInterface(new Said(), "PocketGodApp");
      web.setWebViewClient(new Client());
      web.setWebChromeClient(new Chrome());
      web.setZ(0f);
      root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
      web.loadUrl(address(id, entry));
      step(id, "made", "its view made, in PocketGod's own process");
      watch(id, this);
    }

    public String state() {
      String at = web.getUrl();
      return "loading " + web.getProgress() + "% done, at " + (at == null ? "no address yet" : at);
    }

    public int pid() {
      return android.os.Process.myPid();
    }

    /* Its page given to its view directly (as an iPhone's third way), its own files still asked for at its address. */
    public boolean again() {
      if (direct || !mine()) return false;
      direct = true;
      byte[] page = pageOf(app, id, entry);
      if (page == null) {
        event(id, "missing", "path", named(entry), "main", true);
        return false;
      }
      byte[] data = script != null && !script.isEmpty() ? withScript(page, script) : page;
      event(id, "note", "text", "(PocketGod) Its page didn't start loading in 4 seconds: tried again, its page given to its view directly.", null, null);
      web.stopLoading();
      moving.remove(id);
      web.loadDataWithBaseURL(address(id, entry), new String(data, UTF8), "text/html", "utf-8", null);
      line(id, "info", "(PocketGod) its page given to its view: " + named(entry) + ", " + data.length + " bytes"
          + (script != null && !script.isEmpty() ? ", PocketGod's script in it" : ", without PocketGod's script"));
      watch(id, this);
      return true;
    }

    boolean mine() {
      return views.get(id) == this;
    }

    public View view() {
      return web;
    }

    public void show(int x, int y, int w, int h) {
      place(x, y, w, h);
      web.setZ(2f);
      web.requestFocus();
    }

    /* Between the page (Z 1) and the other apps' views (Z 0). */
    public void under(int x, int y, int w, int h) {
      place(x, y, w, h);
      web.setZ(0.5f);
    }

    void place(int x, int y, int w, int h) {
      FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(w, h);
      lp.leftMargin = x;
      lp.topMargin = y;
      web.setLayoutParams(lp);
    }

    public void hide() {
      web.setZ(0f);
    }

    public void eval(String js) {
      web.evaluateJavascript(js, null);
    }

    public void reload() {
      web.reload();
    }

    public void end() {
      root.removeView(web);
      web.stopLoading();
      web.destroy();
    }

    public void look(String ident, String path, File file) {
      JSONObject o = drawn(web, file);
      if (o.optBoolean("ok")) Files.put(o, "path", path);
      app.answer(ident, o);
    }

    public void snap() {
      looked(id, snapped(web));
    }

    public void away(boolean away) {
      /* (its timers stop and start with the page's: Android's pauseTimers is every web view's in a process) */
    }

    /* What it says (its interface: a JSON string), to the page. */
    final class Said {
      @JavascriptInterface
      public void post(final String text) {
        if (text == null) return;
        app.runOnUiThread(new Runnable() {
          public void run() {
            if (mine()) said(id, text);
          }
        });
      }
    }

    /* Its files, from its own folder alone; a link out, to the app the phone has for it. */
    final class Client extends WebViewClient {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        return serve(app, id, script, request, new Told() {
          public void missing(final String path, final boolean main) {
            app.runOnUiThread(new Runnable() {
              public void run() {
                event(id, "missing", "path", path, "main", main);
              }
            });
          }

          public void served(final String text) {
            app.runOnUiThread(new Runnable() {
              public void run() {
                if (mine()) step(id, "served", text);
              }
            });
          }
        });
      }

      @Override
      public void onPageStarted(WebView view, String url, Bitmap icon) {
        if (mine()) step(id, "begun", "its page began loading");
      }

      @Override
      public void onPageFinished(WebView view, String url) {
        if (mine()) step(id, "loaded", "its page loaded");
      }

      @Override
      @SuppressWarnings("deprecation")
      public boolean shouldOverrideUrlLoading(WebView view, String url) {
        Uri u = Uri.parse(url);
        if (stays(id, u)) return false;
        open(u);
        return true;
      }

      @Override
      public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (request.isForMainFrame() && mine()) event(id, "failed", "text", String.valueOf(error.getDescription()), null, null);
      }

      /* (Android 8 and on: newer than the android.jar it is built against, so no @Override) */
      public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        if (mine()) {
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
      boolean dialog(String type, String text, String value, JsResult result) {
        Apps.this.dialog(id, Local.this, result, type, text, value);
        return true;
      }

      @Override
      public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
        return dialog("alert", message, null, result);
      }

      @Override
      public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
        return dialog("confirm", message, null, result);
      }

      @Override
      public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
        return dialog("prompt", message, value, result);
      }

      @Override
      public void onPermissionRequest(PermissionRequest r) {
        r.deny();
      }

      @Override
      public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        return choose(params.getAcceptTypes(), params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE, callback);
      }
    }
  }

  /* -- An app in a process of its own (Android 13 and newer: AppHost.java) ----------------------------------------- */

  /* One of its alerts, waiting in its own process: the answer goes there. */
  static final class Waiting {
    final Remote from;
    final int n;

    Waiting(Remote from, int n) {
      this.from = from;
      this.n = n;
    }

    void answer(boolean yes, String text) {
      Bundle b = new Bundle();
      b.putInt("n", n);
      b.putBoolean("yes", yes);
      b.putString("text", text);
      from.send(AppHost.ANSWER, b);
    }
  }

  /*
   * Here, a SurfaceView in the page's frame showing what its process draws (its SurfacePackage, from a
   * SurfaceControlViewHost there), above PocketGod's window while it shows (so it takes the touches and the keys), and
   * hidden otherwise; between the two, Messages (AppHost's numbers). Started by binding to its place (AppHost.SLOTS),
   * which starts a process for it; ended by AppHost.END, after which that process ends itself.
   *
   * If it can't (no answer in 8 seconds, or it says it failed), or touches over it come to PocketGod's own window
   * instead of to it (twice, a moment after it showed: this phone doesn't hand them on), it runs here instead, and so
   * does every app after it until PocketGod starts again, with a line in its logs to say so.
   */
  final class Remote implements Housed, ServiceConnection, IBinder.DeathRecipient {
    final String id, entry, script;
    final int slot;
    int pid;                                         // (0.0.39: its process, once it has shown its view)
    final SurfaceView surface;
    final Messenger from = new Messenger(new Handler(Looper.getMainLooper()) {
      @Override
      public void handleMessage(Message m) {
        heard(m);
      }
    });
    final List<Message> early = new ArrayList<Message>();
    Messenger to;
    IBinder binder;
    boolean bound, ended, packed, shown, freed;
    int w, h, strays;
    long shownAt;
    final Runnable late = new Runnable() {
      public void run() {
        if (!packed) instead("it didn't answer in 8 seconds");
      }
    };
    final Runnable free = new Runnable() {
      public void run() {
        freeSlot();
      }
    };

    Remote(String id, String entry, String script, int slot) {
      this.id = id;
      this.entry = entry;
      this.script = script;
      this.slot = slot;
      surface = new SurfaceView(app) {
        @Override
        public boolean onTouchEvent(MotionEvent e) {
          stray(e);
          return true;
        }
      };
      surface.setZOrderOnTop(true);
      surface.setFocusable(true);
      surface.setFocusableInTouchMode(true);
      surface.setVisibility(View.INVISIBLE);
      surface.setZ(0f);
      root.addView(surface, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
      w = root.getWidth() > 0 ? root.getWidth() : app.getResources().getDisplayMetrics().widthPixels;
      h = root.getHeight() > 0 ? root.getHeight() : app.getResources().getDisplayMetrics().heightPixels;
    }

    boolean start() {
      try {
        bound = app.bindService(new Intent(app, AppHost.SLOTS[slot]), this, Context.BIND_AUTO_CREATE | Context.BIND_IMPORTANT);
      } catch (Exception e) {
        bound = false;
      }
      if (bound) main.postDelayed(late, 8000);
      return bound;
    }

    boolean mine() {
      return !ended && views.get(id) == this;
    }

    public void onServiceConnected(ComponentName name, IBinder b) {
      if (ended) return;
      binder = b;
      to = new Messenger(b);
      try {
        b.linkToDeath(this, 0);
      } catch (RemoteException e) {
        instead("its process ended as it started");
        return;
      }
      Bundle o = new Bundle();
      o.putString("id", id);
      o.putString("entry", entry);
      o.putString("script", script);
      IBinder window = Embed.hostToken(surface);         // (PocketGod's window, for its view to be drawn into)
      if (window == null || surface.getDisplay() == null) {
        instead("PocketGod's window isn't there to draw in");
        return;
      }
      o.putBinder("token", window);
      o.putInt("display", surface.getDisplay().getDisplayId());
      o.putInt("w", w);
      o.putInt("h", h);
      Message m = Message.obtain(null, AppHost.LOAD);
      m.setData(o);
      m.replyTo = from;
      try {
        to.send(m);
      } catch (RemoteException e) {
        instead("its process ended as it started");
        return;
      }
      for (Message x : early) {
        try {
          to.send(x);
        } catch (RemoteException e) {
          break;
        }
      }
      early.clear();
    }

    public void onServiceDisconnected(ComponentName name) {
      died();
    }

    /* (Android 8 and on, 9 and on: newer than the android.jar it is built against, so no @Override) */
    public void onBindingDied(ComponentName name) {
      died();
    }

    public void onNullBinding(ComponentName name) {
      instead("its process gave nothing to talk to");
    }

    public void binderDied() {
      main.post(new Runnable() {
        public void run() {
          died();
        }
      });
    }

    /* Its process ended: its place free again; if it was running, its view stopped, as a crash stops one here. */
    void died() {
      freeSlot();
      if (!mine()) return;
      letGo(id);
      event(id, "gone", null, null, null, null);
    }

    void freeSlot() {
      if (freed) return;
      freed = true;
      slots[slot] = false;
      main.removeCallbacks(free);
    }

    /* It can't run apart on this phone: here instead, and every app after it. */
    void instead(String why) {
      instead(why, true);
    }

    /* forGood: every app from now on in PocketGod's process (its own process didn't start); (0.0.39) else this one alone,
       this time (its page not asked for in 4 s). */
    void instead(String why, boolean forGood) {
      if (!mine()) return;
      if (forGood) apart = false;
      event(id, "note", "text", forGood ? "(PocketGod) Its own process didn't work on this phone (" + why + "): it runs inside PocketGod's."
          : "(PocketGod) Tried again in PocketGod's own process: " + why + ".", null, null);
      String e = entry, s = script;
      letGo(id);
      moving.remove(id);
      views.put(id, new Local(id, e, s));
    }

    /* A touch over it that came to PocketGod's window, not to it (see above). */
    void stray(MotionEvent e) {
      if (e.getActionMasked() != MotionEvent.ACTION_DOWN || !shown || !packed || !mine()) return;
      if (SystemClock.uptimeMillis() - shownAt < 1500 || e.getX() >= w || e.getY() >= h) return;
      if (++strays >= 2) instead("touches over it came to PocketGod's window");
    }

    void send(int what, Bundle b) {
      if (ended) return;
      Message m = Message.obtain(null, what);
      if (b != null) m.setData(b);
      if (to == null) {
        early.add(m);
        return;
      }
      try {
        to.send(m);
      } catch (RemoteException e) {
        /* (its process is gone: died() says so) */
      }
    }

    void heard(Message m) {
      if (!mine()) return;
      Bundle b = m.getData();
      b.setClassLoader(Apps.class.getClassLoader());
      switch (m.what) {
        case AppHost.SHOWN:
          main.removeCallbacks(late);
          Parcelable p = b.getParcelable("package");
          if (p == null || !Embed.show(surface, p)) {
            instead("its view couldn't be shown here");
            return;
          }
          packed = true;
          pid = b.getInt("pid");
          step(id, "made", "its view made, in a process of its own (" + b.getInt("pid") + ")");
          watch(id, this);
          return;
        case AppHost.SAID:
          said(id, b.getString("said", ""));
          return;
        case AppHost.EVENT: {
          String kind = b.getString("kind", "");
          if ("missing".equals(kind)) event(id, "missing", "path", b.getString("path", ""), "main", b.getBoolean("main"));
          else if ("failed".equals(kind)) event(id, "failed", "text", b.getString("text", ""), null, null);
          else if ("step".equals(kind)) step(id, b.getString("step", ""), b.getString("text", ""));
          else if ("gone".equals(kind)) {
            letGo(id);
            event(id, "gone", null, null, null, null);
          }
          return;
        }
        case AppHost.DIALOG:
          dialog(id, this, new Waiting(this, b.getInt("n")), b.getString("type", "alert"), b.getString("text", ""), b.getString("value", ""));
          return;
        case AppHost.CHOOSE: {
          final Remote r = this;
          boolean asked = choose(b.getStringArray("types"), b.getBoolean("multiple"), new ValueCallback<Uri[]>() {
            public void onReceiveValue(Uri[] picked) {
              Bundle o = new Bundle();
              if (picked != null) o.putParcelableArray("uris", picked);
              r.send(AppHost.CHOSEN, o);
            }
          });
          if (!asked) send(AppHost.CHOSEN, new Bundle());
          return;
        }
        case AppHost.LINK:
          open(Uri.parse(b.getString("url", "")));
          return;
        case AppHost.LOOKED: {
          JSONObject o = Files.answer(b.getBoolean("ok"));
          if (b.getBoolean("ok")) {
            Files.put(o, "path", b.getString("path", ""));
            Files.put(o, "width", b.getInt("width"));
            Files.put(o, "height", b.getInt("height"));
            Files.put(o, "size", b.getLong("size"));
          } else {
            Files.put(o, "text", b.getString("text", "Its picture couldn't be taken."));
          }
          app.answer(b.getString("ident", ""), o);
          return;
        }
        case AppHost.SNAPPED:                             // (0.0.37)
          looked(id, b.getByteArray("jpeg"));
          return;
        case AppHost.BACK:
          app.onBackPressed();
          return;
        case AppHost.FAILED:
          instead(b.getString("text", "it failed"));
          return;
        default:
      }
    }

    public View view() {
      return surface;
    }

    public void show(int x, int y, int nw, int nh) {
      place(x, y, nw, nh);
      if (!shown) {
        shown = true;
        strays = 0;
        shownAt = SystemClock.uptimeMillis();
      }
      surface.setZOrderOnTop(true);
      surface.setVisibility(View.VISIBLE);
      surface.setZ(2f);
      surface.requestFocus();
    }

    /* Its surface behind PocketGod's window, as a video's is (Android 11 on moves it there and back while shown, for
       an app that targets it: this one does), seen where the window is left clear: the page's hole. */
    public void under(int x, int y, int nw, int nh) {
      place(x, y, nw, nh);
      shown = false;
      surface.setZOrderOnTop(false);
      surface.setZ(0.5f);
      surface.setVisibility(View.VISIBLE);
    }

    void place(int x, int y, int nw, int nh) {
      FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(nw, nh);
      lp.leftMargin = x;
      lp.topMargin = y;
      surface.setLayoutParams(lp);
      if (nw != w || nh != h) {
        w = nw;
        h = nh;
        Bundle b = new Bundle();
        b.putInt("w", w);
        b.putInt("h", h);
        send(AppHost.SIZE, b);
        shownAt = SystemClock.uptimeMillis();
      }
    }

    public void hide() {
      shown = false;
      surface.setZ(0f);
      surface.setVisibility(View.INVISIBLE);
    }

    public void eval(String js) {
      Bundle b = new Bundle();
      b.putString("js", js);
      send(AppHost.EVAL, b);
    }

    public void reload() {
      send(AppHost.RELOAD, null);
    }

    public String state() {
      return packed ? "its view shown, in its own process" : "its view not shown yet";
    }

    public int pid() {
      return pid;
    }

    /* (0.0.39) The next way: in PocketGod's own process (as when its process doesn't start). */
    public boolean again() {
      if (!mine()) return false;
      instead("its page didn't start loading in 4 seconds", false);
      return true;
    }

    public void end() {
      if (ended) return;
      send(AppHost.END, null);
      ended = true;
      main.removeCallbacks(late);
      root.removeView(surface);
      if (bound) {
        try {
          app.unbindService(this);
        } catch (Exception e) {
          /* (already let go) */
        }
      }
      /* Its place is free once its process has ended (binderDied), or in 3 seconds at the latest. */
      if (binder == null) freeSlot();
      else main.postDelayed(free, 3000);
    }

    public void look(String ident, String path, File file) {
      Bundle b = new Bundle();
      b.putString("ident", ident);
      b.putString("path", path);
      b.putString("file", file.getAbsolutePath());
      send(AppHost.LOOK, b);
    }

    public void snap() {
      send(AppHost.SNAP, null);                         // (0.0.37: its own process draws it: SNAPPED {src})
    }

    public void away(boolean away) {
      send(away ? AppHost.PAUSE : AppHost.RESUME, null);
    }
  }
}
