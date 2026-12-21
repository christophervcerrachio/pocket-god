package app.pocketgod;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Choreographer;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/*
 * PocketGod on an Android phone, as ios/app.c is on an iPhone. The app is the page (dist/index.html, carried as
 * assets/index.html), shown full screen in a web view, reaching the screen's edges; it keeps clear of the bars itself
 * (--safe-t and the like, given here: see "The screen's edges").
 *
 * The page is opened from what came with the app, as if from the computer's address on one's tailnet (kept in the
 * app's settings, as the page gave it): https://<computer>/index.html is answered here, from the app, and everything
 * else the page asks for goes to the computer, where Tailscale Serve hands it to what the computer shares. Until the
 * page has given an address it is opened as if from a name that never resolves (.invalid), where it asks for one.
 *
 * The page talks to the app through window.PocketGodAndroid.post(message): the computer's address (a string), or
 * {haptic: kind}, or {files: {...}} (this phone's files: Files.java; and, 0.0.25, the phone itself: Phone.java). How the phone turns is read here (the gyroscope,
 * with gravity) and given to the page at each frame the screen draws, as pgMotion(...), as the iPhone app gives it.
 */
public class PocketGod extends Activity {
  /* Where the page is opened from before the computer's address is known: a name that never resolves. */
  static final String NOWHERE = "https://pocketgod.invalid/index.html";
  static final int CHOOSE = 7;
  static final int ASK_MEDIA = 33;                  // (Android's question for the camera or the microphone: 0.0.25)

  WebView web;
  FrameLayout root;                                 // (the page's frame: the apps' views sit in it too, 0.0.30)
  Apps apps;
  SharedPreferences settings;
  Files files;
  Phone phone;
  Motion motion;
  /* The page's request for the camera or the microphone, waiting for Android's question to the user (0.0.25). */
  PermissionRequest media;
  byte[] page;
  /* What the app was built for (devices.json, at the build: the manifest's pg.model, pg.system and pg.tier), as the
     script the page is given before its own: window.PG_DEVICE. Empty when the manifest says nothing. */
  String device = "";
  /* The host the page is opened as (asked for by the web view's own threads too). */
  volatile String host;
  /* A pairing code to give the page (window.PG_PAIR) the next time it opens: from a pairing link (takeLink). */
  volatile String pair;
  /* (0.0.38) Whether the page served next is a cold start's (window.PG_COLD, its launch picture played): the first page
     this activity serves, when Android made it new. Not when Android gave it back its state (it had ended the app in the
     background, and it was opened again from the recents screen), nor for a page opened again (a pairing link, the
     page's renderer gone): its launch picture shows still. */
  final AtomicBoolean coldPage = new AtomicBoolean();
  /* The bars' and the keyboard's room at the screen's edges, in the page's pixels (CSS px: the phone's dp). */
  volatile float[] safe = {0, 0, 0, 0, 0};          // (top, bottom, left, right; and the navigation buttons' bar)
  ValueCallback<Uri[]> choosing;

  @Override
  protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    coldPage.set(saved == null);
    settings = getSharedPreferences("pocketgod", MODE_PRIVATE);
    page = read("index.html");
    device = told();
    Window window = getWindow();
    window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
    window.setStatusBarColor(Color.TRANSPARENT);
    window.setNavigationBarColor(Color.TRANSPARENT);
    edges(window);

    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setTextZoom(100);                 // (the page sizes its own text, as on the iPhone)
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    s.setAllowFileAccess(false);
    s.setMediaPlaybackRequiresUserGesture(true);
    web.setBackgroundColor(Color.TRANSPARENT);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setVerticalScrollBarEnabled(false);
    web.setHorizontalScrollBarEnabled(false);
    web.addJavascriptInterface(new Bridge(), "PocketGodAndroid");
    web.setWebViewClient(new Client());
    web.setWebChromeClient(new Chrome());

