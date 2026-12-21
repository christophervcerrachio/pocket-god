package app.pocketgod;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.Parcelable;
import android.os.Process;
import android.os.RemoteException;
import android.view.Display;
import android.view.KeyEvent;
import android.view.SurfaceControlViewHost;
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
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.File;
import java.util.HashMap;
import java.util.Map;

/*
 * (0.0.31) An app PocketGod houses, in a process of its own, on Android 13 and newer: its web view runs here, drawn
 * into PocketGod's window by a SurfaceControlViewHost (what it draws goes there as a SurfacePackage, which a
 * SurfaceView in PocketGod's frame shows: Apps.Remote). A crash of its web page stops it alone, as each app's own
 * process does on an iPhone; Android's web views in one process share one renderer, so in PocketGod's own an app's
 * crash took PocketGod's page with it. Its web storage is its own too (WebView.setDataDirectorySuffix, once a process:
 * so each app gets a fresh process, and the process ends with it).
 *
 * Twelve places, as twelve apps may run at once: In0 .. In11, each its own process (AndroidManifest.xml:
 * android:process=":app0" .. ":app11"). PocketGod binds to a free one and they talk in Messages:
 *
 *   to it     LOAD {id, entry, script, token, display, w, h} (replyTo: where it answers), SIZE {w, h}, EVAL {js},
 *             RELOAD, ANSWER {n, yes, text} (to its alert n), CHOSEN {uris} (the files picked for it), LOOK {ident,
 *             path, file}, PAUSE, RESUME, END, SNAP (0.0.37: its picture for the page's slot)
 *   from it   SHOWN {package, pid}, SAID {said} (what it says through window.pocketgod), EVENT {kind: missing {path,
 *             main}, failed {text}, gone, step {step, text} (0.0.38: its start, step by step)}, DIALOG {n, type, text, value}, CHOOSE {types, multiple}, LINK {url},
 *             LOOKED {ident, ok, path, width, height, size, text}, BACK (the Back key while it has the keys), FAILED
 *             {text}, SNAPPED {jpeg} (0.0.37: its picture's bytes, none if it couldn't be drawn)
 *
 * What it serves and how it is set up are Apps' own (setUp, serve, stays): the same as an app run in PocketGod's
 * process.
 */
public class AppHost extends Service {
  static final int LOAD = 1, SIZE = 2, EVAL = 3, RELOAD = 4, ANSWER = 5, CHOSEN = 6, LOOK = 7, PAUSE = 8, RESUME = 9, END = 10, SNAP = 11;
  static final int SHOWN = 101, SAID = 102, EVENT = 103, DIALOG = 104, CHOOSE = 105, LINK = 106, LOOKED = 107, BACK = 108, FAILED = 109,
      SNAPPED = 110;

  public static final class In0 extends AppHost {
  }

  public static final class In1 extends AppHost {
  }

  public static final class In2 extends AppHost {
  }

  public static final class In3 extends AppHost {
  }

  public static final class In4 extends AppHost {
  }

  public static final class In5 extends AppHost {
  }

  public static final class In6 extends AppHost {
  }

  public static final class In7 extends AppHost {
  }

  public static final class In8 extends AppHost {
  }

  public static final class In9 extends AppHost {
  }

  public static final class In10 extends AppHost {
  }

  public static final class In11 extends AppHost {
  }

  static final Class<?>[] SLOTS = {In0.class, In1.class, In2.class, In3.class, In4.class, In5.class, In6.class, In7.class,
    In8.class, In9.class, In10.class, In11.class};

  final Messenger in = new Messenger(new Handler(Looper.getMainLooper()) {
    @Override
    public void handleMessage(Message m) {
      take(m);
    }
  });
  volatile Messenger back;
  volatile boolean ended;
  String id = "", script = "";
  WebView web;
  SurfaceControlViewHost host;
  final Map<Integer, JsResult> dialogs = new HashMap<Integer, JsResult>();
  int dialogCount;
  ValueCallback<Uri[]> choosing;

  @Override
  public IBinder onBind(Intent intent) {
    return in.getBinder();
  }

  /* PocketGod let go of it (or ended): it ends. */
  @Override
  public boolean onUnbind(Intent intent) {
    end();
    return false;
  }

  @Override
  public void onDestroy() {
    end();
    super.onDestroy();
  }

  void take(Message m) {
    if (ended) return;
    Bundle b = m.getData();
    b.setClassLoader(AppHost.class.getClassLoader());
    switch (m.what) {
      case LOAD:
        back = m.replyTo;
        load(b);
        return;
      case SIZE:
        if (host != null) host.relayout(Math.max(1, b.getInt("w")), Math.max(1, b.getInt("h")));
        return;
      case EVAL:
        if (web != null) web.evaluateJavascript(b.getString("js", ""), null);
        return;
      case RELOAD:
        if (web != null) web.reload();
        return;
      case ANSWER: {
        JsResult r = dialogs.remove(b.getInt("n"));
        if (r == null) return;
        boolean yes = b.getBoolean("yes");
        if (r instanceof JsPromptResult && yes) ((JsPromptResult) r).confirm(b.getString("text", ""));
        else if (yes) r.confirm();
        else r.cancel();
        return;
      }
      case CHOSEN: {
        ValueCallback<Uri[]> c = choosing;
        choosing = null;
        if (c == null) return;
        Parcelable[] got = b.getParcelableArray("uris");
        Uri[] picked = null;
        if (got != null) {
          picked = new Uri[got.length];
          for (int i = 0; i < got.length; i++) picked[i] = (Uri) got[i];
        }
        c.onReceiveValue(picked);
        return;
      }
      case LOOK: {
        Bundle o = new Bundle();
        o.putString("ident", b.getString("ident", ""));
        JSONObject d = web == null ? Files.refused("It has no view to draw yet.") : Apps.drawn(web, new File(b.getString("file", "")));
        o.putBoolean("ok", d.optBoolean("ok"));
        o.putString("path", b.getString("path", ""));
        o.putInt("width", d.optInt("width"));
        o.putInt("height", d.optInt("height"));
        o.putLong("size", d.optLong("size"));
        o.putString("text", d.optString("text", ""));
        tell(LOOKED, o);
        return;
      }
      case SNAP: {                                    // (0.0.37: its picture for the page's slot)
        Bundle o = new Bundle();
        byte[] jpeg = web == null ? null : Apps.snapped(web);
        o.putByteArray("jpeg", jpeg == null ? new byte[0] : jpeg);
        tell(SNAPPED, o);
        return;
      }
      case PAUSE:
        if (web != null) {
          web.onPause();
          web.pauseTimers();
        }
        return;
      case RESUME:
        if (web != null) {
          web.onResume();
          web.resumeTimers();
        }
        return;
      case END:
        end();
        return;
      default:
    }
  }

  /* To PocketGod (from any thread). */
  void tell(int what, Bundle b) {
    Messenger to = back;
    if (to == null) return;
    Message m = Message.obtain(null, what);
    if (b != null) m.setData(b);
    try {
      to.send(m);
    } catch (RemoteException e) {
      /* (PocketGod is gone: so is this, once Android unbinds it) */
    }
  }

  /* (0.0.38) A step of its start, to PocketGod (Apps.step). */
  void step(String step, String text) {
    Bundle o = new Bundle();
    o.putString("kind", "step");
    o.putString("step", step);
    o.putString("text", text);
    tell(EVENT, o);
  }

  void load(Bundle b) {
    id = b.getString("id", "");
    script = b.getString("script", "");
    if (!Apps.idOk(id)) {
      failed("not an app's name");
      return;
    }
    try {
      /* Its web storage apart from PocketGod's and every other app's: set before any web view in this process. */
      WebView.class.getMethod("setDataDirectorySuffix", String.class).invoke(null, "app-" + id);
      Display display = ((DisplayManager) getSystemService(Context.DISPLAY_SERVICE)).getDisplay(b.getInt("display"));
      if (display == null) throw new IllegalStateException("no display " + b.getInt("display"));
      Context ui = createDisplayContext(display);
      web = new WebView(ui);
      Apps.setUp(web);
      web.addJavascriptInterface(new Said(), "PocketGodApp");
      web.setWebViewClient(new Client());
      web.setWebChromeClient(new Chrome());
      Keys keys = new Keys(ui);
      keys.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
      host = new SurfaceControlViewHost(ui, display, b.getBinder("token"));
      host.setView(keys, Math.max(1, b.getInt("w")), Math.max(1, b.getInt("h")));
      Bundle o = new Bundle();
      o.putParcelable("package", host.getSurfacePackage());
      o.putInt("pid", Process.myPid());
      tell(SHOWN, o);
      web.loadUrl(Apps.address(id, b.getString("entry", "index.html")));
    } catch (Throwable e) {
      Throwable c = e.getCause() != null ? e.getCause() : e;
      failed(c.getClass().getSimpleName() + (c.getMessage() != null ? ": " + c.getMessage() : ""));
    }
  }