    root = new FrameLayout(this);
    root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    web.setZ(1f);                                   // (0.0.30: an app's view behind it, Z 0, or shown over it, Z 2)
    apps = new Apps(this, root);
    root.setOnApplyWindowInsetsListener(new Insets());
    setContentView(root);

    files = new Files(this);
    phone = new Phone(this);
    motion = new Motion();
    takeLink(getIntent());
    open();
  }

  /* A pairing link while the app runs (it is one task: singleTask): the page opened again, given its code. */
  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    if (web != null && takeLink(intent)) open();
  }

  /*
   * A pairing link, from the code PocketGod's window on the computer shows, scanned with the phone's own camera:
   * pocketgod://pair?a=<computer>&c=<code>. The computer's address is kept (as if typed), and the page, opened there,
   * is given the code (window.PG_PAIR) to trade for the phone key: once, within its 10 minutes.
   */
  boolean takeLink(Intent i) {
    Uri u = i != null ? i.getData() : null;
    if (u == null || !"pocketgod".equals(u.getScheme()) || !"pair".equals(u.getHost())) return false;
    String a = u.getQueryParameter("a"), c = u.getQueryParameter("c");
    String address = a != null && !a.isEmpty() ? https("https://" + a) : null;
    if (address == null || c == null || !c.matches("[a-z0-9-]{6,32}")) return false;
    settings.edit().putString("address", address).apply();
    pair = c;
    return true;
  }

  /* The page, as it came with the app. */
  byte[] read(String name) {
    try {
      InputStream in = getAssets().open(name);
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
      in.close();
      return out.toByteArray();
    } catch (Exception e) {
      return "<!doctype html><title>PocketGod</title><p>The app came without its page.".getBytes(Charset.forName("UTF-8"));
    }
  }

  /* A https address with a host (no path), or nothing. */
  static String https(String text) {
    if (text == null) return null;
    Uri u = Uri.parse(text.trim());
    if (!"https".equals(u.getScheme()) || u.getHost() == null || u.getHost().isEmpty()) return null;
    String path = u.getPath();
    if (path != null && !path.isEmpty() && !"/".equals(path)) return null;
    return "https://" + u.getEncodedAuthority();
  }

  /* Open the page, as if from the computer's address: https://<computer>/index.html, or NOWHERE until it is known. */
  void open() {
    String address = https(settings.getString("address", null));
    String url = address != null ? address + "/index.html" : NOWHERE;
    host = Uri.parse(url).getHost();
    web.loadUrl(url);
  }

  /* Whether a URL is the page itself: https://<host>/index.html. */
  boolean isPage(Uri u) {
    String h = host;
    return u != null && "https".equals(u.getScheme()) && h != null && h.equals(u.getHost()) && "/index.html".equals(u.getPath());
  }

  boolean pageMotion = true;                    // (0.0.28: false while the page shows a still background)

  @Override
  protected void onResume() {
    super.onResume();
    if (web != null) {
      web.onResume();
      web.resumeTimers();
    }
    if (pageMotion) motion.start();
    if (apps != null) apps.away(false);
  }

  /* Away: nothing read, and the page waits (as it does on an iPhone) until the app is back. */
  @Override
  protected void onPause() {
    motion.stop();
    if (apps != null) apps.away(true);              // (0.0.31: an app in a process of its own stops with the page)
    if (web != null) {
      web.onPause();
      web.pauseTimers();
    }
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    files.close();
    phone.close();
    if (apps != null) apps.endAll();                // (0.0.31: their own processes end with PocketGod)
    if (web != null) web.destroy();
    web = null;
    super.onDestroy();
  }

  /* Back (the key, or the edge gesture): the page's own first, as the iPhone's edge swipe (0.0.31: pgBack puts a sheet
     away, else goes back a screen; before, Back left PocketGod from every screen). With nothing of the page's own to
     close, the app goes to the background, as on an iPhone, and stays open. */
  @Override
  public void onBackPressed() {
    if (web == null) { moveTaskToBack(true); return; }
    web.evaluateJavascript("window.pgBack?pgBack():false", new ValueCallback<String>() {
      public void onReceiveValue(String v) {
        if (!"true".equals(v)) moveTaskToBack(true);
      }
    });
  }

  /* Android's answer to a question the app asked the user: where the phone is and notifications (Phone.java), the
     camera or the microphone for the page (onPermissionRequest, below). */
  @Override
  public void onRequestPermissionsResult(int ask, String[] asked, int[] answers) {
    boolean any = false, all = answers.length > 0;
    for (int a : answers) {
      if (a == PackageManager.PERMISSION_GRANTED) any = true;
      else all = false;
    }
    if (ask == ASK_MEDIA) {
      PermissionRequest r = media;
      media = null;
      if (r != null) {
        if (all) r.grant(r.getResources());
        else r.deny();
      }
      return;
    }
    if (phone != null) phone.permitted(ask, any);
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    if (request == Phone.ASK_VPN) {                        // (0.0.36: Android's VPN question, for traffic)
      if (phone != null) phone.vpnAnswered(result == RESULT_OK);
      return;
    }
    if (request == CHOOSE) {
      ValueCallback<Uri[]> c = choosing;
      choosing = null;
      if (c == null) return;
      Uri[] picked = null;
      if (result == RESULT_OK && data != null) {
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
          picked = new Uri[clip.getItemCount()];
          for (int i = 0; i < picked.length; i++) picked[i] = clip.getItemAt(i).getUri();
        } else if (data.getData() != null) {
          picked = new Uri[] {data.getData()};
        }
      }
      c.onReceiveValue(picked);
      return;
    }
    super.onActivityResult(request, result, data);
  }

  /* Some JavaScript, in the page (from any thread). */
  void run(final String js) {
    runOnUiThread(new Runnable() {
      public void run() {
        if (web != null) web.evaluateJavascript(js, null);
      }
    });
  }

  /* -- The screen's edges ------------------------------------------------------------------------------------------ */

  /* The page is laid out under the bars, which stay (the scene shows through them). */
  @SuppressWarnings("deprecation")
  void edges(Window window) {
    int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
    /* (the bars' icons light, always: the app is dark, whatever the phone is set to) */
    window.getDecorView().setSystemUiVisibility(flags);
    try {
      /* The bars see-through without a scrim of their own (Android 10's Window.setNavigationBarContrastEnforced). */
      Window.class.getMethod("setNavigationBarContrastEnforced", boolean.class).invoke(window, false);
      Window.class.getMethod("setStatusBarContrastEnforced", boolean.class).invoke(window, false);
    } catch (Exception e) {
      /* (an older phone: the bars as it draws them) */
    }
  }

  /*
   * Where the bars are, and the keyboard: the page is told how much room to leave at each edge (--safe-t, --safe-b,
   * --safe-l, --safe-r on its root, which it reads where the iPhone gives env(safe-area-inset-*)). While the keyboard
   * is up, the page ends at its top instead (and leaves no room below: the keyboard covers the bar).
   * --keys is the bottom bar's height when it holds buttons (Back, Home, Recents: Android 10's tappable insets say
   * so; with gestures they are 0): the page puts a frosted strip behind them, so no line of a list sits under them.
   */
  class Insets implements View.OnApplyWindowInsetsListener {
    @SuppressWarnings("deprecation")
    public WindowInsets onApplyWindowInsets(View v, WindowInsets i) {
      float d = getResources().getDisplayMetrics().density;
      int bottom = i.getSystemWindowInsetBottom(), stable = i.getStableInsetBottom();
      boolean typing = bottom > stable + 50 * d;
      v.setPadding(0, 0, 0, typing ? bottom : 0);
      float[] now = {i.getSystemWindowInsetTop() / d, typing ? 0 : bottom / d, i.getSystemWindowInsetLeft() / d,
          i.getSystemWindowInsetRight() / d, typing ? 0 : keys(i) / d};
      boolean changed = false;
      for (int k = 0; k < 5; k++) if (Math.abs(now[k] - safe[k]) > 0.5f) changed = true;
      safe = now;
      if (changed) run("(function(s){" + safeJs(now) + "})(document.documentElement.style)");
      return i.consumeSystemWindowInsets();
    }
  }

  /* The bottom bar's height when it holds buttons, from Android 10's WindowInsets.getTappableElementInsets() (asked
     by name: the app is built against an older android.jar); 0 with gesture navigation, and before Android 10. */
  static int keys(WindowInsets i) {
    if (Build.VERSION.SDK_INT < 29) return 0;
    try {
      Object t = WindowInsets.class.getMethod("getTappableElementInsets").invoke(i);
      return t.getClass().getField("bottom").getInt(t);
    } catch (Exception e) {
      return 0;
    }
  }

  static String px(float v) {
    return String.format(Locale.US, "%.1fpx", v);
  }

  static String safeJs(float[] s) {
    return "s.setProperty('--safe-t','" + px(s[0]) + "');s.setProperty('--safe-b','" + px(s[1]) + "');"
        + "s.setProperty('--safe-l','" + px(s[2]) + "');s.setProperty('--safe-r','" + px(s[3]) + "');"
        + "s.setProperty('--keys','" + px(s[4]) + "');";
  }

  /* The page with the room at the edges set on its root before it is first drawn. */
  /* window.PG_DEVICE, from the manifest's meta-data (plain words only: devices.mjs keeps them so). */
  String told() {
    try {
      Bundle m = getPackageManager().getApplicationInfo(getPackageName(), PackageManager.GET_META_DATA).metaData;
      if (m == null || m.getString("pg.model") == null) return "";
      return "<script>window.PG_DEVICE={model:" + quoted(m.getString("pg.model")) + ",system:" + quoted(m.getString("pg.system"))
          + ",tier:" + quoted(m.getString("pg.tier")) + "};</script>";
    } catch (Exception e) {
      return "";
    }
  }

  /* A string as JavaScript writes one. */
  static String quoted(String s) {
    if (s == null) return "\"\"";
    StringBuilder b = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '"' || c == '\\') b.append('\\').append(c);
      else if (c < 32 || c == '<') b.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
      else b.append(c);
    }
    return b.append('"').toString();
  }

  byte[] pageNow() {
    float[] s = safe;
    String style = "--safe-t:" + px(s[0]) + ";--safe-b:" + px(s[1]) + ";--safe-l:" + px(s[2]) + ";--safe-r:" + px(s[3])
        + ";--keys:" + px(s[4]);
    String html = new String(page, Charset.forName("UTF-8"));
    int at = html.indexOf("<html");
    if (at >= 0) html = html.substring(0, at + 5) + " style=\"" + style + "\"" + html.substring(at + 5);
    String charset = "<meta charset=\"utf-8\">";
    int head = html.indexOf(charset);
    String told = "<script>window.PG_COLD=" + coldPage.getAndSet(false) + ";</script>" + device;
    String code = pair;
    if (code != null) {                 // (given once: a page opened later has none)
      told += "<script>window.PG_PAIR=" + quoted(code) + ";</script>";
      pair = null;
    }
    if (head >= 0 && !told.isEmpty()) html = html.substring(0, head + charset.length()) + told + html.substring(head + charset.length());
    return html.getBytes(Charset.forName("UTF-8"));
  }

  /* -- The page's requests ----------------------------------------------------------------------------------------- */

  class Client extends WebViewClient {
    /* The page itself, from the app; everything else from the computer. */
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      if (!request.isForMainFrame() || !isPage(request.getUrl())) return null;
      Map<String, String> headers = new HashMap<String, String>();
      headers.put("Cache-Control", "no-store");
      return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers, new ByteArrayInputStream(pageNow()));
    }

    /* A link the page opens (one in an answer, say) goes to the app the phone has for it: its browser. */
    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
      Uri u = Uri.parse(url);
      String scheme = u.getScheme();
      if (isPage(u) || "about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme)) return false;
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, u));
      } catch (ActivityNotFoundException e) {
        /* (nothing on the phone opens it) */
      }
      return true;
    }

    /* The page was stopped (as the phone may, to free memory): a new web view, the page opened again in it. */
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      ViewGroup parent = (ViewGroup) view.getParent();
      if (parent != null) parent.removeView(view);
      view.destroy();
      if (web == view) {
        web = null;
        recreate();
      }
      return true;
    }
  }

  /* A file for the page (its paperclip): the phone's own picker. The camera and the microphone (0.0.25: a photo or a
     recording one of the agents asks for, in the page's own sheets): granted to the page's own address alone, once
     Android lets the app have them (it asks the user the first time). */
  class Chrome extends WebChromeClient {
    @Override
    public void onPermissionRequest(PermissionRequest r) {
      Uri from = r.getOrigin();
      String h = host;
      if (from == null || h == null || !h.equals(from.getHost())) {
        r.deny();
        return;
      }
      List<String> need = new ArrayList<String>();
      for (String k : r.getResources()) {
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(k)) need.add(android.Manifest.permission.CAMERA);
        else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(k)) need.add(android.Manifest.permission.RECORD_AUDIO);
        else {
          r.deny();
          return;
        }
      }
      List<String> missing = new ArrayList<String>();
      for (String p : need) if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
      if (missing.isEmpty()) {
        r.grant(r.getResources());
        return;
      }
      if (media != null) media.deny();
      media = r;
      requestPermissions(missing.toArray(new String[0]), ASK_MEDIA);
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest r) {
      if (media == r) media = null;
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
      if (choosing != null) choosing.onReceiveValue(null);
      choosing = callback;
      Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
      pick.addCategory(Intent.CATEGORY_OPENABLE);
      pick.setType("*/*");
      String[] types = params.getAcceptTypes();
      if (types != null && types.length > 0 && types[0] != null && !types[0].isEmpty()) {
        pick.setType(types.length == 1 && types[0].contains("/") ? types[0] : "*/*");
      }
      if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
      try {
        startActivityForResult(pick, CHOOSE);
      } catch (ActivityNotFoundException e) {
        choosing = null;
        return false;
      }
      return true;
    }
  }

  /* -- What the page asks of the app ------------------------------------------------------------------------------- */

  class Bridge {
    /* The computer's address, {haptic: kind}, {saving: true | false} (its power saving switch: the phone's motion),
       or {files: {...}}; only from the page itself, never from another. */
    @JavascriptInterface
    public void post(final String message) {
      runOnUiThread(new Runnable() {
        public void run() {
          if (web == null || message == null || !isPage(Uri.parse(String.valueOf(web.getUrl())))) return;
          String m = message.trim();
          if (m.startsWith("{")) {
            try {
              JSONObject o = new JSONObject(m);
              if (o.has("haptic")) haptic(o.optString("haptic"));
              if (o.has("saving") && motion != null) motion.saving(o.optBoolean("saving"));
              if (o.has("motion") && motion != null) {          // (0.0.28: a still background needs no motion)
                pageMotion = o.optBoolean("motion");
                if (pageMotion) motion.start(); else motion.stop();
              }
              if (o.optBoolean("net")) PocketGod.this.run("window.pgNet&&pgNet({tailscale:" + tailscaleOn() + "})");
              JSONObject f = o.optJSONObject("files");
              if (f != null) files.ask(f);
              JSONObject ap = o.optJSONObject("apps");
              if (ap != null && apps != null) apps.ask(ap);
            } catch (Exception e) {
              /* (not something the app does) */
            }
            return;
          }
          String address = https(m);
          if (address == null) return;
          settings.edit().putString("address", address).apply();
          open();
        }
      });
    }
  }

  /*
   * Whether this phone's Tailscale is on ({net: true}, asked when the computer can't be reached): a tunnel (tun) with
   * one of Tailscale's addresses (IPv4 100.64.0.0/10, IPv6 fd7a:115c:a1e0::/48), told to the page as
   * pgNet({tailscale: true | false}), so its advice names the side that is off. A cellular network's shared 100.64
   * addresses are on its own interface, never a tunnel.
   */
  static boolean tailscaleOn() {
    try {
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!n.isUp() || !n.getName().startsWith("tun")) continue;
        for (InetAddress a : Collections.list(n.getInetAddresses())) {
          byte[] b = a.getAddress();
          if (b.length == 4 && (b[0] & 0xFF) == 100 && (b[1] & 0xC0) == 0x40) return true;
          if (b.length == 16 && (b[0] & 0xFF) == 0xfd && (b[1] & 0xFF) == 0x7a && (b[2] & 0xFF) == 0x11
              && (b[3] & 0xFF) == 0x5c && (b[4] & 0xFF) == 0xa1 && (b[5] & 0xFF) == 0xe0) return true;
        }
      }
    } catch (Exception e) {
      /* (not to be read: told as off) */
    }
    return false;
  }

  /* The answer to one of the page's requests for this phone's files: pgFiles(id, answer). */
  void answer(String id, JSONObject body) {
    run("(function(a){window.pgFiles&&pgFiles(a[0],a[1])})(" + new JSONArray().put(id).put(body).toString() + ")");
  }

  /*
   * A tap the phone gives back, by its name, as the iPhone's: light, medium, heavy, soft, rigid (a knock), select (a
   * click), success, warning, error. Android's nearest; as the phone's own touch feedback is set.
   */
  void haptic(String kind) {
    int k;
    boolean newer = Build.VERSION.SDK_INT >= 30;
    switch (kind) {
      case "light": case "select": k = HapticFeedbackConstants.CLOCK_TICK; break;
      case "soft": k = HapticFeedbackConstants.KEYBOARD_TAP; break;
      case "medium": k = HapticFeedbackConstants.VIRTUAL_KEY; break;
      case "rigid": k = HapticFeedbackConstants.CONTEXT_CLICK; break;
      case "heavy": case "warning": k = HapticFeedbackConstants.LONG_PRESS; break;
      case "success": k = newer ? 16 /* CONFIRM */ : HapticFeedbackConstants.VIRTUAL_KEY; break;
      case "error": k = newer ? 17 /* REJECT */ : HapticFeedbackConstants.LONG_PRESS; break;
      default: return;
    }
    web.performHapticFeedback(k);
  }

  /* -- The phone's motion ------------------------------------------------------------------------------------------ */

  /*
   * How the phone turns, read here from the moment the app shows (no tap first), given to the page at each frame the
   * screen draws, if there is a new reading, as the iPhone app gives it:
   *
   *   pgMotion(x, y, z, w, gx, gy, gz, rx, ry, rz, start)
   *
   * x..w the attitude (not read here: 0, 0, 0, 1), gx..gz gravity in the phone's axes in g (as the iPhone has it: lying
   * face up, 0, 0, -1; Android's gravity sensor has the other sign, in m/s2), rx..rz the turning about the phone's own
   * axes (x across the screen, y up it, z out of it), radians a second (the gyroscope, the same axes and signs on both),
   * and how many times reading has started.
   */
  class Motion implements SensorEventListener, Choreographer.FrameCallback {
    final SensorManager sensors = (SensorManager) getSystemService(SENSOR_SERVICE);
    final Sensor gyro = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
    final Sensor gravity = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_GRAVITY);
    final float[] rate = new float[3];
    final float[] down = {0, 0, -1};
    final Still still = new Still();
    long at, given;
    boolean on, resting;
    int starts;

    void start() {
      if (on || gyro == null) return;
      listen(Still.FRAME_US);
      starts++;
      on = true;
      resting = false;
      Choreographer.getInstance().postFrameCallback(this);
    }

    void stop() {
      if (!on) return;
      on = false;
      resting = false;
      sensors.unregisterListener(this);
      Choreographer.getInstance().removeFrameCallback(this);
    }

    /* The sensors, read every us microseconds. */
    void listen(int us) {
      sensors.unregisterListener(this);
      sensors.registerListener(this, gyro, us);
      if (gravity != null) sensors.registerListener(this, gravity, us);
    }

    /* The page's power saving switch ({saving}): on, readings only as the phone moves; off, each one, as before. */
    void saving(boolean v) {
      still.saving = v;
      if (!v) wake();
    }

    /* At rest: no frames watched, the sensors read ten times a second, until the phone moves. */
    void rest() {
      if (resting || !on) return;
      resting = true;
      Choreographer.getInstance().removeFrameCallback(this);
      listen(Still.LOOK_US);
    }

    /* Out of rest: the sensors read at the screen's rate, its frames watched again. */
    void wake() {
      if (!resting || !on) return;
      resting = false;
      still.movedAt = System.nanoTime();
      listen(Still.FRAME_US);
      Choreographer.getInstance().postFrameCallback(this);
    }

    public void onSensorChanged(SensorEvent e) {
      if (e.sensor.getType() == Sensor.TYPE_GYROSCOPE) {
        System.arraycopy(e.values, 0, rate, 0, 3);
        at = e.timestamp;
      } else {
        for (int k = 0; k < 3; k++) down[k] = -e.values[k] / 9.81f;
      }
      if (resting && still.stirredUp(down, starts)) wake();
    }

    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    public void doFrame(long nanos) {
      if (!on || resting) return;
      Choreographer.getInstance().postFrameCallback(this);
      if (at == given || web == null) return;
      given = at;
      int now = still.take(down, starts, nanos);
      if (now != Still.GIVE) {
        if (now == Still.REST) rest();
        return;
      }
      StringBuilder js = new StringBuilder("window.pgMotion&&pgMotion(0,0,0,1,");
      for (int k = 0; k < 3; k++) js.append(number(down[k])).append(',');
      for (int k = 0; k < 3; k++) js.append(number(rate[k])).append(',');
      js.append(starts).append(')');
      web.evaluateJavascript(js.toString(), null);
    }
  }

  /*
   * Power saving (the page's switch, {saving: true | false}, told as the page starts and at each change: 0.0.24), as on
   * an iPhone: while it is on, a reading goes to the page only once gravity has moved by STIR (in g: about that many
   * radians) from the last one it got, so the hand's tremor costs nothing; and once none has gone for SETTLE the app
   * rests: no frames watched, the sensors read ten times a second, until the phone moves again. (Before, every new
   * reading went to the page at each frame.) Nothing but arithmetic here: tried on its own by the project's checks.
   */
  static final class Still {
    static final float STIR = 0.01f;
    static final long SETTLE = 1000000000L;           // nanoseconds
    static final int FRAME_US = 16666, LOOK_US = 100000;
    static final int GIVE = 0, HOLD = 1, REST = 2;
    boolean saving;
    final float[] sent = new float[3];
    int sentStarts = -1;
    long movedAt;

    boolean near(float[] down) {
      float x = down[0] - sent[0], y = down[1] - sent[1], z = down[2] - sent[2];
      return x * x + y * y + z * z < STIR * STIR;
    }

    /* A new reading (gravity, of the starts-th time reading began, at nanos): GIVE it to the page (kept as the last it
       got), HOLD it back with the phone still, or hold it back and REST. */
    int take(float[] down, int starts, long nanos) {
      if (saving && starts == sentStarts && near(down)) return nanos - movedAt > SETTLE ? REST : HOLD;
      System.arraycopy(down, 0, sent, 0, 3);
      sentStarts = starts;
      movedAt = nanos;
      return GIVE;
    }

    /* At rest, whether to come out of it: the phone moved, reading began again, or saving ended. */
    boolean stirredUp(float[] down, int starts) {
      return !saving || starts != sentStarts || !near(down);
    }
  }

  static String number(float v) {
    if (Float.isNaN(v) || Float.isInfinite(v)) v = 0;
    return String.format(Locale.US, "%.6f", v);
  }
}