  void failed(String why) {
    Bundle o = new Bundle();
    o.putString("text", why);
    tell(FAILED, o);
    end();
  }

  /* It ends, and its process with it (so the next app in this place gets a fresh one, with web storage of its own). */
  void end() {
    if (ended) return;
    ended = true;
    for (JsResult r : dialogs.values()) r.cancel();
    dialogs.clear();
    if (choosing != null) choosing.onReceiveValue(null);
    choosing = null;
    try {
      if (host != null) host.release();
    } catch (Throwable t) {
      /* (going anyway) */
    }
    try {
      if (web != null) {
        web.stopLoading();
        web.destroy();
      }
    } catch (Throwable t) {
      /* (going anyway) */
    }
    host = null;
    web = null;
    new Handler(Looper.getMainLooper()).post(new Runnable() {
      public void run() {
        Process.killProcess(Process.myPid());
      }
    });
  }

  /* Back (the key, or the edge gesture) while its view has the keys: to PocketGod, which puts its sheet away or goes
     back a screen, as with its own page (Android hands the key to the view that has the keys: this one). */
  final class Keys extends FrameLayout {
    Keys(Context c) {
      super(c);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
      if (e.getKeyCode() == KeyEvent.KEYCODE_BACK) {
        if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled()) tell(BACK, null);
        return true;
      }
      return super.dispatchKeyEvent(e);
    }
  }

  /* What it says (its interface: a JSON string), to PocketGod. */
  final class Said {
    @JavascriptInterface
    public void post(String said) {
      if (said == null || ended) return;
      Bundle o = new Bundle();
      o.putString("said", said);
      tell(SAID, o);
    }
  }

  final class Client extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      return Apps.serve(AppHost.this, id, script, request, new Apps.Told() {
        public void missing(String path, boolean main) {
          Bundle o = new Bundle();
          o.putString("kind", "missing");
          o.putString("path", path);
          o.putBoolean("main", main);
          tell(EVENT, o);
        }

        public void served(String text) {
          step("served", text);
        }
      });
    }

    @Override
    public void onPageStarted(WebView view, String url, Bitmap icon) {
      step("begun", "its page began loading");
    }

    @Override
    public void onPageFinished(WebView view, String url) {
      step("loaded", "its page loaded");
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
      if (Apps.stays(id, Uri.parse(url))) return false;
      Bundle o = new Bundle();
      o.putString("url", url);
      tell(LINK, o);
      return true;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      if (!request.isForMainFrame()) return;
      Bundle o = new Bundle();
      o.putString("kind", "failed");
      o.putString("text", String.valueOf(error.getDescription()));
      tell(EVENT, o);
    }

    /* Its web page crashed (or Android took back its memory): it stops, alone. (Android 8 and on: no @Override, as
       the android.jar it is built against is older.) */
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      Bundle o = new Bundle();
      o.putString("kind", "gone");
      tell(EVENT, o);
      end();
      return true;
    }
  }

  /* Its alert, confirm and prompt, in PocketGod's sheet; a file picked for it by PocketGod; its camera and microphone:
     not in this version (as in PocketGod's process). */
  final class Chrome extends WebChromeClient {
    boolean dialog(String type, String text, String value, JsResult result) {
      int n = ++dialogCount;
      dialogs.put(n, result);
      Bundle o = new Bundle();
      o.putInt("n", n);
      o.putString("type", type);
      o.putString("text", text == null ? "" : text);
      o.putString("value", value == null ? "" : value);
      tell(DIALOG, o);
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
      if (choosing != null) choosing.onReceiveValue(null);
      choosing = callback;
      Bundle o = new Bundle();
      o.putStringArray("types", params.getAcceptTypes());
      o.putBoolean("multiple", params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
      tell(CHOOSE, o);
      return true;
    }
  }
}
